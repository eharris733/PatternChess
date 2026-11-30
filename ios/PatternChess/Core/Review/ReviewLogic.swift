import Foundation

/// The question-led game review. Ports src/review/reviewLogic.ts (classify,
/// pickKeyMoves, scoreAnswer, accuracy, eval series) — change both sides
/// together; ReviewLogicTests copies the TS cases.
enum ReviewClass: String, CaseIterable, Codable {
    case brilliant, good, inaccuracy, mistake, blunder

    var label: String {
        switch self {
        case .brilliant: "Brilliant"
        case .good: "Good"
        case .inaccuracy: "Inaccuracy"
        case .mistake: "Mistake"
        case .blunder: "Blunder"
        }
    }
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
}

enum ReviewLogic {
    static let brilliantMaxLoss = 2.0
    static let brilliantMaxWinBefore = 85.0
    static let decidedCp = 600
    static let keyMoves = 5
    static let skipOpeningPlies = 4

    enum KeyMoveKind: String { case yourMistake, yourBest, theirMiss, critical }

    struct KeyMove: Equatable {
        let ply: ReviewPly
        let kind: KeyMoveKind
        let verdict: ReviewClass
        let askBetter: Bool
    }

    private static let value: [Character: Int] = ["p": 1, "n": 3, "b": 3, "r": 5, "q": 9, "k": 0]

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

    /// `isSacrifice`: a minor or more left where it can be taken for less than it's worth.
    static func isSacrifice(fenBefore: String, uci: String) -> Bool {
        guard let move = UCIMove(uci), let applied = ChessLogic.apply(move, to: fenBefore) else { return false }
        let before = pieces(fenBefore)
        guard let movedChar = before[move.from] else { return false }
        let moverWhite = movedChar.isUppercase
        let movedKind = move.promotion.map { Character(String($0)) } ?? Character(movedChar.lowercased())
        let moved = value[movedKind] ?? 0
        guard moved >= 3 else { return false }
        let gained = before[move.to].flatMap { value[Character($0.lowercased())] } ?? 0
        let after = pieces(applied.fen)
        // Their captures on the square.
        var takers: [(from: String, value: Int)] = []
        for (sq, ch) in after where ch.isUppercase != moverWhite {
            if let a = ChessLogic.apply(UCIMove(from: sq, to: move.to), to: applied.fen), a.isCapture {
                takers.append((sq, value[Character(ch.lowercased())] ?? 0))
            }
        }
        guard let cheapest = takers.min(by: { $0.value < $1.value }) else { return false }
        guard let reply = ChessLogic.apply(UCIMove(from: cheapest.from, to: move.to, promotion: nil), to: applied.fen) else { return false }
        let afterReply = pieces(reply.fen)
        let recapture = afterReply.contains { sq, ch in
            ch.isUppercase == moverWhite && (ChessLogic.apply(UCIMove(from: sq, to: move.to, promotion: nil), to: reply.fen)?.isCapture ?? false)
        }
        let net = recapture ? moved - cheapest.value - gained : moved - gained
        return net >= 2
    }

    static func loss(_ p: ReviewPly) -> Double {
        WinningChances.winningChancesLost(evalBefore: Double(p.evalBefore), evalAfter: Double(p.evalAfter))
    }

    static func classify(_ p: ReviewPly) -> ReviewClass {
        let lost = loss(p)
        if lost >= 25 { return .blunder }
        if lost >= 15 { return .mistake }
        if lost >= 10 { return .inaccuracy }
        if lost <= brilliantMaxLoss, WinningChances.winPercent(Double(p.evalBefore)) < brilliantMaxWinBefore,
           isSacrifice(fenBefore: p.fenBefore, uci: p.uci) {
            return .brilliant
        }
        return .good
    }

    /// `pickKeyMoves`.
    static func pickKeyMoves(_ plies: [ReviewPly], userColor: BoardSide) -> [KeyMove] {
        let usable = plies.filter { !$0.book && $0.index >= skipOpeningPlies && abs($0.evalBefore) < decidedCp }
        let mine = usable.filter { $0.mover == userColor }
        let theirs = usable.filter { $0.mover != userColor }
        let byIndex = Dictionary(uniqueKeysWithValues: plies.map { ($0.index, $0) })
        var chosen: [Int: KeyMove] = [:]
        var order: [Int] = []
        func add(_ p: ReviewPly, _ kind: KeyMoveKind) {
            guard chosen.count < keyMoves, chosen[p.index] == nil else { return }
            let verdict = classify(p)
            let askBetter = p.mover == userColor && [.mistake, .blunder, .inaccuracy].contains(verdict)
            chosen[p.index] = KeyMove(ply: p, kind: kind, verdict: verdict, askBetter: askBetter)
            order.append(p.index)
        }
        let byLoss: (ReviewPly, ReviewPly) -> Bool = { loss($0) > loss($1) }
        for p in mine.filter({ loss($0) >= 10 }).sorted(by: byLoss).prefix(2) { add(p, .yourMistake) }

        let brilliant = mine.filter { classify($0) == .brilliant }
        let punished = mine.filter { p in
            guard let prev = byIndex[p.index - 1] else { return false }
            return prev.mover != userColor && loss(prev) >= 10 && loss(p) < 3
        }
        var best = 0
        for p in brilliant + punished where best < 2 && chosen[p.index] == nil {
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
        return order.sorted().compactMap { chosen[$0] }
    }

    static func scoreAnswer(_ answer: ReviewClass, verdict: ReviewClass) -> Int {
        let all = ReviewClass.allCases
        let d = abs(all.firstIndex(of: answer)! - all.firstIndex(of: verdict)!)
        return d == 0 ? 2 : d == 1 ? 1 : 0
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
}
