import XCTest

/// Today against a local backend: the rows of "Your game", "Change my plan" and
/// the plan's own rows. `PC_API_BASE_URL`, `PC_DEV_EMAIL`, `PC_DEV_PASSWORD` and
/// `PC_SHOT_DIR` come from the environment (TEST_RUNNER_ prefix); skipped without them.
final class TodayUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        guard let base = env["PC_API_BASE_URL"], let email = env["PC_DEV_EMAIL"], let password = env["PC_DEV_PASSWORD"] else {
            throw XCTSkip("no local backend")
        }
        app = XCUIApplication()
        app.launchEnvironment = [
            "PC_API_BASE_URL": base, "PC_DEV_EMAIL": email, "PC_DEV_PASSWORD": password, "PC_RESET_SESSION": "1", "PC_DEBUG_TAB": "today",
        ]
        app.launch()
    }

    private func shot(_ name: String) {
        guard let dir = ProcessInfo.processInfo.environment["PC_SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("t-\(name).png"))
    }

    private func button(_ id: String) -> XCUIElement { app.buttons[id].firstMatch }

    /// Scrolls until the button can be tapped clear of the tab bar, then taps it.
    private func tap(_ id: String, file: StaticString = #filePath, line: UInt = #line) {
        let b = button(id)
        XCTAssertTrue(b.waitForExistence(timeout: 20), id, file: file, line: line)
        for _ in 0..<8 {
            let y = b.frame.midY, h = app.frame.height
            if b.isHittable, y > 70, y < h - 110 { break }
            if y > h / 2 { app.swipeUp(velocity: .slow) } else { app.swipeDown(velocity: .slow) }
        }
        b.tap()
    }

    /// iOS may offer to save the password over the first screen.
    private func dismissPasswordSheet() {
        let sheet = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Not Now"]
        if sheet.waitForExistence(timeout: 3) { sheet.tap() }
        if app.buttons["Not Now"].exists { app.buttons["Not Now"].tap() }
    }

    func testChangeMyPlan() throws {
        XCTAssertTrue(button("change-plan-open").waitForExistence(timeout: 40))
        dismissPasswordSheet()
        tap("change-plan-open")
        if button("plan-tips-next").waitForExistence(timeout: 3) {
            button("plan-tips-next").tap()
            sleep(1)
            shot("ui-tip2")
            button("plan-tips-next").tap()
            XCTAssertTrue(button("plan-tips-next").waitForNonExistence(timeout: 3))
        }
        // Start from the suggested plan, whatever an earlier run left.
        tap("change-plan-reset")
        // A free plan holds 5 openings: the sixth opens the supporter sheet.
        for _ in 0..<2 { tap("change-plan-openings-more") }
        XCTAssertEqual(app.staticTexts["change-plan-openings-count"].label, "5")
        tap("change-plan-openings-more")
        XCTAssertTrue(app.staticTexts["A bigger plan"].waitForExistence(timeout: 5))
        shot("ui-bigger")
        app.buttons["Close"].firstMatch.tap()
        sleep(1)
        XCTAssertEqual(app.staticTexts["change-plan-openings-count"].label, "5")
        // Play leaves the plan; Endgames moves to the top.
        tap("change-plan-play-fewer")
        XCTAssertEqual(app.staticTexts["change-plan-play-count"].label, "0")
        let grip = app.descendants(matching: .any)["change-plan-endgames-grip"].firstMatch
        let top = app.descendants(matching: .any)["change-plan-train-grip"].firstMatch
        grip.press(forDuration: 0.2, thenDragTo: top, withVelocity: .slow, thenHoldForDuration: 0.3)
        sleep(1)
        XCTAssertLessThan(grip.frame.midY, top.frame.midY)
        shot("ui-change")
        tap("change-plan-save")
        XCTAssertTrue(button("plan-step-endgames").waitForExistence(timeout: 15))
        sleep(2)
        XCTAssertLessThan(button("plan-step-endgames").frame.midY, button("plan-step-train").frame.midY)
        XCTAssertFalse(button("plan-step-play").exists)
        XCTAssertTrue(button("plan-start").label.lowercased().contains("endgames"))
        XCTAssertTrue(button("plan-step-openings").label.contains("of 5"))
        shot("ui-changed")
        // Back to the suggested plan: every goal is there again.
        tap("change-plan-open")
        tap("change-plan-reset")
        tap("change-plan-save")
        XCTAssertTrue(button("plan-step-play").waitForExistence(timeout: 15))
        XCTAssertLessThan(button("plan-step-train").frame.midY, button("plan-step-endgames").frame.midY)
    }

    func testRowsOpenAndGoSomewhere() throws {
        XCTAssertTrue(button("row-tactics").waitForExistence(timeout: 40))
        dismissPasswordSheet()
        tap("row-tactics")
        tap("tactics-all")
        XCTAssertTrue(button("phase-middlegame").waitForExistence(timeout: 5))
        tap("phase-middlegame")
        shot("ui-phase-drill")
        XCTAssertTrue(app.descendants(matching: .any)["drill-close"].firstMatch.waitForExistence(timeout: 20) || app.buttons["Close"].firstMatch.waitForExistence(timeout: 5))
        sleep(4)
        shot("ui-phase-drill")
        app.buttons["Close"].firstMatch.tap()
        if app.buttons["Leave"].waitForExistence(timeout: 2) { app.buttons["Leave"].tap() }
        // One row at a time.
        tap("row-progress")
        XCTAssertFalse(button("tactics-all").exists)
        tap("path-toggle")
        sleep(1)
        shot("ui-path")
        tap("progress-achievements")
        sleep(3)
        shot("ui-achievements")
        app.swipeDown(velocity: .fast)
        if app.buttons["Back"].exists { app.buttons["Back"].firstMatch.tap() }
        sleep(1)
        tap("row-leaderboards")
        XCTAssertTrue(button("chapter-leaderboard").waitForExistence(timeout: 5))
        sleep(2)
        shot("ui-leaderboard")
    }
}
