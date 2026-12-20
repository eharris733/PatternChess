import Foundation

/// Drill feedback defaults by rating, set once at onboarding. Ports
/// src/lib/feedbackDefaults.ts — change both together.
///
/// Under 1500 the post-miss help is on (refutation autoplay, the answer after
/// a miss); 1500 and up both are off. The move you played in the game stays
/// hidden until you solve it for everyone; showing it (`reveal_before_solve`)
/// is a setting. The rating is the connected account's (the
/// lookup's most-played category), else the imported games' median
/// `user_rating` in the most-played time control.
enum FeedbackDefaults {
    static let helpRatingThreshold = 1500

    struct Prefs: Equatable {
        var autoplayRefutation: Bool
        var showAnswerOnMiss: Bool
        var revealBeforeSolve: Bool

        /// Both helps on (the onboarding switch).
        var helpOn: Bool { autoplayRefutation && showAnswerOnMiss }

        /// The `profile.update` patch for these prefs.
        var patch: [ProfileField: RPCValue?] {
            [
                .autoplayRefutation: .bool(autoplayRefutation),
                .showAnswerOnMiss: .bool(showAnswerOnMiss),
                .revealBeforeSolve: .bool(revealBeforeSolve),
            ]
        }
    }

    /// `feedbackDefaultsForRating`: the post-miss help is on under 1500.
    static func forRating(_ rating: Int) -> Prefs {
        let help = rating < helpRatingThreshold
        return Prefs(autoplayRefutation: help, showAnswerOnMiss: help, revealBeforeSolve: false)
    }

    /// `feedbackDefaultsForRating` for the switch: on = the under-1500 set.
    static func forHelp(_ on: Bool) -> Prefs { forRating(on ? 0 : helpRatingThreshold) }

    /// One site category's rating and game count (lookup results).
    struct RatedPerf: Equatable {
        var rating: Int
        var games: Int
    }

    /// `ratingFromPerfs`: the most-played category's rating; nil without one.
    static func rating(fromPerfs perfs: [RatedPerf]) -> Int? {
        var best: RatedPerf?
        for p in perfs where p.rating > 0 {
            if best == nil || p.games > best!.games { best = p }
        }
        return best?.rating
    }

    /// `ratingFromGames`: the median rating in the most-played time control
    /// (rated games first, unrated only when nothing rated exists; a tie goes
    /// to the first category in display order).
    static func rating(fromGames games: [(timeControl: String?, userRating: Int?, rated: Bool?)]) -> Int? {
        let withRating = games.filter { ($0.userRating ?? 0) > 0 }
        let rated = withRating.filter { $0.rated != false }
        let pool = rated.isEmpty ? withRating : rated
        var byCategory: [TimeControlCategory: [Int]] = [:]
        for g in pool {
            guard let cat = TimeControlCategory.of(g.timeControl), let r = g.userRating else { continue }
            byCategory[cat, default: []].append(r)
        }
        var pick: [Int]?
        for cat in TimeControlCategory.allCases {
            if let list = byCategory[cat], list.count > (pick?.count ?? 0) { pick = list }
        }
        guard let list = pick?.sorted(), !list.isEmpty else { return nil }
        let mid = list.count / 2
        if list.count % 2 == 1 { return list[mid] }
        return Int((Double(list[mid - 1] + list[mid]) / 2).rounded(.toNearestOrAwayFromZero))
    }

    /// The once-per-account marker (web: localStorage `pc:feedback-defaults:<uid>`).
    static func appliedKey(_ userId: String) -> String { "pc:feedback-defaults:\(userId)" }
}
