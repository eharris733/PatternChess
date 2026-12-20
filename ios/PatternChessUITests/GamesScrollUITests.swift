import XCTest

/// The Games list against a local backend, signed in as an account with a long
/// game history: flick down and back up, and the list must come back to the top
/// in order (the scroll glitch).
///
///   TEST_RUNNER_PC_API_BASE_URL=http://localhost:8788 \
///   TEST_RUNNER_PC_DEV_EMAIL=… TEST_RUNNER_PC_DEV_PASSWORD=… \
///   TEST_RUNNER_PC_SHOT_DIR=/path/for/pngs \
///   xcodebuild test -scheme PatternChess -only-testing:PatternChessUITests/GamesScrollUITests …
final class GamesScrollUITests: XCTestCase {
    private var app: XCUIApplication!

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        if let dir = ProcessInfo.processInfo.environment["PC_SHOT_DIR"] {
            try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    func testFlickDownAndBackKeepsOrder() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        guard env["PC_DEV_EMAIL"] != nil else { throw XCTSkip("needs the local backend and a test account") }
        app = XCUIApplication()
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD"] {
            if let v = env[key] { app.launchEnvironment[key] = v }
        }
        app.launchEnvironment["PC_DEBUG_TAB"] = "games"
        app.launch()

        let rows = app.descendants(matching: .any).matching(identifier: "game-row")
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 30))
        let firstLabel = rows.firstMatch.label
        shot("games-01-top")

        for _ in 0..<6 { app.swipeUp(velocity: .fast) }
        shot("games-02-down")
        for _ in 0..<10 { app.swipeDown(velocity: .fast) }
        // Back at the top: the title and the newest game, in the same place.
        XCTAssertTrue(app.staticTexts["Games"].waitForExistence(timeout: 5))
        XCTAssertEqual(rows.firstMatch.label, firstLabel)
        shot("games-03-back-top")

    }
}
