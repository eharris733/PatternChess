import Foundation

/// How a bot turns Maia's odds into a move. Ports `styledPolicy` /
/// `sampleMove` (src/bots/maiaPolicy.ts) — change both sides together. On
/// the phone the odds come from lc0 itself (`MaiaEngine`), which prints each
/// legal move's policy share with VerboseMoveStats.
enum MaiaPolicy {
    struct LegalMove: Equatable {
        let uci: String
        /// p n b r q k
        let piece: String
        let capture: Bool
        let check: Bool
    }

    /// lc0 writes castling as king-takes-rook; UCI and ChessKit want the king's two-square move.
    static func standardUci(_ lc0: String) -> String {
        switch lc0 {
        case "e1h1": return "e1g1"
        case "e1a1": return "e1c1"
        case "e8h8": return "e8g8"
        case "e8a8": return "e8c8"
        default: return lc0
        }
    }

    /// One lc0 VerboseMoveStats line ("e2e4 (322 ) N: 0 (+ 0) (P: 12.34%) …") → (uci, probability).
    /// The summary "node" line and anything else give nil.
    static func parseVerbose(_ line: String) -> (uci: String, p: Double)? {
        let s = line.trimmingCharacters(in: .whitespaces)
        guard let space = s.firstIndex(of: " ") else { return nil }
        let move = String(s[..<space])
        guard move != "node", move.count >= 4, move.count <= 5 else { return nil }
        guard let pRange = s.range(of: "(P:") else { return nil }
        let rest = s[pRange.upperBound...].drop { $0 == " " }
        guard let pct = rest.firstIndex(of: "%"), let value = Double(rest[..<pct]) else { return nil }
        return (standardUci(move), value / 100)
    }

    /// `styledPolicy`: Maia's odds reweighted by style; moves under 0.5% dropped; renormalised.
    static func styled(_ policy: [String: Double], moves: [LegalMove], style: BotStyle, wild: Bool = false) -> [String: Double] {
        let sharp = wild ? (style.wildSharpness ?? style.sharpness) : style.sharpness
        var weights: [(String, Double)] = moves.map { m in
            var w = pow(policy[m.uci] ?? 0, sharp)
            w *= style.piece?[m.piece] ?? 1
            if m.capture { w *= style.capture ?? 1 }
            if m.check { w *= style.check ?? 1 }
            return (m.uci, w)
        }
        let sum = weights.reduce(0) { $0 + $1.1 }
        guard sum > 0 else { return [:] }
        weights = weights.map { ($0.0, $0.1 / sum) }.filter { $0.1 >= 0.005 }
        let total = weights.reduce(0) { $0 + $1.1 }
        return Dictionary(uniqueKeysWithValues: weights.map { ($0.0, $0.1 / total) })
    }

    /// `sampleMove`: cumulative pick with `rand` in [0, 1); the likeliest move as a fallback.
    /// Sorted by move so the walk is deterministic for a given `rand`.
    static func sample(_ dist: [String: Double], rand: Double) -> String? {
        let ordered = dist.sorted { $0.key < $1.key }
        var acc = 0.0
        for (m, p) in ordered {
            acc += p
            if rand < acc { return m }
        }
        return dist.max { $0.value < $1.value }?.key
    }
}
