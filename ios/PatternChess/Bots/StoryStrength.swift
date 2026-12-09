import Foundation

/// How a story challenger plays at a target rating (Lichess scale, what the
/// Maia nets were trained on). Ports src/bots/strength.ts, openingBook.ts and
/// the client half of playerStrength.ts — change both sides together.
///
/// - Under 1100: the 1100 net with slips and a flatter choice.
/// - 1100 to 1900: the nearest net at or under the target, sharpened a little.
/// - 1900 to 2100: the 1900 net sharpened up to 1.6.
/// - Above 2100: "Maia proposes, Stockfish vets" (`StoryEngine`).
enum StoryStrength {
    static let eloMin = 400
    static let eloMax = 3000
    static let maiaNets = [1100, 1200, 1300, 1400, 1500, 1600, 1700, 1900]

    struct VetConfig: Equatable {
        /// Moves within this many centipawns of the engine's best stay in play.
        var tolCp: Int
        var movetimeMs: Int
        var multiPv: Int
    }

    struct EngineConfig: Equatable {
        var net: Int
        /// Multiplies the bot's own sharpness.
        var sharpnessMul: Double
        /// Chance per move of a slip (the net's top two moves skipped).
        var blunderRate: Double
        var vet: VetConfig?
    }

    /// JS `Math.round` (half up), so the numbers match the web's.
    static func jsRound(_ x: Double) -> Int { Int((x + 0.5).rounded(.down)) }

    /// `targetElo`: the player's rating plus the challenger's offset, rounded to 10 and clamped.
    static func targetElo(rating: Int, offset: Int) -> Int {
        let v = jsRound(Double(rating + offset) / 10) * 10
        return max(eloMin, min(eloMax, v))
    }

    static func lerp(_ points: [(Double, Double)], _ x: Double) -> Double {
        if x <= points[0].0 { return points[0].1 }
        for i in 1..<points.count {
            let (x1, y1) = points[i]
            if x <= x1 {
                let (x0, y0) = points[i - 1]
                return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
            }
        }
        return points[points.count - 1].1
    }

    static let slipCurve: [(Double, Double)] = [(400, 0.25), (600, 0.15), (800, 0.08), (1000, 0.03), (1100, 0)]
    static let flatCurve: [(Double, Double)] = [(400, 0.45), (600, 0.55), (800, 0.7), (1000, 0.85), (1100, 1)]
    static let tolCurve: [(Double, Double)] = [(2100, 80), (2400, 45), (2600, 25), (2800, 10), (3000, 6)]
    static let timeCurve: [(Double, Double)] = [(2100, 300), (2500, 600), (3000, 1200)]

    /// `engineFor`.
    static func engineFor(_ elo: Int) -> EngineConfig {
        let e = max(eloMin, min(eloMax, elo))
        let x = Double(e)
        if e < 1100 {
            return EngineConfig(net: 1100, sharpnessMul: lerp(flatCurve, x), blunderRate: lerp(slipCurve, x), vet: nil)
        }
        if e < 1900 {
            let net = maiaNets.reversed().first { $0 <= e } ?? 1100
            return EngineConfig(net: net, sharpnessMul: 1 + (Double(e - net) / 100) * 0.3, blunderRate: 0, vet: nil)
        }
        if e <= 2100 {
            return EngineConfig(net: 1900, sharpnessMul: 1 + (Double(e - 1900) / 200) * 0.6, blunderRate: 0, vet: nil)
        }
        return EngineConfig(
            net: 1900, sharpnessMul: 1.6, blunderRate: 0,
            vet: VetConfig(tolCp: jsRound(lerp(tolCurve, x)), movetimeMs: jsRound(lerp(timeCurve, x)), multiPv: 5)
        )
    }

    /// `styleAt`: the bot's personality at this strength (multipliers kept,
    /// sharpness scaled, the larger slip rate of the two).
    static func styleAt(_ base: BotStyle, _ cfg: EngineConfig) -> BotStyle {
        var s = base
        s.sharpness = base.sharpness * cfg.sharpnessMul
        s.blunderRate = max(cfg.blunderRate, base.blunderRate ?? 0)
        return s
    }

    struct PvLine: Equatable {
        /// UCI move.
        var move: String
        /// Side-to-move score.
        var cp: Int
    }

    /// `vetMove`: among the lines within `tolCp` of the best, one sampled by
    /// the bot's styled odds; the engine's best when the bot likes none of them.
    static func vetMove(_ dist: [String: Double], lines: [PvLine], tolCp: Int, rand: Double) -> String? {
        guard var best = lines.first else { return nil }
        for l in lines where l.cp > best.cp { best = l }
        let allowed = lines.filter { $0.cp >= best.cp - tolCp }
        let weights = allowed.map { dist[$0.move] ?? 0 }
        let sum = weights.reduce(0, +)
        if sum <= 0 { return best.move }
        var acc = 0.0
        for (i, line) in allowed.enumerated() {
            acc += weights[i] / sum
            if rand < acc { return line.move }
        }
        return allowed.last?.move
    }

    /// `bookMove`: while the game matches the start of one or more lines, the
    /// next move of one of them (picked with `rand` in [0, 1)); else nil.
    static func bookMove(history: [String], lines: [String], rand: Double) -> String? {
        var options: [String] = []
        for line in lines {
            let moves = line.split(whereSeparator: \.isWhitespace).map(String.init)
            guard moves.count > history.count else { continue }
            if history.enumerated().allSatisfy({ moves[$0.offset] == $0.element }) { options.append(moves[history.count]) }
        }
        guard !options.isEmpty else { return nil }
        return options[Int((rand * Double(options.count)).rounded(.down)) % options.count]
    }
}

/// The player's strength for the story (src/bots/playerStrength.ts). The
/// rating from games comes from the server (`StoryProgress.rating`).
enum PlayerStrength {
    /// `SELF_RATINGS`: the one-time picker for players with no rated games.
    static let selfRatings: [(rating: Int, label: String)] = [
        (800, "New to chess"),
        (1200, "Casual player"),
        (1600, "Club player"),
        (2000, "Strong player"),
    ]
    static let selfRatingMin = 400
    static let selfRatingMax = 2800

    /// `effectiveRating`: games win over the picker; nil means "ask".
    static func effectiveRating(fromGames: Int?, selfRating: Int?) -> Int? { fromGames ?? selfRating }

    /// The picker's number as stored (clamped, rounded to 10, like useStoryState).
    static func normalize(_ rating: Int) -> Int {
        StoryStrength.jsRound(Double(max(selfRatingMin, min(selfRatingMax, rating))) / 10) * 10
    }

    /// A guest's pick lives on the phone (the web's localStorage `pc:story-self-rating`).
    static let guestKey = "pc:story-self-rating"

    static func guestRating(defaults: UserDefaults = .standard) -> Int? {
        let v = defaults.integer(forKey: guestKey)
        return v >= selfRatingMin && v <= selfRatingMax ? v : nil
    }

    static func setGuestRating(_ rating: Int, defaults: UserDefaults = .standard) {
        defaults.set(normalize(rating), forKey: guestKey)
    }
}
