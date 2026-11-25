import ChessKit
import Foundation

/// Port of src/chess/solutionLine.ts `computeDrillLine`: the user plays pv[0];
/// each further user ply is kept only while the opponent's reply and the next
/// user move stay forcing (capture, promotion, check, mate) — or always when
/// the line is a mate for the user — capped at 3 user moves.
enum DrillLine {
    static let maxUserMoves = 3
    static let mateEvalAbs = 9000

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
        var replayed: [(uci: String, forcing: Bool)] = []
        var current = fen
        for raw in pv {
            guard let move = UCIMove(normalize(raw)), let applied = ChessLogic.apply(move, to: current) else { break }
            replayed.append((raw, applied.isCapture || move.promotion != nil || applied.isCheck || applied.isMate))
            current = applied.fen
        }
        guard !replayed.isEmpty else { return .empty }
        let isMateForUser = (evalBefore ?? 0) >= mateEvalAbs
        var lastUserPly = 0
        var k = 2
        while k < replayed.count && k / 2 < maxUserMoves {
            if !replayed[k].forcing && !isMateForUser { break }
            lastUserPly = k
            k += 2
        }
        return Result(plies: replayed.prefix(lastUserPly + 1).map(\.uci), userMoveCount: lastUserPly / 2 + 1)
    }
}
