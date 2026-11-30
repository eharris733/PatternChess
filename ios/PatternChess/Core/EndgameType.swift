import Foundation

/// Pure FEN material helpers: string parsing only, cheap enough to run over
/// every scenario card and every play-out move. Ports src/chess/material.ts.
enum FenMaterial {
    /// Non-king piece counts for one side (`PieceCounts`).
    struct Counts: Equatable, Sendable {
        var p = 0, n = 0, b = 0, r = 0, q = 0
        /// `totalPieces`: every non-king piece, pawns included.
        var total: Int { p + n + b + r + q }
    }

    enum SquareColor: Equatable, Sendable { case light, dark }

    private struct Placed {
        let piece: Character // p n b r q (lowercase)
        let white: Bool
        let file: Int // 0...7
        let rank: Int // 1...8
    }

    /// Every non-king piece with its square (the `pieces` generator).
    private static func pieces(_ fen: String) -> [Placed] {
        let board = fen.split(separator: " ").first.map(String.init) ?? ""
        var out: [Placed] = []
        var rank = 8
        var file = 0
        for ch in board {
            if ch == "/" { rank -= 1; file = 0; continue }
            if let d = ch.wholeNumberValue, ch.isASCII { file += d; continue }
            let lower = Character(ch.lowercased())
            if "pnbrq".contains(lower) {
                out.append(Placed(piece: lower, white: ch != lower, file: file, rank: rank))
            }
            file += 1
        }
        return out
    }

    /// `pieceCounts`: non-king piece counts per side.
    static func pieceCounts(_ fen: String) -> (white: Counts, black: Counts) {
        var white = Counts(), black = Counts()
        for p in pieces(fen) {
            func bump(_ c: inout Counts) {
                switch p.piece {
                case "p": c.p += 1
                case "n": c.n += 1
                case "b": c.b += 1
                case "r": c.r += 1
                default: c.q += 1
                }
            }
            if p.white { bump(&white) } else { bump(&black) }
        }
        return (white, black)
    }

    /// `bishopSquareColors`: square colour of every bishop, per side (a1 is dark).
    static func bishopSquareColors(_ fen: String) -> (white: [SquareColor], black: [SquareColor]) {
        var white: [SquareColor] = [], black: [SquareColor] = []
        for p in pieces(fen) where p.piece == "b" {
            let color: SquareColor = (p.file + p.rank) % 2 == 1 ? .dark : .light
            if p.white { white.append(color) } else { black.append(color) }
        }
        return (white, black)
    }

    /// `halfmoveClock`: plies since the last pawn move or capture (FEN field 5); 0 when malformed.
    static func halfmoveClock(_ fen: String) -> Int {
        let parts = fen.split(separator: " ")
        guard parts.count > 4, let n = Int(parts[4]), n > 0 else { return 0 }
        return n
    }
}

extension EndgameType {
    /// `classifyEndgameType`: coarse endgame family from the material on the
    /// board (kings and pawns ignored). Drives the grouping on the Endgames
    /// screen; derived from the start FEN on demand, never stored.
    static func classify(fen: String) -> EndgameType {
        let (white, black) = FenMaterial.pieceCounts(fen)
        let queen = white.q > 0 || black.q > 0
        let rook = white.r > 0 || black.r > 0
        let minor = white.n > 0 || black.n > 0 || white.b > 0 || black.b > 0

        if !queen && !rook && !minor { return .pawn }
        if queen && rook { return .mixed }
        if queen { return minor ? .queenMinor : .queen }
        if rook { return minor ? .rookMinor : .rook }
        return .minor
    }

    /// `ENDGAME_TYPE_ORDER`: section order on the Endgames screen.
    static var order: [EndgameType] { allCases }

    /// `isOppositeColoredBishops`: exactly one bishop each, on opposite square
    /// colours, and no other pieces (pawns allowed).
    static func isOppositeColoredBishops(fen: String) -> Bool {
        let (white, black) = FenMaterial.pieceCounts(fen)
        func onlyBishop(_ c: FenMaterial.Counts) -> Bool { c.b == 1 && c.n == 0 && c.r == 0 && c.q == 0 }
        guard onlyBishop(white), onlyBishop(black) else { return false }
        let colors = FenMaterial.bishopSquareColors(fen)
        return colors.white.first != colors.black.first
    }
}
