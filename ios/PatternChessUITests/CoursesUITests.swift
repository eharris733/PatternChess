import XCTest

/// Courses against a local backend (scripts/dev-api.sh, `npm run courses:sync -- --local`),
/// signed in as an account with Supporter perks and days 1–2 of the French course done.
/// Saves a screenshot per screen to `PC_SHOT_DIR`.
///
///   TEST_RUNNER_PC_API_BASE_URL=http://localhost:8788 \
///   TEST_RUNNER_PC_DEV_EMAIL=… TEST_RUNNER_PC_DEV_PASSWORD=… \
///   TEST_RUNNER_PC_SHOT_DIR=/path/for/pngs \
///   xcodebuild test -scheme PatternChess -only-testing:PatternChessUITests/CoursesUITests …
final class CoursesUITests: XCTestCase {
    private var app: XCUIApplication!
    private var shotDir: String? { ProcessInfo.processInfo.environment["PC_SHOT_DIR"] }

    private func launch(course: String) {
        continueAfterFailure = false
        app = XCUIApplication()
        let env = ProcessInfo.processInfo.environment
        guard env["PC_DEV_EMAIL"] != nil else {
            // Needs the local backend and a test account.
            return
        }
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD"] {
            if let v = env[key] { app.launchEnvironment[key] = v }
        }
        app.launchEnvironment["PC_DEBUG_SHEET"] = "courses"
        app.launchEnvironment["PC_DEBUG_COURSE"] = course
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

    private func element(_ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    /// Tap from-square then to-square (the board faces the side to move).
    private func play(_ uci: String, on board: XCUIElement) {
        let fen = board.value as? String ?? ""
        let black = fen.split(separator: " ").dropFirst().first == "b"
        func point(_ sq: Substring) -> XCUICoordinate {
            let file = Int(sq.first!.asciiValue! - Character("a").asciiValue!)
            let rank = Int(String(sq.last!))!
            let col = black ? 7 - file : file
            let row = black ? rank - 1 : 8 - rank
            return board.coordinate(withNormalizedOffset: CGVector(dx: (Double(col) + 0.5) / 8, dy: (Double(row) + 0.5) / 8))
        }
        let chars = Array(uci)
        point(Substring(String(chars[0...1]))).tap()
        point(Substring(String(chars[2...3]))).tap()
    }

    func testCourseThenDay1QuoteAndRefutation() throws {
        launch(course: "french-complete-repertoire")
        try XCTSkipIf(app.launchEnvironment["PC_DEV_EMAIL"] == nil, "needs the local backend")
        wait(element("course-days"), 40)
        sleep(2)
        shot("courses-02-course")
        element("course-day-1").tap()

        // The lead-in plays, then the creator's intro quote.
        let quote = element("course-quote")
        wait(quote, 30)
        sleep(2)
        shot("courses-03-day1-quote")
        XCTAssertTrue(element("course-video").exists)

        let next = app.buttons["course-continue"]
        if next.exists { next.tap() }
        let board = element("course-board")
        wait(board)
        // 1...g5?! instead of the video's move: the engine answers it.
        play("g7g5", on: board)
        let retry = app.buttons["course-retry"]
        if retry.waitForExistence(timeout: 20) {
            wait(element("course-refutation-line"), 20)
            sleep(3)
            shot("courses-04-day1-refutation")
            retry.tap()
        } else {
            shot("courses-04-day1-good-too")
        }
    }

    func testQuoteSeeksTheClip() throws {
        launch(course: "french-complete-repertoire/1")
        try XCTSkipIf(app.launchEnvironment["PC_DEV_EMAIL"] == nil, "needs the local backend")
        let watch = element("course-watch")
        wait(watch, 40)
        sleep(2)
        watch.tap()
        wait(element("course-video"))
        sleep(8)
        shot("courses-06-day1-video")
    }

    func testDay3ForSupporters() throws {
        launch(course: "french-complete-repertoire/3")
        try XCTSkipIf(app.launchEnvironment["PC_DEV_EMAIL"] == nil, "needs the local backend")
        wait(element("course-day-title"), 40)
        wait(element("course-board"), 30)
        sleep(4)
        shot("courses-05-day3")
        XCTAssertFalse(element("course-supporter-gate").exists)
    }
}
