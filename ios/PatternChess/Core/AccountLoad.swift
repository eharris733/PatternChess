import Foundation

/// Loading the account again when it fails (src/auth/accountLoad.ts): one
/// failed read never leaves a signed-in player on an empty screen.
enum AccountLoad {
    /// ok: loading for the first time, or loaded.
    enum State: Equatable { case ok, retrying, failed }

    struct Timeout: Error, Equatable {}

    /// Waits before each automatic retry. After the last one fails, the player gets a button.
    static let retryDelays: [Duration] = [.milliseconds(1200), .seconds(3)]
    /// A read that hasn't answered by now counts as failed.
    static let timeout: Duration = .seconds(8)

    /// Runs `read` until it answers: at once, then after each delay. `onRetry`
    /// fires before every wait; `giveUp` stops early for an error no retry can fix.
    @MainActor
    static func readWithRetries<T: Sendable>(
        delays: [Duration] = retryDelays,
        timeout: Duration = timeout,
        onRetry: () -> Void = {},
        giveUp: (Error) -> Bool = { _ in false },
        cancelled: () -> Bool = { Task.isCancelled },
        _ read: @escaping @Sendable () async throws -> T
    ) async throws -> T {
        var attempt = 0
        while true {
            do {
                return try await withTimeout(timeout, read)
            } catch {
                if attempt >= delays.count || giveUp(error) || cancelled() { throw error }
                onRetry()
                try? await Task.sleep(for: delays[attempt])
                if cancelled() { throw error }
                attempt += 1
            }
        }
    }

    static func withTimeout<T: Sendable>(_ limit: Duration, _ work: @escaping @Sendable () async throws -> T) async throws -> T {
        try await withThrowingTaskGroup(of: T.self) { group in
            group.addTask { try await work() }
            group.addTask {
                try await Task.sleep(for: limit)
                throw Timeout()
            }
            defer { group.cancelAll() }
            guard let first = try await group.next() else { throw Timeout() }
            return first
        }
    }

    /// The session outlived its account: no retry brings it back.
    static func isOrphan(_ error: Error) -> Bool { (error as? APIError)?.code == "no_user" }
}

/// Has a real account (never a guest) signed in on this phone?
/// (src/lib/returningPlayer.ts) The welcome screen then offers Sign in first.
/// Kept after sign-out, dropped when the account is deleted.
enum ReturningPlayer {
    static let key = "pc:returning"
    static func known(_ defaults: UserDefaults = .standard) -> Bool { defaults.bool(forKey: key) }
    static func mark(_ defaults: UserDefaults = .standard) { defaults.set(true, forKey: key) }
    static func forget(_ defaults: UserDefaults = .standard) { defaults.removeObject(forKey: key) }
}

/// A real account's first-run questions (src/lib/accountOnboarding.ts): done
/// once an answer is on the profile, or the plan was reached on this phone
/// (every question can be skipped, which saves nothing).
enum AccountQuestions {
    static func key(_ userId: String) -> String { "pc:onboarded:\(userId)" }
    static func markDone(_ userId: String, _ defaults: UserDefaults = .standard) { defaults.set(true, forKey: key(userId)) }
    static func done(_ userId: String, hasAnswers: Bool, _ defaults: UserDefaults = .standard) -> Bool {
        hasAnswers || defaults.bool(forKey: key(userId))
    }
}

/// One answer per looked-up name (src/services/playerLookup.ts), so typing a
/// name, going back and submitting is one request. A failure that a retry
/// could fix is forgotten.
@MainActor
final class LookupCache<Value: Sendable> {
    private var tasks: [String: Task<Value, Never>] = [:]
    private let keeps: (Value) -> Bool

    init(keeps: @escaping (Value) -> Bool) { self.keeps = keeps }

    static func key(_ platform: String, _ username: String) -> String {
        "\(platform):\(username.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())"
    }

    func value(_ key: String, _ load: @escaping @Sendable () async -> Value) async -> Value {
        if let known = tasks[key] { return await known.value }
        let task = Task { await load() }
        tasks[key] = task
        let v = await task.value
        if !keeps(v) { tasks[key] = nil }
        return v
    }
}
