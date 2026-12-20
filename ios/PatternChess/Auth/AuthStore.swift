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
    /// A guest account (better-auth anonymous user, `temp-<id>@guest.invalid`):
    /// a player who typed a username and trains before signing up.
    var isGuest: Bool = false
    /// When the account was made (`user.createdAt`), for "is this a new sign-up".
    var createdAt: Date? = nil

    static let lichessPlaceholderDomain = "@lichess.invalid"
    static let guestPlaceholderDomain = "@guest.invalid"
    static func isPlaceholderEmail(_ email: String?) -> Bool {
        guard let e = email?.lowercased() else { return false }
        return e.hasSuffix(lichessPlaceholderDomain) || e.hasSuffix(guestPlaceholderDomain)
    }
    static func isGuestEmail(_ email: String?) -> Bool {
        email?.lowercased().hasSuffix(guestPlaceholderDomain) ?? false
    }
    static func isLichessEmail(_ email: String?) -> Bool {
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
    enum Phase: Equatable {
        case loading, signedOut, signedIn
        /// There is a saved session, but PatternChess can't be reached to load it.
        case offline
    }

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

    /// "Try again" on the offline screen.
    func retrySession() async {
        phase = .loading
        await loadSession()
    }

    /// The signed-in user is a guest account (training before sign-up).
    var isGuest: Bool { user?.isGuest ?? false }

    private var lastRecheck = Date.distantPast
    /// A 401 from any RPC: re-read the session (at most every 5 s) and sign
    /// out if it really ended (expired, revoked, signed out elsewhere).
    func recheckSession() async {
        guard phase == .signedIn, Date().timeIntervalSince(lastRecheck) > 5 else { return }
        lastRecheck = Date()
        await loadSession()
    }

    private struct GetSessionResponse: Decodable {
        struct U: Decodable {
            let id: String
            let email: String?
            let name: String?
            let image: String?
            let isAnonymous: Bool?
            let createdAt: String?

            enum CodingKeys: String, CodingKey { case id, email, name, image, isAnonymous, createdAt }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                id = try c.decode(String.self, forKey: .id)
                email = try c.decodeIfPresent(String.self, forKey: .email)
                name = try c.decodeIfPresent(String.self, forKey: .name)
                image = try c.decodeIfPresent(String.self, forKey: .image)
                createdAt = try? c.decodeIfPresent(String.self, forKey: .createdAt)
                // D1 can hand the flag back as 0/1.
                if let b = try? c.decodeIfPresent(Bool.self, forKey: .isAnonymous) {
                    isAnonymous = b
                } else if let n = try? c.decodeIfPresent(Int.self, forKey: .isAnonymous) {
                    isAnonymous = n != 0
                } else {
                    isAnonymous = nil
                }
            }
        }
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
                let guest = (u.isAnonymous ?? false) || SessionUser.isGuestEmail(u.email)
                let previous = user
                user = SessionUser(
                    id: u.id,
                    email: SessionUser.isPlaceholderEmail(u.email) ? nil : u.email,
                    name: guest ? nil : u.name,
                    image: u.image,
                    isGuest: guest,
                    createdAt: u.createdAt.flatMap(ISODate.parse)
                )
                lastProvider = guest ? "guest" : SessionUser.isLichessEmail(u.email) ? "lichess" : (pendingProvider ?? lastProvider)
                phase = .signedIn
                if let user, previous?.id != user.id { trackSignIn(user: user, previous: previous) }
            } else if status == 200 || status == 401 {
                clearLocal()
            } else if user == nil {
                // Server trouble with no cached user: keep the token for a retry.
                phase = .offline
            }
        } catch {
            if user == nil { phase = .offline }
        }
    }

    /// The provider of the sign-in in flight (for analytics); nil otherwise.
    private var pendingProvider: String?
    /// `google` | `lichess` | `apple` | `email` | `guest`, as far as we know.
    private(set) var lastProvider: String?
    /// Positions the guest tried and solved before signing up (the wall sets them).
    var guestProgress: (attempted: Int, solved: Int) = (0, 0)

    /// PostHog after a session change: `guest_linked` + `user_signed_up`, the
    /// web's `trackSignupOnce` (an account under 30 minutes old is new).
    private func trackSignIn(user: SessionUser, previous: SessionUser?) {
        if user.isGuest {
            Analytics.reset()
            return
        }
        ReturningPlayer.mark()
        Analytics.identify(userId: user.id, provider: lastProvider, createdAt: user.createdAt)
        // Only a sign-in made just now counts (not a restored session).
        guard let provider = pendingProvider else { return }
        let isNew = user.createdAt.map { Date().timeIntervalSince($0) < 30 * 60 } ?? false
        let fromGuest = previous?.isGuest ?? false
        if fromGuest {
            Analytics.capture("guest_linked", [
                "returning": !isNew,
                "provider": provider,
                "attempted": guestProgress.attempted,
                "solved": guestProgress.solved,
            ])
        }
        if isNew {
            Analytics.capture("user_signed_up", ["auth_provider": provider, "from_guest": fromGuest])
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
        Analytics.reset()
    }

    // MARK: Guest account (better-auth anonymous plugin)

    enum GuestStartError: Error, Equatable { case rateLimited, failed(String) }

    /// "Train my blunders": `POST /api/auth/sign-in/anonymous`, then the guest
    /// session like any other. Already a guest → keep it.
    func startGuest() async throws {
        if isGuest { return }
        errorMessage = nil
        do {
            let token = try await postForToken(path: "api/auth/sign-in/anonymous", json: [String: String]())
            pendingProvider = "guest"
            await adopt(token: token)
            pendingProvider = nil
            guard isGuest else { throw GuestStartError.failed("Couldn't start. Try again.") }
        } catch let e as APIError where e.status == 429 {
            throw GuestStartError.rateLimited
        } catch let e as GuestStartError {
            throw e
        } catch {
            throw GuestStartError.failed((error as? APIError)?.message ?? "Couldn't reach PatternChess. Check your connection.")
        }
    }

    /// "Not you?": delete the guest and everything it imported (the web's
    /// `endGuest`), falling back to a plain sign-out.
    func endGuest() async {
        guard isGuest, let token = tokenBox.get() else { return await signOut() }
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/auth/delete-anonymous-user"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.httpBody = Data("{}".utf8)
        let status = ((try? await client.perform(req))?.1 as? HTTPURLResponse)?.statusCode ?? 0
        if (200..<300).contains(status) { clearLocal() } else { await signOut() }
    }

    /// While a guest signs up through the web flow: a one-time code standing
    /// for the guest session (functions/api/auth/mobile/[action].ts `guest`),
    /// so the new account takes over the guest's games and positions.
    private func guestLinkCode() async -> String? {
        guard isGuest, let token = tokenBox.get() else { return nil }
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/auth/mobile/guest"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.httpBody = Data("{}".utf8)
        guard let (data, response) = try? await client.perform(req),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        struct Body: Decodable { let code: String }
        return (try? JSONDecoder().decode(Body.self, from: data))?.code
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
    /// subscription, deletes the account and its data, ends every session. An
    /// account linked to Apple confirms with Apple first: the fresh code lets
    /// the server revoke Sign in with Apple (functions/_shared/appleRevoke.ts).
    func deleteAccount() async throws -> DeletionResult {
        guard let token = tokenBox.get() else { throw APIError(status: 401, code: "unauthorized", message: "Sign in first") }
        var body = ["confirm": "DELETE"]
        if try await isLinkedToApple(token: token) {
            do {
                body["appleAuthorizationCode"] = try await AppleReauthorizer().authorizationCode()
            } catch let error as ASAuthorizationError where error.code == .canceled {
                throw APIError(status: 0, code: "apple_canceled", message: "Your account wasn't deleted. Confirm with Apple to delete it.")
            } catch {
                // Apple trouble never blocks a deletion the player confirmed.
            }
        }
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/account/delete"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.httpBody = try JSONEncoder().encode(body)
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

    /// The sign-in methods on this account (better-auth `list-accounts`
    /// provider ids: google, lichess, apple, credential), for Account → Sign-in methods.
    func linkedProviders() async throws -> [String] {
        struct Linked: Decodable { let providerId: String }
        guard let token = tokenBox.get() else { throw APIError(status: 401, code: "unauthorized", message: "Sign in first") }
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/auth/list-accounts"))
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await client.perform(req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200, let accounts = try? JSONDecoder().decode([Linked].self, from: data) else {
            throw APIError(status: status, code: "list_accounts_failed", message: "Couldn't load your sign-in methods.")
        }
        return accounts.map(\.providerId)
    }

    /// better-auth's `GET /api/auth/list-accounts`.
    private func isLinkedToApple(token: String) async throws -> Bool {
        struct Linked: Decodable { let providerId: String }
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/auth/list-accounts"))
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await client.perform(req)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let accounts = try? JSONDecoder().decode([Linked].self, from: data) else {
            throw APIError(status: 0, code: "delete_failed", message: "We couldn't delete your account. Try again.")
        }
        return accounts.contains { $0.providerId == "apple" }
    }

    /// After a successful deletion: forget the token and go back to sign-in.
    func finishDeletion() {
        ReturningPlayer.forget()
        clearLocal()
    }

    // MARK: Email (2026-12-03: email + password with a confirmed address)

    /// An email sign-up (or a log-in to an unconfirmed address) waits for the
    /// player to confirm it: the link in the email opens in the browser, then
    /// they log in here. The address, while that's the case.
    var emailAwaitingConfirmation: String?

    /// `POST /api/auth/sign-in/email` (or sign-up). The address must be
    /// confirmed first (functions/_shared/auth.ts): a sign-up answers with no
    /// session and sends a link; a log-in to an unconfirmed address answers 403
    /// EMAIL_NOT_VERIFIED and sends a fresh one. A guest's sign-up carries its
    /// session, so the server parks the guest and the confirmed account takes
    /// it over. Local test mode (AUTH_TEST_MODE=1) signs in at once.
    func signInWithEmail(email: String, password: String, createAccount: Bool, name: String? = nil) async {
        busy = true
        defer { busy = false }
        errorMessage = nil
        emailAwaitingConfirmation = nil
        let address = email.trimmingCharacters(in: .whitespacesAndNewlines)
        let path = createAccount ? "api/auth/sign-up/email" : "api/auth/sign-in/email"
        var body: [String: String] = ["email": address, "password": password]
        if createAccount { body["name"] = name?.isEmpty == false ? name! : String(address.split(separator: "@").first ?? "Player") }
        do {
            pendingProvider = "email"
            defer { pendingProvider = nil }
            let token = try await postForToken(path: path, json: body)
            await adopt(token: token)
        } catch let e as APIError where e.code == "no_token" || e.code == "EMAIL_NOT_VERIFIED" {
            emailAwaitingConfirmation = address
        } catch let e as APIError where e.status == 401 {
            errorMessage = "Wrong email or password."
        } catch {
            errorMessage = (error as? APIError)?.message ?? error.localizedDescription
        }
    }

    /// "Forgot password?": better-auth emails a link to the web's /reset-password.
    /// The answer is the same whether or not the address has an account.
    func requestPasswordReset(email: String) async -> Bool {
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/auth/request-password-reset"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONEncoder().encode([
            "email": email.trimmingCharacters(in: .whitespacesAndNewlines),
            "redirectTo": "/reset-password",
        ])
        let status = ((try? await client.perform(req))?.1 as? HTTPURLResponse)?.statusCode ?? 0
        return (200..<300).contains(status)
    }

    private struct TokenBody: Decodable { let token: String? }

    /// Sign-in requests carry the current session when it's a guest's: the
    /// anonymous plugin then moves the guest's games and positions onto the
    /// account being signed into (guestMerge.ts) and deletes the guest.
    private func postForToken(path: String, json: Encodable) async throws -> String {
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent(path))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if isGuest, let token = tokenBox.get() { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        req.httpBody = try JSONEncoder().encode(AnyEncodable(json))
        let (data, response) = try await client.perform(req)
        let http = response as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let err = try? JSONDecoder().decode(RPCClient.ErrorBody.self, from: data)
            throw APIError(status: status, code: err?.code ?? "auth_\(status)", message: err?.message ?? "Sign-in failed (\(status))")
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
        if let guest = await guestLinkCode() { comps.queryItems?.append(URLQueryItem(name: "guest", value: guest)) }
        pendingProvider = provider.rawValue
        defer { pendingProvider = nil }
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

    private var appleSignIn: AppleSignIn?

    /// Apple's sheet from our own button, so the three providers match.
    func signInWithApple() async {
        let flow = AppleSignIn()
        appleSignIn = flow
        let result = await flow.run { prepareAppleRequest($0) }
        appleSignIn = nil
        await completeApple(result)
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
            pendingProvider = "apple"
            defer { busy = false; pendingProvider = nil }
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

/// One Sign in with Apple request, start to finish.
@MainActor
final class AppleSignIn: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private var continuation: CheckedContinuation<Result<ASAuthorization, Error>, Never>?
    private var controller: ASAuthorizationController?

    func run(_ prepare: (ASAuthorizationAppleIDRequest) -> Void) async -> Result<ASAuthorization, Error> {
        let request = ASAuthorizationAppleIDProvider().createRequest()
        prepare(request)
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        self.controller = controller
        return await withCheckedContinuation { cont in
            continuation = cont
            controller.performRequests()
        }
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        continuation?.resume(returning: .success(authorization))
        continuation = nil
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        continuation?.resume(returning: .failure(error))
        continuation = nil
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor()
    }
}

/// Asks Apple for a fresh authorization code (account deletion).
@MainActor
final class AppleReauthorizer: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private var continuation: CheckedContinuation<String, Error>?
    private var controller: ASAuthorizationController?

    func authorizationCode() async throws -> String {
        let controller = ASAuthorizationController(authorizationRequests: [ASAuthorizationAppleIDProvider().createRequest()])
        controller.delegate = self
        controller.presentationContextProvider = self
        self.controller = controller
        return try await withCheckedThrowingContinuation { cont in
            continuation = cont
            controller.performRequests()
        }
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        if let data = (authorization.credential as? ASAuthorizationAppleIDCredential)?.authorizationCode,
           let code = String(data: data, encoding: .utf8) {
            continuation?.resume(returning: code)
        } else {
            continuation?.resume(throwing: ASAuthorizationError(.invalidResponse))
        }
        continuation = nil
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        continuation?.resume(throwing: error)
        continuation = nil
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor()
    }
}

final class WebAuthPresenter: NSObject, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor()
    }
}
