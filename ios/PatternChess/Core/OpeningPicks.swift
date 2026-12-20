import Foundation

/// After an openings session: "Keep going" stays on the opening just played,
/// "Choose another opening" lists the rest. Ports src/lib/openingPicks.ts.
enum OpeningPicks {
    /// Drills one "Keep going" hands out.
    static let sessionSize = 10

    /// One opening to drill: what a session needs to say and play.
    struct Session: Hashable {
        var key: String
        var ids: [String]
        var label: String { OpeningKey.family(key) }
    }

    struct Pick: Equatable, Identifiable {
        var key: String
        var games: Int
        /// Share of them won, in percent.
        var wonPct: Int?
        var drills: Int

        var id: String { key }
        var family: String { OpeningKey.family(key) }
        var side: BoardSide { OpeningKey.side(key) }
    }

    /// `sessionOpeningKey`: the one opening a session drilled; nil when it mixed several.
    static func sessionKey(_ drills: [BlunderRow]) -> String? {
        let keys = drills.map(OpeningKey.of)
        guard let first = keys.first, let key = first, keys.allSatisfy({ $0 == key }) else { return nil }
        return key
    }

    /// Every opening with drills to play, most played first.
    static func picks(_ drills: [BlunderRow], rows: [OpeningTable.Row]) -> [Pick] {
        var counts: [String: Int] = [:]
        for d in drills { if let k = OpeningKey.of(d) { counts[k, default: 0] += 1 } }
        let byKey = Dictionary(rows.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        return counts.map { key, n in
            let row = byKey[key]
            return Pick(key: key, games: row?.games ?? 0,
                        wonPct: row.flatMap { OpeningTable.wonPct(games: $0.games, wins: $0.wins) }, drills: n)
        }
        .sorted { a, b in
            if a.games != b.games { return a.games > b.games }
            return a.drills != b.drills ? a.drills > b.drills : a.key < b.key
        }
    }

    /// `openingSession`: positions not just played first, then the soonest due.
    static func session(_ drills: [BlunderRow], key: String, justPlayed: Set<String>) -> Session? {
        let at = { (b: BlunderRow) in b.nextDrillDate ?? .distantPast }
        let ids = drills.filter { OpeningKey.of($0) == key }
            .sorted { a, b in
                let pa = justPlayed.contains(a.id), pb = justPlayed.contains(b.id)
                return pa != pb ? !pa : at(a) < at(b)
            }
            .prefix(sessionSize).map(\.id)
        return ids.isEmpty ? nil : Session(key: key, ids: Array(ids))
    }
}
