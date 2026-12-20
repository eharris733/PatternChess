import XCTest
@testable import PatternChess

/// The onboarding questions, ported from the web's tests
/// (src/services/playerRatings.test.ts, src/lib/ratingTarget.test.ts,
/// src/lib/planBuild.test.ts): same inputs, same answers.
@MainActor
final class OnboardingQuestionsTests: XCTestCase {
    private let ratings: [TimeControlRating] = [
        .init(tc: .bullet, rating: 1807, games: 7484),
        .init(tc: .blitz, rating: 1765, games: 12034),
        .init(tc: .rapid, rating: 1837, games: 968),
        .init(tc: .classical, rating: nil, games: 0),
    ]

    // MARK: Time controls

    func testPreSelectsTheMostPlayedTimeControl() {
        XCTAssertEqual(OnboardingPicks.defaultPicks(ratings), [.blitz])
        XCTAssertEqual(OnboardingPicks.defaultPicks([.init(tc: .rapid, rating: nil, games: 0)]), [])
        XCTAssertEqual(OnboardingPicks.defaultPicks([.init(tc: .bullet, rating: 1, games: 5), .init(tc: .blitz, rating: 1, games: 5)]), [.bullet],
                       "a tie goes to the first tile, like the web's stable sort")
    }

    func testTheTargetQuestionIsAboutTheMostPlayedPick() {
        XCTAssertEqual(OnboardingPicks.mainTimeControl(ratings, [.rapid, .bullet]), .bullet)
        XCTAssertEqual(OnboardingPicks.mainTimeControl([], [.rapid]), .rapid)
        XCTAssertNil(OnboardingPicks.mainTimeControl(ratings, []))
    }

    func testChessComsRapidTileImportsItsLongGamesToo() {
        XCTAssertEqual(OnboardingPicks.importTimeControls(.chesscom, [.rapid]), [.rapid, .classical])
        XCTAssertEqual(OnboardingPicks.importTimeControls(.lichess, [.rapid]), [.rapid])
        XCTAssertEqual(OnboardingPicks.timeControls(for: .chesscom), [.bullet, .blitz, .rapid])
        XCTAssertEqual(OnboardingPicks.timeControls(for: .lichess), [.bullet, .blitz, .rapid, .classical])
    }

    func testNoRatingSkipsTheTargetQuestion() {
        XCTAssertEqual(OnboardingPicks.stepAfterTimeControls(ratings, [.blitz]), .target)
        XCTAssertEqual(OnboardingPicks.stepAfterTimeControls(ratings, [.classical]), .minutes)
        XCTAssertEqual(OnboardingPicks.currentRating(ratings, [.rapid, .blitz]), 1765)
    }

    func testThePickedTimeControlsGoOnTheProfileAsRatedGames() {
        let patch = ImportDefaults.onboardingPatch(timeControls: [.blitz])
        guard case .bool(true)?? = patch[.preferredRatedOnly], case .array(let tcs)?? = patch[.preferredTimeControls] else {
            return XCTFail("rated-only and the time controls")
        }
        XCTAssertEqual(tcs.count, 1)
        guard case .array(let defaults)?? = ImportDefaults.onboardingPatch(timeControls: [])[.preferredTimeControls] else { return XCTFail() }
        XCTAssertEqual(defaults.count, ImportDefaults.timeControls.count, "nothing picked keeps the defaults")
    }

    // MARK: Target rating

    func testNormalQuantileInvertsNormalCdf() {
        for p in [0.05, 0.3, 0.5, 0.788, 0.99] {
            XCTAssertEqual(RatingTargetMath.normalCdf(RatingTargetMath.normalQuantile(p)), p, accuracy: 1e-5)
        }
    }

    func testThePoolIsPinnedAtThePlayersOwnPercentile() {
        // Lichess: 1765 blitz beats 78.8% of players, so about 21% are at or above it.
        let pool = RatingTargetMath.pool(rating: 1765, percentile: 78.8, tc: .blitz)
        XCTAssertEqual(RatingTargetMath.topPercent(pool, 1765), 21.2, accuracy: 0.05)
        XCTAssertLessThan(RatingTargetMath.topPercent(pool, 1950), RatingTargetMath.topPercent(pool, 1765))
        XCTAssertGreaterThanOrEqual(RatingTargetMath.topPercent(pool, 3400), 0.1)
    }

    func testSmallSharesKeepADecimal() {
        XCTAssertEqual(RatingTargetMath.formatTopPercent(12.4), "12")
        XCTAssertEqual(RatingTargetMath.formatTopPercent(0.43), "0.4")
    }

    func testTheSliderStarts100AboveUpTo700Above() {
        let r = RatingTargetMath.range(current: 1764)
        XCTAssertEqual([r.min, r.max, r.start], [1760, 2460, 1860])
    }

    func testTheHistogramPeaksAtThePoolCentre() {
        let bars = RatingTargetMath.histogram(.init(mean: 1500, spread: 300), from: 900, to: 2100, buckets: 12)
        let top = bars.max { $0.height < $1.height }!
        XCTAssertLessThanOrEqual(abs(top.rating - 1500), 50)
    }

    // MARK: Building the plan

    private func input(_ phase: PlanBuild.Phase, fetched: Int = 20, at: Int = 0, found: Int = 0) -> PlanBuild.Input {
        .init(phase: phase, fetched: fetched, analyzeIndex: at, blundersFound: found)
    }

    func testThePercentReaches100OnlyWithAPosition() {
        XCTAssertEqual(PlanBuild.percent(input(.idle, fetched: 0)), 0)
        XCTAssertEqual(PlanBuild.percent(input(.fetching, fetched: 10)), 21)
        XCTAssertEqual(PlanBuild.percent(input(.analyzing)), 40)
        XCTAssertEqual(PlanBuild.percent(input(.analyzing, at: 3)), 75)
        // Clean games: still moving, never full.
        XCTAssertEqual(PlanBuild.percent(input(.analyzing, at: 6)), 80)
        XCTAssertEqual(PlanBuild.percent(input(.analyzing, at: 90)), 95)
        XCTAssertEqual(PlanBuild.percent(input(.analyzing, at: 3, found: 2)), 100)
        XCTAssertEqual(PlanBuild.percent(input(.done, at: 20)), 100)
    }

    func testAStallNamesTheSlowPartOnlyAfterTheWindow() {
        let fetching = input(.fetching, fetched: 0)
        XCTAssertNil(PlanBuild.stall(fetching, secondsSinceChange: PlanBuild.stallSeconds - 1))
        XCTAssertEqual(PlanBuild.stall(fetching, secondsSinceChange: PlanBuild.stallSeconds), .site)
        XCTAssertEqual(PlanBuild.stall(input(.analyzing, fetched: 0), secondsSinceChange: PlanBuild.stallSeconds), .engine)
        XCTAssertNil(PlanBuild.stall(input(.done, fetched: 0), secondsSinceChange: PlanBuild.stallSeconds))
    }

    func testWhatWasPickedComesFirstInItsOrder() {
        XCTAssertEqual(PlanBuild.order([]), [.train, .openings, .endgames, .lesson, .play])
        XCTAssertEqual(PlanBuild.order([.endgames]), [.endgames, .train, .openings, .lesson, .play])
        XCTAssertEqual(PlanBuild.order([.openings, .endgames]), [.openings, .endgames, .train, .lesson, .play])
        XCTAssertEqual(PlanBuild.order([.tactics, .endgames, .openings]), [.train, .endgames, .openings, .lesson, .play])
        XCTAssertEqual(PlanBuild.order([.tactics, .converting]), [.train, .openings, .endgames, .lesson, .play])
    }

    func testThePlanRowsFollowTheMinutesAndTheFocus() {
        let rows = PlanBuild.rows(level: .regular, focus: [.endgames])
        XCTAssertEqual(rows.map(\.id), ["endgames", "blunders", "openings", "play"])
        XCTAssertEqual(rows.map(\.detail), ["2 endgames", "10 blunders", "3 opening reviews", "1 game"])
        let prodigy = PlanBuild.rows(level: .obsessed, focus: [])
        XCTAssertEqual(prodigy.map(\.detail), ["20 blunders", "5 opening reviews", "2 endgames", "2 games"])
        XCTAssertEqual(PlanBuild.rows(level: .casual, focus: []).first?.detail, "5 blunders")
    }

    // MARK: Saving the answers

    func testTheAnswersMatchTheWebsShape() throws {
        let patch = OnboardingAnswers.patch(level: .serious, target: 1870, main: .blitz, from: 1765, focus: [.endgames, .tactics])
        let data = try JSONEncoder().encode(RPCValue.object(Dictionary(uniqueKeysWithValues: patch.map { ($0.key.rawValue, $0.value) })))
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(json["commitment_level"] as? String, "serious")
        XCTAssertEqual(json["daily_positions_goal"] as? Int, 15)
        XCTAssertEqual(json["daily_games_goal"] as? Int, 1)
        let answers = try XCTUnwrap(json["onboarding_answers"] as? [String: Any])
        XCTAssertEqual(answers["v"] as? Int, 1)
        XCTAssertEqual(answers["focus"] as? [String], ["endgames", "tactics"])
        let target = try XCTUnwrap(answers["target"] as? [String: Any])
        XCTAssertEqual(target["tc"] as? String, "blitz")
        XCTAssertEqual(target["rating"] as? Int, 1870)
        XCTAssertEqual(target["from"] as? Int, 1765)

        let skipped = OnboardingAnswers.patch(level: .regular, target: nil, main: .blitz, from: nil, focus: [])
        let skippedData = try JSONEncoder().encode(RPCValue.object(Dictionary(uniqueKeysWithValues: skipped.map { ($0.key.rawValue, $0.value) })))
        let skippedJson = try XCTUnwrap(JSONSerialization.jsonObject(with: skippedData) as? [String: Any])
        XCTAssertEqual(skippedJson["onboarding_answers"] as? [String: Int], ["v": 1])
    }

    // MARK: The store

    private func freshDefaults() -> UserDefaults {
        let name = "onboarding-tests-\(UUID().uuidString)"
        let d = UserDefaults(suiteName: name)!
        d.removePersistentDomain(forName: name)
        return d
    }

    func testANewUsernameStartsOnTheTimeControlsWithTheMostPlayedPicked() {
        let defaults = freshDefaults()
        let store = OnboardingStore(defaults: defaults)
        store.begin(.lichess, PlayerLookup(username: "Maia1", ratings: [], games: 10, timeControls: ratings))
        XCTAssertEqual(store.state?.step, .tc)
        XCTAssertEqual(store.state?.picked, [.blitz])
        XCTAssertTrue(store.inProgress(for: "maia1"))
        XCTAssertFalse(store.inProgress(for: "someone-else"))

        store.update { $0.target = 1870 }
        XCTAssertEqual(store.targetLine, "1870 blitz")
        // A relaunch reads the same answers back.
        XCTAssertEqual(OnboardingStore(defaults: defaults).state, store.state)

        store.update { $0.finished = true }
        XCTAssertFalse(store.inProgress(for: "maia1"))
        store.clear()
        XCTAssertNil(OnboardingStore(defaults: defaults).state)
    }

    func testStartingWithBlundersMarksTheDrillWalkthroughPending() {
        let defaults = freshDefaults()
        OnboardingStore(defaults: defaults).markWalkthroughPending()
        XCTAssertEqual(defaults.string(forKey: "pc:drill-walkthrough"), "pending")
    }

    func testAPlayerWithNoRatingsStillGetsEveryTile() {
        let store = OnboardingStore(defaults: freshDefaults())
        store.begin(.chesscom, PlayerLookup(username: "x", ratings: [], games: nil))
        XCTAssertEqual(store.state?.ratings.map(\.tc), [.bullet, .blitz, .rapid])
        XCTAssertEqual(store.state?.picked, [])
    }
}
