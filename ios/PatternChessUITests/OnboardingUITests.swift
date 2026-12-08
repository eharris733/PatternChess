import XCTest

/// A brand-new account goes through onboarding: connect a chess.com username,
/// import real games, analyze them on the device, solve the first position.
/// Needs a local backend and a fresh test account with no games:
///   TEST_RUNNER_PC_NEW_EMAIL / TEST_RUNNER_PC_NEW_PASSWORD / TEST_RUNNER_PC_CHESSCOM_USER
final class OnboardingUITests: XCTestCase {
    func testNewPlayerOnboarding() throws {
        let env = ProcessInfo.processInfo.environment
        guard let email = env["PC_NEW_EMAIL"], let password = env["PC_NEW_PASSWORD"], let user = env["PC_CHESSCOM_USER"] else {
            throw XCTSkip("set PC_NEW_EMAIL, PC_NEW_PASSWORD, PC_CHESSCOM_USER")
        }
        let app = XCUIApplication()
        app.launchEnvironment["PC_API_BASE_URL"] = env["PC_API_BASE_URL"] ?? "http://localhost:8788"
        app.launchEnvironment["PC_DEV_EMAIL"] = email
        app.launchEnvironment["PC_DEV_PASSWORD"] = password
        app.launch()

        func shot(_ name: String) {
            let png = XCUIScreen.main.screenshot().pngRepresentation
            if let dir = env["PC_SHOT_DIR"] {
                try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
            }
        }

        let field = app.textFields["username-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 30))
        shot("20-connect")
        field.tap()
        field.typeText(user)
        XCTAssertTrue(app.descendants(matching: .any)["lookup-found"].waitForExistence(timeout: 20))
        shot("21-connect-found")
        app.buttons["username-continue"].tap()

        XCTAssertTrue(app.descendants(matching: .any)["import-progress"].waitForExistence(timeout: 20))
        sleep(4)
        shot("22-importing")
        let ready = app.buttons["scan-continue"]
        XCTAssertTrue(ready.waitForExistence(timeout: 300), "no first position within 5 minutes")
        let enabled = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isEnabled == true"), object: ready)
        _ = XCTWaiter().wait(for: [enabled], timeout: 300)
        if ready.exists { ready.tap() }
        let solve = app.buttons["results-start"]
        XCTAssertTrue(solve.waitForExistence(timeout: 30))
        sleep(1)
        shot("23-results")
        solve.tap()
        XCTAssertTrue(app.staticTexts["debug-answer"].firstMatch.waitForExistence(timeout: 20))
        sleep(1)
        shot("24-first-drill")
        // Leaving the first drill lands on Today.
        app.buttons["drill-close"].tap()
        XCTAssertTrue(app.descendants(matching: .any)["plan-card"].firstMatch.waitForExistence(timeout: 30))
        sleep(2)
        shot("25-today-after-onboarding")
    }
}
