import Foundation

/// The openings screen's data: theory exits grouped per opening and colour
/// (`summarizeDeviations` in src/chess/openingDeviation.ts) joined with the
/// player's record and drills (OpeningsRoute.tsx `entries`).
enum OpeningReport {
    /// The same move from the same position, across games (`DeviationLeak`).
    struct Leak: Identifiable, Equatable {
        /// `<epd>|<uci>`.
        var id: String
        var fenBefore: String
        var moveNumber: Int
        var playedSan: String
        var playedUci: String
        var reason: DeviationReason
        var count: Int
        /// Nil while the engine hasn't scored it.
        var avgChancesLost: Double?
        var worst: MoveClassification?
        var theoryMoves: [TheoryMove]
        var blunderId: String?
        var score: Double

        /// `trainableLeaks`: a costly exit, or one still to be scored.
        var trainable: Bool { avgChancesLost == nil || (worst.map { $0 != .good } ?? false) }

        /// "4...h6" / "12.Nf3".
        var moveLabel: String {
            ChessLogic.sideToMove(fenBefore) == .black ? "\(moveNumber)...\(playedSan)" : "\(moveNumber).\(playedSan)"
        }
    }

    struct Summary: Equatable {
        var key: String
        var games: Int
        var pendingEvals: Int
        var leaks: [Leak]
    }

    /// One opening on the screen (`OpeningEntry`).
    struct Entry: Identifiable, Equatable {
        var key: String
        var games: Int
        var wonPct: Int?
        var leaks: [Leak]
        var drills: [BlunderRow]
        var checking: Bool

        var id: String { key }
        var family: String { OpeningKey.family(key) }
        var side: BoardSide { OpeningKey.side(key) }

        /// Drills still on the way to mastered: "4 to fix".
        var toFix: [BlunderRow] { drills.filter { $0.srBucket != .mastered } }
        /// What "Drill N" plays.
        var toDrill: [BlunderRow] { toFix.isEmpty ? drills : toFix }

        /// "3 to fix" / "2/2 mastered" / "still checking" / "nothing to fix".
        var state: String {
            if !toFix.isEmpty { return "\(toFix.count) to fix" }
            if !drills.isEmpty { return "\(drills.count)/\(drills.count) mastered" }
            return checking ? "still checking" : "nothing to fix"
        }

        /// "You played it in 22 games. You won 45% of them. 3 moves to fix."
        var summary: String {
            var parts = ["You played it in \(games == 1 ? "1 game" : "\(games) games")."]
            if let wonPct { parts.append("You won \(wonPct)% of them.") }
            if !toFix.isEmpty {
                parts.append(toFix.count == 1 ? "1 move to fix." : "\(toFix.count) moves to fix.")
            } else if drills.isEmpty && checking {
                parts.append("Still checking your exits from this opening with the engine.")
            } else {
                parts.append("Nothing to fix.")
            }
            return parts.joined(separator: " ")
        }
    }

    private static let unclassified = "Unclassified"

    private static func severity(_ c: MoveClassification) -> Int {
        switch c {
        case .good: 0
        case .inaccuracy: 1
        case .mistake: 2
        case .blunder: 3
        }
    }

    static func summarize(_ rows: [OpeningDeviationRow]) -> [Summary] {
        var groups: [String: [OpeningDeviationRow]] = [:]
        for r in rows where r.status != "skipped" {
            guard let side = r.userColor.flatMap(BoardSide.init(rawValue:)) else { continue }
            groups[OpeningKey.make(r.openingFamily ?? unclassified, side), default: []].append(r)
        }
        return groups.map { key, g in
            var byMove: [String: [OpeningDeviationRow]] = [:]
            for r in g where r.status == "user_left" {
                guard let epd = r.epdBefore, let uci = r.playedUci, r.fenBefore != nil else { continue }
                byMove["\(epd)|\(uci)", default: []].append(r)
            }
            let leaks = byMove.map { id, occ in leak(id, occ) }
                .sorted { a, b in
                    if a.score != b.score { return a.score > b.score }
                    return a.count != b.count ? a.count > b.count : a.id < b.id
                }
            return Summary(key: key, games: g.count,
                           pendingEvals: g.filter { $0.status == "user_left" && $0.evaluatedAt == nil }.count, leaks: leaks)
        }
        .sorted { $0.games != $1.games ? $0.games > $1.games : $0.key < $1.key }
    }

    private static func leak(_ id: String, _ occ: [OpeningDeviationRow]) -> Leak {
        let lost = occ.compactMap(\.chancesLost)
        let avg = lost.isEmpty ? nil : lost.reduce(0, +) / Double(lost.count)
        let worst = occ.filter { $0.chancesLost != nil }
            .compactMap { $0.classification.flatMap(MoveClassification.init(rawValue:)) }
            .max { severity($0) < severity($1) }
        // The newest occurrence has the freshest book moves.
        let latest = occ.max { ($0.createdDate ?? .distantPast) < ($1.createdDate ?? .distantPast) } ?? occ[0]
        return Leak(
            id: id,
            fenBefore: latest.fenBefore ?? "",
            moveNumber: latest.moveNumber ?? 0,
            playedSan: latest.playedSan ?? latest.playedUci ?? "",
            playedUci: latest.playedUci ?? "",
            reason: latest.reason.flatMap(DeviationReason.init(rawValue:)) ?? .notInBook,
            count: occ.count,
            avgChancesLost: avg,
            worst: worst,
            theoryMoves: latest.theoryMoves ?? [],
            blunderId: occ.compactMap(\.blunderId).first,
            score: Double(occ.count) * max(avg ?? 0, 0)
        )
    }

    /// Every opening, most played first; ones with no finished game in the
    /// picked time controls come after those that have them.
    static func entries(deviations: [OpeningDeviationRow], drills: [BlunderRow], table: OpeningTable.Table) -> [Entry] {
        let summaries = summarize(deviations)
        let byKey = Dictionary(summaries.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        let byId = Dictionary(drills.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        func entry(_ key: String, games: Int, wonPct: Int?) -> Entry {
            let leaks = (byKey[key]?.leaks ?? []).filter(\.trainable)
            var seen = Set<String>()
            let rows = leaks.compactMap { l in l.blunderId.flatMap { byId[$0] } }.filter { seen.insert($0.id).inserted }
            return Entry(key: key, games: games, wonPct: wonPct, leaks: leaks, drills: rows,
                         checking: (byKey[key]?.pendingEvals ?? 0) > 0)
        }
        let played = table.rows.map { entry($0.key, games: $0.games, wonPct: OpeningTable.wonPct(games: $0.games, wins: $0.wins)) }
        let keys = Set(played.map(\.key))
        return played + summaries.filter { !keys.contains($0.key) }.map { entry($0.key, games: $0.games, wonPct: nil) }
    }

    /// The first four, and the others worth opening.
    static func split(_ entries: [Entry]) -> (top: [Entry], others: [Entry]) {
        (Array(entries.prefix(OpeningTable.topOpenings)),
         entries.dropFirst(OpeningTable.topOpenings).filter { !$0.leaks.isEmpty || $0.checking })
    }

    /// Family → board placement (src/generated/openingBoards.json, shared with the web).
    static let boards: [String: String] = {
        guard let url = Bundle.main.url(forResource: "openingBoards", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return [:] }
        return (try? JSONDecoder().decode([String: String].self, from: data)) ?? [:]
    }()

    static func boardFen(_ family: String) -> String {
        (boards[family] ?? "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR") + " w - - 0 1"
    }
}

extension BlunderRow {
    var srBucket: SrBucket {
        SpacedRepetition.srBucket(timesAttempted: attemptCount, lastDrillFailed: failedLast, cycleNumber: cycle)
    }
}
