import XCTest

/// The Lord of the Board, signed in: the Play hub, the story map, the first
/// challenger's intro (the self-rating picker when the account has no rating),
/// a few moves of the duel (the challenger answers), then a resign that the
/// server records (Review appears).
///
///   TEST_RUNNER_PC_API_BASE_URL=http://localhost:8790 \
///   TEST_RUNNER_PC_DEV_EMAIL=… TEST_RUNNER_PC_DEV_PASSWORD=… \
///   xcodebuild test -scheme PatternChess -only-testing:PatternChessUITests/StoryUITests …
final class StoryUITests: XCTestCase {
    private var app: XCUIApplication!
    private var shotDir: String? { ProcessInfo.processInfo.environment["PC_SHOT_DIR"] }

    override func setUpWithError() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        guard let email = env["PC_DEV_EMAIL"], let password = env["PC_DEV_PASSWORD"] else {
            throw XCTSkip("set PC_DEV_EMAIL / PC_DEV_PASSWORD")
        }
        app = XCUIApplication()
        if let base = env["PC_API_BASE_URL"] { app.launchEnvironment["PC_API_BASE_URL"] = base }
        app.launchEnvironment["PC_RESET_SESSION"] = "1"
        app.launchEnvironment["PC_UI_TEST"] = "1"
        app.launchEnvironment["PC_DEV_EMAIL"] = email
        app.launchEnvironment["PC_DEV_PASSWORD"] = password
        app.launchEnvironment["PC_DEBUG_TAB"] = "play"
        app.launch()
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

    private func hittable(_ id: String) -> XCUIElement? {
        app.descendants(matching: .any).matching(identifier: id).allElementsBoundByIndex.first { $0.exists && $0.isHittable }
    }

    private func scrollTo(_ id: String) -> XCUIElement? {
        for _ in 0..<6 {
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

    /// Waits until the board's FEN says it is White's move again (the challenger answered).
    private func waitForReply(_ board: XCUIElement, plies: Int) {
        let replied = NSPredicate { _, _ in
            let fields = ((board.value as? String) ?? "").split(separator: " ")
            return fields.dropFirst().first == "w" && (Int(fields.last ?? "") ?? 0) >= plies / 2 + 1
        }
        expectation(for: replied, evaluatedWith: nil)
        waitForExpectations(timeout: 45)
    }

    func testHubMapIntroAndADuelThatGetsRecorded() throws {
        let story = app.buttons["pathway-lord-of-the-board"]
        wait(story, 40)
        XCTAssertTrue(app.buttons["pathway-checkham-city"].exists)
        sleep(2)
        shot("70-play-hub")
        story.tap()

        wait(app.descendants(matching: .any)["story-hero"].firstMatch, 20)
        sleep(1)
        shot("71-story-map")
        guard let radomir = scrollTo("story-bot-radomir") else { return XCTFail("no Radomir row") }
        XCTAssertEqual(radomir.value as? String, "open")
        shot("72-story-map-chapter-1")
        radomir.tap()

        // No rating from games and no pick yet: the picker comes first.
        let casual = app.buttons["story-rating-1200"]
        if casual.waitForExistence(timeout: 5) {
            shot("73-story-rating-picker")
            casual.tap()
        }

        let start = app.buttons["story-start"]
        wait(start, 20)
        wait(app.staticTexts["story-intro-elo"], 20)
        sleep(1)
        shot("74-story-intro")
        start.tap()

        let board = app.otherElements["story-board"].firstMatch
        wait(board, 20)
        XCTAssertFalse(app.buttons["bot-takeback"].exists, "no take-backs in a duel")
        tapSquare("e2", on: board)
        tapSquare("e4", on: board)
        waitForReply(board, plies: 2)
        tapSquare("g1", on: board)
        tapSquare("f3", on: board)
        waitForReply(board, plies: 4)
        sleep(1)
        shot("75-story-duel")

        app.buttons["story-resign"].tap()
        wait(app.buttons["confirm-action"], 5)
        app.buttons["confirm-action"].tap()
        wait(app.staticTexts["story-result"], 10)
        // Recorded on the server: Review appears once recordGame answers.
        wait(app.buttons["story-review"], 30)
        sleep(1)
        shot("76-story-result")
    }
}
