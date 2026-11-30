import Foundation

/// Error an RPC (or auth call) throws. Mirrors `ApiError` in src/lib/api.ts:
/// `status` 0 = network failure, otherwise the HTTP status; `code` is the
/// server's error code (`unauthorized`, `bad_request`, `supporter_plan`, …).
struct APIError: Error, LocalizedError, Equatable {
    let status: Int
    let code: String
    let message: String

    var isUnauthorized: Bool { status == 401 }
    var errorDescription: String? { message }

    static func network(_ message: String) -> APIError { APIError(status: 0, code: "network", message: message) }
}

/// Where the backend lives. Debug builds point at `scripts/dev-api.sh`
/// (override with the `PC_API_BASE_URL` launch environment variable, e.g.
/// `SIMCTL_CHILD_PC_API_BASE_URL=http://localhost:8790 xcrun simctl launch …`);
/// Release builds use production.
enum APIConfig {
    static var baseURL: URL = {
        if let env = ProcessInfo.processInfo.environment["PC_API_BASE_URL"], let url = URL(string: env) {
            return url
        }
        if let plist = Bundle.main.object(forInfoDictionaryKey: "PCApiBaseURL") as? String,
           !plist.isEmpty, !plist.hasPrefix("$("), let url = URL(string: plist) {
            return url
        }
        return URL(string: "https://patternchess.com")!
    }()

    /// The public site (share links, legal pages, supporter terms).
    static let siteURL = URL(string: "https://patternchess.com")!
}

/// Encodable wrapper so call sites can pass `[String: Any]`-like literals.
struct AnyEncodable: Encodable {
    private let encodeFn: (Encoder) throws -> Void
    init<T: Encodable>(_ value: T) { encodeFn = value.encode }
    func encode(to encoder: Encoder) throws { try encodeFn(encoder) }
}

/// JSON args for an RPC: `["limit": 10, "kind": "opening"]`. `nil` values are
/// sent as JSON null.
typealias RPCArgs = [String: RPCValue?]

enum RPCValue: Encodable, ExpressibleByStringLiteral, ExpressibleByIntegerLiteral, ExpressibleByBooleanLiteral,
    ExpressibleByFloatLiteral, ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral {
    case string(String)
    case int(Int)
    case double(Double)
    case bool(Bool)
    case array([RPCValue?])
    case object([String: RPCValue?])
    case encodable(AnyEncodable)

    init(stringLiteral value: String) { self = .string(value) }
    init(integerLiteral value: Int) { self = .int(value) }
    init(booleanLiteral value: Bool) { self = .bool(value) }
    init(floatLiteral value: Double) { self = .double(value) }
    init(arrayLiteral elements: RPCValue?...) { self = .array(elements) }
    init(dictionaryLiteral elements: (String, RPCValue?)...) {
        self = .object(Dictionary(elements, uniquingKeysWith: { _, b in b }))
    }

    static func strings(_ values: [String]) -> RPCValue { .array(values.map { .string($0) }) }
    static func of<T: Encodable>(_ value: T) -> RPCValue { .encodable(AnyEncodable(value)) }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .int(let v): try c.encode(v)
        case .double(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .encodable(let v): try c.encode(v)
        }
    }
}

/// Client for `POST /api/rpc/<name>` with JSON args → `{ data }` | `{ error }`
/// (functions/api/rpc/[name].ts). The session token rides as
/// `Authorization: Bearer` (better-auth's bearer plugin); the app never uses
/// cookies.
final class RPCClient: @unchecked Sendable {
    static let shared = RPCClient()

    /// Called on any 401 so AuthStore can sign out (session ended elsewhere).
    var onUnauthorized: (@Sendable (String) -> Void)?
    /// Supplies the current session token (Keychain-backed in AuthStore).
    var tokenProvider: (@Sendable () -> String?)?
    /// Handlers wrapped in `publicRpc` on the server: the only ones sent without a session.
    static let publicRPCs: Set<String> = ["landing.stats", "leaderboard.public", "funnel.track", "health"]

    let session: URLSession
    let decoder: JSONDecoder
    let encoder: JSONEncoder

    init(session: URLSession? = nil) {
        let config = URLSessionConfiguration.default
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 30
        self.session = session ?? URLSession(configuration: config)
        self.decoder = JSONDecoder()
        self.encoder = JSONEncoder()
    }

    private struct Envelope<T: Decodable>: Decodable {
        let data: T?
        let error: ErrorBody?
    }

    struct ErrorBody: Decodable {
        let code: String?
        let message: String?
    }

    /// Call an RPC and decode `data` as `T`. Use `T = Empty` (or an optional)
    /// for handlers that return null.
    func call<T: Decodable>(_ name: String, _ args: RPCArgs = [:], as type: T.Type = T.self) async throws -> T {
        let token = tokenProvider?()
        // Guest mode: user-scoped RPCs would only 401, so they never leave the
        // phone without a session (the public handlers are the exception).
        guard token != nil || Self.publicRPCs.contains(name) else {
            #if DEBUG
            print("[rpc] \(name) skipped: signed out")
            #endif
            throw APIError(status: 401, code: "signed_out", message: "Sign in first")
        }
        let url = APIConfig.baseURL.appendingPathComponent("api/rpc").appendingPathComponent(name)
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        request.httpBody = try encoder.encode(args)

        let (data, response) = try await perform(request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let envelope: Envelope<T>
        do {
            envelope = try decoder.decode(Envelope<T>.self, from: data)
        } catch {
            if status >= 400 {
                if status == 401 { onUnauthorized?(name) }
                throw APIError(status: status, code: "http_\(status)", message: "Request failed (\(status))")
            }
            #if DEBUG
            print("[rpc] \(name) decode failed:", error, String(data: data.prefix(600), encoding: .utf8) ?? "")
            #endif
            throw APIError(status: status, code: "bad_response", message: "Unexpected response from \(name)")
        }
        if status >= 400 || envelope.error != nil {
            if status == 401 { onUnauthorized?(name) }
            throw APIError(status: status, code: envelope.error?.code ?? "http_\(status)",
                           message: envelope.error?.message ?? "Request failed (\(status))")
        }
        if let value = envelope.data { return value }
        // `data: null` decodes as nil above; let optional T through.
        if let optional = T.self as? NilRepresentable.Type, let none = optional.nilValue as? T { return none }
        if T.self == Empty.self, let empty = Empty() as? T { return empty }
        throw APIError(status: status, code: "empty", message: "\(name) returned nothing")
    }

    /// Fire an RPC whose result we don't need.
    func send(_ name: String, _ args: RPCArgs = [:]) async throws {
        let _: Empty? = try await call(name, args)
    }

    func perform(_ request: URLRequest) async throws -> (Data, URLResponse) {
        do {
            return try await session.data(for: request)
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch {
            throw APIError.network(error.localizedDescription)
        }
    }
}

/// Decodes anything (or null): for RPCs whose payload we ignore.
struct Empty: Codable, Equatable {
    init() {}
    init(from decoder: Decoder) throws {}
    func encode(to encoder: Encoder) throws {}
}

/// Lets `call` return nil for `data: null` when the caller asked for an optional.
protocol NilRepresentable { static var nilValue: Any { get } }
extension Optional: NilRepresentable { static var nilValue: Any { Optional<Wrapped>.none as Any } }
