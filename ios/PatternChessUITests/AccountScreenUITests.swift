import XCTest

/// The account sheet: its top bar stays clear of the scrolled content and the
/// daily-plan presets are readable. Signed in like WalkthroughUITests.
final class AccountScreenUITests: XCTestCase {
    func testAccountTopAndPlanSection() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        guard env["PC_DEV_EMAIL"] != nil else { throw XCTSkip("set PC_DEV_EMAIL / PC_DEV_PASSWORD") }
        let app = XCUIApplication()
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD", "PC_DEBUG_THEME"] {
            if let v = env[key] { app.launchEnvironment[key] = v }
        }
        app.launch()

        func shot(_ name: String) {
            let png = XCUIScreen.main.screenshot().pngRepresentation
            let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
            if let dir = env["PC_SHOT_DIR"] {
                try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
            }
        }

        let account = app.descendants(matching: .any).matching(identifier: "account-button")
            .allElementsBoundByIndex.first { $0.exists && $0.isHittable }
        let button = account ?? app.buttons["account-button"].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 40))
        button.tap()
        let casual = app.buttons["commitment-casual"]
        XCTAssertTrue(casual.waitForExistence(timeout: 10))
        sleep(1)
        shot("70-account-top")

        // Scroll the plan section up under the top bar.
        let scroll = app.scrollViews["account-scroll"]
        XCTAssertTrue(scroll.waitForExistence(timeout: 5))
        let start = scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
        start.press(forDuration: 0.05, thenDragTo: scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45)))
        sleep(1)
        shot("71-account-plan")
        for id in ["commitment-casual", "commitment-regular", "commitment-serious", "commitment-obsessed"] {
            XCTAssertTrue(app.buttons[id].isHittable, "\(id) not hittable")
        }
        // The top bar keeps its close button above the content.
        XCTAssertTrue(app.buttons["top-close"].firstMatch.isHittable)
    }
}
