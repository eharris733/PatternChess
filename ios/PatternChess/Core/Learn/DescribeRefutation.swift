import Foundation

/// One plain sentence on why a lesson move was wrong, from the line after it:
/// "Black has mate in 2.", "Black wins the queen.", "You had mate in 1."
/// Shown under the line, labelled "Engine", so it never reads as the
/// creator's words. Pure. Ports src/learn/describeRefutation.ts.
enum DescribeRefutation {
    struct Facts {
        /// Position the learner moved from.
        var fenBefore: String
        /// The learner's wrong move, then the reply line.
        var wrong: LineMove
        var line: [LineMove]
        /// Engine score of `fenBefore` for the learner (side to move), if known.
        var evalBefore: Int? = nil
        /// Engine score after the wrong move, for the opponent (side to move), if known.
        var evalAfter: Int? = nil
    }

    /// `lineFromUci`: plays `ucis` from `fen`, stopping at the first illegal move.
    static func lineFromUci(_ fen: String, _ ucis: [String]) -> [LineMove] {
        ChessLogic.playLine(ucis, from: fen).map { LineMove(san: $0.san, uci: $0.move.uci, fen: $0.fen) }
    }

    /// `mateInPhrase` (src/chess/formatEval.ts).
    static func mateInPhrase(_ moves: Int?) -> String {
        moves.map { "mate in \($0)" } ?? "a forced mate"
    }

    private static func worth(_ c: FenMaterial.Counts) -> Int { c.p + 3 * c.n + 3 * c.b + 5 * c.r + 9 * c.q }

    /// "Black wins the queen." and the like; nil when there's nothing plain to say.
    static func describe(_ f: Facts) -> String? {
        let learner = ChessLogic.sideToMove(f.fenBefore)
        let opp = learner.opposite.label
        let mateThreshold = WinningChances.mateCpThreshold

        // The line itself ends the game.
        let last = f.line.last?.fen ?? f.wrong.fen
        if ChessLogic.status(last) == .checkmate {
            return ChessLogic.sideToMove(last) == learner ? "\(opp) mates." : nil
        }
        if ChessLogic.status(f.wrong.fen) == .stalemate { return "That's stalemate: the win is gone." }

        if let after = f.evalAfter, after >= mateThreshold {
            let n = WinningChances.mateScore - after
            return "\(opp) has \(mateInPhrase(n >= 1 ? n : nil))."
        }
        if let before = f.evalBefore, before >= mateThreshold, f.evalAfter.map({ $0 > -mateThreshold }) ?? true {
            let n = WinningChances.mateScore - before
            return "You had \(mateInPhrase(n >= 1 ? n : nil))."
        }

        // Material at the end of the line, cut so the learner's recapture is in.
        let replies = f.line.count % 2 == 0 ? f.line : Array(f.line.dropLast())
        let endFen = replies.last?.fen ?? f.wrong.fen
        let a = FenMaterial.pieceCounts(f.fenBefore)
        let b = FenMaterial.pieceCounts(endFen)
        let mine = { (x: (white: FenMaterial.Counts, black: FenMaterial.Counts)) in learner == .white ? x.white : x.black }
        let theirs = { (x: (white: FenMaterial.Counts, black: FenMaterial.Counts)) in learner == .white ? x.black : x.white }
        let net = worth(mine(a)) - worth(theirs(a)) - (worth(mine(b)) - worth(theirs(b)))
        if net >= 1 {
            if theirs(b).q > theirs(a).q && theirs(b).p < theirs(a).p { return "\(opp) gets a new queen." }
            // The biggest piece the learner lost that the opponent didn't give back.
            func lost(_ k: KeyPath<FenMaterial.Counts, Int>) -> Int {
                mine(a)[keyPath: k] - mine(b)[keyPath: k] - (theirs(a)[keyPath: k] - theirs(b)[keyPath: k])
            }
            if lost(\.q) > 0 { return "\(opp) wins the queen." }
            if lost(\.r) > 0 { return "\(opp) wins a rook." }
            if lost(\.n) + lost(\.b) > 0 { return "\(opp) wins a \(lost(\.n) > 0 ? "knight" : "bishop")." }
            if net >= 3 { return "\(opp) wins material." }
            return net >= 2 ? "\(opp) wins two pawns." : "\(opp) wins a pawn."
        }

        if let before = f.evalBefore, let after = f.evalAfter {
            let lost = WinningChances.winningChancesLost(evalBefore: Double(before), evalAfter: Double(after))
            if lost >= 5 { return "That gives away \(WinningChances.jsRound(lost))% of your winning chances." }
        }
        return nil
    }
}
