import XCTest

/// Courses against a local backend (scripts/dev-api.sh, `npm run courses:sync -- --local`),
/// signed in as an account with Supporter perks. The walk needs day 1 of the
/// French course not done yet.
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
        app.launchEnvironment["PC_RESET_SESSION"] = "1"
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

    /// The authored move at every position of a built lesson (src/generated/course-lessons, read from the checkout).
    private func answers(_ lesson: String) throws -> [String: String] {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let data = try Data(contentsOf: root.appendingPathComponent("src/generated/course-lessons/\(lesson).json"))
        let study = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        var out: [String: String] = [:]
        func epd(_ fen: String) -> String { fen.split(separator: " ").prefix(4).joined(separator: " ") }
        func walk(_ fen: String, _ nodes: [[String: Any]]) {
            if let uci = nodes.first?["uci"] as? String, out[epd(fen)] == nil { out[epd(fen)] = uci }
            for n in nodes { walk(n["fen"] as? String ?? "", n["children"] as? [[String: Any]] ?? []) }
        }
        for c in study?["chapterData"] as? [[String: Any]] ?? [] {
            walk(c["startFen"] as? String ?? "", c["moves"] as? [[String: Any]] ?? [])
        }
        return out
    }

    /// Plays day 1 to the end: lead-ins skipped, the author's move at every
    /// position, then the done card, the plan question and the next lesson.
    func testPlaysDay1ToTheEnd() throws {
        launch(course: "french-complete-repertoire/1")
        try XCTSkipIf(app.launchEnvironment["PC_DEV_EMAIL"] == nil, "needs the local backend")
        let answers = try answers("french-complete-repertoire-d1")
        let board = element("course-board")
        wait(board, 40)
        let hint = app.buttons["lesson-hint"], next = app.buttons["course-next"], skip = app.buttons["lesson-skip"]
        var moves = 0, sinceShot = 0
        while !app.buttons["course-next-day"].exists {
            sinceShot += 1
            XCTAssertLessThan(sinceShot, 400, "stuck: \(element("course-status").label)")
            if sinceShot >= 400 { return }
            if skip.exists { usleep(200_000); continue }
            if next.exists {
                if next.label == "Finish the lesson" { shot("lesson-end") } else if next.label == "Next chapter" { shot("lesson-chapter-end") }
                next.tap()
                continue
            }
            guard hint.exists, hint.isEnabled else { usleep(200_000); continue }
            let fen = (board.value as? String ?? "").split(separator: " ").prefix(4).joined(separator: " ")
            guard let uci = answers[fen] else { usleep(200_000); continue }
            play(uci, on: board)
            moves += 1
            if moves == 3 { usleep(900_000); shot("lesson-mid") }
            usleep(500_000)
        }
        XCTAssertGreaterThan(moves, 3)
        sleep(2)
        shot("lesson-done")
        let add = app.buttons["course-plan-add"]
        if add.exists {
            add.tap()
            wait(element("course-plan-added"))
            shot("lesson-plan-added")
        }
        app.buttons["course-next-day"].tap()
        // A fresh screen, not day 1's.
        wait(element("course-board"), 30)
        sleep(2)
        shot("lesson-day2")
    }

    func testHintMissesVideoChaptersAndMoves() throws {
        launch(course: "french-complete-repertoire/1")
        try XCTSkipIf(app.launchEnvironment["PC_DEV_EMAIL"] == nil, "needs the local backend")
        let board = element("course-board")
        wait(board, 40)
        let skip = app.buttons["lesson-skip"], hint = app.buttons["lesson-hint"]
        if skip.waitForExistence(timeout: 5) { shot("lesson-leadin") }
        wait(hint, 30)
        sleep(1)
        shot("lesson-start")
        hint.tap()
        usleep(600_000)
        shot("lesson-hint-piece")
        hint.tap()
        usleep(600_000)
        shot("lesson-hint-move")
        // A move nobody recommends: refuted, then the position comes back by itself.
        let white = (board.value as? String ?? "").contains(" w ")
        play(white ? "h2h4" : "h7h5", on: board)
        usleep(900_000)
        shot("lesson-miss")
        sleep(6)
        shot("lesson-after-miss")
        app.buttons["lesson-chapters-toggle"].tap()
        wait(app.buttons["lesson-moves-toggle"])
        sleep(1)
        shot("lesson-chapters")
        app.buttons["lesson-moves-toggle"].tap()
        sleep(1)
        shot("lesson-moves")
        app.buttons["lesson-video-toggle"].tap()
        wait(element("lesson-video-slider"))
        sleep(10)
        shot("lesson-video")
        app.buttons["lesson-back-to-board"].tap()
        wait(board)
        sleep(1)
        shot("lesson-back")
    }

    func testDay3ForSupporters() throws {
        launch(course: "french-complete-repertoire/3")
        try XCTSkipIf(app.launchEnvironment["PC_DEV_EMAIL"] == nil, "needs the local backend")
        // Locked until days 1 and 2 are done, open right after.
        XCTAssertTrue(element("course-board").waitForExistence(timeout: 40) || element("course-day-locked").exists)
        sleep(3)
        shot("courses-day3")
        XCTAssertFalse(element("course-supporter-gate").exists)
    }
}
