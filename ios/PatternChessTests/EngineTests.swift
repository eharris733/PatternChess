import XCTest
@testable import PatternChess

/// Stockfish on device (needs the NNUE files from scripts/ios/fetch-nnue.sh).
final class EngineTests: XCTestCase {
    func testFindsMateInOne() async throws {
        // Scholar's mate pattern: Qxf7#.
        let fen = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4"
        let e = try await StockfishEngine.shared.evaluate(fen: fen, depth: 10)
        XCTAssertEqual(e.bestMove, "f3f7")
        XCTAssertTrue(WinningChances.isMateScore(e.scoreCp), "score \(e.scoreCp)")
        XCTAssertGreaterThan(e.scoreCp, 0)
    }

    func testMatedSideScoresNegative() async throws {
        // Black is checkmated (Fool's mate).
        let fen = "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3"
        let e = try await StockfishEngine.shared.evaluate(fen: fen, depth: 5)
        XCTAssertNil(e.bestMove)
        XCTAssertLessThan(e.scoreCp, -5000)
    }

    /// A search's last score line used to be read after the next search began,
    /// so a position could get the score of the one before it.
    func testBackToBackSearchesKeepTheirOwnScores() async throws {
        let positions = GameAnalyzer.positions(pgn: "1. e4 e5 2. Nf3 Qh4 3. Nxh4 Nc6 *")
        for round in 0..<10 {
            var evals: [EngineEval] = []
            for p in positions { evals.append(try await StockfishEngine.shared.evaluate(fen: p.fen, depth: 12)) }
            XCTAssertLessThan(abs(evals[3].scoreCp), 150, "round \(round): level before 2...Qh4")
            XCTAssertGreaterThan(evals[4].scoreCp, 300, "round \(round): White wins the queen")
            XCTAssertLessThan(evals[5].scoreCp, -300, "round \(round): Black is a queen down")
            XCTAssertTrue(evals.allSatisfy { $0.depth == 12 }, "round \(round): depths \(evals.map(\.depth))")
        }
    }

    func testAnalyzerFlagsAHangingQueen() async throws {
        // 1.e4 e5 2.Qh5 Nc6 3.Qxe5+?? hangs nothing — use a clear blunder instead:
        // 1.e4 e5 2.Nf3 Qh4?? 3.Nxh4 — Black hangs the queen on move 2.
        let pgn = """
        [White "opp"]
        [Black "me"]

        1. e4 e5 2. Nf3 Qh4 3. Nxh4 Nc6 *
        """
        var game = try JSONDecoder().decode(GameRow.self, from: Data(#"{"id":"g1"}"#.utf8))
        game.pgn = pgn
        game.userColor = "black"
        let rows = try await GameAnalyzer.analyze(game: game)
        let queenBlunder = rows.first { $0.playedMove == "d8h4" }
        XCTAssertNotNil(queenBlunder, "rows: \(rows.map(\.playedMove))")
        XCTAssertEqual(queenBlunder?.sideToMove, "black")
        XCTAssertEqual(queenBlunder?.moveNumber, 2)
        XCTAssertEqual(queenBlunder?.phase, "opening")
        XCTAssertTrue(rows.allSatisfy { $0.sideToMove == "black" }, "only the player's moves")
        XCTAssertGreaterThanOrEqual(queenBlunder?.evalSwing ?? 0, 15)
    }
}
