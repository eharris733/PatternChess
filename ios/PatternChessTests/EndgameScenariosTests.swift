import XCTest
@testable import PatternChess

/// The phone's port of scenario derivation and the trainable rule
/// (src/services/endgameScenarioService.test.ts, endgameScenarioVerifier.test.ts).
final class EndgameScenariosTests: XCTestCase {
    private func blunder(_ id: String, game: String = "g1", move: Int = 40, evalBefore: Int) throws -> BlunderRow {
        let json = """
        {"id":"\(id)","game_id":"\(game)","fen":"8/8/4k3/8/8/4K3/4P3/8 w - - 0 40","move_number":\(move),
         "played_move":"e3d3","eval_before":\(evalBefore),"side_to_move":"white"}
        """
        return try JSONDecoder().decode(BlunderRow.self, from: Data(json.utf8))
    }

    private func game(result: String, color: String = "white") -> ScenarioGameRow {
        ScenarioGameRow(id: "g1", platform: "lichess", result: result, userColor: color)
    }

    func testWinTargetFromPlusThreeInADrawOrLoss() throws {
        let b = try blunder("b1", evalBefore: 500)
        XCTAssertEqual(EndgameScenarios.derive(games: [game(result: "resigned")], blunders: [b]).first?.deservedResult, "win")
        XCTAssertEqual(EndgameScenarios.derive(games: [game(result: "agreed")], blunders: [b]).first?.actualResult, "draw")
    }

    func testDrawTargetOnlyFromPlusOneToThreeInALoss() throws {
        let b = try blunder("b1", evalBefore: 180)
        XCTAssertEqual(EndgameScenarios.derive(games: [game(result: "timeout")], blunders: [b]).first?.deservedResult, "draw")
        XCTAssertTrue(EndgameScenarios.derive(games: [game(result: "agreed")], blunders: [b]).isEmpty)
    }

    func testNothingFromPlusOneOrLess() throws {
        for ev in [100, 0, -200] {
            XCTAssertTrue(EndgameScenarios.derive(games: [game(result: "checkmated")], blunders: [try blunder("b", evalBefore: ev)]).isEmpty)
        }
    }

    func testFirstQualifyingBlunderWins() throws {
        let later = try blunder("late", move: 50, evalBefore: 500)
        let earlier = try blunder("early", move: 42, evalBefore: 500)
        XCTAssertEqual(EndgameScenarios.derive(games: [game(result: "0-1")], blunders: [later, earlier]).first?.blunderId, "early")
    }

    func testKeepVerdict() {
        XCTAssertTrue(EndgameScenarios.keep(deserved: "draw", userCp: 120))
        XCTAssertFalse(EndgameScenarios.keep(deserved: "draw", userCp: 100))
        XCTAssertTrue(EndgameScenarios.keep(deserved: "win", userCp: 300))
        XCTAssertFalse(EndgameScenarios.keep(deserved: "win", userCp: 250))
    }

    func testUserPov() {
        XCTAssertEqual(EndgameScenarios.userPov(fen: "8/8/8/8/8/8/8/8 b - - 0 1", userColor: "white", scoreCp: 80), -80)
        XCTAssertEqual(EndgameScenarios.userPov(fen: "8/8/8/8/8/8/8/8 w - - 0 1", userColor: "white", scoreCp: 80), 80)
    }
}
