import Foundation

/// The question-led game review. Ports src/review/reviewLogic.ts (classify
/// with Brilliant/Great, the exchange evaluation, pickKeyMoves, the
/// "what would you play instead?" rule and judgement, the training row,
/// scoreAnswer, accuracy, eval series) — change both sides together;
/// ReviewLogicTests copies the TS cases.
enum ReviewClass: String, CaseIterable, Codable {
    case brilliant, great, good, inaccuracy, mistake, blunder

    var label: String {
        switch self {
        case .brilliant: "Brilliant"
        case .great: "Great"
        case .good: "Good"
        case .inaccuracy: "Inaccuracy"
        case .mistake: "Mistake"
        case .blunder: "Blunder"
        }
    }

    /// Answers that mean "I'd play something else" (`BAD_CLASSES`).
    var isBad: Bool { self == .inaccuracy || self == .mistake || self == .blunder }
}

struct ReviewPly: Equatable {
    var index: Int
    var fenBefore: String
    var fenAfter: String
    var san: String
    var uci: String
    var mover: BoardSide
    /// Engine eval of fenBefore (side to move = mover).
    var evalBefore: Int
    /// Engine eval of fenAfter (side to move = opponent).
    var evalAfter: Int
    var bestMove: String?
    var book = false
    /// Eval of fenBefore with the best move excluded (mover's view), when searched.
    var secondBestEval: Int? = nil
    /// Takes back on the square the opponent just captured on (never Great).
    var recapture = false
    /// The engine's line from fenBefore (saved to training).
    var pv: [String] = []
    /// The engine's line from fenAfter: the reply to the played move.
    var replyPv: [String] = []
}

enum ReviewLogic {
    static let brilliantMaxLoss = 3.0
    static let brilliantMaxWinBefore = 80.0
    static let brilliantMinWinAfter = 40.0
    static let brilliantMinSacrifice = 2
    static let greatMinGap = 10.0
    static let greatMinWinBefore = 25.0
    static let secondBestMaxCp = 2000
    static let decidedCp = 600
    static let keyMoves = 5
    static let skipOpeningPlies = 4
    static let alternativeOkLoss = 5.0

    enum KeyMoveKind: String { case yourMistake, yourBest, theirMiss, critical }

    struct KeyMove: Equatable {
        let ply: ReviewPly
        let kind: KeyMoveKind
        let verdict: ReviewClass
        /// The player's own move.
        let mine: Bool
    }

    private static let value: [Character: Int] = ["p": 1, "n": 3, "b": 3, "r": 5, "q": 9, "k": 0]
    private static let attackerOrder: [Character: Int] = ["p": 1, "n": 3, "b": 3, "r": 5, "q": 9, "k": 100]

    /// Board squares from a FEN: square → piece letter.
    static func pieces(_ fen: String) -> [String: Character] {
        var out: [String: Character] = [:]
        let rows = (fen.split(separator: " ").first ?? "").split(separator: "/")
        guard rows.count == 8 else { return out }
        for (r, row) in rows.enumerated() {
            var file = 0
            for ch in row {
                if let n = ch.wholeNumberValue { file += n; continue }
                out["\(Array("abcdefgh")[file])\(8 - r)"] = ch
                file += 1
            }
        }
        return out
    }

    private static func kind(_ ch: Character) -> Character { Character(ch.lowercased()) }

    /// `seeGain`: what the side to move wins capturing on `square` with its least valuable piece each time.
    static func seeGain(fen: String, square: String) -> Int {
        let board = pieces(fen)
        guard let target = board[square] else { return 0 }
        let white = ChessLogic.sideToMove(fen) == .white
        var best: (from: String, order: Int, fen: String)?
        for (sq, ch) in board where ch.isUppercase == white {
            let order = attackerOrder[kind(ch)] ?? 0
            if let b = best, b.order < order || (b.order == order && b.from < sq) { continue }
            guard let applied = ChessLogic.apply(UCIMove(from: sq, to: square), to: fen), applied.isCapture else { continue }
            best = (sq, order, applied.fen)
        }
        guard let best else { return 0 }
        return max(0, (value[kind(target)] ?? 0) - seeGain(fen: best.fen, square: square))
    }

    /// `materialSacrificed`: what the opponent wins on the move's square, less what the move captured or promoted to.
    static func materialSacrificed(fenBefore: String, uci: String) -> Int {
        guard let move = UCIMove(uci), let applied = ChessLogic.apply(move, to: fenBefore) else { return 0 }
        let before = pieces(fenBefore)
        var gained = before[move.to].map { value[kind($0)] ?? 0 } ?? 0
        // En passant: a pawn moving diagonally onto an empty square took a pawn.
        if gained == 0, let moved = before[move.from], kind(moved) == "p", move.from.first != move.to.first { gained = 1 }
        if let promo = move.promotion { gained += (value[promo] ?? 1) - 1 }
        return seeGain(fen: applied.fen, square: move.to) - gained
    }

    static func isSacrifice(fenBefore: String, uci: String) -> Bool {
        materialSacrificed(fenBefore: fenBefore, uci: uci) >= brilliantMinSacrifice
    }

    /// `isRecapture`: both moves capture, on the same square.
    static func isRecapture(prev: (fenBefore: String, uci: String)?, _ p: (fenBefore: String, uci: String)) -> Bool {
        guard let prev else { return false }
        let square = String(p.uci.dropFirst(2).prefix(2))
        return String(prev.uci.dropFirst(2).prefix(2)) == square
            && pieces(prev.fenBefore)[square] != nil && pieces(p.fenBefore)[square] != nil
    }

    private static func playedBest(_ p: ReviewPly) -> Bool {
        p.bestMove.map { $0.lowercased() == p.uci.lowercased() } ?? false
    }

    /// `needsSecondBest`.
    static func needsSecondBest(_ p: ReviewPly) -> Bool {
        if p.book || p.index < skipOpeningPlies || !playedBest(p) || p.recapture { return false }
        if abs(p.evalBefore) >= secondBestMaxCp { return false }
        return ChessLogic.legalMoves(p.fenBefore).count >= 2
    }

    static func loss(_ p: ReviewPly) -> Double {
        WinningChances.winningChancesLost(evalBefore: Double(p.evalBefore), evalAfter: Double(p.evalAfter))
    }

    /// `isBrilliant`.
    static func isBrilliant(_ p: ReviewPly) -> Bool {
        if !playedBest(p), loss(p) > brilliantMaxLoss { return false }
        if WinningChances.winPercent(Double(p.evalBefore)) >= brilliantMaxWinBefore { return false }
        if WinningChances.winPercent(Double(-p.evalAfter)) < brilliantMinWinAfter { return false }
        return isSacrifice(fenBefore: p.fenBefore, uci: p.uci)
    }

    /// `isGreat`.
    static func isGreat(_ p: ReviewPly) -> Bool {
        guard playedBest(p), !p.recapture, let second = p.secondBestEval else { return false }
        let before = WinningChances.winPercent(Double(p.evalBefore))
        return before >= greatMinWinBefore && before - WinningChances.winPercent(Double(second)) >= greatMinGap
    }

    static func classify(_ p: ReviewPly) -> ReviewClass {
        let lost = loss(p)
        if lost >= 25 { return .blunder }
        if lost >= 15 { return .mistake }
        if lost >= 10 { return .inaccuracy }
        if isBrilliant(p) { return .brilliant }
        if isGreat(p) { return .great }
        return .good
    }

    /// `pickKeyMoves` (with `onlyMine` for bot games).
    static func pickKeyMoves(_ plies: [ReviewPly], userColor: BoardSide, onlyMine: Bool = false) -> [KeyMove] {
        let usable = plies.filter { !$0.book && $0.index >= skipOpeningPlies && abs($0.evalBefore) < decidedCp }
        let mine = usable.filter { $0.mover == userColor }
        let theirs = onlyMine ? [] : usable.filter { $0.mover != userColor }
        let byIndex = Dictionary(plies.map { ($0.index, $0) }, uniquingKeysWith: { a, _ in a })
        var chosen: [Int: KeyMove] = [:]
        func add(_ p: ReviewPly, _ kind: KeyMoveKind) {
            guard chosen.count < keyMoves, chosen[p.index] == nil else { return }
            chosen[p.index] = KeyMove(ply: p, kind: kind, verdict: classify(p), mine: p.mover == userColor)
        }
        let byLoss: (ReviewPly, ReviewPly) -> Bool = { loss($0) > loss($1) }
        for p in mine.filter({ loss($0) >= 10 }).sorted(by: byLoss).prefix(onlyMine ? 3 : 2) { add(p, .yourMistake) }

        let brilliant = mine.filter { classify($0) == .brilliant }
        let great = mine.filter { classify($0) == .great }
        let punished = mine.filter { p in
            guard let prev = byIndex[p.index - 1] else { return false }
            return prev.mover != userColor && loss(prev) >= 10 && loss(p) < 3
        }
        var best = 0
        for p in brilliant + great + punished where best < 2 && chosen[p.index] == nil {
            add(p, .yourBest)
            best += 1
        }

        let missed = theirs
            .filter { loss($0) >= 15 }
            .filter { p in byIndex[p.index + 1].map { loss($0) >= 8 } ?? false }
            .sorted(by: byLoss)
            .first
        if let missed { add(missed, .theirMiss) }

        for p in mine.sorted(by: { abs(loss($0)) > abs(loss($1)) }) { add(p, .critical) }
        for p in theirs.sorted(by: byLoss) { add(p, .critical) }
        return chosen.keys.sorted().compactMap { chosen[$0] }
    }

    /// `asksForAlternative`: your own move, and you called it bad.
    static func asksForAlternative(_ key: KeyMove, answer: ReviewClass) -> Bool {
        key.mine && answer.isBad
    }

    static func scoreAnswer(_ answer: ReviewClass, verdict: ReviewClass) -> Int {
        let all = ReviewClass.allCases
        let d = abs(all.firstIndex(of: answer)! - all.firstIndex(of: verdict)!)
        return d == 0 ? 2 : d == 1 ? 1 : 0
    }

    enum BetterOutcome: String { case same, best, holds, better, worse }

    struct BetterJudgement: Equatable {
        var outcome: BetterOutcome
        var ok: Bool
        var originalFine: Bool
        var playedLoss: Double
        var altLoss: Double
    }

    /// `judgeBetter`.
    static func judgeBetter(playedUci: String, bestUci: String?, altUci: String, playedLoss: Double, altLoss: Double) -> BetterJudgement {
        let fine = playedLoss < WinningChances.inaccuracyThresholdPercent
        if altUci == playedUci { return BetterJudgement(outcome: .same, ok: fine, originalFine: fine, playedLoss: playedLoss, altLoss: playedLoss) }
        if let bestUci, altUci == bestUci { return BetterJudgement(outcome: .best, ok: true, originalFine: fine, playedLoss: playedLoss, altLoss: 0) }
        let alt = max(0, altLoss)
        if alt <= alternativeOkLoss { return BetterJudgement(outcome: .holds, ok: true, originalFine: fine, playedLoss: playedLoss, altLoss: alt) }
        if alt < playedLoss - 3 { return BetterJudgement(outcome: .better, ok: false, originalFine: fine, playedLoss: playedLoss, altLoss: alt) }
        return BetterJudgement(outcome: .worse, ok: false, originalFine: fine, playedLoss: playedLoss, altLoss: alt)
    }

    /// `betterMessage`.
    static func betterMessage(_ j: BetterJudgement, altSan: String, playedSan: String) -> String {
        func pct(_ n: Double) -> String { "\(Int(n.rounded()))%" }
        if j.outcome == .same {
            return j.originalFine
                ? "\(altSan) is the move you played, and it was fine."
                : "\(altSan) is the move you played. It gives up \(pct(j.playedLoss))."
        }
        let lead = j.originalFine ? "\(playedSan) was fine: it kept the position. " : ""
        switch j.outcome {
        case .best: return "\(lead)\(altSan) is the engine's move."
        case .holds: return "\(lead)\(altSan) holds\(j.originalFine ? " too" : ""): within 5% of the best."
        case .better: return "\(lead)\(altSan) is better than \(playedSan), but still gives up \(pct(j.altLoss))."
        default:
            return j.originalFine
                ? "\(lead)\(altSan) would give up \(pct(j.altLoss))."
                : "\(altSan) doesn't hold it either: it gives up \(pct(j.altLoss))."
        }
    }

    /// `revealLine`.
    static func revealLine(_ p: ReviewPly, verdict: ReviewClass, bestSan: String?) -> String {
        let lost = loss(p)
        var s: String
        if lost >= 10 { s = "It gave up \(Int(lost.rounded()))% winning chances." }
        else if verdict == .brilliant { s = "A real sacrifice, and the engine agrees." }
        else if verdict == .great { s = "The only move that keeps it: everything else gives up at least 10%." }
        else { s = "It kept the position." }
        if let bestSan, let best = p.bestMove, best != p.uci, lost >= 5 { s += " The engine's move: \(bestSan)." }
        return s
    }

    /// `canSaveToTraining`: your move, and the engine preferred another.
    static func canSaveToTraining(_ p: ReviewPly, userColor: BoardSide) -> Bool {
        p.mover == userColor && p.bestMove != nil && p.bestMove != p.uci
    }

    /// `trainingRowForPly`: the `blunders.insert` row for the position before `p`
    /// (motifs aren't ported yet; the web's deepening fills them).
    static func trainingRow(_ p: ReviewPly, gameId: String, depth: Int, now: String) -> BlunderInsert {
        let moveNumber = ChessLogic.moveNumber(p.fenBefore)
        let lost = loss(p)
        let best = p.bestMove ?? p.uci
        return BlunderInsert(
            gameId: gameId,
            fen: p.fenBefore,
            moveNumber: moveNumber,
            playedMove: p.uci,
            correctMoves: [CorrectMove(move: best, eval: Double(p.evalBefore))],
            evalBefore: p.evalBefore,
            evalAfter: p.evalAfter,
            evalSwing: max(0, Int(lost.rounded())),
            sideToMove: p.mover.rawValue,
            phase: GameAnalyzer.phase(moveNumber: moveNumber, fen: p.fenBefore),
            kind: "tactic",
            solutionLine: SolutionLine(pv: Array((p.pv.isEmpty ? [best] : p.pv).prefix(10)), playedPv: Array(p.replyPv.prefix(10)), v: 1),
            motifs: [],
            analysisDepth: depth,
            deepenedAt: lost < WinningChances.inaccuracyThresholdPercent ? now : nil
        )
    }

    static func moveAccuracy(winBefore: Double, winAfter: Double) -> Double {
        let drop = max(0, winBefore - winAfter)
        return max(0, min(100, 103.1668 * exp(-0.04354 * drop) - 3.1669))
    }

    static func gameAccuracy(_ plies: [ReviewPly], side: BoardSide) -> Double? {
        let own = plies.filter { $0.mover == side }
        guard !own.isEmpty else { return nil }
        let accs = own.map {
            moveAccuracy(winBefore: WinningChances.winPercent(Double($0.evalBefore)),
                         winAfter: WinningChances.winPercent(Double(-$0.evalAfter)))
        }
        let wins = plies.map { p -> Double in
            let w = WinningChances.winPercent(Double(p.evalBefore))
            return p.mover == .white ? w : 100 - w
        }
        let window = max(2, min(8, plies.count / 10))
        let weights = own.map { p -> Double in
            let slice = Array(wins[max(0, p.index - window)...min(p.index, wins.count - 1)])
            let mean = slice.reduce(0, +) / Double(slice.count)
            let sd = sqrt(slice.reduce(0) { $0 + ($1 - mean) * ($1 - mean) } / Double(slice.count))
            return max(0.5, min(12, sd))
        }
        let wsum = weights.reduce(0, +)
        let weighted = zip(accs, weights).reduce(0) { $0 + $1.0 * $1.1 } / wsum
        let harmonic = Double(accs.count) / accs.reduce(0) { $0 + 1 / max($1, 1) }
        return (weighted + harmonic) / 2
    }

    /// White's win% after each ply (the eval graph).
    static func evalSeries(_ plies: [ReviewPly]) -> [Double] {
        plies.map { p in
            let afterForMover = 100 - WinningChances.winPercent(Double(p.evalAfter))
            return p.mover == .white ? afterForMover : 100 - afterForMover
        }
    }

    /// `formatEval`: an engine score (side to move) as White-relative text.
    static func formatEval(_ scoreCp: Int, sideToMove: BoardSide) -> String {
        let white = sideToMove == .white ? scoreCp : -scoreCp
        if abs(white) >= WinningChances.mateCpThreshold {
            let mateIn = WinningChances.mateScore - abs(white)
            return white > 0 ? "#\(mateIn)" : "#-\(mateIn)"
        }
        let pawns = Double(white) / 100
        return (pawns > 0 ? "+" : "") + String(format: "%.1f", pawns)
    }
}
