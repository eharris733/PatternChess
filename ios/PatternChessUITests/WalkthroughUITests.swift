import XCTest

/// Drives the app against a local backend (scripts/dev-api.sh with
/// AUTH_TEST_MODE=1) and saves a screenshot per screen.
///
///   TEST_RUNNER_PC_API_BASE_URL=http://localhost:8790 \
///   TEST_RUNNER_PC_DEV_EMAIL=… TEST_RUNNER_PC_DEV_PASSWORD=… \
///   TEST_RUNNER_PC_SHOT_DIR=/path/for/pngs \
///   xcodebuild test -scheme PatternChess -only-testing:PatternChessUITests …
final class WalkthroughUITests: XCTestCase {
    private var app: XCUIApplication!
    private var shotDir: String? { ProcessInfo.processInfo.environment["PC_SHOT_DIR"] }

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        let env = ProcessInfo.processInfo.environment
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD"] {
            if let v = env[key] { app.launchEnvironment[key] = v }
        }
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

    private func wait(_ element: XCUIElement, _ timeout: TimeInterval = 20, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: timeout), "missing \(element)", file: file, line: line)
    }

    /// Debug builds render "<answer>|<wrong legal move>" in a hidden label.
    private var debugAnswer: String { app.staticTexts["debug-answer"].firstMatch.label }

    /// Every tab stays mounted (hidden ones at opacity 0), so pick the visible match.
    private func hittable(_ id: String) -> XCUIElement? {
        app.descendants(matching: .any).matching(identifier: id).allElementsBoundByIndex.first { $0.exists && $0.isHittable }
    }

    /// Tap from-square then to-square on the board.
    private func play(_ uci: String, on board: XCUIElement) {
        let fen = board.value as? String ?? ""
        let black = fen.split(separator: " ").dropFirst().first == "b"
        func point(_ sq: Substring) -> XCUICoordinate {
            let file = Int(sq.first!.asciiValue! - Character("a").asciiValue!)
            let rank = Int(String(sq.last!))!
            let col = black ? 7 - file : file
            let row = black ? rank - 1 : 8 - rank
            return board.coordinate(withNormalizedOffset: CGVector(dx: (Double(col) + 0.5) / 8, dy: (Double(row) + 0.5) / 8))
        }
        let chars = Array(uci)
        point(Substring(String(chars[0...1]))).tap()
        point(Substring(String(chars[2...3]))).tap()
    }

    func testOpeningIntroThenSolve() throws {
        let review = app.buttons["plan-action-openings"]
        wait(review, 40)
        review.tap()
        let skip = app.buttons["drill-skip-intro"]
        if skip.waitForExistence(timeout: 15) {
            sleep(1)
            shot("30-opening-intro")
            skip.tap()
        }
        let board = app.otherElements["drill-board"].firstMatch
        wait(board)
        sleep(1)
        shot("31-opening-solve")
        let answer = debugAnswer.split(separator: "|").first.map(String.init) ?? ""
        XCTAssertFalse(answer.isEmpty)
        play(answer, on: board)
        wait(app.buttons["drill-next"], 10)
        sleep(1)
        shot("32-opening-correct")
        app.buttons["drill-close"].tap()
    }

    /// The Play tab: the ladder, a real Maia reply through lc0, resigning records the game.
    func testBotGame() throws {
        let tab = app.buttons["tab-play"]
        wait(tab, 40)
        tab.tap()
        let pawnguin = app.buttons["bot-pawnguin"]
        wait(pawnguin, 30)
        sleep(1)
        shot("50-play-ladder")
        pawnguin.tap()
        let start = app.buttons["bot-start"]
        wait(start)
        shot("51-bot-intro")
        start.tap()
        let board = app.otherElements["bot-board"].firstMatch
        wait(board, 20)
        play("e2e4", on: board)
        // Maia answers: Black to move no more.
        let replied = NSPredicate { _, _ in ((board.value as? String) ?? "").split(separator: " ").dropFirst().first == "w" }
        expectation(for: replied, evaluatedWith: nil)
        waitForExpectations(timeout: 30)
        sleep(1)
        shot("52-bot-game")
        app.buttons["bot-resign"].tap()
        wait(app.staticTexts["bot-result"], 10)
        wait(app.buttons["bot-review"], 20)
        shot("53-bot-result")
        // The result is a popup over the board: close it, bring it back.
        app.buttons["bot-see-board"].tap()
        let reopen = app.buttons["bot-show-result"]
        wait(reopen, 5)
        XCTAssertFalse(app.buttons["bot-review"].exists)
        shot("54-bot-final-board")
        reopen.tap()
        wait(app.buttons["bot-review"], 5)
    }

    /// The question-led review: five calls, then the summary with accuracy.
    func testGameQuiz() throws {
        let tab = app.buttons["tab-games"]
        wait(tab, 40)
        tab.tap()
        sleep(3)
        app.segmentedControls.buttons["With mistakes"].tap()
        sleep(1)
        // The third game: the first ones may already be reviewed (they open on the summary).
        let rows = app.descendants(matching: .any).matching(identifier: "game-row").allElementsBoundByIndex.filter { $0.exists && $0.isHittable }
        let row = try XCTUnwrap(rows.count > 2 ? rows[2] : rows.last)
        row.tap()
        let quiz = app.buttons["game-quiz"]
        wait(quiz, 20)
        quiz.tap()
        shot("60-review-preparing")
        // A question, or the summary for a game reviewed before.
        let ready = NSPredicate { _, _ in
            self.app.staticTexts["review-prompt"].exists || self.app.staticTexts["review-score"].exists
        }
        let readyExp = expectation(for: ready, evaluatedWith: nil)
        if XCTWaiter().wait(for: [readyExp], timeout: 180) != .completed {
            shot("61-review-timeout")
            XCTFail("review never became ready")
            return
        }
        shot("61-review-question")
        for i in 0..<5 {
            guard app.staticTexts["review-prompt"].waitForExistence(timeout: 5) else { break }
            app.buttons["answer-mistake"].tap()
            if app.staticTexts["review-better"].waitForExistence(timeout: 2) {
                app.buttons["Skip"].tap()
            }
            wait(app.staticTexts["review-verdict"], 30)
            if i == 0 { shot("62-review-reveal") }
            app.buttons["review-next"].tap()
        }
        wait(app.staticTexts["review-score"], 20)
        sleep(1)
        shot("63-review-summary")
    }

    func testEndgames() throws {
        let start = app.buttons["plan-action-endgames"]
        wait(start, 40)
        start.tap()
        let play = app.buttons.matching(identifier: "endgame-play").firstMatch
        wait(play, 30)
        sleep(2)
        shot("40-endgames-list")
        play.tap()
        wait(app.otherElements["endgame-board"].firstMatch, 30)
        sleep(4)
        shot("41-endgame-playout")
        if let hint = hittable("endgame-hint") {
            hint.tap()
            sleep(6)
            shot("42-endgame-hint")
        }
        if let resign = hittable("endgame-resign") {
            resign.tap()
            sleep(1)
            let confirm = app.buttons.matching(NSPredicate(format: "label == 'Resign'")).allElementsBoundByIndex.last
            confirm?.tap()
            sleep(3)
            shot("43-endgame-resigned")
        }
    }

    func testWalkthrough() throws {
        // Today
        let train = app.buttons["plan-action-train"]
        wait(train, 40)
        sleep(1)
        shot("01-today")

        // Drill: solve the first position, then miss the next one.
        train.tap()
        let board = app.otherElements["drill-board"].firstMatch
        wait(board)
        sleep(1)
        shot("02-drill-start")
        let answer = debugAnswer
        let parts = answer.split(separator: "|", omittingEmptySubsequences: false)
        XCTAssertEqual(parts.count, 2, "debug answer: \(answer)")
        play(String(parts[0]), on: board)
        // Multi-move lines: keep playing until solved.
        for _ in 0..<3 {
            sleep(1)
            if app.buttons["drill-next"].exists { break }
            let more = debugAnswer.split(separator: "|").first.map(String.init) ?? ""
            if !more.isEmpty { play(more, on: board) }
        }
        wait(app.buttons["drill-next"], 10)
        shot("03-drill-correct")
        app.buttons["drill-next"].tap()
        sleep(1)
        let wrong = debugAnswer.split(separator: "|", omittingEmptySubsequences: false).last.map(String.init) ?? ""
        if !wrong.isEmpty {
            play(wrong, on: board)
            // The engine judges moves outside the stored answers (depth 18):
            // a real miss shows Try again; a move within 5% is accepted (Next);
            // within 10% snaps back with "keep looking". All three are valid.
            let deadline = Date().addingTimeInterval(25)
            while Date() < deadline, !app.buttons["drill-retry"].exists, !app.buttons["drill-next"].exists,
                  !app.staticTexts["Good move, but keep looking for the best one"].exists {
                usleep(300_000)
            }
            XCTAssertTrue(app.buttons["drill-retry"].exists || app.buttons["drill-next"].exists
                          || app.staticTexts["Good move, but keep looking for the best one"].exists,
                          "the engine never judged the move")
            sleep(1)
            shot("04-drill-miss")
        }
        app.buttons["drill-close"].tap()
        sleep(2)
        shot("05-today-after")

        // Train hub
        app.buttons["tab-train"].tap()
        sleep(2)
        shot("06-train")
        app.segmentedControls.buttons["Themes"].tap()
        sleep(2)
        shot("07-train-themes")

        // Insights
        app.buttons["tab-insights"].tap()
        sleep(4)
        shot("08-insights-overview")
        app.buttons["chapter-blunders"].tap()
        sleep(1)
        shot("09-insights-blunders")
        app.buttons["chapter-openings"].tap()
        sleep(1)
        shot("10-insights-openings")
        if let lb = hittable("chapter-leaderboard") ?? { hittable("chapter-blunders")?.swipeLeft(); sleep(1); return hittable("chapter-leaderboard") }() {
            lb.tap()
            sleep(3)
            shot("10b-insights-leaderboard")
        }

        // Games
        app.buttons["tab-games"].tap()
        sleep(4)
        shot("11-games")
        app.segmentedControls.buttons["With mistakes"].tap()
        sleep(1)
        shot("11b-games-mistakes")
        if let firstGame = hittable("game-row") {
            firstGame.tap()
            sleep(3)
            shot("12-game-review")
            if app.buttons["Next mistake"].isEnabled {
                app.buttons["Next mistake"].tap()
                sleep(1)
                shot("13-game-mistake")
            }
            if let drill = hittable("drill-game") {
                drill.tap()
                wait(app.staticTexts["debug-answer"].firstMatch, 15)
                sleep(1)
                shot("13b-game-drill")
                app.buttons["drill-close"].tap()
                sleep(1)
            }
        }

        // Account + paywall
        app.buttons["tab-today"].tap()
        sleep(1)
        hittable("account-button")?.tap()
        sleep(2)
        shot("14-account")
        // Supporters see their thank-you instead of the upgrade button.
        if app.buttons["Become a supporter"].exists {
            app.buttons["Become a supporter"].tap()
            sleep(3)
            shot("15-paywall")
        }
    }
}

