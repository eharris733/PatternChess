import Foundation

/// "Where do you want your blitz rating?" (`RatingTarget`, src/lib/onboardingQuestions.ts).
struct RatingTarget: Equatable, Sendable {
    var tc: TimeControlCategory
    var rating: Int
    /// The rating when they set it.
    var from: Int?
}

extension ProfileRow {
    /// `onboarding_answers.target`, validated like `parseOnboardingAnswers`
    /// (a known time control, 100–3500).
    var ratingTarget: RatingTarget? {
        guard let raw = onboardingAnswers?["target"],
              let tc = raw["tc"]?.stringValue.flatMap(TimeControlCategory.init(rawValue:)),
              let rating = raw["rating"]?.doubleValue.map({ Int($0.rounded()) }),
              (100...3500).contains(rating)
        else { return nil }
        let from = raw["from"]?.doubleValue.map { Int($0.rounded()) }
        return RatingTarget(tc: tc, rating: rating, from: from.flatMap { (100...3500).contains($0) ? $0 : nil })
    }

    /// `onboarding_answers.focus` (openings, endgames, tactics, …): the plan's middle-step order.
    var onboardingFocus: [String]? {
        onboardingAnswers?["focus"]?.arrayValue?.compactMap(\.stringValue)
    }
}

/// One game for the goal line (`GoalLineRow`), its time category already resolved.
struct GoalLineRow: Equatable, Sendable {
    var platform: String?
    var category: TimeControlCategory?
    var rated: Bool?
    var userRating: Int?
    var playedAt: Date?

    init(platform: String?, category: TimeControlCategory?, rated: Bool?, userRating: Int?, playedAt: Date?) {
        self.platform = platform
        self.category = category
        self.rated = rated
        self.userRating = userRating
        self.playedAt = playedAt
    }

    init(_ row: GameStatRow) {
        self.init(
            platform: row.platform, category: TimeControlCategory.of(row.timeControl), rated: row.rated,
            userRating: row.userRating, playedAt: row.playedAt.flatMap(ISODate.parse)
        )
    }
}

/// Today's goal line: "Blitz 1742 → 1870 · +22 this week". Ports src/lib/goalLine.ts.
///
/// Current = the rating after the newest rated game in the time control, on
/// the platform played most there. The weekly change is that minus the rating
/// after the newest game played before the week began (nil when there is no
/// such game, so a brand-new player never reads "+0").
struct GoalLine: Equatable, Sendable {
    var tc: TimeControlCategory
    /// `lichess` | `chess.com`.
    var platform: String
    var current: Int
    /// The onboarding target for this time control, when one was set.
    var target: Int?
    var weekChange: Int?

    private static let week: TimeInterval = 7 * 24 * 3600

    private struct Rated {
        var platform: String
        var category: TimeControlCategory
        var rating: Int
        var at: Date
    }

    static func from(
        _ rows: [GoalLineRow], target: RatingTarget? = nil, preferred: [TimeControlCategory] = [], now: Date = Date()
    ) -> GoalLine? {
        let rated: [Rated] = rows.compactMap { r in
            guard r.rated != false, let category = r.category, let at = r.playedAt,
                  let platform = r.platform, platform == "lichess" || platform == "chess.com",
                  let rating = r.userRating, rating > 0
            else { return nil }
            return Rated(platform: platform, category: category, rating: rating, at: at)
        }
        func mostPlayed(_ allowed: [TimeControlCategory]) -> TimeControlCategory? {
            var counts: [TimeControlCategory: Int] = [:]
            var order: [TimeControlCategory] = []
            for r in rated where allowed.isEmpty || allowed.contains(r.category) {
                if counts[r.category] == nil { order.append(r.category) }
                counts[r.category, default: 0] += 1
            }
            // First seen wins a tie, like the Map walk in goalLine.ts.
            var best: TimeControlCategory?
            for tc in order where best == nil || counts[tc]! > counts[best!]! { best = tc }
            return best
        }
        guard let tc = target?.tc ?? mostPlayed(preferred) ?? mostPlayed([]) else { return nil }
        let inTc = rated.filter { $0.category == tc }
        guard !inTc.isEmpty else { return nil }
        let lichess = inTc.filter { $0.platform == "lichess" }.count
        let platform = lichess >= inTc.count - lichess ? "lichess" : "chess.com"
        let series = inTc.filter { $0.platform == platform }.sorted { $0.at > $1.at }
        let current = series[0].rating
        let weekStart = now.addingTimeInterval(-week)
        let before = series.first { $0.at < weekStart }
        return GoalLine(
            tc: tc, platform: platform, current: current,
            target: target?.tc == tc ? target?.rating : nil,
            weekChange: before.map { current - $0.rating }
        )
    }

    /// `targetRange` (src/lib/ratingTarget.ts): the Change-my-plan slider, from
    /// the current rating (to the nearest 10) up 700, starting 100 above.
    static func targetRange(current: Int) -> (min: Int, max: Int, start: Int) {
        let base = Int((Double(current) / 10).rounded()) * 10
        return (base, base + 700, base + 100)
    }

    /// "+22 this week" / "-8 this week" (`today.goal.week`).
    static func weekText(_ change: Int) -> String { "\(change > 0 ? "+\(change)" : "\(change)") this week" }
}

