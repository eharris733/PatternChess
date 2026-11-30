import Foundation

/// How a move's winning-chances loss classifies. Ports `MoveClassification` (src/chess/winningChances.ts).
enum MoveClassification: String, Codable, CaseIterable, Sendable {
    case good, inaccuracy, mistake, blunder

    /// `MOVE_CLASSIFICATION_LABEL` (src/chess/winningChances.ts).
    var label: String {
        switch self {
        case .good: return "Sound"
        case .inaccuracy: return "Inaccuracy"
        case .mistake: return "Mistake"
        case .blunder: return "Blunder"
        }
    }
}

/// What a move cost, for display. Ports `MoveCost` (src/chess/formatEval.ts).
enum MoveCost: Equatable, Sendable {
    /// After the move the opponent has a forced mate (`moves` nil when out of scale).
    case allowsMate(moves: Int?)
    /// The mover had a forced mate and the move gave it up.
    case missedMate(moves: Int?)
    /// Centipawns lost (positive = worse), clamped to the non-mate range.
    case cp(Int)
}

/// The Lichess winning-chances model. Ports src/chess/winningChances.ts (plus
/// the mate encoding from src/stockfish/uci.ts and src/chess/formatEval.ts).
/// Evals are raw engine output in centipawns, each from its position's side to move.
enum WinningChances {
    /// `inaccuracyThresholdPercent`.
    static let inaccuracyThresholdPercent: Double = 10
    /// `mistakeThresholdPercent`: also the trainable bar (≥15% chances lost).
    static let mistakeThresholdPercent: Double = 15
    /// `blunderThresholdPercent`.
    static let blunderThresholdPercent: Double = 25
    /// On-the-fly accept rule in the training screen: |chancesLost| ≤ 5 (`trainingStore.processMove`).
    static let acceptThresholdPercent: Double = 5

    /// `MATE_CP_THRESHOLD` (formatEval.ts): any |score| at or beyond it is a mate score.
    static let mateCpThreshold = 9000
    /// Mate-in-N is encoded as ±(10000 − N) (`parseEvalCp` in src/stockfish/uci.ts).
    static let mateScore = 10000

    /// `winPercent(cp)`: Lichess formula, CP → win % (0..100).
    static func winPercent(_ centipawns: Double) -> Double {
        50 + 50 * (2 / (1 + exp(-0.00368208 * centipawns)) - 1)
    }

    /// `winningChancesLost(evalBefore, evalAfter)`: from the mover's side; `evalAfter` is negated.
    static func winningChancesLost(evalBefore: Double, evalAfter: Double) -> Double {
        winPercent(evalBefore) - winPercent(-evalAfter)
    }

    /// `classify(chancesLost)`.
    static func classify(_ chancesLost: Double) -> MoveClassification {
        if chancesLost >= blunderThresholdPercent { return .blunder }
        if chancesLost >= mistakeThresholdPercent { return .mistake }
        if chancesLost >= inaccuracyThresholdPercent { return .inaccuracy }
        return .good
    }

    /// `roundedChancesLost`: the stored `eval_swing` value (JS `Math.round`, halves toward +∞).
    static func roundedChancesLost(evalBefore: Double, evalAfter: Double) -> Int {
        jsRound(winningChancesLost(evalBefore: evalBefore, evalAfter: evalAfter))
    }

    /// `classifySwing`: the raw loss and its label.
    static func classifySwing(evalBefore: Double, evalAfter: Double) -> (chancesLost: Double, classification: MoveClassification) {
        let lost = winningChancesLost(evalBefore: evalBefore, evalAfter: evalAfter)
        return (lost, classify(lost))
    }

    /// `isTrainable`: mistake or blunder (≥15% chances lost).
    static func isTrainable(_ chancesLost: Double) -> Bool {
        chancesLost >= mistakeThresholdPercent
    }

    /// The training screen's accept rule: a non-stored move within 5% of the best is correct.
    static func isAcceptable(_ chancesLost: Double) -> Bool {
        abs(chancesLost) <= acceptThresholdPercent
    }

    /// `cpLoss`: raw centipawns lost by the move, mover's perspective (positive = worse).
    static func cpLoss(evalBefore: Double, evalAfter: Double) -> Double {
        evalBefore + evalAfter
    }

    /// Side of the board for `cpForColor`.
    enum Side: String, Codable, Sendable { case white, black }

    /// `cpForColor`: a side-to-move score seen from a fixed colour.
    static func cpForColor(_ cpSideToMove: Double, sideToMove: Side, color: Side) -> Double {
        sideToMove == color ? cpSideToMove : -cpSideToMove
    }

    // MARK: - Mate scores

    /// UCI `score mate N` → the encoded centipawn score (`parseEvalCp`).
    static func cpFromMate(_ mateIn: Int) -> Int {
        mateIn > 0 ? mateScore - mateIn : -mateScore + abs(mateIn)
    }

    /// Whether an encoded score is a mate score.
    static func isMateScore(_ cp: Int) -> Bool {
        abs(cp) >= mateCpThreshold
    }

    /// Moves to mate in an encoded score, or nil when it isn't a valid count (`mateMoves`).
    static func mateMoves(_ cp: Int) -> Int? {
        let n = mateScore - abs(cp)
        return n >= 1 ? n : nil
    }

    /// `moveCost(evalBefore, evalAfter)` (src/chess/formatEval.ts).
    static func moveCost(evalBefore: Int, evalAfter: Int) -> MoveCost {
        let beforeMating = evalBefore >= mateCpThreshold
        let beforeMated = evalBefore <= -mateCpThreshold
        let afterOpponentMates = evalAfter >= mateCpThreshold
        let afterStillMating = evalAfter <= -mateCpThreshold
        if afterOpponentMates && !beforeMated { return .allowsMate(moves: mateMoves(evalAfter)) }
        if beforeMating && !afterStillMating { return .missedMate(moves: mateMoves(evalBefore)) }
        let cp = evalBefore + evalAfter
        return .cp(max(-mateCpThreshold, min(mateCpThreshold, cp)))
    }

    /// JS `Math.round`: nearest integer, halves rounded toward +∞.
    static func jsRound(_ x: Double) -> Int {
        Int((x + 0.5).rounded(.down))
    }
}
