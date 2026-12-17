import XCTest
@testable import PatternChess

/// What onboarding says about a player has to be true: the scan's verdict, the
/// tiles, the headlines, and "no such player" versus "couldn't ask".
@MainActor
final class OnboardingLogicTests: XCTestCase {
    // MARK: Scan

    private func state(positions: Int = 0, games: Int = 0, done: Bool = true, failed: Bool = false, found: Int = 0, unreachable: Bool = false) -> FirstScan.State {
        FirstScan.state(
            .init(positions: positions, maxSwing: 10, gamesAnalyzed: games, importDone: done, sinceFirst: nil),
            importFailed: failed, gamesFound: found, queueUnreachable: unreachable
        )
    }

    func testScanKeepsGoingUntilTheImportEnds() {
        XCTAssertEqual(state(done: false), .scanning)
        XCTAssertEqual(state(games: 2, done: false, found: 20), .scanning)
    }

    func testScanIsReadyOnceThereIsSomethingToTrain() {
        XCTAssertEqual(state(positions: 1, games: 3, done: false), .ready)
        XCTAssertEqual(state(positions: 1, games: 1), .ready)
        XCTAssertEqual(state(positions: 1, games: 1, failed: true), .ready, "a later failure doesn't hide what was found")
    }

    func testAFailedImportNeverSaysThePlayerIsClean() {
        XCTAssertEqual(state(failed: true), .failed)
        XCTAssertEqual(state(games: 5, found: 5, unreachable: true), .failed)
    }

    func testNoGamesAndNoBlundersAreDifferentAnswers() {
        XCTAssertEqual(state(), .noGames)
        XCTAssertEqual(state(games: 5, found: 5), .clean)
    }

    func testTallyCountsPhasesAndOnlyThePlayersOwnMissedMates() {
        var t = ScanTally()
        t.add(phase: "opening", evalBefore: 30)
        t.add(phase: "middlegame", evalBefore: Showcase.mateEvalAbs)
        t.add(phase: "endgame", evalBefore: -Showcase.mateEvalAbs)
        t.add(phase: nil, evalBefore: nil)
        XCTAssertEqual([t.opening, t.middlegame, t.endgame, t.missedMates], [1, 1, 1, 1])
        XCTAssertEqual(t.total, 3)
    }

    // MARK: Headlines

    func testResultsHeadlineOnlyClaimsWhatThisRunCounted() {
        XCTAssertEqual(ResultsStep.headline(found: 23, queued: 23, games: 40), "23 blunders in 40 games")
        XCTAssertEqual(ResultsStep.headline(found: 1, queued: 1, games: 1), "1 blunder in 1 game")
        XCTAssertEqual(ResultsStep.headline(found: 2, queued: 9, games: 3), "9 blunders to fix", "reopened mid-way")
    }

    func testTheWallNamesThePlanAndWhatIsWaiting() {
        XCTAssertEqual(
            GuestSignupWall.line(attempted: 5, target: "1870 blitz", waiting: 12, analyzing: false),
            "You're 5 blunders into your plan to 1870 blitz. 12 more blunders are waiting in your games."
        )
        XCTAssertEqual(
            GuestSignupWall.line(attempted: 1, target: nil, waiting: 1, analyzing: true),
            "You're 1 blunder into your plan. 1 more blunder found in your games so far."
        )
        XCTAssertEqual(
            GuestSignupWall.line(attempted: 0, target: nil, waiting: 0, analyzing: false),
            "Keep everything you've trained. Your games have plenty more."
        )
    }

    func testTheSavedNoteCountsTodaysBlunders() {
        XCTAssertEqual(ResumedToast.line(done: 5, goal: 10), "Saved. 5 of 10 blunders done today. Here's the next one.")
        XCTAssertEqual(ResumedToast.line(done: 10, goal: 10), "Saved. Today's blunders are done.")
    }

    // MARK: Routing

    func testOnlyNewPlayersSeeOnboarding() {
        XCTAssertTrue(SignedInRoot.needsOnboarding(gameCount: 0, hasLinkedAccount: false))
        XCTAssertTrue(SignedInRoot.needsOnboarding(gameCount: 0, hasLinkedAccount: true))
        XCTAssertFalse(SignedInRoot.needsOnboarding(gameCount: 12, hasLinkedAccount: false))
        XCTAssertFalse(SignedInRoot.needsOnboarding(gameCount: nil, hasLinkedAccount: true), "the count failed to load")
        XCTAssertTrue(SignedInRoot.needsOnboarding(gameCount: nil, hasLinkedAccount: false))
    }

    // MARK: Lookup

    private func lookup(status: Int?, body: String = "{}", on platform: ChessPlatform = .lichess) async -> PlayerLookup.Outcome {
        StubProtocol.reply = status.map { ($0, body) }
        URLProtocol.registerClass(StubProtocol.self)
        defer { URLProtocol.unregisterClass(StubProtocol.self) }
        return await PlayerLookup.fetch("someone", on: platform)
    }

    func testOnlyA404SaysThereIsNoSuchPlayer() async {
        for platform in ChessPlatform.allCases {
            var got = await lookup(status: 404, on: platform)
            XCTAssertEqual(got, .notFound)
            got = await lookup(status: 429, on: platform)
            XCTAssertEqual(got, .unavailable)
            got = await lookup(status: 503, on: platform)
            XCTAssertEqual(got, .unavailable)
            got = await lookup(status: nil, on: platform)
            XCTAssertEqual(got, .unavailable, "offline")
        }
    }

    func testAFoundPlayerShowsOnlyRatingsTheyHavePlayedFor() async {
        let got = await lookup(status: 200, body: #"{"username":"Someone","count":{"all":40},"perfs":{"blitz":{"rating":1700,"games":40},"rapid":{"rating":1500,"games":0}}}"#)
        XCTAssertEqual(got.player?.username, "Someone")
        XCTAssertEqual(got.player?.games, 40)
        XCTAssertEqual(got.player?.ratings.map(\.label), ["Blitz"])
    }

    // MARK: Games list wording

    private func game(_ result: String, color: String = "white") -> GameRow {
        try! JSONDecoder().decode(GameRow.self, from: Data(#"{"id":"g","result":"\#(result)","user_color":"\#(color)"}"#.utf8))
    }

    func testResultsReadAsWords() {
        XCTAssertEqual(GameOutcome.text(game("resigned")), "Lost by resignation")
        XCTAssertEqual(GameOutcome.text(game("win")), "Won")
        XCTAssertEqual(GameOutcome.text(game("0-1", color: "black")), "Won")
        XCTAssertEqual(GameOutcome.text(game("0-1")), "Lost")
        XCTAssertEqual(GameOutcome.text(game("1/2-1/2")), "Draw")
        XCTAssertNil(GameOutcome.text(game("*")))
    }

    func testTimeControlsReadAsMinutes() {
        XCTAssertEqual(TimeControlBucket.describe("180"), "Blitz 3+0")
        XCTAssertEqual(TimeControlBucket.describe("900+10"), "Rapid 15+10")
        XCTAssertEqual(TimeControlBucket.describe("30"), "Bullet 0.5+0")
        XCTAssertEqual(TimeControlBucket.describe("1/259200"), "Daily")
        XCTAssertNil(TimeControlBucket.describe("-"))
        XCTAssertNil(TimeControlBucket.describe(nil))
    }
}

/// Answers every request with `reply`, or a connection error when it's nil.
private final class StubProtocol: URLProtocol {
    nonisolated(unsafe) static var reply: (Int, String)?
    override class func canInit(with request: URLRequest) -> Bool {
        ["lichess.org", "api.chess.com"].contains(request.url?.host ?? "")
    }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let (status, body) = Self.reply else {
            client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
            return
        }
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

/// The GPL has to ship with the app, whole.
final class LicenceTextTests: XCTestCase {
    func testTheWholeLicenceShips() {
        let text = LicenceTextView.load()
        XCTAssertEqual(text.first, "GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007")
        XCTAssertTrue(text.contains { $0.contains("END OF TERMS AND CONDITIONS") })
    }
}
