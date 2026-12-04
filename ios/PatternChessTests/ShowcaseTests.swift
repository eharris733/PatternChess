import XCTest
@testable import PatternChess

/// Mirrors src/lib/showcase.test.ts.
final class ShowcaseTests: XCTestCase {
    private static let start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    private func b(
        _ id: String = "b1",
        gameId: String? = nil,
        swing: Int = 20,
        evalBefore: Int = 0,
        motifs: [String] = [],
        kind: String = "tactic",
        attempted: Int = 0,
        cycle: Int = 0,
        pv: [String]? = nil
    ) -> BlunderRow {
        let json = #"{"id":"x","fen":"\#(Self.start)","move_number":20,"played_move":"e2e4","side_to_move":"white"}"#
        var row = try! JSONDecoder().decode(BlunderRow.self, from: Data(json.utf8))
        row.id = id
        row.gameId = gameId
        row.evalSwing = swing
        row.evalBefore = evalBefore
        row.evalAfter = 0
        row.motifs = motifs
        row.kind = kind
        row.timesAttempted = attempted
        row.cycleNumber = cycle
        row.solutionLine = pv.map { SolutionLine(pv: $0, playedPv: [], v: 1) }
        return row
    }

    // MARK: showcaseScore

    func testScoreStartsFromTheSwing() {
        XCTAssertEqual(Showcase.score(b(swing: 33)), 33)
    }

    func testAttackingMissOutranksQuietDefenceOfTheSameSwing() {
        XCTAssertEqual(Showcase.score(b(motifs: ["missedFork"])), 45)
        XCTAssertEqual(Showcase.score(b(motifs: ["allowedFork", "defensiveMistake"])), 0)
    }

    func testMatesAndFreePiecesGetTheExtraBonus() {
        XCTAssertEqual(Showcase.score(b(motifs: ["hangingPiece"])), 55)
        XCTAssertEqual(Showcase.score(b(motifs: ["missedMate"])), 55)
        // A forced mate counts even without a motif tag.
        XCTAssertEqual(Showcase.score(b(evalBefore: 9995)), 55)
    }

    func testPrefersAOneMoveAnswerOverALongerForcingLine() {
        let short = b(evalBefore: 9995, pv: ["e2e4"])
        let long = b(evalBefore: 9995, pv: ["e2e4", "e7e5", "d1h5"])
        XCTAssertEqual(Showcase.score(short) - Showcase.score(long), 10)
    }

    // MARK: isEasyFind

    /// White to move, the black queen on d5 hangs to Qxd5.
    private static let hungQueen = "4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1"

    private func onHungQueen(swing: Int = 20, pv: [String]? = ["d1d5"], correct: String? = nil, id: String = "b1") -> BlunderRow {
        var r = b(id, swing: swing, pv: pv)
        r.fen = Self.hungQueen
        if let correct { r.correctMoves = [CorrectMove(move: correct, eval: 900)] }
        return r
    }

    func testEasyFindIsAOneMoveCaptureCheckOrShortMate() {
        XCTAssertTrue(Showcase.isEasyFind(onHungQueen()))
        XCTAssertTrue(Showcase.isEasyFind(onHungQueen(pv: nil, correct: "d1d5")))
        XCTAssertTrue(Showcase.isEasyFind(b(evalBefore: 9999)))
    }

    func testEasyFindIsNotAQuietMoveOrALongerLine() {
        XCTAssertFalse(Showcase.isEasyFind(b(pv: ["e2e4"])))
        XCTAssertFalse(Showcase.isEasyFind(b(evalBefore: 9995, pv: ["e2e4", "e7e5", "d1h5"])))
    }

    func testAHungQueenOutranksAQuietMoveButNotAMuchBiggerSwing() {
        let easy = onHungQueen(swing: 30, id: "easy")
        let quiet = b("quiet", swing: 30, pv: ["e2e4"])
        XCTAssertEqual(Showcase.score(easy) - Showcase.score(quiet), Showcase.easyFindBonus)
        let huge = b("huge", swing: 60)
        let smallEasy = onHungQueen(swing: 20, id: "small-easy")
        XCTAssertEqual(Showcase.rank([smallEasy, huge]).map(\.id), ["huge", "small-easy"])
    }

    // MARK: isAttackingMiss

    func testIsAttackingMissForMissedTagsAndForcedMatesOnly() {
        XCTAssertTrue(Showcase.isAttackingMiss(b(motifs: ["missedPin"])))
        XCTAssertFalse(Showcase.isAttackingMiss(b(motifs: ["leftPieceHanging"])))
        XCTAssertTrue(Showcase.isAttackingMiss(b(evalBefore: 9990)))
    }

    // MARK: rankShowcase

    func testRankPutsTheBiggestAttackingSwingFirstAndKeepsTies() {
        let rows = [
            b("small", swing: 18),
            b("defence", swing: 50, motifs: ["defensiveMistake"]),
            b("mate", swing: 40, motifs: ["missedMate"]),
            b("tieA", swing: 25),
            b("tieB", swing: 25),
        ]
        XCTAssertEqual(Showcase.rank(rows).map(\.id), ["mate", "defence", "tieA", "tieB", "small"])
    }

    func testRankAvoidsTwoPositionsFromTheSameGameInARow() {
        let rows = [
            b("g1a", gameId: "g1", swing: 60),
            b("g1b", gameId: "g1", swing: 55),
            b("g2a", gameId: "g2", swing: 30),
        ]
        XCTAssertEqual(Showcase.rank(rows).map(\.id), ["g1a", "g2a", "g1b"])
    }

    func testRankFallsBackToTheSameGameWhenNothingElseIsLeft() {
        let rows = [b("x", gameId: "g1", swing: 60), b("y", gameId: "g1", swing: 50)]
        XCTAssertEqual(Showcase.rank(rows).map(\.id), ["x", "y"])
    }

    // MARK: showcaseOrder

    func testOrderRanksNewTacticsAndLeavesTheRestInOrder() {
        let queue = [
            b("review", attempted: 2, cycle: 1),
            b("endgame", swing: 90, kind: "endgame"),
            b("small", swing: 16),
            b("opening", swing: 80, kind: "opening"),
            b("big", swing: 70),
        ]
        XCTAssertEqual(Showcase.order(queue).map(\.id), ["big", "small", "review", "endgame", "opening"])
    }

    // MARK: leadWith

    func testLeadWithMovesIdsToTheFrontAndSkipsUnknownIds() {
        let queue = [b("a"), b("b"), b("c"), b("d")]
        XCTAssertEqual(Showcase.leadWith(queue, ids: ["c", "zz", "a"]).map(\.id), ["c", "a", "b", "d"])
        XCTAssertEqual(Showcase.leadWith(queue, ids: []).map(\.id), ["a", "b", "c", "d"])
    }

    // MARK: inShowcase

    func testInShowcaseHoldsUntilThirtyPositions() {
        XCTAssertTrue(Showcase.inShowcase(positionsTrained: 0))
        XCTAssertFalse(Showcase.inShowcase(positionsTrained: nil))
        XCTAssertTrue(Showcase.inShowcase(positionsTrained: Showcase.positions - 1))
        XCTAssertFalse(Showcase.inShowcase(positionsTrained: Showcase.positions))
    }
}
