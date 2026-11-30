import AuthenticationServices
import CryptoKit
import Foundation
import Observation
import Security

/// The signed-in user (better-auth's session user). `email` is nil for Lichess
/// sign-ins (better-auth stores a `<id>@lichess.invalid` placeholder).
struct SessionUser: Codable, Equatable {
    let id: String
    let email: String?
    let name: String?
    let image: String?

    static let lichessPlaceholderDomain = "@lichess.invalid"
    static func isPlaceholderEmail(_ email: String?) -> Bool {
        email?.lowercased().hasSuffix(lichessPlaceholderDomain) ?? false
    }
}

/// Session token in the Keychain (never UserDefaults).
enum TokenVault {
    private static let service = "com.patternchess.app.session"
    private static let account = "better-auth"

    static func read() -> String? {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ token: String) {
        delete()
        let attrs: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData as String: Data(token.utf8),
        ]
        SecItemAdd(attrs as CFDictionary, nil)
    }

    static func delete() {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
    }
}

/// Thread-safe mirror of the token for RPCClient's synchronous provider.
final class TokenBox: @unchecked Sendable {
    private let lock = NSLock()
    private var value: String?
    func get() -> String? { lock.lock(); defer { lock.unlock() }; return value }
    func set(_ v: String?) { lock.lock(); value = v; lock.unlock() }
}

@MainActor
@Observable
final class AuthStore {
    enum Phase: Equatable { case loading, signedOut, signedIn }

    private(set) var phase: Phase = .loading
    private(set) var user: SessionUser?
    var errorMessage: String?
    var busy = false

    private let tokenBox = TokenBox()
    private let client: RPCClient
    private var webSession: ASWebAuthenticationSession?
    private let presenter = WebAuthPresenter()

    init(client: RPCClient = .shared) {
        self.client = client
        let box = tokenBox
        client.tokenProvider = { box.get() }
        client.onUnauthorized = { [weak self] _ in
            Task { @MainActor in await self?.recheckSession() }
        }
    }

    // MARK: Session

    func restore() async {
        #if DEBUG
        // Simulator automation: `SIMCTL_CHILD_PC_DEV_EMAIL=… SIMCTL_CHILD_PC_DEV_PASSWORD=…`
        // signs in with the local test account (AUTH_TEST_MODE backends only).
        let env = ProcessInfo.processInfo.environment
        if DebugLaunch.resetSession { TokenVault.delete() }
        if TokenVault.read() == nil, let email = env["PC_DEV_EMAIL"], let password = env["PC_DEV_PASSWORD"] {
            await signInWithEmail(email: email, password: password, createAccount: false)
            if phase == .signedIn { return }
        }
        #endif
        guard let token = TokenVault.read() else {
            phase = .signedOut
            return
        }
        tokenBox.set(token)
        await loadSession()
    }

    private var lastRecheck = Date.distantPast
    /// A 401 from any RPC: re-read the session (at most every 5 s) and sign
    /// out if it really ended (expired, revoked, signed out elsewhere).
    func recheckSession() async {
        guard phase == .signedIn, Date().timeIntervalSince(lastRecheck) > 5 else { return }
        lastRecheck = Date()
        await loadSession()
    }

    private struct GetSessionResponse: Decodable {
        struct U: Decodable { let id: String; let email: String?; let name: String?; let image: String? }
        let user: U?
    }

    private func loadSession() async {
        do {
            var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/auth/get-session"))
            if let token = tokenBox.get() { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
            let (data, response) = try await client.perform(req)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            let body: GetSessionResponse? = status == 200 ? (try? JSONDecoder().decode(GetSessionResponse?.self, from: data)) ?? nil : nil
            if let u = body?.user {
                user = SessionUser(id: u.id, email: SessionUser.isPlaceholderEmail(u.email) ? nil : u.email, name: u.name, image: u.image)
                phase = .signedIn
            } else if status == 200 || status == 401 {
                clearLocal()
            } else if user == nil {
                // Server trouble with no cached user: stay signed out but keep the token for a retry.
                phase = .signedOut
                errorMessage = "Couldn't reach PatternChess. Check your connection."
            }
        } catch {
            if user == nil {
                phase = .signedOut
                errorMessage = "Couldn't reach PatternChess. Check your connection."
            }
        }
    }

    private func adopt(token: String) async {
        TokenVault.write(token)
        tokenBox.set(token)
        await loadSession()
    }

    private func clearLocal() {
        TokenVault.delete()
        tokenBox.set(nil)
        user = nil
        phase = .signedOut
    }

    func signOut() async {
        if let token = tokenBox.get() {
            var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/auth/sign-out"))
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            req.httpBody = Data("{}".utf8)
            _ = try? await client.perform(req)
        }
        clearLocal()
    }

    // MARK: Delete account (App Store rule 5.1.1(v))

    struct DeletionResult: Decodable {
        let deleted: Bool
        let stripeCanceled: Bool
        let appleSubscriptionActive: Bool
    }

    /// `POST /api/account/delete { confirm: "DELETE" }`: cancels a Stripe
    /// subscription, deletes the account and its data, ends every session.
    func deleteAccount() async throws -> DeletionResult {
        guard let token = tokenBox.get() else { throw APIError(status: 401, code: "unauthorized", message: "Sign in first") }
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/account/delete"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.httpBody = Data(#"{"confirm":"DELETE"}"#.utf8)
        let (data, response) = try await client.perform(req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        struct Envelope: Decodable { let data: DeletionResult?; let error: RPCClient.ErrorBody? }
        let env = try? JSONDecoder().decode(Envelope.self, from: data)
        guard (200..<300).contains(status), let result = env?.data else {
            throw APIError(status: status, code: env?.error?.code ?? "delete_failed",
                           message: env?.error?.message ?? "We couldn't delete your account. Try again.")
        }
        return result
    }

    /// After a successful deletion: forget the token and go back to sign-in.
    func finishDeletion() { clearLocal() }

    // MARK: Email (test mode: local + preview only)

    /// `POST /api/auth/sign-in/email` (or sign-up) — only works where
    /// `AUTH_TEST_MODE=1`. The token comes back in `set-auth-token`.
    func signInWithEmail(email: String, password: String, createAccount: Bool, name: String? = nil) async {
        busy = true
        defer { busy = false }
        errorMessage = nil
        let path = createAccount ? "api/auth/sign-up/email" : "api/auth/sign-in/email"
        var body: [String: String] = ["email": email, "password": password]
        if createAccount { body["name"] = name?.isEmpty == false ? name! : String(email.split(separator: "@").first ?? "Player") }
        do {
            let token = try await postForToken(path: path, json: body)
            await adopt(token: token)
        } catch {
            errorMessage = (error as? APIError)?.message ?? error.localizedDescription
        }
    }

    private struct TokenBody: Decodable { let token: String? }

    private func postForToken(path: String, json: Encodable) async throws -> String {
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent(path))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(AnyEncodable(json))
        let (data, response) = try await client.perform(req)
        let http = response as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let msg = (try? JSONDecoder().decode(RPCClient.ErrorBody.self, from: data))?.message
            throw APIError(status: status, code: "auth_\(status)", message: msg ?? "Sign-in failed (\(status))")
        }
        if let header = http?.value(forHTTPHeaderField: "set-auth-token"), !header.isEmpty { return header }
        if let t = (try? JSONDecoder().decode(TokenBody.self, from: data))?.token { return t }
        throw APIError(status: status, code: "no_token", message: "Sign-in didn't return a session")
    }

    // MARK: Google + Lichess (web OAuth → one-time code → token)

    enum WebProvider: String { case google, lichess }

    /// Runs functions/api/auth/mobile/[action].ts: open `start` in an
    /// ephemeral web session, receive `patternchess://auth?code=`, exchange it
    /// with the PKCE verifier for the session token.
    func signIn(with provider: WebProvider) async {
        busy = true
        defer { busy = false }
        errorMessage = nil
        let verifier = PKCE.makeVerifier()
        let challenge = PKCE.challenge(for: verifier)
        var comps = URLComponents(url: APIConfig.baseURL.appendingPathComponent("api/auth/mobile/start"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "provider", value: provider.rawValue), URLQueryItem(name: "challenge", value: challenge)]
        do {
            let callback = try await runWebSession(url: comps.url!)
            let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
            if let err = items.first(where: { $0.name == "error" })?.value {
                errorMessage = err == "provider_unavailable" ? "That sign-in isn't available right now." : "Sign-in didn't finish. Try again."
                return
            }
            guard let code = items.first(where: { $0.name == "code" })?.value else {
                errorMessage = "Sign-in didn't finish. Try again."
                return
            }
            let token = try await postForToken(path: "api/auth/mobile/exchange", json: ["code": code, "verifier": verifier])
            await adopt(token: token)
        } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
            return
        } catch {
            errorMessage = (error as? APIError)?.message ?? "Sign-in didn't finish. Try again."
        }
    }

    private func runWebSession(url: URL) async throws -> URL {
        try await withCheckedThrowingContinuation { cont in
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "patternchess") { callback, error in
                if let callback { cont.resume(returning: callback) } else { cont.resume(throwing: error ?? APIError.network("Sign-in cancelled")) }
            }
            session.prefersEphemeralWebBrowserSession = true
            session.presentationContextProvider = presenter
            webSession = session
            session.start()
        }
    }

    // MARK: Apple

    /// Nonce for the Apple request: Apple puts SHA-256(raw) in the token, and
    /// better-auth compares the token's claim with what we pass.
    private(set) var appleNonce = PKCE.makeVerifier()

    func prepareAppleRequest(_ request: ASAuthorizationAppleIDRequest) {
        appleNonce = PKCE.makeVerifier()
        request.requestedScopes = [.fullName, .email]
        request.nonce = PKCE.sha256Hex(appleNonce)
    }

    func completeApple(_ result: Result<ASAuthorization, Error>) async {
        switch result {
        case .failure(let error):
            if (error as? ASAuthorizationError)?.code != .canceled {
                errorMessage = "Sign in with Apple didn't finish. Try again."
            }
        case .success(let auth):
            guard let cred = auth.credential as? ASAuthorizationAppleIDCredential,
                  let tokenData = cred.identityToken, let idToken = String(data: tokenData, encoding: .utf8) else {
                errorMessage = "Sign in with Apple didn't return an identity."
                return
            }
            busy = true
            defer { busy = false }
            struct Body: Encodable {
                struct IdToken: Encodable { let token: String; let nonce: String }
                let provider = "apple"
                let idToken: IdToken
            }
            do {
                let token = try await postForToken(
                    path: "api/auth/sign-in/social",
                    json: Body(idToken: .init(token: idToken, nonce: PKCE.sha256Hex(appleNonce)))
                )
                await adopt(token: token)
            } catch {
                errorMessage = (error as? APIError)?.message ?? "Sign in with Apple didn't finish."
            }
        }
    }
}

enum PKCE {
    static func makeVerifier() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return base64URL(Data(bytes))
    }

    static func challenge(for verifier: String) -> String {
        base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
    }

    static func sha256Hex(_ s: String) -> String {
        SHA256.hash(data: Data(s.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    static func base64URL(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}

final class WebAuthPresenter: NSObject, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor()
    }
}
