import ChessKit
import Foundation

/// Small FEN/UCI/SAN helpers over ChessKit (the web app uses chess.js for the
/// same jobs: src/chess/moveUtils.ts).
enum ChessLogic {
    struct Applied {
        let fen: String
        let san: String
        let move: UCIMove
        let isCapture: Bool
        let isCheck: Bool
        let isMate: Bool
    }

    /// Play `move` on `fen`; nil when it is illegal.
    static func apply(_ move: UCIMove, to fen: String) -> Applied? {
        guard let pos = Position(fen: fen) else { return nil }
        var board = Board(position: pos)
        guard var played = board.move(pieceAt: Square(move.from), to: Square(move.to)) else { return nil }
        if case .promotion(let pending) = board.state {
            let kind: Piece.Kind
            switch move.promotion {
            case "n": kind = .knight
            case "r": kind = .rook
            case "b": kind = .bishop
            default: kind = .queen
            }
            played = board.completePromotion(of: pending, to: kind)
        }
        var isMate = false
        if case .checkmate = board.state { isMate = true }
        let capture: Bool
        if case .capture = played.result { capture = true } else { capture = false }
        return Applied(
            // chess.js-compatible: castling rights and en-passant written like the web (EPD keys match).
            fen: OpeningClassifier.normalizedFEN(board.position.fen, after: move),
            san: played.san,
            move: move,
            isCapture: capture,
            isCheck: played.checkState != .none,
            isMate: isMate
        )
    }

    enum Status: Equatable { case normal, check, checkmate, stalemate }

    /// Check / mate / stalemate for the side to move in `fen`.
    ///
    /// ChessKit's `Board(position:)` scores a loaded position as if the side to
    /// move had just moved (it inspects the *other* king), so we flip the turn
    /// first and read the state it then computes for our side.
    static func status(_ fen: String) -> Status {
        var parts = fen.split(separator: " ").map(String.init)
        guard parts.count >= 2 else { return .normal }
        parts[1] = parts[1] == "w" ? "b" : "w"
        if parts.count >= 4 { parts[3] = "-" }
        guard let pos = Position(fen: parts.joined(separator: " ")) else { return .normal }
        switch Board(position: pos).state {
        case .checkmate: return .checkmate
        case .draw(.stalemate): return .stalemate
        case .check: return .check
        default: return .normal
        }
    }

    /// Side to move from a FEN.
    static func sideToMove(_ fen: String) -> BoardSide {
        fen.split(separator: " ").dropFirst().first == "b" ? .black : .white
    }

    /// 1-based full-move number from a FEN.
    static func moveNumber(_ fen: String) -> Int {
        let parts = fen.split(separator: " ")
        return parts.count >= 6 ? Int(parts[5]) ?? 1 : 1
    }

    /// SAN for one UCI move in `fen` (falls back to the UCI string).
    static func san(_ uci: String, in fen: String) -> String {
        guard let m = UCIMove(uci), let applied = apply(m, to: fen) else { return uci }
        return applied.san
    }

    /// Plays a UCI line from `fen`; stops at the first illegal move.
    static func playLine(_ ucis: [String], from fen: String) -> [Applied] {
        var out: [Applied] = []
        var current = fen
        for u in ucis {
            guard let m = UCIMove(u), let a = apply(m, to: current) else { break }
            out.append(a)
            current = a.fen
        }
        return out
    }

    /// "12. Nf3 Nc6 13. Bb5" numbering for a SAN line starting at `fen`.
    static func numbered(_ sans: [String], from fen: String) -> String {
        var number = moveNumber(fen)
        var white = sideToMove(fen) == .white
        var parts: [String] = []
        for (i, san) in sans.enumerated() {
            if white {
                parts.append("\(number). \(san)")
            } else {
                parts.append(i == 0 ? "\(number)... \(san)" : san)
                number += 1
            }
            white.toggle()
        }
        return parts.joined(separator: " ")
    }

    /// Converts a SAN move to UCI in `fen` (for lines stored as SAN).
    static func uci(fromSAN san: String, in fen: String) -> UCIMove? {
        guard let pos = Position(fen: fen), let move = Move(san: san, position: pos) else { return nil }
        let promo: Character?
        switch move.promotedPiece?.kind {
        case .queen: promo = "q"
        case .rook: promo = "r"
        case .bishop: promo = "b"
        case .knight: promo = "n"
        default: promo = nil
        }
        return UCIMove(from: move.start.notation, to: move.end.notation, promotion: promo)
    }

    /// Every legal move from `fen` in UCI (promotions spelled out, castling as the king's move).
    static func legalMoves(_ fen: String) -> [String] {
        guard let pos = Position(fen: fen) else { return [] }
        let board = Board(position: pos)
        var out: [String] = []
        for piece in pos.pieces where piece.color == pos.sideToMove {
            let from = piece.square.notation
            for to in board.legalMoves(forPieceAt: piece.square) {
                let dest = to.notation
                if piece.kind == .pawn, dest.hasSuffix("8") || dest.hasSuffix("1") {
                    out += ["q", "r", "b", "n"].map { from + dest + $0 }
                } else {
                    out.append(from + dest)
                }
            }
        }
        return out
    }

    /// EPD (FEN without the move counters), the book/repertoire key.
    static func epd(_ fen: String) -> String {
        fen.split(separator: " ").prefix(4).joined(separator: " ")
    }
}
