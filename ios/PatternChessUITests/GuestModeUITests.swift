import XCTest

/// Signed out, "Just play a bot": the tab shell opens without an account, a bot
/// game plays on the phone (Maia), and Today shows the account wall that
/// opens sign-in. `PC_RESET_SESSION=1` forgets any saved session first.
///
///   TEST_RUNNER_PC_API_BASE_URL=http://localhost:8790 \
///   xcodebuild test -scheme PatternChess -only-testing:PatternChessUITests/GuestModeUITests …
final class GuestModeUITests: XCTestCase {
    private var app: XCUIApplication!
    private var shotDir: String? { ProcessInfo.processInfo.environment["PC_SHOT_DIR"] }

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        if let base = ProcessInfo.processInfo.environment["PC_API_BASE_URL"] { app.launchEnvironment["PC_API_BASE_URL"] = base }
        app.launchEnvironment["PC_RESET_SESSION"] = "1"
        app.launchEnvironment["PC_UI_TEST"] = "1"
        app.launch()
        // Signed out opens on the welcome screen; the tab shell is behind "Just play a bot".
        let playBot = app.buttons["start-play-bot"]
        XCTAssertTrue(playBot.waitForExistence(timeout: 30))
        playBot.tap()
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

    /// Every tab stays mounted (hidden ones at opacity 0), so pick the visible match.
    private func hittable(_ id: String) -> XCUIElement? {
        app.descendants(matching: .any).matching(identifier: id).allElementsBoundByIndex.first { $0.exists && $0.isHittable }
    }

    /// The wall's buttons can sit below the fold: scroll until one is hittable.
    private func scrollTo(_ id: String) -> XCUIElement? {
        for _ in 0..<4 {
            if let e = hittable(id) { return e }
            app.swipeUp()
        }
        return hittable(id)
    }

    private func tapSquare(_ square: String, on board: XCUIElement) {
        let chars = Array(square)
        let file = Int(chars[0].asciiValue! - Character("a").asciiValue!)
        let rank = Int(String(chars[1]))!
        board.coordinate(withNormalizedOffset: CGVector(dx: (Double(file) + 0.5) / 8, dy: (Double(8 - rank) + 0.5) / 8)).tap()
    }

    func testGuestPlaysABotThenHitsTheTodayWall() throws {
        let wall = app.descendants(matching: .any)["account-wall-today"].firstMatch
        // "Just play a bot" opens the Play hub; Checkham City's first villain is open with no account.
        let city = app.buttons["pathway-checkham-city"]
        wait(city, 20)
        city.tap()
        let pawnguin = app.buttons["bot-pawnguin"]
        wait(pawnguin, 20)
        XCTAssertEqual(pawnguin.value as? String, "open")
        wait(app.descendants(matching: .any)["play-guest-note"].firstMatch)
        sleep(1)
        shot("61-guest-play")
        pawnguin.tap()
        let start = app.buttons["bot-start"]
        wait(start)
        start.tap()
        let board = app.otherElements["bot-board"].firstMatch
        wait(board, 20)
        tapSquare("e2", on: board)
        tapSquare("e4", on: board)
        let replied = NSPredicate { _, _ in ((board.value as? String) ?? "").split(separator: " ").dropFirst().first == "w" }
        expectation(for: replied, evaluatedWith: nil)
        waitForExpectations(timeout: 30)
        sleep(1)
        shot("62-guest-bot-game")
        app.buttons["bot-resign"].tap()
        wait(app.buttons["confirm-action"], 5)
        app.buttons["confirm-action"].tap()
        wait(app.staticTexts["bot-result"], 10)
        // Nothing is recorded: no review, a sign-up nudge instead.
        wait(app.buttons["bot-guest-sign-up"], 10)
        XCTAssertFalse(app.buttons["bot-review"].exists)
        shot("63-guest-bot-result")
        // Close the result, then the game itself.
        for _ in 0..<3 where app.otherElements["bot-board"].firstMatch.exists || app.staticTexts["bot-result"].exists {
            app.buttons["top-close"].firstMatch.tap()
            sleep(1)
        }

        // Back on Today: "I already have an account" opens the sign-in sheet…
        wait(app.buttons["tab-today"])
        app.buttons["tab-today"].tap()
        wait(wall)
        sleep(1)
        shot("60-guest-today-wall")
        guard let signIn = scrollTo("wall-sign-in") else { return XCTFail("no sign-in button on the wall") }
        signIn.tap()
        wait(app.buttons["email-continue"], 10)
        sleep(1)
        shot("64-guest-sign-in-sheet")
        app.buttons["top-close"].firstMatch.tap()
        wait(wall)
        // …and "Find my blunders" goes back to the username screen.
        guard let find = scrollTo("wall-sign-up") else { return XCTFail("no find-my-blunders button on the wall") }
        find.tap()
        wait(app.textFields["username-field"], 10)
    }

    /// Signing in from a wall lands on the tab you were on (Insights here).
    func testSignInFromAWallKeepsTheTab() throws {
        let env = ProcessInfo.processInfo.environment
        guard let email = env["PC_DEV_EMAIL"], let password = env["PC_DEV_PASSWORD"] else {
            throw XCTSkip("set PC_DEV_EMAIL / PC_DEV_PASSWORD")
        }
        let tab = app.buttons["tab-insights"]
        wait(tab, 30)
        tab.tap()
        let wall = app.descendants(matching: .any)["account-wall-insights"].firstMatch
        wait(wall)
        guard let signIn = scrollTo("wall-sign-in") else { return XCTFail("no sign-in button on the wall") }
        signIn.tap()
        let more = app.buttons["email-continue"]
        wait(more, 10)
        for _ in 0..<4 where !more.isHittable { app.swipeUp() }
        more.tap()
        let field = app.textFields["dev-email"]
        wait(field, 10)
        for _ in 0..<4 where !field.isHittable { app.swipeUp() }
        field.tap()
        field.typeText(email)
        let secure = app.secureTextFields["dev-password"]
        secure.tap()
        secure.typeText(password)
        app.buttons["dev-submit"].tap()
        // The signed-in shell replaces the wall, still on Insights.
        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: wall)
        waitForExpectations(timeout: 30)
        wait(app.buttons["tab-insights"], 30)
        XCTAssertTrue(app.buttons["tab-insights"].isSelected)
        // iOS offers to save the test password; that prompt takes the next tap.
        let notNow = app.sheets.buttons["Not Now"].firstMatch
        if notNow.waitForExistence(timeout: 5) { notNow.tap() }
        XCTAssertNotNil(hittable("account-button"))
    }
}
