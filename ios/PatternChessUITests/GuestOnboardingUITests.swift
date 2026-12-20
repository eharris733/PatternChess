import XCTest

/// The guest flow (2026-12-03, the web's guest onboarding): type a username,
/// train your own blunders as a guest account, meet the sign-up wall after 5,
/// sign up from it and land back in training with the positions kept.
/// Needs a local backend (AUTH_TEST_MODE=1) and a public account with games:
///
///   TEST_RUNNER_PC_API_BASE_URL=http://localhost:8790 \
///   TEST_RUNNER_PC_LICHESS_USER=<public lichess name> \
///   xcodebuild test … -only-testing:PatternChessUITests/GuestOnboardingUITests
final class GuestOnboardingUITests: XCTestCase {
    private var app: XCUIApplication!
    private let env = ProcessInfo.processInfo.environment

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        if let base = env["PC_API_BASE_URL"] { app.launchEnvironment["PC_API_BASE_URL"] = base }
        app.launchEnvironment["PC_RESET_SESSION"] = "1"
        app.launchEnvironment["PC_UI_TEST"] = "1"
    }

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = env["PC_SHOT_DIR"] {
            try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    private func wait(_ element: XCUIElement, _ timeout: TimeInterval = 20, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: timeout), "missing \(element)", file: file, line: line)
    }

    private func any(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }

    /// Tap from-square then to-square (the board's value is its FEN).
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

    /// Plays the stored answer (debug builds expose it) until the result shows.
    private func solve() {
        let board = app.otherElements["drill-board"].firstMatch
        // A session that ran out waits for the import's next position.
        wait(board, 180)
        for _ in 0..<8 {
            if app.buttons["drill-next"].exists { return }
            let label = app.staticTexts["debug-answer"].firstMatch.label
            guard let answer = label.split(separator: "|").first.map(String.init), answer.count >= 4 else {
                sleep(1)
                continue
            }
            play(answer, on: board)
            _ = app.buttons["drill-next"].waitForExistence(timeout: 3)
        }
    }

    func testUsernameToTrainingToWallToAccount() throws {
        guard let user = env["PC_LICHESS_USER"] else { throw XCTSkip("set PC_LICHESS_USER") }
        app.launch()

        wait(app.buttons["start-begin"], 30)
        sleep(2)
        shot("68-welcome")
        let field = app.textFields["username-field"]
        // A tap can land mid-animation on the welcome board; try again if nothing moved.
        for _ in 0..<3 where !field.exists {
            app.buttons["start-begin"].tap()
            _ = field.waitForExistence(timeout: 5)
        }
        wait(field, 30)
        // A name nobody has says so, and offers no way on.
        app.buttons["platform-lichess"].tap()
        field.tap()
        field.typeText("zz-no-such-player-zz")
        wait(any("lookup-missing"), 20)
        XCTAssertFalse(app.buttons["username-continue"].isEnabled)
        shot("69-username-missing")
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 24))
        field.typeText(user)
        wait(any("lookup-found"), 20)
        sleep(1)
        shot("70-username-found")
        app.buttons["username-continue"].tap()

        // Time controls, then the questions while the games load, then the plan.
        wait(app.buttons["onb-tc-next"], 20)
        shot("71-time-controls")
        app.buttons["onb-tc-next"].tap()
        if app.buttons["onb-target-next"].waitForExistence(timeout: 10) {
            shot("71a-target")
            app.buttons["onb-target-next"].tap()
        }
        wait(app.buttons["onb-minutes-next"], 20)
        shot("71b-minutes")
        app.buttons["onb-minutes-next"].tap()
        wait(app.buttons["onb-focus-next"], 10)
        app.buttons["onb-focus-endgames"].tap()
        shot("71c-focus")
        app.buttons["onb-focus-next"].tap()
        wait(app.buttons["onb-plan-start"], 120)
        // Store screenshots wait for the scan to get through more games.
        sleep(env["PC_RESULTS_WAIT"].flatMap(UInt32.init) ?? 1)
        shot("72-plan")
        app.buttons["onb-plan-start"].tap()
        // With no position in yet, the scan screen opens training on its own.
        wait(app.otherElements["drill-board"].firstMatch, 60)
        sleep(1)
        shot("72b-guest-first-position")

        // The first drill after onboarding opens with three tips over the page.
        let tipNext = app.buttons["drill-walkthrough-next"]
        wait(tipNext, 20)
        shot("72c-walkthrough")
        for _ in 0..<3 { tipNext.tap() }
        XCTAssertFalse(tipNext.waitForExistence(timeout: 2))

        // Five positions, then the wall (no way past it but signing up).
        for i in 0..<5 {
            solve()
            if i == 0 { shot("73-guest-solved") }
            let next = app.buttons["drill-next"]
            wait(next, 10)
            next.tap()
            if any("guest-wall-final").waitForExistence(timeout: 3) { break }
        }
        wait(any("guest-wall-final"), 60)
        sleep(1)
        shot("74-guest-wall")

        // Sign up (test-mode email) from the wall.
        let email = "guest-ios-\(Int(Date().timeIntervalSince1970))@patternchess.test"
        let more = app.buttons["guest-wall-email"]
        wait(more, 10)
        for _ in 0..<5 where !more.isHittable { app.swipeUp() }
        more.tap()
        let devEmail = app.textFields["dev-email"]
        wait(devEmail, 10)
        for _ in 0..<5 where !devEmail.isHittable { app.swipeUp() }
        devEmail.tap()
        devEmail.typeText(email)
        let secure = app.secureTextFields["dev-password"]
        secure.tap()
        secure.typeText("g")
        // iOS may offer a strong password over the keyboard, which eats the rest.
        if app.buttons["GenerateStrongPasswordButton"].waitForExistence(timeout: 3) {
            app.buttons["xmark"].firstMatch.tap()
            secure.tap()
        }
        secure.typeText("uest-ios-password-1")
        app.buttons["dev-submit"].tap()
        // With email confirmation on (AUTH_EMAIL_VERIFY=1) the wall shows only "Check your inbox".
        if app.buttons["email-confirmed"].waitForExistence(timeout: 10) {
            shot("74b-check-inbox")
            XCTAssertFalse(app.buttons["Continue with Google"].exists)
            return
        }

        // On the real account: the wall is gone, and the next stop is the app itself.
        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: any("guest-wall-final"))
        waitForExpectations(timeout: 30)
        XCTAssertTrue(app.buttons["tab-train"].waitForExistence(timeout: 30) || any("drill-board").exists)
        sleep(2)
        shot("75-after-sign-up")

        // The rest of today's blunders, then the summary, then Today.
        let summary = any("complete-title")
        for _ in 0..<10 where !summary.exists {
            solve()
            let next = app.buttons["drill-next"]
            if next.exists { next.tap() }
            _ = summary.waitForExistence(timeout: 2)
        }
        wait(summary, 20)
        sleep(2)
        shot("76-first-summary")
        // The plan was picked during onboarding: the summary asks nothing, it hands off.
        XCTAssertFalse(any("first-day-commitment").exists)
        let finish = app.buttons["complete-done"].firstMatch
        if finish.waitForExistence(timeout: 5) {
            for _ in 0..<4 where !finish.isHittable { app.swipeUp() }
            finish.tap()
        }
        // Today: the plan card, or "Today's plan is done" when the games had no more to drill.
        XCTAssertTrue(any("plan-card").waitForExistence(timeout: 30) || any("plan-done-toggle").exists)
        sleep(2)
        shot("78-today")
    }
}
