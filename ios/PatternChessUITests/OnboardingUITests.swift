import XCTest

/// A brand-new account goes through onboarding: connect a chess.com username,
/// import real games, analyze them on the device, solve the first position.
/// Needs a local backend and a fresh test account with no games:
///   TEST_RUNNER_PC_NEW_EMAIL / TEST_RUNNER_PC_NEW_PASSWORD / TEST_RUNNER_PC_CHESSCOM_USER
/// Without PC_CHESSCOM_USER the account has a username already (a Lichess
/// sign-in): the questions start at the time controls.
final class OnboardingUITests: XCTestCase {
    func testNewPlayerOnboarding() throws {
        let env = ProcessInfo.processInfo.environment
        guard let email = env["PC_NEW_EMAIL"], let password = env["PC_NEW_PASSWORD"] else {
            throw XCTSkip("set PC_NEW_EMAIL, PC_NEW_PASSWORD")
        }
        let user = env["PC_CHESSCOM_USER"]
        let app = XCUIApplication()
        app.launchEnvironment["PC_API_BASE_URL"] = env["PC_API_BASE_URL"] ?? "http://localhost:8788"
        app.launchEnvironment["PC_RESET_SESSION"] = "1"
        app.launchEnvironment["PC_DEV_EMAIL"] = email
        app.launchEnvironment["PC_DEV_PASSWORD"] = password
        app.launch()

        func shot(_ name: String) {
            let png = XCUIScreen.main.screenshot().pngRepresentation
            if let dir = env["PC_SHOT_DIR"] {
                try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
            }
        }

        if let user {
            let field = app.textFields["username-field"]
            XCTAssertTrue(field.waitForExistence(timeout: 30))
            shot("20-connect")
            field.tap()
            field.typeText(user)
            XCTAssertTrue(app.descendants(matching: .any)["lookup-found"].waitForExistence(timeout: 20))
            shot("21-connect-found")
            app.buttons["username-continue"].tap()
        }

        // Time controls, then the questions while the games load, then the plan.
        XCTAssertTrue(app.buttons["onb-tc-next"].waitForExistence(timeout: 20))
        shot("22-time-controls")
        app.buttons["onb-tc-next"].tap()
        if app.buttons["onb-target-skip"].waitForExistence(timeout: 20) {
            sleep(1)
            shot("22a-target")
            app.buttons["onb-target-skip"].tap()
        }
        XCTAssertTrue(app.buttons["onb-minutes-next"].waitForExistence(timeout: 20))
        shot("22b-minutes")
        app.buttons["onb-minutes-next"].tap()
        XCTAssertTrue(app.buttons["onb-focus-next"].waitForExistence(timeout: 10))
        app.buttons["onb-focus-next"].tap()
        if app.descendants(matching: .any)["onb-build"].waitForExistence(timeout: 5) { shot("22c-plan-finding") }
        // The button comes with the first position.
        XCTAssertTrue(app.buttons["onb-plan-start"].waitForExistence(timeout: 120))
        sleep(1)
        shot("23-plan")
        app.buttons["onb-plan-start"].tap()
        // The scan screen opens the drill once the first position is in.
        XCTAssertTrue(app.staticTexts["debug-answer"].firstMatch.waitForExistence(timeout: 90))
        // The first drill after onboarding opens with three tips over the page.
        let tipNext = app.buttons["drill-walkthrough-next"]
        if tipNext.waitForExistence(timeout: 10) {
            shot("24a-walkthrough")
            for _ in 0..<3 { tipNext.tap() }
        }
        sleep(1)
        shot("24-first-drill")
        // Leaving the first drill lands on Today.
        let close = app.buttons["drill-close"].firstMatch
        if close.exists, close.isHittable { close.tap() } else { app.buttons["tab-today"].tap() }
        XCTAssertTrue(app.descendants(matching: .any)["plan-card"].firstMatch.waitForExistence(timeout: 30))
        sleep(2)
        shot("25-today-after-onboarding")
    }
}
