import Foundation

/// How a bot turns Maia's odds into a move. Ports `styledPolicy` /
/// `slipPolicy` / `botPolicy` / `rollSlip` / `sampleMove` (src/bots/maiaPolicy.ts) — change both sides together. The
/// odds come from `MaiaEngine` (the ONNX nets, encoded by `MaiaEncoder`).
enum MaiaPolicy {
    struct LegalMove: Equatable {
        let uci: String
        /// p n b r q k
        let piece: String
        let capture: Bool
        let check: Bool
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

    /// `SLIP_SKIP_TOP`: a slip skips the net's top moves and picks among the rest.
    static let slipSkipTop = 2

    /// `slipPolicy`: the legal moves ranked by Maia's odds (ties by UCI), the top
    /// `slipSkipTop` skipped, the rest equally likely before the style's
    /// piece/capture/check multipliers. With too few moves, the ordinary `styled`.
    static func slip(_ policy: [String: Double], moves: [LegalMove], style: BotStyle) -> [String: Double] {
        guard moves.count > slipSkipTop else { return styled(policy, moves: moves, style: style) }
        let ranked = moves.sorted { a, b in
            let pa = policy[a.uci] ?? 0, pb = policy[b.uci] ?? 0
            return pa != pb ? pa > pb : a.uci < b.uci
        }
        let rest = ranked.dropFirst(slipSkipTop)
        let weights: [(String, Double)] = rest.map { m in
            var w = style.piece?[m.piece] ?? 1
            if m.capture { w *= style.capture ?? 1 }
            if m.check { w *= style.check ?? 1 }
            return (m.uci, w)
        }
        let sum = weights.reduce(0) { $0 + $1.1 }
        guard sum > 0 else { return [:] }
        return Dictionary(uniqueKeysWithValues: weights.map { ($0.0, $0.1 / sum) })
    }

    /// `botPolicy`: this move's distribution, a slip or the styled odds.
    static func distribution(_ policy: [String: Double], moves: [LegalMove], style: BotStyle,
                             wild: Bool = false, slip isSlip: Bool = false) -> [String: Double] {
        isSlip ? slip(policy, moves: moves, style: style) : styled(policy, moves: moves, style: style, wild: wild)
    }

    /// `rollSlip`: true when this move is a slip; `rand` in [0, 1).
    static func rollSlip(_ style: BotStyle, rand: Double) -> Bool {
        let rate = style.blunderRate ?? 0
        return rate > 0 && rand < rate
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
