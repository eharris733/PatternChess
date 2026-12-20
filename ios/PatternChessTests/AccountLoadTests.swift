import XCTest
@testable import PatternChess

/// src/auth/accountLoad.test.ts, src/lib/accountOnboarding.ts, src/lib/returningPlayer.ts
/// and src/services/playerLookup.ts.
@MainActor
final class AccountLoadTests: XCTestCase {
    private struct Down: Error, Equatable { var why = "down" }
    private final class Reads: @unchecked Sendable {
        private let lock = NSLock()
        private var n = 0
        var count: Int { lock.withLock { n } }
        func next() -> Int { lock.withLock { n += 1; return n } }
    }
    private let fast: [Duration] = [.milliseconds(1), .milliseconds(1)]

    func testRetriesAFailedReadUntilItAnswers() async throws {
        let reads = Reads()
        var retries = 0
        let got = try await AccountLoad.readWithRetries(delays: fast, timeout: .seconds(2), onRetry: { retries += 1 }) {
            if reads.next() == 1 { throw Down() }
            return "profile"
        }
        XCTAssertEqual(got, "profile")
        XCTAssertEqual(reads.count, 2)
        XCTAssertEqual(retries, 1)
    }

    func testGivesUpAfterTheLastRetry() async {
        let reads = Reads()
        do {
            _ = try await AccountLoad.readWithRetries(delays: fast, timeout: .seconds(2)) { () -> String in
                _ = reads.next()
                throw Down()
            }
            XCTFail("should throw")
        } catch { XCTAssertEqual(error as? Down, Down()) }
        XCTAssertEqual(reads.count, 3)
    }

    func testCountsAReadThatNeverAnswersAsFailed() async {
        let reads = Reads()
        do {
            _ = try await AccountLoad.readWithRetries(delays: fast, timeout: .milliseconds(20)) { () -> String in
                _ = reads.next()
                try await Task.sleep(for: .seconds(60))
                return "late"
            }
            XCTFail("should throw")
        } catch { XCTAssertTrue(error is AccountLoad.Timeout) }
        XCTAssertEqual(reads.count, 3)
    }

    func testStopsAtOnceForAnErrorNoRetryCanFixOrOnceCancelled() async {
        let reads = Reads()
        let gone = APIError(status: 400, code: "no_user", message: "gone")
        for cancelled in [false, true] {
            do {
                _ = try await AccountLoad.readWithRetries(
                    delays: fast, timeout: .seconds(2), giveUp: { !cancelled && AccountLoad.isOrphan($0) }, cancelled: { cancelled }
                ) { () -> String in
                    _ = reads.next()
                    throw gone
                }
                XCTFail("should throw")
            } catch { XCTAssertEqual(error as? APIError, gone) }
        }
        XCTAssertEqual(reads.count, 2)
    }

    private func defaults() -> UserDefaults {
        let name = "account-load-\(UUID().uuidString)"
        let d = UserDefaults(suiteName: name)!
        addTeardownBlock { d.removePersistentDomain(forName: name) }
        return d
    }

    func testQuestionsAreDoneWithAnAnswerOrOnceThePlanWasReached() {
        let d = defaults()
        XCTAssertFalse(AccountQuestions.done("a", hasAnswers: false, d))
        XCTAssertTrue(AccountQuestions.done("a", hasAnswers: true, d))
        AccountQuestions.markDone("a", d)
        XCTAssertTrue(AccountQuestions.done("a", hasAnswers: false, d))
        XCTAssertFalse(AccountQuestions.done("b", hasAnswers: false, d))
    }

    func testAReturningPlayerIsKnownUntilTheAccountIsDeleted() {
        let d = defaults()
        XCTAssertFalse(ReturningPlayer.known(d))
        ReturningPlayer.mark(d)
        XCTAssertTrue(ReturningPlayer.known(d))
        ReturningPlayer.forget(d)
        XCTAssertFalse(ReturningPlayer.known(d))
    }

    func testALookupIsMadeOncePerNameAndAFailureIsForgotten() async {
        let cache = LookupCache<Int> { $0 > 0 }
        let reads = Reads()
        let key = LookupCache<Int>.key("lichess", " Magnus ")
        XCTAssertEqual(key, LookupCache<Int>.key("lichess", "magnus"))
        async let a = cache.value(key) { reads.next() }
        async let b = cache.value(key) { reads.next() }
        let both = await [a, b]
        XCTAssertEqual(both, [1, 1])
        XCTAssertEqual(reads.count, 1)
        let failed = await cache.value("x") { 0 }
        let again = await cache.value("x") { 5 }
        XCTAssertEqual([failed, again], [0, 5])
    }

    func testOnlyATimeControlWithNoGamesIsOff() {
        let rows = [
            TimeControlRating(tc: .bullet, rating: nil, games: 0),
            TimeControlRating(tc: .blitz, rating: 1500, games: 40),
        ]
        XCTAssertTrue(OnboardingPicks.isEmpty(rows[0], in: rows))
        XCTAssertFalse(OnboardingPicks.isEmpty(rows[1], in: rows))
        // Nothing known, or no games anywhere: every tile works.
        let unknown = PlayerLookup.unknownTimeControls(.lichess)
        XCTAssertFalse(OnboardingPicks.isEmpty(unknown[0], in: unknown))
        XCTAssertFalse(OnboardingPicks.isEmpty(rows[0], in: [rows[0]]))
    }

    func testTheChesscomHistogramStartsAtOrAbove100() {
        let pool = RatingTargetMath.chesscomPool(.blitz)
        XCTAssertEqual(RatingTargetMath.histogramStart(pool, rangeMin: 1200), 100)
        XCTAssertEqual(RatingTargetMath.formatTopPercent(RatingTargetMath.topPercent(RatingTargetMath.chesscomPool(.rapid), 1000)), "21")
    }

    func testALeaderboardRowReadsItsTitle() throws {
        let json = #"{"rank":1,"label":"x","value":3,"isMe":false,"flair":null,"supporter":null,"avatar":null,"title":"NM"}"#
        let row = try JSONDecoder().decode(LeaderboardRow.self, from: Data(json.utf8))
        XCTAssertEqual(row.title, "NM")
        let old = #"{"rank":1,"label":"x","value":3,"isMe":false}"#
        XCTAssertNil(try JSONDecoder().decode(LeaderboardRow.self, from: Data(old.utf8)).title)
    }
}
