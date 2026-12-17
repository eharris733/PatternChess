import Foundation

/// The onboarding questions (the web's /start, 2026-12-16): one per screen
/// while the first import runs. Ports the pure parts of
/// src/lib/onboardingQuestions.ts, src/lib/ratingTarget.ts, src/lib/planBuild.ts
/// and src/services/playerRatings.ts. Change both sides together.
enum OnboardingStep: String, Codable, CaseIterable, Sendable {
    case tc, target, minutes, focus, plan
}

/// "What do you want to work on most?" (`FOCUS_AREAS`): up to three. They order
/// the plan's steps after Blunders; they never change the counts.
enum FocusArea: String, Codable, CaseIterable, Sendable {
    case blunders, openings, endgames, tactics, converting, defending

    static let maxPicks = 3

    /// en.json `onb.focus.*`.
    var label: String {
        switch self {
        case .blunders: "Blunders"
        case .openings: "Openings"
        case .endgames: "Endgames"
        case .tactics: "Tactics"
        case .converting: "Converting wins"
        case .defending: "Defending"
        }
    }
}

extension TimeControlCategory: Codable {}

/// A player's rating and game count in one time control (`TimeControlRating`).
struct TimeControlRating: Codable, Equatable, Sendable {
    var tc: TimeControlCategory
    var rating: Int?
    var games: Int
}

enum OnboardingPicks {
    /// `ONBOARDING_TIME_CONTROLS`: Chess.com has no classical pool (its rapid covers long games).
    static func timeControls(for platform: ChessPlatform) -> [TimeControlCategory] {
        platform == .lichess ? [.bullet, .blitz, .rapid, .classical] : [.bullet, .blitz, .rapid]
    }

    /// `importTimeControls`: Chess.com's rapid tile brings its classical-length games too.
    static func importTimeControls(_ platform: ChessPlatform, _ picked: [TimeControlCategory]) -> [TimeControlCategory] {
        var out = picked
        if platform == .chesscom, out.contains(.rapid), !out.contains(.classical) { out.append(.classical) }
        return out
    }

    /// `defaultPicks`: the most played one (nothing when no games are known).
    static func defaultPicks(_ ratings: [TimeControlRating]) -> [TimeControlCategory] {
        let best = ratings.filter { $0.games > 0 }.enumerated()
            .max { a, b in a.element.games != b.element.games ? a.element.games < b.element.games : a.offset > b.offset }
        return best.map { [$0.element.tc] } ?? []
    }

    /// `mainTimeControl`: of the picks, the one played most (the target question asks about it).
    static func mainTimeControl(_ ratings: [TimeControlRating], _ picked: [TimeControlCategory]) -> TimeControlCategory? {
        let rows = ratings.enumerated().filter { picked.contains($0.element.tc) }
            .max { a, b in a.element.games != b.element.games ? a.element.games < b.element.games : a.offset > b.offset }
        return rows?.element.tc ?? picked.first
    }

    /// The main pick's current rating, or nil (then the target question is skipped).
    static func currentRating(_ ratings: [TimeControlRating], _ picked: [TimeControlCategory]) -> Int? {
        guard let main = mainTimeControl(ratings, picked) else { return nil }
        return ratings.first { $0.tc == main }?.rating
    }

    /// The step after the time controls: the target only when there's a rating to aim from.
    static func stepAfterTimeControls(_ ratings: [TimeControlRating], _ picked: [TimeControlCategory]) -> OnboardingStep {
        currentRating(ratings, picked) == nil ? .minutes : .target
    }
}

/// "Top N%" for the target slider (src/lib/ratingTarget.ts). Lichess's own
/// percentile pins a normal curve at the player's rating; only shown when
/// Lichess gave one, and the copy says "about".
enum RatingTargetMath {
    /// `POOL_SPREAD`.
    static func spread(_ tc: TimeControlCategory) -> Double {
        switch tc {
        case .bullet: 340
        case .blitz: 330
        case .rapid: 300
        case .classical: 290
        }
    }

    struct Pool: Equatable { var mean: Double; var spread: Double }

    /// Standard normal CDF (Abramowitz–Stegun 7.1.26).
    static func normalCdf(_ z: Double) -> Double {
        let t = 1 / (1 + 0.3275911 * abs(z) / 2.0.squareRoot())
        let poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t
        let y = 1 - poly * exp(-(z * z) / 2)
        return z >= 0 ? (1 + y) / 2 : (1 - y) / 2
    }

    /// Inverse of `normalCdf` by bisection (p in (0, 1)).
    static func normalQuantile(_ p: Double) -> Double {
        var lo = -8.0, hi = 8.0
        for _ in 0..<80 {
            let mid = (lo + hi) / 2
            if normalCdf(mid) < p { lo = mid } else { hi = mid }
        }
        return (lo + hi) / 2
    }

    /// `poolFromPercentile`: the pool's centre from one rating and the share of players it beats (0–100).
    static func pool(rating: Int, percentile: Double, tc: TimeControlCategory) -> Pool {
        let s = spread(tc)
        let p = min(99.9, max(0.1, percentile)) / 100
        return Pool(mean: Double(rating) - normalQuantile(p) * s, spread: s)
    }

    /// `topPercent`: the share of the pool rated at or above `rating`, in percent.
    static func topPercent(_ pool: Pool, _ rating: Int) -> Double {
        max(0.1, (1 - normalCdf((Double(rating) - pool.mean) / pool.spread)) * 100)
    }

    /// `formatTopPercent`: "0.4" under 1%, else a whole number.
    static func formatTopPercent(_ pct: Double) -> String {
        pct < 1 ? String(format: "%.1f", pct) : String(Int(pct.rounded()))
    }

    /// `poolHistogram`: bar heights (0–1), `buckets` bars across `[from, to]`.
    static func histogram(_ pool: Pool, from: Double, to: Double, buckets: Int = 30) -> [(rating: Double, height: Double)] {
        let step = (to - from) / Double(buckets)
        return (0..<buckets).map { i in
            let rating = from + step * (Double(i) + 0.5)
            let z = (rating - pool.mean) / pool.spread
            return (rating, exp(-(z * z) / 2))
        }
    }

    /// `targetRange`: current → +700, starting at +100 (rounded to 10).
    static func range(current: Int) -> (min: Int, max: Int, start: Int) {
        let base = Int((Double(current) / 10).rounded()) * 10
        return (base, base + 700, base + 100)
    }
}

/// "Building your plan N%" (src/lib/planBuild.ts): how close the first import
/// is to a first drill. Fetching the first batch is the first 40%, the first
/// three games' analysis the rest; never 100 before a position is found in
/// those three (or the import is over).
enum PlanBuild {
    enum Phase: Equatable { case idle, fetching, analyzing, done, error }

    struct Input: Equatable {
        var phase: Phase
        var fetched: Int
        var analyzeIndex: Int
        var blundersFound: Int
    }

    static let firstBatch = 20
    static let firstGames = 3
    /// No progress for this long: say what is slow and offer Retry.
    static let stallSeconds: TimeInterval = 25

    static func percent(_ p: Input) -> Int {
        switch p.phase {
        case .done: return 100
        case .analyzing:
            if p.blundersFound > 0, p.analyzeIndex >= firstGames { return 100 }
            return Int((40 + 57 * min(1, Double(p.analyzeIndex) / Double(firstGames))).rounded())
        case .fetching:
            return Int((4 + 34 * min(1, Double(p.fetched) / Double(firstBatch))).rounded())
        case .idle, .error:
            return 0
        }
    }

    enum Stall: Equatable { case site, engine }

    /// What a stall is waiting on: the chess site (still fetching) or the engine (analyzing).
    static func stall(_ p: Input, secondsSinceChange: TimeInterval) -> Stall? {
        if secondsSinceChange < stallSeconds || percent(p) >= 100 { return nil }
        switch p.phase {
        case .fetching: return .site
        case .analyzing: return .engine
        default: return nil
        }
    }

    enum MiddleStep: String, Equatable { case openings, endgames }

    /// `middleStepOrder`: Endgames before Openings when Endgames was picked
    /// first (or alone). Other picks choose the course, not the order.
    static func middleStepOrder(_ focus: [FocusArea]) -> [MiddleStep] {
        let o = focus.firstIndex(of: .openings)
        let e = focus.firstIndex(of: .endgames)
        if let e, e < (o ?? .max) { return [.endgames, .openings] }
        return [.openings, .endgames]
    }

    struct Row: Equatable, Identifiable {
        var id: String
        var title: String
        var detail: String
    }

    private static func plural(_ n: Int, _ one: String, _ many: String) -> String { "\(n) \(n == 1 ? one : many)" }

    /// The plan screen's steps: Blunders, the middle two in focus order, then Play.
    static func rows(level: CommitmentLevel, focus: [FocusArea]) -> [Row] {
        let goals = DailyGoal.goalsFor(level)
        var rows = [Row(id: "blunders", title: "Blunders", detail: plural(goals.positionsPerDay, "blunder", "blunders"))]
        for step in middleStepOrder(focus) {
            switch step {
            case .openings:
                rows.append(Row(id: "openings", title: "Openings",
                                detail: plural(DailyGoal.openingsPerDay(for: level), "opening review", "opening reviews")))
            case .endgames:
                rows.append(Row(id: "endgames", title: "Endgames",
                                detail: plural(DailyGoal.playoutsPerDay(for: level), "endgame", "endgames")))
            }
        }
        if goals.gamesPerDay > 0 { rows.append(Row(id: "play", title: "Play", detail: plural(goals.gamesPerDay, "game", "games"))) }
        return rows
    }
}

/// What `profile.update` gets at "See my plan": the plan's numbers and
/// `onboarding_answers` (`{ v: 1, target?, focus? }`), like StartRoute's FocusStep.
enum OnboardingAnswers {
    static func patch(level: CommitmentLevel, target: Int?, main: TimeControlCategory?, from: Int?, focus: [FocusArea]) -> [ProfileField: RPCValue?] {
        let goals = DailyGoal.goalsFor(level)
        var answers: [String: RPCValue?] = ["v": .int(1)]
        if let target, let main {
            var t: [String: RPCValue?] = ["tc": .string(main.rawValue), "rating": .int(target)]
            if let from { t["from"] = .int(from) }
            answers["target"] = .object(t)
        }
        if !focus.isEmpty { answers["focus"] = .strings(Array(focus.prefix(FocusArea.maxPicks)).map(\.rawValue)) }
        return [
            .commitmentLevel: .string(level.rawValue),
            .dailyPositionsGoal: .int(goals.positionsPerDay),
            .dailyGamesGoal: .int(goals.gamesPerDay),
            .onboardingAnswers: .object(answers),
        ]
    }
}
