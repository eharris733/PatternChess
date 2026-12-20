import XCTest

/// Openings against a local backend: the list, one opening, its moves, a
/// drill, the end card and "Choose another opening"; then a blunders session
/// with a miss that comes back. Saves screenshots to `PC_SHOT_DIR`.
///
///   TEST_RUNNER_PC_API_BASE_URL=… TEST_RUNNER_PC_DEV_EMAIL=… TEST_RUNNER_PC_DEV_PASSWORD=… \
///   xcodebuild test -scheme PatternChess -only-testing:PatternChessUITests/OpeningsUITests …
final class OpeningsUITests: XCTestCase {
    private var app: XCUIApplication!

    private func launch(_ extra: [String: String]) throws {
        continueAfterFailure = false
        app = XCUIApplication()
        let env = ProcessInfo.processInfo.environment
        try XCTSkipIf(env["PC_DEV_EMAIL"] == nil, "needs the local backend and a test account")
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD", "PC_DEBUG_THEME", "PC_RESET_SESSION"] {
            if let v = env[key] { app.launchEnvironment[key] = v }
        }
        app.launchEnvironment.merge(extra) { $1 }
        app.launch()
    }

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        let dir = ProcessInfo.processInfo.environment["PC_SHOT_DIR"]
        if let dir { try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png")) }
    }

    private func any(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }

    private func wait(_ e: XCUIElement, _ timeout: TimeInterval = 20, line: UInt = #line) {
        XCTAssertTrue(e.waitForExistence(timeout: timeout), "missing \(e)", line: line)
    }

    /// The right move (DEBUG builds print it on the drill), tapped square by square.
    private func solve() {
        let board = any("drill-board")
        wait(board)
        for _ in 0..<6 {
            if app.buttons["drill-next"].exists { return }
            let skip = app.buttons["drill-skip-intro"]
            if skip.exists { skip.tap() }
            let answer = any("debug-answer").label
            guard answer.count >= 4 else { usleep(500_000); continue }
            tap(answer, board)
            _ = app.buttons["drill-next"].waitForExistence(timeout: 3)
        }
        wait(app.buttons["drill-next"], 5)
    }

    private func tap(_ uci: String, _ board: XCUIElement) {
        let black = any("drill-prompt").label.hasPrefix("Black")
        func point(_ sq: Substring) -> XCUICoordinate {
            let f = Int(sq.first!.asciiValue! - 97), r = Int(String(sq.last!))! - 1
            let x = black ? 7 - f : f, y = black ? r : 7 - r
            return board.coordinate(withNormalizedOffset: CGVector(dx: (Double(x) + 0.5) / 8, dy: (Double(y) + 0.5) / 8))
        }
        point(uci.prefix(2)).tap()
        point(uci.dropFirst(2).prefix(2)).tap()
    }

    func testOpeningsListToDrillToPicker() throws {
        try launch(["PC_DEBUG_SHEET": "openings"])
        wait(any("opening-card"), 40)
        shot("o1-list")
        any("opening-card").tap()
        wait(app.buttons["opening-drill"])
        shot("o2-detail")
        app.buttons["opening-moves"].tap()
        wait(any("opening-leak"))
        shot("o3-moves")
        app.swipeUp()
        shot("o4-moves")
        app.buttons["opening-drill"].tap()
        wait(any("drill-board"))
        sleep(1)
        shot("o5-intro")
        var n = 0
        while !any("complete-title").exists, n < 12 {
            solve()
            n += 1
            sleep(1)
            if n == 1 { shot("o6-solved") }
            app.buttons["drill-next"].tap()
            usleep(700_000)
        }
        wait(any("complete-title"))
        sleep(3)
        shot("o7-end")
        if app.buttons["choose-opening"].exists {
            app.buttons["choose-opening"].tap()
            wait(any("opening-pick"))
            shot("o8-picker")
            app.buttons["opening-picker-back"].tap()
        }
        app.buttons["complete-done"].tap()
        wait(app.buttons["opening-back"])
        app.buttons["opening-back"].tap()
        wait(any("openings-title"))
    }

    func testTheFocusPickerOpensOpenings() throws {
        try launch(["PC_DEBUG_TAB": "train"])
        wait(app.buttons["choose-focus"], 40)
        app.buttons["choose-focus"].tap()
        wait(any("tool-openings"))
        any("tool-openings").tap()
        wait(any("openings-title"), 30)
        app.buttons["openings-close"].tap()
        wait(app.buttons["choose-focus"])
    }

    func testLeaveAnOpeningOutAndBack() throws {
        try launch(["PC_DEBUG_SHEET": "openings"])
        wait(any("opening-card"), 40)
        any("opening-card").tap()
        wait(app.buttons["opening-leave-out"])
        app.buttons["opening-leave-out"].tap()
        wait(app.staticTexts["Not in your plan"])
        app.buttons["opening-back"].tap()
        shot("o9-left-out")
        any("opening-card").tap()
        app.buttons["opening-leave-out"].tap()
        sleep(1)
        XCTAssertFalse(app.staticTexts["Not in your plan"].exists)
    }

    /// Miss, solve, and it comes back before the session ends; a tap on the finished board is Next.
    func testAMissComesBack() throws {
        try launch(["PC_DEBUG_TAB": "train"])
        wait(any("drill-counter"), 40)
        sleep(3)
        shot("d1-start")
        XCTAssertEqual(any("drill-title").label, "Today's blunders")
        let before = any("drill-counter").label
        let board = any("drill-board")
        // A wrong move: a pawn or king step that isn't the answer isn't known, so use the hint path:
        // the shown move gets no credit, which counts as a miss.
        app.buttons["drill-hint"].tap()
        app.buttons["drill-hint"].tap()
        solve()
        shot("d2-no-credit")
        XCTAssertEqual(any("drill-counter").label, before, "a miss is still to be solved")
        usleep(600_000)
        board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(1)
        XCTAssertFalse(app.buttons["drill-next"].exists, "the tap moved on")
        for i in 0..<14 where !any("complete-title").exists {
            solve()
            if i == 0 { sleep(1); shot("d3-solved") }
            app.buttons["drill-next"].tap()
            usleep(800_000)
            if any("drill-title").exists, any("drill-title").label == "Missed ones" { shot("d4-returning") }
        }
        wait(any("complete-title"))
        sleep(3)
        shot("d5-end")
    }
}
