import XCTest
@testable import PatternChess

/// The goal line (src/lib/goalLine.test.ts), "New today" and the reward reveal.
final class TodayLogicTests: XCTestCase {
    private let now = ISODate.parse("2026-12-17T12:00:00.000Z")!

    private func row(_ platform: String, _ tc: TimeControlCategory, _ rating: Int, daysAgo: Double, rated: Bool? = true) -> GoalLineRow {
        GoalLineRow(platform: platform, category: tc, rated: rated, userRating: rating, playedAt: now.addingTimeInterval(-daysAgo * 86_400))
    }

    func testGoalLineUsesTheMostPlayedTimeControlAndTheWeeksChange() {
        let rows = [
            row("lichess", .blitz, 1700, daysAgo: 10),
            row("lichess", .blitz, 1720, daysAgo: 3),
            row("lichess", .blitz, 1742, daysAgo: 1),
            row("lichess", .rapid, 1900, daysAgo: 2),
        ]
        let line = GoalLine.from(rows, now: now)
        XCTAssertEqual(line, GoalLine(tc: .blitz, platform: "lichess", current: 1742, target: nil, weekChange: 42))
    }

    func testGoalLineTargetPicksTheTimeControl() {
        let rows = [row("lichess", .blitz, 1742, daysAgo: 1), row("lichess", .blitz, 1730, daysAgo: 2), row("chess.com", .rapid, 1500, daysAgo: 1)]
        let line = GoalLine.from(rows, target: RatingTarget(tc: .rapid, rating: 1700, from: 1450), now: now)
        XCTAssertEqual(line?.tc, .rapid)
        XCTAssertEqual(line?.platform, "chess.com")
        XCTAssertEqual(line?.target, 1700)
        // No game before the week: never "+0".
        XCTAssertNil(line?.weekChange)
    }

    func testGoalLinePrefersPickedTimeControlsAndSkipsUnrated() {
        let rows = [
            row("lichess", .bullet, 1500, daysAgo: 1), row("lichess", .bullet, 1510, daysAgo: 2),
            row("lichess", .rapid, 1600, daysAgo: 1), row("lichess", .rapid, 9999, daysAgo: 0, rated: false),
        ]
        XCTAssertEqual(GoalLine.from(rows, preferred: [.rapid], now: now)?.current, 1600)
        XCTAssertNil(GoalLine.from([], now: now))
        XCTAssertNil(GoalLine.from(rows, target: RatingTarget(tc: .classical, rating: 1800), now: now))
    }

    func testTargetRangeAndWeekText() {
        let r = GoalLine.targetRange(current: 1742)
        XCTAssertEqual(r.min, 1740)
        XCTAssertEqual(r.max, 2440)
        XCTAssertEqual(r.start, 1840)
        XCTAssertEqual(GoalLine.weekText(22), "+22 this week")
        XCTAssertEqual(GoalLine.weekText(-8), "-8 this week")
    }

    func testProfileTargetAndFocusFromOnboardingAnswers() throws {
        let json = #"{"id":"u","onboarding_answers":{"v":1,"target":{"tc":"blitz","rating":1870,"from":1720},"focus":["endgames","openings"]}}"#
        let p = try JSONDecoder().decode(ProfileRow.self, from: Data(json.utf8))
        XCTAssertEqual(p.ratingTarget, RatingTarget(tc: .blitz, rating: 1870, from: 1720))
        XCTAssertEqual(p.onboardingFocus, ["endgames", "openings"])
        let bad = try JSONDecoder().decode(ProfileRow.self, from: Data(#"{"id":"u","onboarding_answers":{"target":{"tc":"daily","rating":1870}}}"#.utf8))
        XCTAssertNil(bad.ratingTarget)
    }

    func testRungCrossedToday() {
        XCTAssertEqual(NewToday.rungCrossedToday(trained: 104, today: 10), 100)
        XCTAssertNil(NewToday.rungCrossedToday(trained: 110, today: 5))
        XCTAssertEqual(NewToday.rungCrossedToday(trained: 60, today: 40), 50)
    }

    func testAchievementsTodayKeepTheDaysBaseline() {
        let first = NewToday.achievementsToday(stored: nil, today: "2026-12-17", earned: ["a"])
        XCTAssertEqual(first.ids, [])
        let later = NewToday.achievementsToday(stored: first.record, today: "2026-12-17", earned: ["a", "b"])
        XCTAssertEqual(later.ids, ["b"])
        let tomorrow = NewToday.achievementsToday(stored: later.record, today: "2026-12-18", earned: ["a", "b"])
        XCTAssertEqual(tomorrow.ids, [])
    }

    func testRewardRevealSeedsFirstThenRevealsNewOnes() {
        let state = { (trained: Int, ach: Set<String>) in RewardState(trained: trained, achievements: ach, isSupporter: false, story: nil) }
        // First evaluation: history is seeded, nothing pops up.
        let first = RewardReveal.evaluate(state(60, []), achievementsKnown: false, storyKnown: false, seen: nil)
        XCTAssertTrue(first.fresh.isEmpty)
        XCTAssertTrue(first.record.ids.contains("rung-50-beanie"))
        XCTAssertFalse(first.record.ids.contains("rung-50-freeze"))
        // Crossing 100: the Tournament theme, once.
        let second = RewardReveal.evaluate(state(104, []), achievementsKnown: false, storyKnown: false, seen: first.record)
        XCTAssertEqual(second.fresh.map(\.id), ["rung-100-tournament"])
        XCTAssertTrue(RewardReveal.evaluate(state(104, []), achievementsKnown: false, storyKnown: false, seen: second.record).fresh.isEmpty)
        // Achievements known for the first time: their rewards are history.
        let third = RewardReveal.evaluate(state(104, ["streak-7"]), achievementsKnown: true, storyKnown: false, seen: second.record)
        XCTAssertTrue(third.fresh.isEmpty)
        XCTAssertTrue(third.record.ach)
        // A later achievement shows.
        let fourth = RewardReveal.evaluate(state(104, ["streak-7", "streak-30"]), achievementsKnown: true, storyKnown: false, seen: third.record)
        XCTAssertEqual(fourth.fresh.map(\.id), ["ach-streak-30-rose"])
    }

    func testRewardRevealIgnoresTheSupporterPerk() {
        let seen = RewardSeenRecord(ids: [], ach: true, story: true)
        let s = RewardState(trained: 0, achievements: [], isSupporter: true, story: [])
        XCTAssertTrue(RewardReveal.evaluate(s, achievementsKnown: true, storyKnown: true, seen: seen).fresh.isEmpty)
    }

    func testRewardCopy() {
        XCTAssertEqual(RewardReveal.freezeRungs, [50, 200, 500])
        XCTAssertEqual(RewardReveal.title(.streakFreeze), "A streak freeze")
        XCTAssertEqual(RewardReveal.title(.flair("hunter")), "The Hunter title")
        let r = Rewards.all.first { $0.id == "rung-1000-crown" }!
        XCTAssertEqual(RewardReveal.unlockedFor(r), "1,000 positions trained")
    }
}
