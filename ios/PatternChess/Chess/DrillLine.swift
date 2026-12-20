import ChessKit
import Foundation

/// Port of src/chess/solutionLine.ts `computeDrillLine`: the user plays pv[0];
/// each further user ply is kept only while the opponent's reply and the next
/// user move stay forcing (capture, promotion, check, mate) — or always when
/// the line is a mate for the user — capped at 3 user moves. It also
/// stops once the position is clearly won (material up after the reply and the
/// engine agreeing), so nobody plays on after winning the queen.
enum DrillLine {
    static let maxUserMoves = 3
    static let mateEvalAbs = 9000
    /// `SETTLED_GAIN` / `SETTLED_EVAL_CP`.
    static let settledGain = 2
    static let settledEvalCp = 200
    private static let pieceValue: [Character: Int] = ["p": 1, "n": 3, "b": 3, "r": 5, "q": 9]

    /// src/chess/moveUtils.ts CASTLING_NORMALIZE (king-takes-rook notation).
    static let castlingNormalize: [String: String] = ["e1a1": "e1c1", "e1h1": "e1g1", "e8a8": "e8c8", "e8h8": "e8g8"]

    static func normalize(_ uci: String) -> String { castlingNormalize[uci] ?? uci }

    static func sameUci(_ a: String, _ b: String) -> Bool { normalize(a) == normalize(b) }

    struct Result: Equatable {
        var plies: [String]
        var userMoveCount: Int
        static let empty = Result(plies: [], userMoveCount: 0)
    }

    static func compute(fen: String, pv: [String]?, evalBefore: Int?) -> Result {
        guard let pv, !pv.isEmpty else { return .empty }
        var replayed: [(uci: String, forcing: Bool, gain: Int)] = []
        var current = fen
        /// Material won (+) or lost (-) by the player since the start.
        var gain = 0
        for raw in pv {
            guard let move = UCIMove(normalize(raw)), let applied = ChessLogic.apply(move, to: current) else { break }
            // A capture onto an empty square is en passant.
            let taken = applied.isCapture ? pieceValue[piece(at: move.to, in: current) ?? "p"] ?? 0 : 0
            let won = taken + (move.promotion.map { (pieceValue[$0] ?? 1) - 1 } ?? 0)
            gain += replayed.count % 2 == 0 ? won : -won
            replayed.append((raw, applied.isCapture || move.promotion != nil || applied.isCheck || applied.isMate, gain))
            current = applied.fen
        }
        guard !replayed.isEmpty else { return .empty }
        let isMateForUser = (evalBefore ?? 0) >= mateEvalAbs
        var lastUserPly = 0
        var k = 2
        while k < replayed.count && k / 2 < maxUserMoves {
            if !replayed[k].forcing && !isMateForUser { break }
            // The balance after the opponent's reply to the last move.
            if !isMateForUser, (evalBefore ?? 0) >= settledEvalCp, replayed[k - 1].gain >= settledGain { break }
            lastUserPly = k
            k += 2
        }
        return Result(plies: replayed.prefix(lastUserPly + 1).map(\.uci), userMoveCount: lastUserPly / 2 + 1)
    }

    /// The piece on a square in lower case ("q"), nil when empty.
    private static func piece(at square: String, in fen: String) -> Character? {
        let s = Array(square)
        guard s.count == 2, let file = "abcdefgh".firstIndex(of: s[0]), let rank = s[1].wholeNumberValue else { return nil }
        let rows = fen.split(separator: " ").first?.split(separator: "/") ?? []
        guard rows.indices.contains(8 - rank) else { return nil }
        var f = 0
        let target = "abcdefgh".distance(from: "abcdefgh".startIndex, to: file)
        for c in rows[8 - rank] {
            if let n = c.wholeNumberValue { f += n } else { if f == target { return Character(c.lowercased()) }; f += 1 }
            if f > target { return nil }
        }
        return nil
    }
}
