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

    func testALevelEndingLaterLostIsOneToHold() throws {
        for ev in [100, 0, -100] {
            let b = try blunder("b", evalBefore: ev)
            XCTAssertEqual(EndgameScenarios.derive(games: [game(result: "checkmated")], blunders: [b]).first?.deservedResult, "draw")
            XCTAssertTrue(EndgameScenarios.derive(games: [game(result: "agreed")], blunders: [b]).isEmpty, "a level ending that was held dropped nothing")
        }
        for ev in [-101, -200] {
            XCTAssertTrue(EndgameScenarios.derive(games: [game(result: "checkmated")], blunders: [try blunder("b", evalBefore: ev)]).isEmpty)
        }
    }

    func testALevelEndingOnlyAfterAnyBetterOne() throws {
        let level = try blunder("level", move: 40, evalBefore: 20)
        let better = try blunder("better", move: 48, evalBefore: 250)
        XCTAssertEqual(EndgameScenarios.derive(games: [game(result: "resigned")], blunders: [level, better]).first?.blunderId, "better")
    }

    func testTrainable() throws {
        func row(_ deserved: String, verified: Int?) throws -> EndgameScenarioRow {
            let at = verified == nil ? "null" : "\"2026-12-01T00:00:00.000Z\""
            let json = """
            {"id":"s","game_id":"g1","start_fen":"8/8/4k3/8/8/4K3/4P3/8 w - - 0 40","user_color":"white","deserved_result":"\(deserved)",
             "actual_result":"loss","status":"pending","verified_at":\(at),"verify_eval_cp":\(verified.map(String.init) ?? "null")}
            """
            return try JSONDecoder().decode(EndgameScenarioRow.self, from: Data(json.utf8))
        }
        XCTAssertTrue(EndgameScenarios.isTrainable(try row("draw", verified: -50), startEvalCp: nil))
        XCTAssertFalse(EndgameScenarios.isTrainable(try row("draw", verified: -51), startEvalCp: 200))
        XCTAssertTrue(EndgameScenarios.isTrainable(try row("draw", verified: nil), startEvalCp: -100))
        XCTAssertFalse(EndgameScenarios.isTrainable(try row("draw", verified: nil), startEvalCp: -101))
        XCTAssertFalse(EndgameScenarios.isTrainable(try row("win", verified: 100), startEvalCp: 400))
        XCTAssertFalse(EndgameScenarios.isTrainable(try row("win", verified: nil), startEvalCp: 100))
        XCTAssertTrue(EndgameScenarios.isTrainable(try row("win", verified: nil), startEvalCp: nil))

        XCTAssertEqual(try row("draw", verified: 20).rules, .practiceHold)
        XCTAssertEqual(try row("draw", verified: 180).rules, .finish)
        XCTAssertEqual(try row("win", verified: 400).rules, .finish)
    }

    func testFirstQualifyingBlunderWins() throws {
        let later = try blunder("late", move: 50, evalBefore: 500)
        let earlier = try blunder("early", move: 42, evalBefore: 500)
        XCTAssertEqual(EndgameScenarios.derive(games: [game(result: "0-1")], blunders: [later, earlier]).first?.blunderId, "early")
    }

    func testKeepVerdict() {
        XCTAssertTrue(EndgameScenarios.keep(deserved: "draw", userCp: 120))
        for cp in [100, 0, -50] { XCTAssertTrue(EndgameScenarios.keep(deserved: "draw", userCp: cp)) }
        for cp in [-51, -160] { XCTAssertFalse(EndgameScenarios.keep(deserved: "draw", userCp: cp)) }
        XCTAssertTrue(EndgameScenarios.keep(deserved: "win", userCp: 300))
        XCTAssertFalse(EndgameScenarios.keep(deserved: "win", userCp: 250))
    }

    func testUserPov() {
        XCTAssertEqual(EndgameScenarios.userPov(fen: "8/8/8/8/8/8/8/8 b - - 0 1", userColor: "white", scoreCp: 80), -80)
        XCTAssertEqual(EndgameScenarios.userPov(fen: "8/8/8/8/8/8/8/8 w - - 0 1", userColor: "white", scoreCp: 80), 80)
    }
}
