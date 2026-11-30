import Foundation

/// lc0's classical 112-plane input and 1858-move policy table for Maia.
/// Ports src/bots/maiaEncode.ts and the table/index half of src/bots/maiaPolicy.ts
/// — change both sides together; BotTests checks this against
/// tests/fixtures/maia-parity.json (lc0's own output).
enum MaiaEncoder {
    static let inputPlanes = 112
    private static let history = 8
    private static let planesPerBoard = 13
    private static let aux = 104
    private static let startPlacement = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR"
    private static let files = Array("abcdefgh")

    // MARK: Policy table

    /// lc0's policy order: from-square a1…h8, to-square a1…h8 (queen lines and
    /// knight jumps), then a7…h7 underpromotions to rank 8 (left, straight, right × q r b).
    static let policyMoves: [String] = {
        func sq(_ f: Int, _ r: Int) -> String { "\(files[f])\(r + 1)" }
        var list: [String] = []
        for fr in 0..<8 { for ff in 0..<8 { for tr in 0..<8 { for tf in 0..<8 {
            if fr == tr && ff == tf { continue }
            let df = abs(tf - ff), dr = abs(tr - fr)
            if df == 0 || dr == 0 || df == dr || (df == 1 && dr == 2) || (df == 2 && dr == 1) {
                list.append(sq(ff, fr) + sq(tf, tr))
            }
        } } } }
        for ff in 0..<8 {
            for d in [-1, 0, 1] {
                let tf = ff + d
                guard (0..<8).contains(tf) else { continue }
                for p in ["q", "r", "b"] { list.append(sq(ff, 6) + sq(tf, 7) + p) }
            }
        }
        return list
    }()

    private static let index: [String: Int] = Dictionary(uniqueKeysWithValues: policyMoves.enumerated().map { ($1, $0) })

    private static let castleToRook = ["e1g1": "e1h1", "e1c1": "e1a1", "e8g8": "e8h8", "e8c8": "e8a8"]

    /// `policyIndex`: the side to move's frame (Black mirrored by rank), castling
    /// as king-takes-rook, a knight promotion as the plain move.
    static func policyIndex(_ uci: String, blackToMove: Bool, castle: Bool) -> Int? {
        var m = uci.lowercased()
        if castle, let rook = castleToRook[String(m.prefix(4))] { m = rook }
        let chars = Array(m)
        guard chars.count >= 4 else { return nil }
        var from = String(chars[0...1]), to = String(chars[2...3])
        var promo = chars.count > 4 ? String(chars[4]) : ""
        if blackToMove {
            from = "\(chars[0])\(9 - Int(String(chars[1]))!)"
            to = "\(chars[2])\(9 - Int(String(chars[3]))!)"
        }
        if promo == "n" { promo = "" }
        return index[from + to + promo]
    }

    /// `legalPolicy`: softmax over the legal moves' logits.
    static func legalPolicy(logits: [Float], moves: [(uci: String, castle: Bool)], blackToMove: Bool) -> [String: Double] {
        let raw: [(String, Double)] = moves.compactMap { m in
            guard let i = policyIndex(m.uci, blackToMove: blackToMove, castle: m.castle), i < logits.count else { return nil }
            return (m.uci, Double(logits[i]))
        }
        guard let mx = raw.map(\.1).max() else { return [:] }
        let exps = raw.map { ($0.0, exp($0.1 - mx)) }
        let sum = exps.reduce(0) { $0 + $1.1 }
        return Dictionary(uniqueKeysWithValues: exps.map { ($0.0, $0.1 / sum) })
    }

    // MARK: Input planes

    private struct Parsed {
        var board: [[Character?]] // [rank][file], rank 0 = rank 1
        var white: Bool
        var castling: String
        var ep: String
        var halfmove: Int
        var key: String
    }

    private static func parse(_ fen: String) -> Parsed {
        let parts = fen.split(separator: " ").map(String.init)
        var board = Array(repeating: Array<Character?>(repeating: nil, count: 8), count: 8)
        let rows = (parts.first ?? "").split(separator: "/")
        for (i, row) in rows.enumerated() where i < 8 {
            var file = 0
            for ch in row {
                if let n = ch.wholeNumberValue { file += n } else if file < 8 { board[7 - i][file] = ch; file += 1 }
            }
        }
        let side = parts.count > 1 ? parts[1] : "w"
        let castling = parts.count > 2 ? parts[2] : "-"
        let ep = parts.count > 3 ? parts[3] : "-"
        return Parsed(board: board, white: side == "w", castling: castling, ep: ep,
                      halfmove: parts.count > 4 ? Int(parts[4]) ?? 0 : 0,
                      key: "\(parts.first ?? "") \(side) \(castling) \(ep)")
    }

    /// The fill copies of a set-up position put a just-double-pushed pawn back.
    private static func undoDoublePush(_ p: Parsed) -> Parsed {
        guard p.ep != "-", let fileChar = p.ep.first, let f = files.firstIndex(of: fileChar), let r = Int(String(p.ep.last!)) else { return p }
        var q = p
        if r == 3 { q.board[3][f] = nil; q.board[1][f] = "P" }
        if r == 6 { q.board[4][f] = nil; q.board[6][f] = "p" }
        return q
    }

    private static let piecePlane: [Character: Int] = ["p": 0, "n": 1, "b": 2, "r": 3, "q": 4, "k": 5]

    /// `encodeHistory`: every FEN from the game's first position to now, oldest first.
    static func encode(history fens: [String]) -> [Float] {
        var out = [Float](repeating: 0, count: inputPlanes * 64)
        guard !fens.isEmpty else { return out }
        let parsed = fens.map(parse)
        let current = parsed.last!
        let usWhite = current.white
        func sqIndex(_ rank: Int, _ file: Int) -> Int { (usWhite ? rank : 7 - rank) * 8 + file }
        func fill(_ plane: Int, _ v: Float) { for i in plane * 64..<(plane * 64 + 64) { out[i] = v } }

        var seen: [String: Int] = [:]
        let reps = parsed.map { p -> Int in
            let n = seen[p.key, default: 0]
            seen[p.key] = n + 1
            return n
        }
        let first = parsed[0]
        let firstIsStart = first.key.hasPrefix(startPlacement) && first.white && first.castling == "KQkq"

        for i in 0..<history {
            let idx = parsed.count - 1 - i
            let pos: Parsed
            let rep: Int
            if idx >= 0 {
                pos = parsed[idx]
                rep = reps[idx]
            } else {
                if firstIsStart { break }
                pos = undoDoublePush(first)
                rep = reps[0]
            }
            let base = i * planesPerBoard
            for rank in 0..<8 {
                for file in 0..<8 {
                    guard let pc = pos.board[rank][file] else { continue }
                    let ours = pc.isUppercase == usWhite
                    let plane = base + (ours ? 0 : 6) + piecePlane[Character(pc.lowercased())]!
                    out[plane * 64 + sqIndex(rank, file)] = 1
                }
            }
            if rep >= 1 { fill(base + 12, 1) }
        }

        let c = current.castling
        let (weQ, weK, theyQ, theyK): (Character, Character, Character, Character) = usWhite ? ("Q", "K", "q", "k") : ("q", "k", "Q", "K")
        if c.contains(weQ) { fill(aux + 0, 1) }
        if c.contains(weK) { fill(aux + 1, 1) }
        if c.contains(theyQ) { fill(aux + 2, 1) }
        if c.contains(theyK) { fill(aux + 3, 1) }
        if !usWhite { fill(aux + 4, 1) }
        fill(aux + 5, Float(current.halfmove))
        fill(aux + 7, 1)
        return out
    }
}
