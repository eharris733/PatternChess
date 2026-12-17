import XCTest
@testable import PatternChess

/// Cases copied from src/chess/adjudication.test.ts (+ endgameType).
final class AdjudicationTests: XCTestCase {
    typealias A = Adjudication

    // MARK: terminalState

    func testCheckmateByUser() throws {
        // Back-rank mate: Ra8#, black to move and mated.
        let fen = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1"
        let mated = try XCTUnwrap(ChessLogic.apply(UCIMove(from: "a1", to: "a8"), to: fen)).fen
        XCTAssertEqual(A.terminalState(fen: mated, userColor: .white), .checkmateByUser)
        XCTAssertEqual(A.terminalState(fen: mated, userColor: .black), .checkmateByOpponent)
    }

    func testStalemate() {
        XCTAssertEqual(A.terminalState(fen: "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", userColor: .white), .stalemate)
    }

    func testInsufficientMaterialIsDrawRule() {
        XCTAssertEqual(A.terminalState(fen: "8/8/4k3/8/8/4K3/8/8 w - - 0 1", userColor: .white), .drawRule)
        // K+B v K and same-coloured bishops (chess.js isInsufficientMaterial).
        XCTAssertEqual(A.terminalState(fen: "8/8/4k3/8/8/4K3/8/5B2 w - - 0 1", userColor: .white), .drawRule)
        XCTAssertEqual(A.terminalState(fen: "2b5/8/4k3/8/8/4K3/8/5B2 w - - 0 1", userColor: .white), .drawRule)
        XCTAssertNil(A.terminalState(fen: "1b6/8/4k3/8/8/4K3/8/5B2 w - - 0 1", userColor: .white))
    }

    func testFiftyMoveRuleIsDrawRule() {
        XCTAssertEqual(A.terminalState(fen: "4k3/8/8/8/8/8/R7/4K3 w - - 100 80", userColor: .white), .drawRule)
        XCTAssertNil(A.terminalState(fen: "4k3/8/8/8/8/8/R7/4K3 w - - 99 80", userColor: .white))
    }

    func testLivePosition() {
        XCTAssertNil(A.terminalState(fen: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", userColor: .white))
    }

    func testThirdOccurrenceIsRepetition() {
        let fen = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"
        XCTAssertNil(A.terminalState(fen: fen, userColor: .white, repetitions: 2))
        XCTAssertEqual(A.terminalState(fen: fen, userColor: .white, repetitions: 3), .drawRule)
    }

    // MARK: judgeTerminal

    func testJudgeTerminal() {
        XCTAssertTrue(A.judgeTerminal(.checkmateByUser, target: .win))
        XCTAssertTrue(A.judgeTerminal(.checkmateByUser, target: .draw))
        XCTAssertFalse(A.judgeTerminal(.checkmateByOpponent, target: .win))
        XCTAssertFalse(A.judgeTerminal(.checkmateByOpponent, target: .draw))
        XCTAssertFalse(A.judgeTerminal(.stalemate, target: .win))
        XCTAssertTrue(A.judgeTerminal(.stalemate, target: .draw))
        XCTAssertFalse(A.judgeTerminal(.drawRule, target: .win))
        XCTAssertTrue(A.judgeTerminal(.drawRule, target: .draw))
    }

    // MARK: judgeUserMove

    private func judge(_ target: A.Target, _ before: Double?, _ after: Double, _ streak: Int,
                       _ rules: A.Rules = A.holdRules, recommended: Bool = false) -> A.MoveResult {
        A.judgeUserMove(target: target, userWinPctBefore: before, userWinPctAfter: after,
                        recommended: recommended, heldStreak: streak, rules: rules)
    }

    func testAnyNegativeScoreFailsBothTargets() {
        XCTAssertEqual(judge(.win, 90, 49.9, 4).verdict, .fail)
        XCTAssertEqual(judge(.draw, 70, 49.9, 2).verdict, .fail)
    }

    func testLevelOrBetterPasses() {
        XCTAssertEqual(judge(.win, 95, 50, 4).verdict, .ok)
        XCTAssertEqual(judge(.draw, 70, 50, 2).verdict, .ok)
    }

    func testRecommendedMoveNeverFails() {
        XCTAssertEqual(judge(.win, 95, 20, 4, recommended: true).verdict, .ok)
    }

    func testStartAlreadyBelowZeroFailsOnlyOnAClearDrop() {
        XCTAssertEqual(judge(.draw, 40, 37, 0).verdict, .ok)
        XCTAssertEqual(judge(.draw, 40, 34, 0).verdict, .fail)
    }

    func testWinExtendsTheStreakOnlyWhileClearlyWinning() {
        XCTAssertEqual(judge(.win, 90, 88, 3), A.MoveResult(verdict: .ok, heldStreak: 4))
        XCTAssertEqual(judge(.win, 76, 60, 6), A.MoveResult(verdict: .ok, heldStreak: 0))
    }

    func testDrawExtendsTheStreakWhileNonNegative() {
        XCTAssertEqual(judge(.draw, 60, 52, 1), A.MoveResult(verdict: .ok, heldStreak: 2))
    }

    func testHoldAdjudicates() {
        XCTAssertEqual(judge(.win, 92, 91, A.holdMoves - 1).verdict, .adjudicatedSuccess)
        XCTAssertEqual(judge(.win, 92, 91, 2, .hold(holdMoves: 3)).verdict, .adjudicatedSuccess)
        XCTAssertEqual(judge(.draw, 60, 52, A.holdMoves - 1).verdict, .adjudicatedSuccess)
    }

    func testFinishNeverAdjudicates() {
        XCTAssertEqual(judge(.win, 92, 91, 50, A.finishRules), A.MoveResult(verdict: .ok, heldStreak: 51))
        XCTAssertEqual(judge(.draw, 50, 52, 50, A.finishRules), A.MoveResult(verdict: .ok, heldStreak: 51))
    }

    // MARK: engineResigns

    func testEngineResigns() {
        XCTAssertTrue(A.engineResigns(scoreCp: -A.resignCp, depth: A.resignMinDepth))
        XCTAssertFalse(A.engineResigns(scoreCp: -A.resignCp, depth: A.resignMinDepth - 1))
        XCTAssertTrue(A.engineResigns(scoreCp: -9995, depth: 3))
        XCTAssertFalse(A.engineResigns(scoreCp: 9995, depth: 30))
    }

    /// A win on the Endgames screen is played to checkmate (web 2026-12-16).
    func testResignationAllowed() {
        XCTAssertTrue(A.resignationAllowed(rules: A.holdRules, target: .win))
        XCTAssertTrue(A.resignationAllowed(rules: A.holdRules, target: .draw))
        XCTAssertTrue(A.resignationAllowed(rules: A.finishRules, target: .draw))
        XCTAssertFalse(A.resignationAllowed(rules: A.finishRules, target: .win))
    }

    // MARK: playoutStartProblem

    func testPlayoutStartProblem() {
        XCTAssertNil(A.playoutStartProblem(fen: "7k/8/6K1/8/8/8/8/R7 w - - 0 1", userColor: .white))
        XCTAssertEqual(A.playoutStartProblem(fen: "7k/8/6K1/8/8/8/8/R7 w - - 0 1", userColor: .black), .wrongSide)
        XCTAssertEqual(A.playoutStartProblem(fen: "not a fen", userColor: .white), .invalidFen)
        // Mated, stalemated, and bare kings: the game is over.
        XCTAssertEqual(A.playoutStartProblem(fen: "R6k/6pp/8/8/8/8/8/6K1 b - - 0 1", userColor: .black), .gameOver)
        XCTAssertEqual(A.playoutStartProblem(fen: "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", userColor: .black), .gameOver)
        XCTAssertEqual(A.playoutStartProblem(fen: "7k/8/6K1/8/8/8/8/8 w - - 0 1", userColor: .white), .gameOver)
    }

    // MARK: trivialDrawMaterial

    func testTrivialDrawMaterialAccepts() {
        XCTAssertTrue(A.trivialDrawMaterial("4k3/8/8/8/8/8/8/R3K2r w - - 0 1"))
        XCTAssertTrue(A.trivialDrawMaterial("4k3/8/8/8/8/8/8/Q3K2q w - - 0 1"))
        XCTAssertTrue(A.trivialDrawMaterial("4k3/8/8/8/8/8/8/B3K2b w - - 0 1"))
        XCTAssertTrue(A.trivialDrawMaterial("4k3/8/8/8/8/8/8/N3K2n w - - 0 1"))
        XCTAssertTrue(A.trivialDrawMaterial("4k3/8/8/8/8/8/8/B3K2n w - - 0 1"))
    }

    func testTrivialDrawMaterialRejects() {
        XCTAssertFalse(A.trivialDrawMaterial("4k3/8/8/8/8/8/8/R3K2b w - - 0 1"))
        XCTAssertFalse(A.trivialDrawMaterial("4k3/8/8/8/8/8/4P3/R3K2r w - - 0 1"))
        XCTAssertFalse(A.trivialDrawMaterial("4k3/8/8/8/8/8/8/RR2K2r w - - 0 1"))
        XCTAssertFalse(A.trivialDrawMaterial("4k3/8/8/8/8/8/8/4K3 w - - 0 1"))
    }

    // MARK: engineAcceptsDraw

    /// Rook + pawns each: not trivial, so the quiet/level/deep rule decides.
    private func busy(_ clock: Int) -> String { "4k3/pp6/8/8/8/8/PP6/R3K2r w - - \(clock) 40" }

    func testEngineAcceptsDrawNeedsQuietLevelAndDepth() {
        let q = A.drawAcceptQuietPlies, cp = A.drawAcceptCp, d = A.drawAcceptMinDepth
        XCTAssertTrue(A.engineAcceptsDraw(fen: busy(q), scoreCp: cp, depth: d))
        XCTAssertFalse(A.engineAcceptsDraw(fen: busy(q - 1), scoreCp: 0, depth: 30))
        XCTAssertFalse(A.engineAcceptsDraw(fen: busy(q), scoreCp: cp + 1, depth: 30))
        XCTAssertFalse(A.engineAcceptsDraw(fen: busy(q), scoreCp: -cp, depth: d - 1))
        XCTAssertFalse(A.engineAcceptsDraw(fen: busy(q), scoreCp: 0, depth: nil))
    }

    func testEngineAcceptsTextbookMaterialRegardlessOfTheClock() {
        XCTAssertTrue(A.engineAcceptsDraw(fen: "4k3/8/8/8/8/8/8/R3K2r w - - 0 1", scoreCp: 80, depth: 5))
        XCTAssertFalse(A.engineAcceptsDraw(fen: "4k3/8/8/8/8/8/8/R3K2b w - - 0 1", scoreCp: 0, depth: 30))
    }

    // MARK: EndgameType (src/chess/endgameType.ts)

    func testClassifyEndgameType() {
        XCTAssertEqual(EndgameType.classify(fen: "4k3/4p3/8/8/8/8/4P3/4K3 w - - 0 1"), .pawn)
        XCTAssertEqual(EndgameType.classify(fen: "4k3/8/8/8/8/8/8/R3K2r w - - 0 1"), .rook)
        XCTAssertEqual(EndgameType.classify(fen: "4k3/8/8/8/8/8/8/B3K2n w - - 0 1"), .minor)
        XCTAssertEqual(EndgameType.classify(fen: "4k3/8/8/8/8/8/8/Q3K2q w - - 0 1"), .queen)
        XCTAssertEqual(EndgameType.classify(fen: "4k3/8/8/8/8/8/8/R3K2n w - - 0 1"), .rookMinor)
        XCTAssertEqual(EndgameType.classify(fen: "4k3/8/8/8/8/8/8/Q3K2b w - - 0 1"), .queenMinor)
        XCTAssertEqual(EndgameType.classify(fen: "4k3/8/8/8/8/8/8/Q3K2r w - - 0 1"), .mixed)
    }

    func testOppositeColoredBishops() {
        // c1 is dark, c8 is light.
        XCTAssertTrue(EndgameType.isOppositeColoredBishops(fen: "2b1k3/pp6/8/8/8/8/PP6/2B1K3 w - - 0 1"))
        // c1 dark, f8 dark.
        XCTAssertFalse(EndgameType.isOppositeColoredBishops(fen: "4kb2/pp6/8/8/8/8/PP6/2B1K3 w - - 0 1"))
        XCTAssertFalse(EndgameType.isOppositeColoredBishops(fen: "2b1k3/8/8/8/8/8/8/2B1K2R w - - 0 1"))
    }

    func testHalfmoveClock() {
        XCTAssertEqual(FenMaterial.halfmoveClock("4k3/8/8/8/8/8/8/4K3 w - - 17 40"), 17)
        XCTAssertEqual(FenMaterial.halfmoveClock("4k3/8/8/8/8/8/8/4K3 w"), 0)
    }
}
