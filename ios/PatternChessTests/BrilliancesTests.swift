import XCTest
@testable import PatternChess

/// Mirrors src/review/brilliancies.test.ts.
final class BrilliancesTests: XCTestCase {
    func testAnalysisFindsTheSacrificeForThePlayerOnly() {
        let positions = GameAnalyzer.positions(pgn: "1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 *")
        var evals = positions.indices.map { EngineEval(scoreCp: $0 % 2 == 0 ? 30 : -30, bestMove: nil, pv: [], depth: 12) }
        evals[8] = EngineEval(scoreCp: 222, bestMove: "f3e5", pv: [], depth: 12)
        evals[9] = EngineEval(scoreCp: -235, bestMove: "g4d1", pv: [], depth: 12)
        let white = Brilliancies.fromAnalysis(gameId: "g1", positions: positions, evals: evals, playerSide: .white)
        XCTAssertEqual(white.count, 1)
        XCTAssertEqual(white.first?.ply, 8)
        XCTAssertEqual(white.first?.playedSan, "Nxe5")
        XCTAssertEqual(white.first?.sacrificePawns, 5)
        XCTAssertEqual(white.first?.cls, "brilliant")
        XCTAssertTrue(Brilliancies.fromAnalysis(gameId: "g1", positions: positions, evals: evals, playerSide: .black).isEmpty)
        XCTAssertTrue(Brilliancies.fromAnalysis(gameId: "g1", positions: positions, evals: evals, playerSide: nil).isEmpty)
    }

    func testReviewKeepsGreatMoves() {
        let kd3 = ReviewPly(index: 60, fenBefore: "8/8/8/3k4/8/8/2KP4/8 w - - 0 1", fenAfter: "8/8/8/3k4/8/3K4/3P4/8 b - - 1 1",
                            san: "Kd3", uci: "c2d3", mover: .white, evalBefore: 659, evalAfter: -685, bestMove: "c2d3", secondBestEval: 0)
        XCTAssertEqual(Brilliancies.fromReview(gameId: "g1", plies: [kd3], userColor: .white).first?.cls, "great")
        XCTAssertTrue(Brilliancies.fromReview(gameId: "g1", plies: [kd3], userColor: .black).isEmpty)
    }

    func testInsertEncodesSnakeCase() throws {
        let row = BrillianceInsert(gameId: "g", ply: 1, fen: "f", playedUci: "e2e4", playedSan: "e4", bestUci: nil,
                                   evalBefore: 1, evalAfter: 2, sacrificePawns: 0, cls: "great", source: "review")
        let json = String(data: try JSONEncoder().encode(row), encoding: .utf8) ?? ""
        XCTAssertTrue(json.contains("\"class\":\"great\""))
        XCTAssertTrue(json.contains("\"game_id\":\"g\""))
    }
}
