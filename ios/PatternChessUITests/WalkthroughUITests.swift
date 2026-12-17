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

    /// Closes the reward popup if a new reward is waiting (it opens over Today).
    private func dismissReward() {
        let later = app.buttons["reward-later"]
        if later.waitForExistence(timeout: 4) { later.tap(); sleep(1) }
    }

    /// Today's plan row for a step (the checklist; the old per-step buttons are
    /// gone). A finished plan folds its rows behind "Details". Skips the test
    /// when the account has nothing for that step.
    private func planStep(_ id: String) throws -> XCUIElement {
        let row = app.descendants(matching: .any)["plan-step-\(id)"].firstMatch
        let toggle = app.buttons["plan-done-toggle"]
        let deadline = Date().addingTimeInterval(40)
        while Date() < deadline, !row.exists, !toggle.exists { usleep(300_000) }
        if !row.exists, toggle.exists { toggle.tap(); sleep(1) }
        guard row.waitForExistence(timeout: 5), row.isEnabled else {
            throw XCTSkip("the test account has no \(id) step today")
        }
        return row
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
        dismissReward()
        let review = try planStep("openings")
        review.tap()
        let skip = app.buttons["drill-skip-intro"]
        if skip.waitForExistence(timeout: 15) {
            sleep(1)
            shot("30-opening-intro")
            // A short intro can finish on its own during the pause.
            if skip.exists && skip.isHittable { skip.tap() }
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
        // Play is a hub of two pathways: open the Checkham City ladder.
        let city = app.buttons["pathway-checkham-city"]
        wait(city, 30)
        city.tap()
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
        wait(app.buttons["confirm-action"], 5)
        sleep(1)
        XCTAssertTrue(app.buttons["confirm-action"].isHittable, "the confirmation closed itself")
        shot("52b-bot-resign")
        app.buttons["confirm-action"].tap()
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
        app.buttons["segment-Mistakes"].tap()
        sleep(1)
        // A game reviewed before opens on its summary: try games from the third
        // on until one asks questions (the summary's analysis board is checked too).
        let ready = NSPredicate { _, _ in
            self.app.staticTexts["review-prompt"].exists || self.app.staticTexts["review-score"].exists
        }
        var checkedSummary = false
        for attempt in 0..<5 {
            // Older games are less likely reviewed: scroll further down each time.
            for _ in 0..<attempt { app.swipeUp() }
            sleep(1)
            let rows = app.descendants(matching: .any).matching(identifier: "game-row").allElementsBoundByIndex.filter { $0.exists && $0.isHittable }
            guard !rows.isEmpty else { break }
            (attempt == 0 ? rows[min(2, rows.count - 1)] : rows[rows.count - 1]).tap()
            let quiz = app.buttons["game-quiz"]
            wait(quiz, 20)
            quiz.tap()
            if attempt == 0 { shot("60-review-preparing") }
            let readyExp = XCTNSPredicateExpectation(predicate: ready, object: nil)
            if XCTWaiter().wait(for: [readyExp], timeout: 180) != .completed {
                shot("61-review-timeout")
                XCTFail("review never became ready")
                return
            }
            if app.staticTexts["review-prompt"].exists { break }
            if !checkedSummary {
                // The full review's board branches lines too.
                exploreLine()
                shot("65-review-summary-line")
                checkedSummary = true
            }
            app.buttons["top-close"].tap()
            sleep(1)
            app.buttons["top-back"].firstMatch.tap()
            sleep(1)
        }
        XCTAssertTrue(app.staticTexts["review-prompt"].exists, "no unreviewed game to ask about")
        shot("61-review-question")
        var saved = false
        for i in 0..<5 {
            guard app.staticTexts["review-prompt"].waitForExistence(timeout: 5) else { break }
            // The answer grid fits under the board: no scrolling to answer.
            XCTAssertTrue(app.buttons["answer-blunder"].isHittable)
            let mine = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'You played'")).count > 0
            app.buttons["answer-mistake"].tap()
            // Calling your own move a mistake asks for your alternative; never the opponent's.
            XCTAssertEqual(app.staticTexts["review-better"].waitForExistence(timeout: 2), mine)
            if mine { app.buttons["review-skip"].tap() }
            wait(app.staticTexts["review-verdict"], 30)
            // The verdict pops up on screen, with its button, without scrolling.
            XCTAssertTrue(app.buttons["review-next"].isHittable)
            if i == 0 {
                shot("62-review-reveal")
                exploreLine()
            }
            if !saved, let save = hittable("review-save") {
                save.tap()
                wait(app.descendants(matching: .any)["review-saved"], 15)
                saved = true
                shot("64-review-saved")
            }
            app.buttons["review-next"].tap()
        }
        wait(app.staticTexts["review-score"], 20)
        sleep(1)
        shot("63-review-summary")
    }

    /// On the reveal's analysis board: back to the start, branch 1. a3, engine on.
    private func exploreLine() {
        // The verdict folds away to show the moves.
        let toggle = app.buttons["sheet-toggle"]
        let folded = toggle.exists
        if folded { toggle.tap(); sleep(1) }
        defer { if folded { toggle.tap(); sleep(1) } }
        app.buttons["nav-first"].tap()
        let board = app.otherElements["review-board"].firstMatch
        wait(board, 5)
        let side = app.buttons.matching(identifier: "move-side")
        for flipped in [false, true] where side.count == 0 {
            // a2 → a3 (White moves first; the board faces the player's colour).
            let col = flipped ? 7.0 : 0.0
            let from = flipped ? 1.0 : 6.0, to = flipped ? 2.0 : 5.0
            board.coordinate(withNormalizedOffset: CGVector(dx: (col + 0.5) / 8, dy: (from + 0.5) / 8)).tap()
            board.coordinate(withNormalizedOffset: CGVector(dx: (col + 0.5) / 8, dy: (to + 0.5) / 8)).tap()
            sleep(1)
        }
        XCTAssertGreaterThan(side.count, 0, "playing a move should branch a line")
        app.buttons["engine-toggle"].tap()
        let eval = app.staticTexts["engine-eval"]
        wait(eval, 5)
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label != '…'"), object: eval)
        _ = XCTWaiter().wait(for: [ready], timeout: 15)
        shot("62b-review-line-engine")
        app.buttons["engine-toggle"].tap()
    }

    func testEndgames() throws {
        dismissReward()
        let start = try planStep("endgames")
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
            app.buttons["confirm-action"].tap()
            sleep(3)
            shot("43-endgame-resigned")
        }
    }

    func testWalkthrough() throws {
        // Today
        dismissReward()
        let start = app.buttons["plan-start"]
        let done = app.descendants(matching: .any)["plan-done"].firstMatch
        let deadline = Date().addingTimeInterval(40)
        while Date() < deadline, !start.exists, !done.exists { usleep(300_000) }
        XCTAssertTrue(start.exists || done.exists, "Today never showed the plan")
        sleep(1)
        shot("01-today")

        // Drill: solve the first position, then miss the next one. A finished
        // plan has no Start button: the Blunders tab opens the queue instead.
        if start.exists { start.tap() } else { app.buttons["tab-train"].tap() }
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
            // a real miss shows its label and slides back; a move within 5% is
            // accepted (Next); within 10% says "keep looking". All three are valid.
            let deadline = Date().addingTimeInterval(25)
            while Date() < deadline, !app.descendants(matching: .any)["drill-miss"].exists, !app.buttons["drill-next"].exists,
                  !app.staticTexts["Good move, but keep looking for the best one"].exists {
                usleep(300_000)
            }
            shot("04a-drill-judged")
            XCTAssertTrue(app.descendants(matching: .any)["drill-miss"].exists || app.buttons["drill-next"].exists
                          || app.staticTexts["Good move, but keep looking for the best one"].exists,
                          "the engine never judged the move")
            sleep(1)
            shot("04-drill-miss")
        }
        // A drill opened from Today closes; one in the Blunders tab stays, so go back by tab.
        let close = app.buttons["drill-close"].firstMatch
        if close.exists, close.isHittable { close.tap() } else { app.buttons["tab-today"].tap() }
        sleep(2)
        shot("05-today-after")

        // Blunders tab: straight into the queue, the picker behind "Choose a focus"
        app.buttons["tab-train"].tap()
        sleep(3)
        shot("06-blunders")
        if app.buttons["choose-focus"].waitForExistence(timeout: 10) {
            app.buttons["choose-focus"].tap()
            sleep(2)
            app.buttons["segment-Themes"].tap()
            sleep(2)
            shot("07-focus-themes")
            let close = app.descendants(matching: .any)
                .matching(NSPredicate(format: "identifier == 'top-close' OR label == 'Close'")).firstMatch
            if close.exists { close.tap() } else {
                app.coordinate(withNormalizedOffset: CGVector(dx: 0.065, dy: 0.083)).tap()
            }
            sleep(1)
        }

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
        app.buttons["segment-Mistakes"].tap()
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
            // An open game covers the tab bar.
            XCTAssertFalse(app.buttons["tab-today"].exists)
            app.buttons["top-back"].firstMatch.tap()
            sleep(1)
        }

        // Account + paywall
        app.buttons["tab-today"].tap()
        sleep(1)
        hittable("account-button")?.tap()
        sleep(2)
        shot("14-account")
        // Supporters see their thank-you instead of the upgrade button.
        if let upgrade = hittable("become-supporter") {
            upgrade.tap()
            sleep(3)
            shot("15-paywall")
        }
    }
}

