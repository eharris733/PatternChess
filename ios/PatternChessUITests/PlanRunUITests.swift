import XCTest

/// Today's whole plan in one run, against a local backend: two blunders, one
/// opening, a won ending and a held one, each step handing over to the next,
/// then the finished plan on Today. Needs an account whose plan is that short
/// and whose two rook endings are 1.Re8# and 1.Kxe2 (`PC_PLAN_RUN=1` says it is).
final class PlanRunUITests: XCTestCase {
    private var app: XCUIApplication!
    private var env: [String: String] { ProcessInfo.processInfo.environment }

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        if let dir = env["PC_SHOT_DIR"] { try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png")) }
    }

    private func el(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }

    private func waitFor(_ e: XCUIElement, _ timeout: TimeInterval = 40, line: UInt = #line) {
        XCTAssertTrue(e.waitForExistence(timeout: timeout), "missing \(e)", line: line)
    }

    private func move(_ uci: String, on board: XCUIElement) {
        let black = (board.value as? String ?? "").split(separator: " ").dropFirst().first == "b"
        let c = Array(uci)
        for i in [0, 2] {
            let file = Int(c[i].asciiValue! - 97), rank = Int(String(c[i + 1]))!
            let col = black ? 7 - file : file, row = black ? rank - 1 : 8 - rank
            board.coordinate(withNormalizedOffset: CGVector(dx: (Double(col) + 0.5) / 8, dy: (Double(row) + 0.5) / 8)).tap()
        }
    }

    /// Solves the position on screen, every move of it, then taps Next.
    private func solve() {
        let skip = app.buttons["drill-skip-intro"]
        if skip.waitForExistence(timeout: 3), skip.isHittable { skip.tap() }
        let board = el("drill-board")
        waitFor(board)
        let next = app.buttons["drill-next"]
        for _ in 0..<12 where !next.exists {
            let answer = app.staticTexts["debug-answer"].firstMatch
            if answer.exists, let uci = answer.label.split(separator: "|").first.map(String.init), uci.count >= 4 {
                move(uci, on: board)
            }
            _ = next.waitForExistence(timeout: 3)
        }
        waitFor(next)
        next.tap()
    }

    /// Plays the ending on the board: the rook mates, or the king takes the rook.
    private func ending() {
        waitFor(el("playout-status"))
        if el("endgames-intro-go").waitForExistence(timeout: 2) { el("endgames-intro-go").tap() }
        sleep(2)
        let board = el("endgame-board")
        move((board.value as? String ?? "").contains("4R1K1") ? "e1e8" : "d2e2", on: board)
        waitFor(el("playout-verdict"))
        sleep(2)
    }

    func testWholePlan() throws {
        continueAfterFailure = false
        try XCTSkipIf(env["PC_PLAN_RUN"] == nil, "needs a local backend and the short-plan account")
        app = XCUIApplication()
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD", "PC_DEBUG_THEME", "PC_RESET_SESSION"] {
            if let v = env[key] { app.launchEnvironment[key] = v }
        }
        app.launch()
        let notNow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Not Now"]
        if notNow.waitForExistence(timeout: 8) { notNow.tap() }
        if app.buttons["reward-later"].waitForExistence(timeout: 4) { app.buttons["reward-later"].tap() }

        waitFor(el("plan-start"))
        shot("p1-today")
        el("plan-start").tap()
        solve()
        solve()
        waitFor(el("plan-run-go"))
        shot("p2-blunders-done")
        el("plan-run-go").tap()
        solve()
        waitFor(el("plan-run-go"))
        shot("p3-openings-done")
        el("plan-run-go").tap()
        sleep(2)
        shot("p4-choose")
        waitFor(el("endgames-choose-count"))
        el("endgame-theme-rook").tap()
        waitFor(app.buttons["endgame-card"].firstMatch)
        sleep(1)
        shot("p4b-theme")
        app.buttons["endgame-card"].firstMatch.tap()
        ending()
        shot("p5-won")
        el("endgame-next").tap()
        ending()
        shot("p6-held")
        waitFor(el("plan-run-done"))
        el("endgame-next").tap()
        waitFor(el("plan-done-toggle"))
        sleep(2)
        shot("p7-today-done")
        for _ in 0..<12 where !el("recommended").isHittable { app.swipeUp(velocity: .slow) }
        sleep(1)
        shot("p8-recommended")
    }
}
