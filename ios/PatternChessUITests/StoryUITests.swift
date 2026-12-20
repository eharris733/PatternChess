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
        // The map may have opened further down the road.
        for _ in 0..<10 {
            if let e = hittable(id) { return e }
            app.swipeDown()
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
        XCTAssertNotEqual(radomir.value as? String, "locked")
        shot("72-story-map-chapter-1")
        radomir.tap()

        // No rating from games and no pick yet: the picker comes first.
        if app.buttons["story-rating-1200"].firstMatch.waitForExistence(timeout: 5) {
            sleep(1)
            shot("73-story-rating-picker")
            hittable("story-rating-1200")?.tap()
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

    /// Both maps end to end (arriving where you are, "Where am I?"), then the
    /// board picker: a locked board names its challenger, "Match theme" is free.
    func testMapsAndBoardPicker() throws {
        let city = app.buttons["pathway-checkham-city"]
        for (door, id) in [(app.buttons["pathway-lord-of-the-board"], "story-where"), (city, "play-where")] {
            wait(door, 40)
            sleep(1)
            if !door.isHittable { app.swipeUp() }
            door.tap()
            let whereAmI = app.buttons[id]
            wait(whereAmI, 20)
            sleep(3)
            shot("80-\(id)-arrived")
            for _ in 0..<14 { app.swipeDown(velocity: .fast) }
            for i in 0..<9 {
                shot("81-\(id)-\(i)")
                app.swipeUp()
            }
            whereAmI.tap()
            sleep(2)
            shot("82-\(id)")
            app.buttons["top-back"].firstMatch.tap()
        }
        app.terminate()
        app.launchEnvironment["PC_DEBUG_SHEET"] = "account"
        app.launch()
        let scroll = app.scrollViews["account-scroll"]
        wait(scroll, 40)
        let board = app.buttons["board-theme"]
        for _ in 0..<25 where !(board.exists && board.isHittable) { scroll.swipeUp(velocity: .slow) }
        sleep(1)
        board.tap()
        shot("83-board-picker")
        // Chapter 2's boards are never open to a free account.
        let keep = app.buttons["board-chivalric"]
        if keep.label.contains("locked") {
            keep.tap()
            wait(app.staticTexts["look-story-hint"], 5)
            XCTAssertTrue(app.staticTexts["look-story-hint"].label.contains("Beat Aeryn in The Lord of the Board"))
        } else {
            keep.tap()
            let on = NSPredicate { _, _ in keep.label.contains("selected") }
            expectation(for: on, evaluatedWith: nil)
            waitForExpectations(timeout: 10)
        }
        sleep(1)
        shot("84-board-picked")
    }

    /// First wins on both pathways, with an account that has beaten nobody
    /// (`PC_FIRST_WIN=1`): the popup leads on, the city stamps the case and
    /// shows the clue, the story gives its rewards once.
    func testFirstWins() throws {
        guard ProcessInfo.processInfo.environment["PC_FIRST_WIN"] != nil else { throw XCTSkip("needs a fresh account and PC_FIRST_WIN=1") }
        func win(_ prefix: String) {
            app.buttons["Black"].tap()
            app.buttons["\(prefix)-start"].tap()
            let board = app.otherElements["\(prefix)-board"].firstMatch
            wait(board, 20)
            // From Black's side of the board.
            func tap(_ col: Double, _ row: Double) {
                board.coordinate(withNormalizedOffset: CGVector(dx: (col + 0.5) / 8, dy: (row + 0.5) / 8)).tap()
            }
            sleep(4)
            tap(3, 6); tap(3, 4) // e7-e5
            sleep(4)
            tap(4, 7); tap(0, 3) // Qd8-h4#
            wait(app.staticTexts["\(prefix)-result"], 15)
            wait(app.buttons["\(prefix)-review"], 30)
            sleep(2)
        }
        app.terminate()
        app.launchEnvironment["PC_DEBUG_BOT_GIFT"] = "1"
        app.launchEnvironment["PC_DEBUG_PLAY"] = "pawnguin"
        app.launch()
        wait(app.buttons["bot-start"], 60)
        shot("90-city-intro")
        win("bot")
        shot("91-city-won")
        app.buttons["bot-face-next"].tap()
        wait(app.buttons["bot-start"], 10)
        shot("92-city-next")
        app.buttons["top-close"].firstMatch.tap()
        wait(app.buttons["clue-got-it"], 20)
        sleep(3)
        shot("93-city-clue")
        app.buttons["clue-got-it"].tap()

        app.terminate()
        app.launchEnvironment["PC_DEBUG_PLAY"] = "radomir"
        app.launch()
        // The map under the intro has the same picker.
        if app.buttons["story-rating-1200"].firstMatch.waitForExistence(timeout: 60) {
            sleep(2)
            shot("94-story-rating")
            hittable("story-rating-1200")?.tap()
        }
        wait(app.buttons["story-start"], 20)
        win("story")
        shot("95-story-won")
        app.buttons["story-to-map"].tap()
        sleep(3)
        shot("96-story-next")
        XCTAssertEqual(app.buttons["story-bot-loche"].value as? String, "open")
        XCTAssertFalse(app.buttons["reward-later"].exists, "the duel already showed these rewards")
    }
}
