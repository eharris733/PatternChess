import XCTest

/// Blunders whose answer takes several moves, on the Debug fixture
/// (`PC_DEBUG_DRILL_SEED=lines`, no backend): play the first move by tapping
/// the board, the opponent's reply has to appear on the board, then the next
/// move, until the position is solved. Screenshots go to `PC_SHOT_DIR`.
///
///   TEST_RUNNER_PC_SHOT_DIR=/tmp/shots xcodebuild test -scheme PatternChess \
///     -only-testing:PatternChessUITests/DrillLineUITests …
final class DrillLineUITests: XCTestCase {
    private var app: XCUIApplication!
    private var shotDir: String? { ProcessInfo.processInfo.environment["PC_SHOT_DIR"] }

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchEnvironment["PC_DEBUG_SHEET"] = "drillfixture"
        app.launchEnvironment["PC_DEBUG_DRILL_SEED"] = "lines"
        app.launchEnvironment["PC_UI_TEST"] = "1"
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

    private func el(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }

    private var board: XCUIElement { el("drill-board") }
    private var boardFen: String { (board.value as? String) ?? "" }
    /// The placement and side to move, enough to tell positions apart.
    private func key(_ fen: String) -> String { fen.split(separator: " ").prefix(2).joined(separator: " ") }

    private func tap(_ square: String, flipped: Bool) {
        let chars = Array(square)
        let file = Int(chars[0].asciiValue! - Character("a").asciiValue!)
        let rank = Int(String(chars[1]))!
        let x = (Double(file) + 0.5) / 8, y = (Double(8 - rank) + 0.5) / 8
        board.coordinate(withNormalizedOffset: CGVector(dx: flipped ? 1 - x : x, dy: flipped ? 1 - y : y)).tap()
    }

    private func play(_ uci: String, flipped: Bool) {
        let s = Array(uci)
        tap(String(s[0...1]), flipped: flipped)
        tap(String(s[2...3]), flipped: flipped)
    }

    /// Waits for the board to show `fen` (placement + side to move).
    @discardableResult
    private func waitForBoard(_ fen: String, timeout: TimeInterval = 5) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if key(boardFen) == key(fen) { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        }
        return key(boardFen) == key(fen)
    }

    /// Each fixture: its moves (user, reply, user, …) and the positions after them.
    private struct Line {
        var name: String
        var flipped: Bool
        var moves: [(uci: String, after: String)]
    }

    private let lines: [Line] = [
        Line(name: "mate", flipped: false, moves: [
            ("f3h5", "1b2r2r/pp3k1p/2p2p1n/3p1N1B/8/1P1P2P1/P1PK4/4R3 b - - 1 25"),
            ("f7g8", "1b2r1kr/pp5p/2p2p1n/3p1N1B/8/1P1P2P1/P1PK4/4R3 w - - 2 26"),
            ("e1e8", "1b2R1kr/pp5p/2p2p1n/3p1N1B/8/1P1P2P1/P1PK4/8 b - - 0 26"),
        ]),
        Line(name: "black", flipped: true, moves: [
            ("g6e4", "6k1/pp3ppp/1b6/1Q6/3Nq3/N1Pn2P1/1P2r2P/5RK1 w - - 1 31"),
            ("b5c6", "6k1/pp3ppp/1bQ5/8/3Nq3/N1Pn2P1/1P2r2P/5RK1 b - - 2 31"),
            ("b7c6", "6k1/p4ppp/1bp5/8/3Nq3/N1Pn2P1/1P2r2P/5RK1 w - - 0 32"),
        ]),
        Line(name: "long", flipped: false, moves: [
            ("d5d7", "3r2r1/1p1R2k1/5p2/p3p2Q/P3q3/2PR1n1P/1P6/5N1K b - - 1 35"),
            ("d8d7", "6r1/1p1r2k1/5p2/p3p2Q/P3q3/2PR1n1P/1P6/5N1K w - - 0 36"),
            ("d3d7", "6r1/1p1R2k1/5p2/p3p2Q/P3q3/2P2n1P/1P6/5N1K b - - 0 36"),
            ("g7f8", "5kr1/1p1R4/5p2/p3p2Q/P3q3/2P2n1P/1P6/5N1K w - - 1 37"),
            ("h5f7", "5kr1/1p1R1Q2/5p2/p3p3/P3q3/2P2n1P/1P6/5N1K b - - 0 37"),
        ]),
    ]

    func testTheOpponentRepliesBetweenTheMovesOfALine() throws {
        XCTAssertTrue(board.waitForExistence(timeout: 30))
        for line in lines {
            RunLoop.current.run(until: Date().addingTimeInterval(1.2))
            shot("\(line.name)-0-start")
            var i = 0
            while i < line.moves.count {
                let user = line.moves[i]
                play(user.uci, flipped: line.flipped)
                // The user's own move lands at once (or the reply already followed it).
                let next = line.moves[safe: i + 1]
                XCTAssertTrue(waitForBoard(user.after, timeout: 3) || next.map { key(boardFen) == key($0.after) } == true,
                              "\(line.name): \(user.uci) never reached the board (\(boardFen))")
                shot("\(line.name)-\(i + 1)-played")
                guard let reply = next else { break }
                let replied = waitForBoard(reply.after, timeout: 5)
                shot("\(line.name)-\(i + 2)-reply")
                XCTAssertTrue(replied, "\(line.name): the reply \(reply.uci) never played after \(user.uci); board \(boardFen)")
                i += 2
            }
            let next = el("drill-next")
            XCTAssertTrue(next.waitForExistence(timeout: 5), "\(line.name): never solved")
            shot("\(line.name)-solved")
            next.tap()
        }

        // The other stored answer (Qh5+ instead of Re8+): the line's reply
        // (Rxe8) doesn't fit after it, so it solves at once, never left on
        // "Correct. Keep going." waiting for a reply that can't come.
        RunLoop.current.run(until: Date().addingTimeInterval(1.2))
        shot("alt-0-start")
        play("d5h5", flipped: false)
        let solved = el("drill-next").waitForExistence(timeout: 4)
        shot("alt-1-played")
        XCTAssertTrue(solved, "the other stored answer left the drill waiting; board \(boardFen)")
    }
}

private extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
