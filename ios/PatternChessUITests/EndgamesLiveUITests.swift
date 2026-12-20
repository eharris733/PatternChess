import XCTest

/// Endgames against a local backend, signed in as a test account with games:
/// the plan's step opens the list to choose from, the pick becomes the run,
/// and a finished practice ending is saved. Screenshots go to `PC_SHOT_DIR`.
///
///   TEST_RUNNER_PC_API_BASE_URL=… TEST_RUNNER_PC_DEV_EMAIL=… TEST_RUNNER_PC_DEV_PASSWORD=… \
///   TEST_RUNNER_PC_DEBUG_THEME=dark TEST_RUNNER_PC_SHOT_DIR=… \
///   xcodebuild test -scheme PatternChess -only-testing:PatternChessUITests/EndgamesLiveUITests …
final class EndgamesLiveUITests: XCTestCase {
    private var app: XCUIApplication!
    private var env: [String: String] { ProcessInfo.processInfo.environment }

    private func launch(_ extra: [String: String] = [:]) throws {
        continueAfterFailure = false
        try XCTSkipIf(env["PC_DEV_EMAIL"] == nil, "needs a local backend and a test account")
        app = XCUIApplication()
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD", "PC_DEBUG_THEME", "PC_RESET_SESSION"] {
            if let v = env[key] { app.launchEnvironment[key] = v }
        }
        app.launchEnvironment.merge(extra) { _, new in new }
        app.launch()
        // iOS may offer to save the password over the first screen.
        let notNow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Not Now"]
        if notNow.waitForExistence(timeout: 8) { notNow.tap() }
    }

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        if let dir = env["PC_SHOT_DIR"] {
            try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    private func el(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }

    private func waitFor(_ e: XCUIElement, _ timeout: TimeInterval = 40, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(e.waitForExistence(timeout: timeout), "missing \(e)", file: file, line: line)
    }

    private func reach(_ e: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        for _ in 0..<20 where !(e.exists && e.isHittable) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(e.exists && e.isHittable, "can't reach \(e)", file: file, line: line)
    }

    private func move(_ from: String, _ to: String, on board: XCUIElement) {
        for sq in [from, to] {
            let c = Array(sq)
            let file = Int(c[0].asciiValue! - Character("a").asciiValue!), rank = Int(String(c[1]))!
            board.coordinate(withNormalizedOffset: CGVector(dx: (Double(file) + 0.5) / 8, dy: (Double(8 - rank) + 0.5) / 8)).tap()
        }
    }

    func testList() throws {
        try launch(["PC_DEBUG_SHEET": "endgames"])
        waitFor(el("endgames-own"))
        sleep(3)
        shot("live-01-list")
        reach(el("endgame-theme-rook"))
        el("endgame-theme-rook").tap()
        waitFor(el("theme-practice"))
        shot("live-02-rook")
        app.swipeUp()
        sleep(1)
        shot("live-03-rook-more")
    }

    func testPlanRunChoosesThenPlays() throws {
        try launch()
        let step = el("plan-step-endgames")
        waitFor(step)
        reach(step)
        step.tap()
        waitFor(el("endgames-title"))
        XCTAssertFalse(el("endgame-board").exists, "a plan run starts with a choice")
        waitFor(el("endgames-choose-count"))
        sleep(2)
        shot("live-10-choose")

        reach(el("endgame-theme-queenMate"))
        el("endgame-theme-queenMate").tap()
        waitFor(el("theme-practice"))
        el("theme-practice").tap()
        waitFor(el("playout-status"))
        if el("endgames-intro-go").waitForExistence(timeout: 2) { el("endgames-intro-go").tap() }
        shot("live-11-run")
        // Hang the queen.
        sleep(3)
        move("d1", "d5", on: el("endgame-board"))
        waitFor(el("playout-verdict"))
        sleep(2)
        shot("live-12-fail")
        el("endgame-next").tap()
        // Queen checkmate has one position: back to the choice for the rest.
        waitFor(el("endgames-choose-count"))
        sleep(1)
        shot("live-13-next")
    }
}
