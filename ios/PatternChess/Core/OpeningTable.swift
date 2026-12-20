import Foundation

/// The player's record per opening and colour, in the time controls they
/// train. Ports src/lib/openingTable.ts.
enum OpeningTable {
    /// How many openings get a card; the rest fold under "Other openings".
    static let topOpenings = 4
    static let recentResults = 10

    struct Game {
        var family: String?
        var side: BoardSide?
        var category: TimeControlCategory?
        /// "win" | "loss" | "draw" from the player's side.
        var outcome: String?
        var playedAt: Date?
    }

    struct Row: Equatable {
        var key: String
        var games = 0
        var wins = 0
        var draws = 0
        var losses = 0
        /// Up to the last ten results ("W" / "L" / "D"), oldest first.
        var recent: [String] = []
    }

    struct Table: Equatable {
        var rows: [Row] = []
        /// The time controls covered when the player narrowed it; nil = all games.
        var timeControls: [TimeControlCategory]?

        var gamesByKey: [String: Int] { Dictionary(rows.map { ($0.key, $0.games) }, uniquingKeysWith: { a, _ in a }) }
    }

    static func make(_ games: [Game], preferred: [TimeControlCategory]) -> Table {
        let picked = Set(preferred)
        if !picked.isEmpty, picked.count < TimeControlCategory.allCases.count {
            let rows = group(games.filter { $0.category.map(picked.contains) ?? false })
            if !rows.isEmpty { return Table(rows: rows, timeControls: TimeControlCategory.allCases.filter(picked.contains)) }
        }
        return Table(rows: group(games), timeControls: nil)
    }

    private static func group(_ games: [Game]) -> [Row] {
        var rows: [String: Row] = [:]
        var dated: [String: [(Date, String)]] = [:]
        for g in games {
            guard let family = g.family?.trimmingCharacters(in: .whitespaces), !family.isEmpty,
                  let side = g.side, let outcome = g.outcome else { continue }
            let key = OpeningKey.make(family, side)
            var row = rows[key] ?? Row(key: key)
            row.games += 1
            let code: String
            switch outcome {
            case "win": row.wins += 1; code = "W"
            case "draw": row.draws += 1; code = "D"
            default: row.losses += 1; code = "L"
            }
            rows[key] = row
            dated[key, default: []].append((g.playedAt ?? .distantPast, code))
        }
        return rows.values.map { row in
            var row = row
            row.recent = (dated[row.key] ?? []).sorted { $0.0 < $1.0 }.suffix(recentResults).map(\.1)
            return row
        }
        .sorted { $0.games != $1.games ? $0.games > $1.games : $0.key < $1.key }
    }

    /// Games won, in percent (a draw is not a win); nil without games.
    static func wonPct(games: Int, wins: Int) -> Int? {
        games > 0 ? WinningChances.jsRound(100 * Double(wins) / Double(games)) : nil
    }

    /// "blitz and rapid".
    static func words(_ tcs: [TimeControlCategory]) -> String {
        ListFormatter.localizedString(byJoining: tcs.map(\.rawValue))
    }
}

extension OpeningTable.Game {
    init(_ g: GameStatRow) {
        self.init(
            family: g.openingFamily,
            side: g.userColor.flatMap(BoardSide.init(rawValue:)),
            category: TimeControlCategory.of(g.timeControl),
            outcome: GameOutcome.of(result: g.result, userColor: g.userColor),
            playedAt: g.playedAt.flatMap(ISODate.parse)
        )
    }
}
