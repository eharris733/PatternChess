import XCTest

/// Endgames on the Debug fixture (no backend): the first visit starts the
/// easiest play-out under the intro bubble, a stalemate gives up the win
/// (the one-sentence fail panel), Retry from the mistake, a move the bot
/// answers, Take back, and the list. Screenshots go to `PC_SHOT_DIR`.
///
///   TEST_RUNNER_PC_SHOT_DIR=/tmp/shots xcodebuild test -scheme PatternChess \
///     -only-testing:PatternChessUITests/EndgamesFixtureUITests …
final class EndgamesFixtureUITests: XCTestCase {
    private var app: XCUIApplication!
    private var shotDir: String? { ProcessInfo.processInfo.environment["PC_SHOT_DIR"] }

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchEnvironment["PC_ENDGAMES_FIXTURE"] = "1"
        app.launchEnvironment["PC_RESET_ENDGAMES_INTRO"] = "1"
        app.launchEnvironment["PC_UI_TEST"] = "1"
        app.launch()
    }

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = shotDir {
            try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    private func el(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }

    private func tapSquare(_ square: String, on board: XCUIElement) {
        let chars = Array(square)
        let file = Int(chars[0].asciiValue! - Character("a").asciiValue!)
        let rank = Int(String(chars[1]))!
        board.coordinate(withNormalizedOffset: CGVector(dx: (Double(file) + 0.5) / 8, dy: (Double(8 - rank) + 0.5) / 8)).tap()
    }

    private func waitFor(_ e: XCUIElement, _ timeout: TimeInterval = 30, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(e.waitForExistence(timeout: timeout), "missing \(e)", file: file, line: line)
    }

    private func waitUntil(_ timeout: TimeInterval = 45, _ check: @escaping () -> Bool) {
        let p = NSPredicate { _, _ in check() }
        expectation(for: p, evaluatedWith: nil)
        waitForExpectations(timeout: timeout)
    }

    func testIntroFailRetryBotReplyTakeBackAndList() throws {
        // First visit: K+Q v K (the fewest pieces) under the bubble.
        let intro = el("endgames-intro")
        waitFor(intro)
        XCTAssertTrue(el("endgame-opponent").exists, "the bot is a menu before the first move")
        shot("01-intro")
        el("endgames-intro-go").tap()
        XCTAssertFalse(intro.exists)

        let board = el("endgame-board")
        // Let the reference eval land so the slip can name the winning move.
        sleep(3)
        // Qg6 stalemates: the win is gone.
        tapSquare("b1", on: board)
        tapSquare("g6", on: board)
        waitFor(el("slip-sentence"))
        XCTAssertEqual(el("playout-verdict").label, "Draw")
        shot("02-fail-panel")
        if el("slip-best").exists {
            el("slip-best").tap()
            shot("03-fail-best-move")
        }

        // Retry from the mistake, then a sound move the bot answers.
        el("endgame-retry").tap()
        waitFor(el("playout-status"))
        tapSquare("b1", on: board)
        tapSquare("b7", on: board)
        // The bot is choosing (or has chosen) its reply.
        waitUntil {
            let fen = (board.value as? String) ?? ""
            return fen.split(separator: " ").dropFirst().first == "w" && !fen.hasPrefix("7k/8/5K2")
        }
        XCTAssertFalse(el("endgame-opponent").exists, "the bot can't change after the first move")
        shot("04-playout-vs-bot")

        // Take back: back to the start, opponent menu again.
        XCTAssertTrue(el("endgame-takeback").isEnabled)
        el("endgame-takeback").tap()
        waitUntil(10) { ((board.value as? String) ?? "").hasPrefix("7k/8/5K2/8/8/8/8/1Q6 w") }
        shot("05-after-take-back")

        // Back to the list.
        el("endgame-close").tap()
        waitFor(el("endgames-title"))
        shot("06-list")
    }
}
