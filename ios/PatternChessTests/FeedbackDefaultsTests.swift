import XCTest
@testable import PatternChess

/// Mirrors src/lib/feedbackDefaults.test.ts and src/auth/profileFreshness.test.ts,
/// plus the drill's post-miss autoplay (useLineAutoplay's rules).
@MainActor
final class FeedbackDefaultsTests: XCTestCase {
    // MARK: feedbackDefaultsForRating

    func testEveryHelpIsOnUnder1500() {
        XCTAssertEqual(FeedbackDefaults.forRating(1499), .init(autoplayRefutation: true, showAnswerOnMiss: true, revealBeforeSolve: true))
        XCTAssertTrue(FeedbackDefaults.forRating(800).helpOn)
    }

    func testEveryHelpIsOffFrom1500() {
        XCTAssertEqual(FeedbackDefaults.forRating(1500), .init(autoplayRefutation: false, showAnswerOnMiss: false, revealBeforeSolve: false))
        XCTAssertFalse(FeedbackDefaults.forRating(2200).helpOn)
        XCTAssertTrue(FeedbackDefaults.forHelp(true).helpOn)
        XCTAssertFalse(FeedbackDefaults.forHelp(false).autoplayRefutation)
    }

    // MARK: ratingFromPerfs

    func testLookupRatingIsTheMostPlayedCategory() {
        XCTAssertEqual(FeedbackDefaults.rating(fromPerfs: [.init(rating: 1700, games: 12), .init(rating: 1350, games: 400)]), 1350)
        XCTAssertNil(FeedbackDefaults.rating(fromPerfs: []))
        XCTAssertNil(FeedbackDefaults.rating(fromPerfs: [.init(rating: 0, games: 3)]))
    }

    // MARK: ratingFromGames

    private func g(_ tc: String, _ r: Int?, rated: Bool? = true) -> (timeControl: String?, userRating: Int?, rated: Bool?) {
        (tc, r, rated)
    }

    func testGamesRatingIsTheMedianOfTheMostPlayedTimeControl() {
        let games = [g("600+0", 1400), g("900+10", 1450), g("600+5", 1500), g("180+0", 1900), g("300+0", 1950)]
        XCTAssertEqual(FeedbackDefaults.rating(fromGames: games), 1450)
        XCTAssertEqual(FeedbackDefaults.rating(fromGames: [g("180+2", 1400), g("180+2", 1600)]), 1500)
    }

    func testGamesRatingPrefersRatedGames() {
        XCTAssertEqual(FeedbackDefaults.rating(fromGames: [g("60+0", 900, rated: false), g("60+0", 950, rated: false), g("600+0", 1600)]), 1600)
        XCTAssertEqual(FeedbackDefaults.rating(fromGames: [g("60+0", 900, rated: false)]), 900)
        XCTAssertNil(FeedbackDefaults.rating(fromGames: []))
        XCTAssertNil(FeedbackDefaults.rating(fromGames: [g("600+0", nil), g("-", 1500)]))
    }

    // MARK: ProfileFreshness (the Casual → Regular bug)

    func testAReadThatStartedBeforeAWriteIsDropped() {
        var f = ProfileFreshness()
        let staleRead = f.beginRead()   // onboarding refresh leaves (row says Regular)
        f.beginWrite()                  // player picks Casual
        XCTAssertFalse(f.canApply(staleRead), "a read in flight while the write is pending")
        f.endWrite()
        XCTAssertFalse(f.canApply(staleRead), "the stale Regular row lands after the write")
        XCTAssertTrue(f.canApply(f.beginRead()), "a read after the write applies")
    }

    func testAReadDuringAPendingWriteIsDropped() {
        var f = ProfileFreshness()
        f.beginWrite()
        let read = f.beginRead()
        XCTAssertFalse(f.canApply(read))
        f.endWrite()
        XCTAssertTrue(f.canApply(f.beginRead()))
    }

    func testApplyingAGoalsPatchChangesThePlanAtOnce() throws {
        let row = try JSONDecoder().decode(ProfileRow.self, from: Data(#"{"id":"u1","commitment_level":"regular","daily_positions_goal":10,"daily_games_goal":1}"#.utf8))
        let casual = DailyGoal.goalsFor(.casual)
        let next = row.applying([
            .commitmentLevel: .string("casual"),
            .dailyPositionsGoal: .int(casual.positionsPerDay),
            .dailyGamesGoal: .int(casual.gamesPerDay),
            .autoplayRefutation: .bool(false),
        ])
        let goals = DailyGoal.dailyGoalsFromJson(commitmentLevel: next.commitmentLevel, dailyPositionsGoal: next.dailyPositionsGoal, dailyGamesGoal: next.dailyGamesGoal)
        XCTAssertEqual(goals.level, .casual)
        XCTAssertEqual(goals.positionsPerDay, 5)
        XCTAssertEqual(next.autoplayRefutation, false)
    }

    // MARK: Post-miss autoplay

    /// Scholar's-mate-ish position: White to move, Qxf7# is the answer; the
    /// game move h3 is refuted by a stored line.
    private func session(autoplay: Bool, showAnswer: Bool) throws -> DrillSession {
        let json = #"""
        {"id":"b1","fen":"r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
         "move_number":4,"played_move":"h2h3","side_to_move":"white","kind":"tactic",
         "correct_moves":[{"move":"h5f7"}],
         "solution_line":{"pv":["h5f7"],"playedPv":["f6h5","g1f3"]}}
        """#
        let item = try JSONDecoder().decode(BlunderRow.self, from: Data(json.utf8))
        let s = DrillSession(items: [item], recorder: nil)
        s.useEngine = false
        s.autoplayRefutation = autoplay
        s.showAnswerOnMiss = showAnswer
        return s
    }

    func testAMissAutoplaysTheRefutationThenShowsTheAnswer() async throws {
        let s = try session(autoplay: true, showAnswer: true)
        s.play(UCIMove("h2h3")!)
        XCTAssertEqual(s.phase, .incorrect)
        XCTAssertTrue(s.autoplaying)
        XCTAssertNotNil(s.solutionText, "the line text shows while the board plays")
        // 2 refutation plies + start + 1 solution ply + the closing beat, 700 ms each.
        try await Task.sleep(nanoseconds: 4_200_000_000)
        XCTAssertFalse(s.autoplaying)
        XCTAssertEqual(s.arrows.first?.from, "h5", "ends on the answer arrow")
    }

    func testSkipStopsTheLineAndRetryClearsIt() throws {
        let s = try session(autoplay: true, showAnswer: false)
        s.play(UCIMove("h2h3")!)
        XCTAssertTrue(s.autoplaying)
        s.skipAutoplay()
        XCTAssertFalse(s.autoplaying)
        s.retry()
        XCTAssertEqual(s.phase, .solving)
        XCTAssertEqual(s.fen, s.current?.fen)
    }

    func testAutoplayOffShowsTheAnswerAtOnce() throws {
        let s = try session(autoplay: false, showAnswer: true)
        s.play(UCIMove("h2h3")!)
        XCTAssertFalse(s.autoplaying)
        XCTAssertEqual(s.arrows.first?.from, "h5")
    }
}
