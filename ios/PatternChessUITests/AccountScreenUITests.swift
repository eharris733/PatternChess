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

        // A newly earned reward opens over Today first.
        let later = app.buttons["reward-later"]
        if later.waitForExistence(timeout: 8) { later.tap(); sleep(1) }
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
        // Accounts (chess sites, sign-in methods, sync preferences) sit above
        // the plan, so drag in small steps until every preset is on screen.
        for _ in 0..<10 where !(app.buttons["commitment-obsessed"].isHittable && app.buttons["commitment-casual"].isHittable) {
            let start = scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
            start.press(forDuration: 0.05, thenDragTo: scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)))
            sleep(1)
        }
        shot("71-account-plan")
        for id in ["commitment-casual", "commitment-regular", "commitment-serious", "commitment-obsessed"] {
            XCTAssertTrue(app.buttons[id].isHittable, "\(id) not hittable")
        }
        // The top bar keeps its close button above the content.
        XCTAssertTrue(app.buttons["top-close"].firstMatch.isHittable)

        // The GPL text is readable in the app.
        let licences = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Open-source licences'")).firstMatch
        for _ in 0..<12 where !(licences.exists && licences.isHittable) { scroll.swipeUp() }
        licences.tap()
        let read = app.buttons["licence-text"]
        XCTAssertTrue(read.waitForExistence(timeout: 5))
        sleep(1)
        shot("72-licences")
        read.tap()
        XCTAssertTrue(app.staticTexts["GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007"].waitForExistence(timeout: 5))
        sleep(1)
        shot("73-licence-text")
    }

    /// An unlocked achievement's Share opens the card, then the system share sheet.
    func testAchievementShareCard() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        guard env["PC_DEV_EMAIL"] != nil else { throw XCTSkip("set PC_DEV_EMAIL / PC_DEV_PASSWORD") }
        let app = XCUIApplication()
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD"] {
            if let v = env[key] { app.launchEnvironment[key] = v }
        }
        app.launchEnvironment["PC_DEBUG_ACCOUNT_SUB"] = "achievements"
        app.launch()

        func shot(_ name: String) {
            let png = XCUIScreen.main.screenshot().pngRepresentation
            if let dir = env["PC_SHOT_DIR"] {
                try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
            }
        }

        let account = app.descendants(matching: .any).matching(identifier: "account-button")
            .allElementsBoundByIndex.first { $0.exists && $0.isHittable }
        let button = account ?? app.buttons["account-button"].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 40))
        button.tap()
        XCTAssertTrue(app.scrollViews["achievements-scroll"].waitForExistence(timeout: 15))
        let share = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'achievement-share-'")).firstMatch
        guard share.waitForExistence(timeout: 15) else { throw XCTSkip("this account has no unlocked achievement") }
        sleep(1)
        shot("80-achievements")
        share.tap()
        XCTAssertTrue(app.images["achievement-share-preview"].waitForExistence(timeout: 10))
        sleep(1)
        shot("81-achievement-share")
        app.buttons["achievement-share-go"].tap()
        sleep(2)
        shot("82-achievement-share-sheet")
    }
}
