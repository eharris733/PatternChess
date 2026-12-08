import Foundation

/// Port of src/lib/showcase.ts. A new player's first positions lead with the
/// biggest, most satisfying swings from their own games, so day one feels
/// winnable. Only the first `positions` first-attempt positions use it; after
/// that the server's due order applies unchanged. Change both sides together.
enum Showcase {
    /// SHOWCASE_POSITIONS
    static let positions = 30

    /// Winning shots the player missed: the satisfying kind to solve.
    static let attackingMotifs: Set<String> = [
        "missedMate", "hangingPiece", "missedFork", "missedSkewer", "missedPin", "missedDiscoveredAttack",
    ]
    /// The easiest of those to see.
    static let obviousMotifs: Set<String> = ["missedMate", "hangingPiece"]
    /// parseEvalCp maps "mate in N" to ±(10000 − N).
    static let mateEvalAbs = 9000
    /// Mate in 1 or 2: `evalBefore` at or above this.
    static let shortMateEval = 10000 - 2
    /// EASY_FIND_BONUS
    static let easyFindBonus = 15

    /// `isEasyFind` (2026-12-03, guest onboarding): one move to play, and that
    /// move is a capture, a check, or mate in 1–2, so a newcomer's first
    /// positions land as wins. Derived from stored fields only.
    static func isEasyFind(_ b: BlunderRow, userMoveCount: Int? = nil) -> Bool {
        let evalBefore = b.evalBefore ?? 0
        let moves = userMoveCount ?? DrillLine.compute(fen: b.fen, pv: b.solutionLine?.pv, evalBefore: evalBefore).userMoveCount
        if moves > 1 { return false }
        if evalBefore >= shortMateEval { return true }
        guard let uci = b.solutionLine?.pv.first ?? b.correctMoves?.first?.move, uci.count >= 4,
              let move = UCIMove(uci), let applied = ChessLogic.apply(move, to: b.fen) else { return false }
        return applied.san.contains("x") || applied.san.contains("+") || applied.san.contains("#")
    }

    /// `isAttackingMiss`: the row asks the player to find a winning shot they missed.
    static func isAttackingMiss(_ b: BlunderRow) -> Bool {
        (b.evalBefore ?? 0) >= mateEvalAbs || (b.motifs ?? []).contains { attackingMotifs.contains($0) }
    }

    /// `showcaseScore`: the swing, + 25 for a missed attacking shot, + 10 more
    /// for mates and free pieces, − 20 for a quiet defensive move, − 10 for a
    /// multi-move line, + 15 for an easy find.
    static func score(_ b: BlunderRow) -> Int {
        let motifs = b.motifs ?? []
        let evalBefore = b.evalBefore ?? 0
        var s = b.evalSwing ?? 0
        if isAttackingMiss(b) { s += 25 }
        if evalBefore >= mateEvalAbs || motifs.contains(where: { obviousMotifs.contains($0) }) { s += 10 }
        if motifs.contains("defensiveMistake") { s -= 20 }
        let userMoveCount = DrillLine.compute(fen: b.fen, pv: b.solutionLine?.pv, evalBefore: evalBefore).userMoveCount
        if userMoveCount > 1 { s -= 10 }
        if isEasyFind(b, userMoveCount: userMoveCount) { s += easyFindBonus }
        return s
    }

    /// A new (never attempted) tactic: the only rows the showcase reorders.
    static func isCandidate(_ b: BlunderRow) -> Bool {
        b.drillKind == .tactic && b.attemptCount == 0
    }

    /// `rankShowcase`: best first, never two from the same game in a row when
    /// another game is available. Ties keep the input order.
    static func rank(_ rows: [BlunderRow]) -> [BlunderRow] {
        var scored = rows.enumerated()
            .map { (row: $0.element, index: $0.offset, score: score($0.element)) }
            .sorted { $0.score != $1.score ? $0.score > $1.score : $0.index < $1.index }
        var out: [BlunderRow] = []
        var lastGame: String?
        var hasLast = false
        while !scored.isEmpty {
            let pick = scored.firstIndex { !hasLast || $0.row.gameId == nil || $0.row.gameId != lastGame } ?? 0
            let next = scored.remove(at: pick)
            out.append(next.row)
            lastGame = next.row.gameId
            hasLast = true
        }
        return out
    }

    /// `showcaseOrder`: new tactics ranked first, everything else after in its existing order.
    static func order(_ queue: [BlunderRow]) -> [BlunderRow] {
        rank(queue.filter(isCandidate)) + queue.filter { !isCandidate($0) }
    }

    /// `leadWith`: move these ids to the front, in the given order; the rest keep theirs.
    static func leadWith(_ queue: [BlunderRow], ids: [String]) -> [BlunderRow] {
        guard !ids.isEmpty else { return queue }
        let byId = Dictionary(queue.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let lead = ids.compactMap { byId[$0] }
        let leadIds = Set(lead.map(\.id))
        return lead + queue.filter { !leadIds.contains($0.id) }
    }

    /// `inShowcase`: fewer than `positions` first-attempt positions trained.
    /// Unknown totals (not loaded, failed) keep the canonical order.
    static func inShowcase(positionsTrained: Int?) -> Bool {
        guard let positionsTrained else { return false }
        return positionsTrained < positions
    }
}
