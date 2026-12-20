import XCTest

/// Endgames on the Debug fixture (no backend): the screen opens on the list,
/// an ending shows its lesson and games, the first play-out has the intro
/// bubble, a stalemate gives up the win (the one-sentence fail panel), Retry
/// from the mistake, a move the bot answers, Take back, the opponent picker
/// and a lesson that ends in practice. Screenshots go to `PC_SHOT_DIR`.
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

    private func tapSquare(_ square: String, on board: XCUIElement, flipped: Bool = false) {
        let chars = Array(square)
        let file = Int(chars[0].asciiValue! - Character("a").asciiValue!)
        let rank = Int(String(chars[1]))!
        let x = (Double(file) + 0.5) / 8, y = (Double(8 - rank) + 0.5) / 8
        board.coordinate(withNormalizedOffset: CGVector(dx: flipped ? 1 - x : x, dy: flipped ? 1 - y : y)).tap()
    }

    private func waitFor(_ e: XCUIElement, _ timeout: TimeInterval = 30, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(e.waitForExistence(timeout: timeout), "missing \(e)", file: file, line: line)
    }

    private func waitUntil(_ timeout: TimeInterval = 45, _ check: @escaping () -> Bool) {
        let p = NSPredicate { _, _ in check() }
        expectation(for: p, evaluatedWith: nil)
        waitForExpectations(timeout: timeout)
    }

    /// Scrolls until it can be tapped.
    private func reach(_ e: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        for _ in 0..<12 where !(e.exists && e.isHittable) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(e.exists && e.isHittable, "can't reach \(e)", file: file, line: line)
    }

    func testListThemeFailRetryBotReplyAndTakeBack() throws {
        waitFor(el("endgames-title"))
        XCTAssertFalse(el("endgame-board").exists, "never straight into a game")
        XCTAssertTrue(el("endgames-own").exists)
        shot("01-list")

        // K+Q v K, from a game.
        let theme = el("endgame-theme-queenMate")
        reach(theme)
        theme.tap()
        waitFor(el("theme-lesson"))
        shot("02-theme")
        el("endgame-card").tap()
        waitFor(el("endgames-intro"))
        XCTAssertTrue(el("endgame-opponent").exists, "the bot can change before the first move")
        shot("03-intro")
        el("endgames-intro-go").tap()
        shot("04-playout-start")

        let board = el("endgame-board")
        // Let the reference eval land so the slip can name the winning move.
        sleep(3)
        // Qg6 stalemates: the win is gone.
        tapSquare("b1", on: board)
        tapSquare("g6", on: board)
        waitFor(el("slip-sentence"))
        XCTAssertEqual(el("playout-verdict").label, "Draw")
        let frame = board.frame
        sleep(1)
        shot("05-fail-panel")
        if el("slip-best").exists {
            el("slip-best").tap()
            shot("06-fail-best-move")
        }

        // Retry from the mistake, then a sound move the bot answers.
        el("endgame-retry").tap()
        waitFor(el("playout-status"))
        XCTAssertEqual(board.frame, frame, "the board never moves")
        tapSquare("b1", on: board)
        tapSquare("b7", on: board)
        // The bot is choosing (or has chosen) its reply.
        waitUntil {
            let fen = (board.value as? String) ?? ""
            return fen.split(separator: " ").dropFirst().first == "w" && !fen.hasPrefix("7k/8/5K2")
        }
        XCTAssertFalse(el("endgame-opponent").exists, "the bot can't change after the first move")
        shot("07-playout-vs-bot")

        // Take back: back to the start, opponent picker again.
        XCTAssertTrue(el("endgame-takeback").isEnabled)
        el("endgame-takeback").tap()
        waitUntil(10) { ((board.value as? String) ?? "").hasPrefix("7k/8/5K2/8/8/8/8/1Q6 w") }
        shot("08-after-take-back")

        // Back to the ending, then the list.
        el("endgame-close").tap()
        waitFor(el("theme-lesson"))
        el("top-back").tap()
        waitFor(el("endgames-title"))
    }

    func testOpponentPicker() throws {
        waitFor(el("endgame-opponent"))
        el("endgame-opponent").tap()
        waitFor(el("opponent-close"))
        shot("10-opponents")
        for _ in 0..<15 where !(el("opponent-stockfish").exists && el("opponent-stockfish").isHittable) { app.swipeDown() }
        shot("11-opponents-top")
        el("opponent-stockfish").tap()
        waitUntil(10) { self.el("endgame-opponent").label.contains("Stockfish, full strength") }
        shot("12-stockfish")
    }

    func testLessonEndsInPractice() throws {
        waitFor(el("endgames-title"))
        let theme = el("endgame-theme-philidor")
        reach(theme)
        theme.tap()
        waitFor(el("theme-lesson"))
        el("theme-lesson").tap()
        waitFor(el("endgame-lesson"))
        sleep(1)
        shot("20-lesson")

        // Hold the Philidor: position (board field) → the move to play.
        let line = [
            "4k3/R7/7r/3KP3/8/8/8/8": ("h6", "g6"), "4k3/R7/4P1r1/3K4/8/8/8/8": ("g6", "g1"),
            "4k3/R7/3KP3/8/8/8/8/6r1": ("g1", "d1"), "4k3/R7/4P3/4K3/8/8/8/3r4": ("d1", "e1"),
        ]
        let board = el("course-board")
        let deadline = Date().addingTimeInterval(90)
        while !el("course-next").exists, Date() < deadline {
            if el("course-continue").exists {
                el("course-continue").tap()
            } else if let (from, to) = line[String(((board.value as? String) ?? "").prefix { $0 != " " })] {
                tapSquare(from, on: board, flipped: true)
                tapSquare(to, on: board, flipped: true)
            }
            usleep(700_000)
        }
        waitFor(el("course-next"), 5)
        shot("21-lesson-done")
        el("course-next").tap()
        waitFor(el("playout-status"))
        sleep(1)
        shot("22-practice")
        el("endgames-intro-go").tap()
        el("endgame-close").tap()
        waitFor(el("theme-lesson"))
        XCTAssertTrue(el("theme-practice").isHittable)
        shot("23-theme-learned")
    }
}
