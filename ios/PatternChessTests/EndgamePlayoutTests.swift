import XCTest
@testable import PatternChess

/// `EndgamePlayoutSession` against on-device Stockfish (needs the NNUE files
/// from scripts/ios/fetch-nnue.sh), with short budgets so the suite stays quick.
@MainActor
final class EndgamePlayoutTests: XCTestCase {
    private let budgets = EndgameBudgets(refMs: 400, judgeMs: 400, replyMs: 300)

    /// A cold engine start (NNUE load) can take most of the first search's
    /// timeout on a busy simulator; start it before the clocked searches.
    override func setUp() async throws {
        try await StockfishEngine.shared.start()
        _ = try await StockfishEngine.shared.evaluate(fen: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", depth: 6, timeout: 120)
    }

    /// K+Q v K: the user plays the engine's best move every turn (taken from
    /// the session's reference eval) and must deliver mate.
    func testQueenMateEndsInSuccess() async throws {
        let session = EndgamePlayoutSession(
            startFen: "7k/8/5K2/8/8/8/8/1Q6 w - - 0 1", userColor: .white, target: .win, budgets: budgets
        )
        var results: [EndgamePlayoutSession.Result] = []
        session.onFinish = { results.append($0) }
        session.start()
        XCTAssertEqual(session.phase, .solving)

        for _ in 0..<20 where session.phase == .solving {
            let ref = await session.currentRefEval()
            let best = try XCTUnwrap(ref?.bestMove, "no reference move at \(session.fen)")
            await session.processMove(try XCTUnwrap(UCIMove(best)))
        }

        XCTAssertEqual(session.phase, .passed, "ended at \(session.fen)")
        // A win on the Endgames screen ends only at checkmate (no resignation).
        XCTAssertEqual(session.ending, .terminal)
        XCTAssertEqual(session.terminal, .checkmateByUser)
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.success, true)
        XCTAssertGreaterThanOrEqual(session.userMovesPlayed, 1)
    }

    /// R v R, a dead draw: hanging the rook gives up the draw at once, and the
    /// slip names the move.
    func testHangingTheRookFailsTheDraw() async throws {
        let start = "1r4k1/8/8/8/8/8/R7/6K1 w - - 0 1"
        let session = EndgamePlayoutSession(startFen: start, userColor: .white, target: .draw, budgets: budgets)
        var results: [EndgamePlayoutSession.Result] = []
        session.onFinish = { results.append($0) }
        session.start()
        _ = await session.currentRefEval()

        await session.processMove(UCIMove(from: "a2", to: "a8"))

        XCTAssertEqual(session.phase, .failed)
        XCTAssertEqual(session.ending, .slip)
        let slip = try XCTUnwrap(session.slip)
        XCTAssertEqual(slip.playedUci, "a2a8")
        XCTAssertEqual(slip.playedSan, "Ra8")
        XCTAssertEqual(slip.fenBefore, start)
        XCTAssertNotEqual(slip.bestUci, "a2a8")
        XCTAssertGreaterThan(slip.chancesLost ?? 0, 20)
        XCTAssertEqual(slip.refutationPv.first, "b8a8")
        XCTAssertEqual(results.map(\.success), [false])

        // Retry from the mistake: back on the position before it, no new search needed.
        session.retry(from: .slip)
        XCTAssertEqual(session.phase, .solving)
        XCTAssertEqual(session.fen, start)
        XCTAssertNotNil(session.refEval)
        XCTAssertFalse(session.refPending)
    }

    /// The same draw held: textbook material, so the engine accepts the draw on a sound move.
    func testSoundMoveInTextbookDrawIsAccepted() async throws {
        let session = EndgamePlayoutSession(
            startFen: "1r4k1/8/8/8/8/8/R7/6K1 w - - 0 1", userColor: .white, target: .draw, budgets: budgets
        )
        session.start()
        _ = await session.currentRefEval()
        await session.processMove(UCIMove(from: "g1", to: "f2"))
        XCTAssertEqual(session.phase, .passed)
        XCTAssertEqual(session.ending, .adjudicated)
        XCTAssertNil(session.terminal)
    }

    /// Take-back rewinds the user's move and the engine's reply.
    func testTakeBackRestoresThePosition() async throws {
        // A level pawn ending: no resignation, no textbook draw, nothing negative.
        let start = "8/4k3/4p3/8/8/4P3/4K3/8 w - - 0 1"
        let session = EndgamePlayoutSession(startFen: start, userColor: .white, target: .draw, budgets: budgets)
        session.start()
        _ = await session.currentRefEval()
        await session.processMove(UCIMove(from: "e2", to: "d3"))
        guard session.phase == .solving else {
            return XCTFail("expected the engine to reply, phase \(session.phase)")
        }
        XCTAssertNotEqual(session.fen, start)
        XCTAssertTrue(session.canTakeBack)
        session.takeBack()
        XCTAssertEqual(session.fen, start)
        XCTAssertEqual(session.userMovesPlayed, 0)
        XCTAssertTrue(session.history.isEmpty)
    }

    /// The SR write for a finished play-out: a first-attempt pass climbs one rung and sticks as passed.
    func testScenarioResultPatchAppliesToTheRow() throws {
        let json = #"""
        {"id":"s1","game_id":"g1","start_fen":"8/8/8/8/8/8/8/8 w - - 0 1","user_color":"white",
         "deserved_result":"win","actual_result":"draw","status":"failed","attempts":2,
         "cycle_number":1,"times_correct":1,"times_attempted":3,"last_drill_failed":true}
        """#
        let row = try JSONDecoder().decode(EndgameScenarioRow.self, from: Data(json.utf8))
        var state = EndgameResultRecorder.srState(of: row)
        let now = Date()
        let (outcome, patch) = SpacedRepetition.applyScenarioResult(&state, success: true, isFirstAttempt: true, now: now)
        XCTAssertFalse(outcome.practice)
        let updated = EndgameResultRecorder.applying(patch, to: row)
        XCTAssertEqual(updated.status, "passed")
        XCTAssertEqual(updated.attempts, 3)
        XCTAssertEqual(updated.cycleNumber, 2)
        XCTAssertEqual(updated.timesCorrect, 2)
        XCTAssertEqual(updated.timesAttempted, 4)
        XCTAssertEqual(updated.lastDrillFailed, false)
        XCTAssertNotNil(updated.nextDrillDate)
        XCTAssertTrue(updated.nextDrillDate! > now)
    }
}
