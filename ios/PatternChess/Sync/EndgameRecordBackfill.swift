import Foundation

/// Looks at every game saved before `games.endgame` existed (new ones are
/// stamped at insert), a batch at a time, off the main actor. Stops when
/// cancelled and resumes next visit. Ports src/services/endgameRecordBackfill.ts.
enum EndgameRecordBackfill {
    struct Game: Decodable, Sendable {
        var id: String
        var pgn: String
        var userColor: String?
        enum CodingKeys: String, CodingKey {
            case id, pgn
            case userColor = "user_color"
        }
    }
    struct Stamp: Encodable, Equatable, Sendable {
        var id: String
        var endgame: String
    }

    static let batch = 100
    @MainActor private static var running = false

    /// Returns how many games were stamped. `fetch` and `save` are the RPCs
    /// (`games.withoutEndgame`, `games.setEndgames`), swapped out in tests.
    nonisolated static func run(
        pause: Duration = .milliseconds(300),
        fetch: @Sendable (Int) async throws -> [Game],
        save: @Sendable ([Stamp]) async throws -> Int
    ) async throws -> Int {
        var done = 0
        while !Task.isCancelled {
            let games = try await fetch(batch)
            var rows: [Stamp] = []
            for g in games {
                if Task.isCancelled { return done }
                rows.append(Stamp(id: g.id, endgame: EndgameOfGame.of(pgn: g.pgn, userColor: g.userColor) ?? "none"))
                await Task.yield()
            }
            guard !rows.isEmpty, try await save(rows) > 0 else { break }
            done += rows.count
            if games.count < batch { break }
            try await Task.sleep(for: pause)
        }
        return done
    }

    /// One pass against the server; true when it stamped anything.
    @MainActor
    static func start() async -> Bool {
        guard !running else { return false }
        running = true
        defer { running = false }
        do {
            return try await run(
                fetch: { try await RPCClient.shared.call("games.withoutEndgame", ["limit": .int($0)], as: [Game].self) },
                save: { try await RPCClient.shared.call("games.setEndgames", ["rows": .of($0)], as: Int.self) }
            ) > 0
        } catch {
            #if DEBUG
            print("[endgames] record backfill stopped", error)
            #endif
            return false
        }
    }
}
