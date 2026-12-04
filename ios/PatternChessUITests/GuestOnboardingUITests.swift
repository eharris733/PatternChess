import XCTest

/// The guest flow (2026-12-03, the web's guest onboarding): type a username,
/// train your own blunders as a guest account, meet the sign-up wall after 5,
/// sign up from it and land back in training with the positions kept.
/// Needs a local backend (AUTH_TEST_MODE=1) and a public account with games:
///
///   TEST_RUNNER_PC_API_BASE_URL=http://localhost:8790 \
///   TEST_RUNNER_PC_LICHESS_USER=<public lichess name> \
///   xcodebuild test … -only-testing:PatternChessUITests/GuestOnboardingUITests
final class GuestOnboardingUITests: XCTestCase {
    private var app: XCUIApplication!
    private let env = ProcessInfo.processInfo.environment

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        if let base = env["PC_API_BASE_URL"] { app.launchEnvironment["PC_API_BASE_URL"] = base }
        app.launchEnvironment["PC_RESET_SESSION"] = "1"
        app.launchEnvironment["PC_UI_TEST"] = "1"
    }

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = env["PC_SHOT_DIR"] {
            try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    private func wait(_ element: XCUIElement, _ timeout: TimeInterval = 20, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: timeout), "missing \(element)", file: file, line: line)
    }

    private func any(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }

    /// Tap from-square then to-square (the board's value is its FEN).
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

    /// Plays the stored answer (debug builds expose it) until the result shows.
    private func solve() {
        let board = app.otherElements["drill-board"].firstMatch
        // A session that ran out waits for the import's next position.
        wait(board, 180)
        for _ in 0..<8 {
            if app.buttons["drill-next"].exists { return }
            let label = app.staticTexts["debug-answer"].firstMatch.label
            guard let answer = label.split(separator: "|").first.map(String.init), answer.count >= 4 else {
                sleep(1)
                continue
            }
            play(answer, on: board)
            _ = app.buttons["drill-next"].waitForExistence(timeout: 3)
        }
    }

    func testUsernameToTrainingToWallToAccount() throws {
        guard let user = env["PC_LICHESS_USER"] else { throw XCTSkip("set PC_LICHESS_USER") }
        app.launch()

        let field = app.textFields["guest-username"]
        wait(field, 30)
        app.buttons["guest-platform-lichess"].tap()
        field.tap()
        field.typeText(user)
        wait(any("guest-found"), 20)
        shot("70-guest-start")
        app.buttons["guest-start"].tap()

        // The import screen, then the first position (games analyze on the phone).
        wait(any("first-import-progress"), 30)
        sleep(3)
        shot("71-guest-first-import")
        wait(app.otherElements["drill-board"].firstMatch, 300)
        sleep(1)
        shot("72-guest-first-position")

        // Five positions, then the wall (no way past it but signing up).
        for i in 0..<5 {
            solve()
            if i == 0 { shot("73-guest-solved") }
            let next = app.buttons["drill-next"]
            wait(next, 10)
            next.tap()
            if any("guest-wall-final").waitForExistence(timeout: 3) { break }
        }
        wait(any("guest-wall-final"), 60)
        XCTAssertEqual(any("guest-count").label.contains("5"), true)
        sleep(1)
        shot("74-guest-wall")

        // Sign up (test-mode email) from the wall.
        let email = "guest-ios-\(Int(Date().timeIntervalSince1970))@patternchess.test"
        let devEmail = app.textFields["dev-email"]
        wait(devEmail, 10)
        for _ in 0..<5 where !devEmail.isHittable { app.swipeUp() }
        devEmail.tap()
        devEmail.typeText(email)
        let secure = app.secureTextFields["dev-password"]
        secure.tap()
        secure.typeText("guest-ios-password-1")
        // The wall's email form starts on "Create account".
        XCTAssertEqual(app.switches["dev-create"].value as? String, "1")
        app.buttons["dev-submit"].tap()

        // Back in training on the real account: the guest bar is gone.
        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: any("guest-count"))
        waitForExpectations(timeout: 30)
        XCTAssertTrue(app.buttons["tab-train"].waitForExistence(timeout: 30) || any("drill-board").exists)
        sleep(2)
        shot("75-after-sign-up")
    }
}
