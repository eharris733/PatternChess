import XCTest
@testable import PatternChess

/// A gate a scripted engine or bot waits on, so a test can act while the
/// play-out is judging or the bot is thinking.
private actor Gate {
    private var open = false
    private var waiters: [CheckedContinuation<Void, Never>] = []

    func wait() async {
        if open { return }
        await withCheckedContinuation { waiters.append($0) }
    }

    func release() {
        open = true
        waiters.forEach { $0.resume() }
        waiters = []
    }
}

/// Scores every position by who is to move: the user (White) is `userCp`
/// up. Optionally holds the judge search (Black to move) until released.
private final class ScriptedEngine: PlayoutEngine, @unchecked Sendable {
    let userCp: Int
    /// The user's score after their move (the judge); defaults to `userCp`.
    let judgeCp: Int
    let depth: Int
    let holdJudge: Gate?
    let userBest: String
    let opponentBest: String

    init(userCp: Int, judgeCp: Int? = nil, depth: Int = 30, holdJudge: Gate? = nil,
         userBest: String = "a1a7", opponentBest: String = "h8g8") {
        self.userCp = userCp
        self.judgeCp = judgeCp ?? userCp
        self.depth = depth
        self.holdJudge = holdJudge
        self.userBest = userBest
        self.opponentBest = opponentBest
    }

    func evaluate(fen: String, depth: Int, movetimeMs: Int?, timeout: TimeInterval) async throws -> EngineEval {
        let whiteToMove = fen.split(separator: " ").dropFirst().first == "w"
        if !whiteToMove, let holdJudge { await holdJudge.wait() }
        let legal = ChessLogic.legalMoves(fen)
        let preferred = whiteToMove ? userBest : opponentBest
        let best = legal.contains(preferred) ? preferred : legal.first
        return EngineEval(scoreCp: whiteToMove ? userCp : -judgeCp, bestMove: best, pv: best.map { [$0] } ?? [], depth: self.depth)
    }
}

/// The Endgames screen's rules on a scripted engine (no Stockfish): win goals
/// end only at checkmate, draw goals keep resignation and draw acceptance, the
/// bot replies (the engine when it fails), take back works while the engine
/// judges or the bot thinks, and a take back makes the play-out practice.
@MainActor
final class EndgameRulesTests: XCTestCase {
    /// K+R v K, White (the user) to move; Ra2 is quiet and not mate.
    private let start = "7k/8/6K1/8/8/8/8/R7 w - - 0 1"
    private let quiet = UCIMove(from: "a1", to: "a2")

    private func session(
        target: Adjudication.Target, engine: ScriptedEngine,
        opponent: EndgamePlayoutSession.OpponentMover? = nil
    ) -> EndgamePlayoutSession {
        EndgamePlayoutSession(
            startFen: start, userColor: .white, target: target, rules: Adjudication.finishRules,
            allowTakeBack: true, engine: engine, opponent: opponent
        )
    }

    func testWinGoalNeverAdjudicatesOnResignation() async {
        // +15 at depth 30 would make the engine resign; a win is played to mate.
        let s = session(target: .win, engine: ScriptedEngine(userCp: 1500))
        var results: [EndgamePlayoutSession.Result] = []
        s.onFinish = { results.append($0) }
        s.start()
        await s.processMove(quiet)
        XCTAssertEqual(s.phase, .solving, "the play-out goes on")
        XCTAssertTrue(results.isEmpty)
        XCTAssertEqual(s.lastMove?.uci, "h8g8", "the engine replied")
    }

    func testWinGoalSeesMateAndStillPlaysOn() async {
        let s = session(target: .win, engine: ScriptedEngine(userCp: 9995))
        s.start()
        await s.processMove(quiet)
        XCTAssertEqual(s.phase, .solving)
        XCTAssertNil(s.adjudication)
    }

    func testDrawGoalKeepsResignation() async {
        let s = session(target: .draw, engine: ScriptedEngine(userCp: 1500))
        var results: [EndgamePlayoutSession.Result] = []
        s.onFinish = { results.append($0) }
        s.start()
        await s.processMove(quiet)
        XCTAssertEqual(s.phase, .passed)
        XCTAssertEqual(s.ending, .adjudicated)
        XCTAssertEqual(s.adjudication, .resigned)
        XCTAssertEqual(results.map(\.adjudication), [.resigned])
        XCTAssertEqual(results.map(\.tookBack), [false])
    }

    func testDrawGoalKeepsDrawAcceptance() async {
        // R v R: textbook draw material, accepted on a level score.
        let s = EndgamePlayoutSession(
            startFen: "1r4k1/8/8/8/8/8/R7/6K1 w - - 0 1", userColor: .white, target: .draw,
            engine: ScriptedEngine(userCp: 0, userBest: "g1f2", opponentBest: "g8f7")
        )
        s.start()
        await s.processMove(UCIMove(from: "g1", to: "f2"))
        XCTAssertEqual(s.phase, .passed)
        XCTAssertEqual(s.adjudication, .drawAccepted)
    }

    func testNegativeScoreFailsAWin() async {
        let s = session(target: .win, engine: ScriptedEngine(userCp: 500, judgeCp: -400))
        s.start()
        await s.processMove(quiet)
        XCTAssertEqual(s.phase, .failed)
        XCTAssertEqual(s.ending, .slip)
        XCTAssertEqual(s.slip?.playedSan, "Ra2")
    }

    func testTheBotReplies() async {
        // Kf6 instead of Kg6, so Black has Kg8 (the engine's pick) and Kh7.
        let from = "7k/8/5K2/8/8/8/8/R7 w - - 0 1"
        let s = EndgamePlayoutSession(
            startFen: from, userColor: .white, target: .win, engine: ScriptedEngine(userCp: 500)
        ) { fens in
            XCTAssertEqual(fens.first, from)
            XCTAssertEqual(fens.count, 2, "start + the user's move")
            return "h8h7"
        }
        s.start()
        await s.processMove(quiet)
        XCTAssertEqual(s.phase, .solving)
        XCTAssertEqual(s.lastMove?.uci, "h8h7")
    }

    func testAnIllegalOrFailingBotFallsBackToTheEngine() async {
        let illegal = session(target: .win, engine: ScriptedEngine(userCp: 500)) { _ in "a1a8" }
        illegal.start()
        await illegal.processMove(quiet)
        XCTAssertEqual(illegal.lastMove?.uci, "h8g8")

        struct Boom: Error {}
        let failing = session(target: .win, engine: ScriptedEngine(userCp: 500)) { _ in throw Boom() }
        failing.start()
        await failing.processMove(quiet)
        XCTAssertEqual(failing.lastMove?.uci, "h8g8")
    }

    func testTakeBackOnYourTurn() async {
        let s = session(target: .win, engine: ScriptedEngine(userCp: 500))
        s.start()
        XCTAssertFalse(s.canTakeBack, "nothing to take back yet")
        await s.processMove(quiet)
        XCTAssertTrue(s.canTakeBack)
        s.takeBack()
        XCTAssertEqual(s.fen, start)
        XCTAssertEqual(s.phase, .solving)
        XCTAssertTrue(s.history.isEmpty)
        XCTAssertTrue(s.tookBack)
    }

    func testTakeBackWhileTheBotThinks() async {
        let gate = Gate()
        let s = session(target: .win, engine: ScriptedEngine(userCp: 500)) { _ in
            await gate.wait()
            return "h8h7"
        }
        s.start()
        let move = Task { await s.processMove(quiet) }
        try? await waitFor { s.phase == .thinking }
        XCTAssertTrue(s.canTakeBack)
        s.takeBack()
        XCTAssertEqual(s.phase, .solving)
        XCTAssertEqual(s.fen, start)
        await gate.release()
        await move.value
        XCTAssertEqual(s.fen, start, "the abandoned reply never lands")
        XCTAssertEqual(s.phase, .solving)
    }

    func testTakeBackWhileTheEngineJudges() async {
        let gate = Gate()
        let s = session(target: .win, engine: ScriptedEngine(userCp: -400, holdJudge: gate))
        var results: [EndgamePlayoutSession.Result] = []
        s.onFinish = { results.append($0) }
        s.start()
        let move = Task { await s.processMove(quiet) }
        try? await waitFor { s.phase == .judging }
        s.takeBack()
        XCTAssertEqual(s.phase, .solving)
        XCTAssertEqual(s.fen, start)
        await gate.release()
        await move.value
        XCTAssertEqual(s.phase, .solving, "the abandoned verdict never lands")
        XCTAssertTrue(results.isEmpty)
    }

    func testRestartingClearsTheTakeBack() async {
        let s = session(target: .win, engine: ScriptedEngine(userCp: 500))
        s.start()
        await s.processMove(quiet)
        s.takeBack()
        XCTAssertTrue(s.tookBack)
        s.retry(from: .start)
        XCTAssertFalse(s.tookBack)
        XCTAssertEqual(s.fen, start)
    }

    func testTakeBackThenFinishCarriesTookBack() async {
        // A draw goal: +5 plays on, take back, then the resigning score passes.
        let engine = SwitchableEngine(userCp: 500)
        let s = EndgamePlayoutSession(startFen: start, userColor: .white, target: .draw, engine: engine)
        var results: [EndgamePlayoutSession.Result] = []
        s.onFinish = { results.append($0) }
        s.start()
        await s.processMove(quiet)
        s.takeBack()
        engine.userCp = 1500
        await s.processMove(quiet)
        XCTAssertEqual(s.phase, .passed)
        XCTAssertEqual(results.map(\.tookBack), [true])
    }

    func testUnplayableStart() {
        let s = EndgamePlayoutSession(startFen: start, userColor: .black, target: .win, engine: ScriptedEngine(userCp: 0))
        s.start()
        XCTAssertEqual(s.phase, .unplayable)
        XCTAssertEqual(s.unplayable, .wrongSide)
        XCTAssertFalse(s.acceptsInput)
    }

    // MARK: - Practice on the ladder

    private func state(cycle: Int, status: ScenarioStatus, due: Bool) -> ScenarioSrState {
        ScenarioSrState(
            sr: SrState(
                cycleNumber: cycle, timesCorrect: 1, timesAttempted: 2, lastDrillFailed: false,
                lastDrilledAt: nil, nextDrillAt: due ? Date().addingTimeInterval(-3600) : Date().addingTimeInterval(86_400 * 3)
            ),
            status: status, attempts: 2, lastPlayedAt: nil
        )
    }

    func testAPassWithATakeBackIsPractice() {
        var st = state(cycle: 1, status: .failed, due: true)
        let (outcome, patch) = SpacedRepetition.applyScenarioResult(&st, success: true, isFirstAttempt: true, tookBack: true)
        XCTAssertTrue(outcome.practice)
        XCTAssertEqual(patch.cycleNumber, 1, "no climb")
        XCTAssertEqual(patch.status, .failed, "no pass")
        XCTAssertEqual(patch.timesCorrect, 1)
        XCTAssertEqual(patch.attempts, 3, "the attempt is still counted")
    }

    func testAMissWithATakeBackCountsLikeAnyMiss() {
        var st = state(cycle: 2, status: .passed, due: true)
        let (outcome, patch) = SpacedRepetition.applyScenarioResult(&st, success: false, isFirstAttempt: true, tookBack: true)
        XCTAssertFalse(outcome.practice)
        XCTAssertEqual(patch.cycleNumber, 0)
        XCTAssertTrue(patch.lastDrillFailed)
        XCTAssertEqual(patch.status, .passed, "a pass is sticky")
    }

    func testAnEarlyPlayoutIsPracticeBothWays() {
        for success in [true, false] {
            var st = state(cycle: 2, status: .passed, due: false)
            let before = st.sr.nextDrillAt
            let (outcome, patch) = SpacedRepetition.applyScenarioResult(&st, success: success, isFirstAttempt: true)
            XCTAssertTrue(outcome.practice)
            XCTAssertEqual(patch.cycleNumber, 2)
            XCTAssertEqual(st.sr.nextDrillAt, before)
        }
    }

    func testAPassWithoutATakeBackClimbs() {
        var st = state(cycle: 1, status: .failed, due: true)
        let (outcome, patch) = SpacedRepetition.applyScenarioResult(&st, success: true, isFirstAttempt: true)
        XCTAssertFalse(outcome.practice)
        XCTAssertEqual(patch.cycleNumber, 2)
        XCTAssertEqual(patch.status, .passed)
    }

    // MARK: - Opponent + intro

    func testDefaultOpponentIsNearestRosterBotAtRatingPlus200() throws {
        let bots = BotRoster.shared.bots
        let def = try XCTUnwrap(EndgameOpponent.defaultFor(rating: 1500, bots: bots))
        XCTAssertEqual(def.elo, 1700)
        XCTAssertTrue(def.isDefault)
        let nearest = bots.map { abs($0.elo - 1700) }.min()
        XCTAssertEqual(BotRoster.shared.bot(def.bot.id).map { abs($0.elo - 1700) }, nearest)
    }

    func testNearestRosterBotTieGoesToTheStrongerOne() throws {
        let bots = BotRoster.shared.bots.sorted { $0.elo < $1.elo }
        guard let i = bots.indices.dropLast().first(where: { bots[$0 + 1].elo - bots[$0].elo >= 2 && (bots[$0 + 1].elo - bots[$0].elo) % 2 == 0 }) else {
            throw XCTSkip("no even gap in the roster")
        }
        let mid = (bots[i].elo + bots[i + 1].elo) / 2
        XCTAssertEqual(EndgameOpponent.nearestRosterBot(mid, bots: bots)?.id, bots[i + 1].id)
    }

    func testAPickReplacesTheDefault() throws {
        let bots = BotRoster.shared.bots
        let def = try XCTUnwrap(EndgameOpponent.defaultFor(rating: 1500, bots: bots))
        let other = try XCTUnwrap(bots.first { $0.id != def.bot.id })
        let picked = try XCTUnwrap(EndgameOpponent.resolve(rating: 1500, pick: other.id, bots: bots))
        XCTAssertEqual(picked.bot.id, other.id)
        XCTAssertEqual(picked.elo, other.elo)
        XCTAssertFalse(picked.isDefault)
        XCTAssertEqual(EndgameOpponent.resolve(rating: 1500, pick: "nobody", bots: bots), def)
        XCTAssertEqual(EndgameOpponent.resolve(rating: 1500, pick: def.bot.id, bots: bots), def)
    }

    func testOnlyTheFirstPlayoutHasTheIntro() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "endgame-rules-tests"))
        defaults.removePersistentDomain(forName: "endgame-rules-tests")
        XCTAssertTrue(EndgamesIntro.pending(userId: "u1", defaults: defaults))
        EndgamesIntro.finish(userId: "u1", defaults: defaults)
        XCTAssertFalse(EndgamesIntro.pending(userId: "u1", defaults: defaults))
        XCTAssertTrue(EndgamesIntro.pending(userId: "u2", defaults: defaults))
        XCTAssertFalse(EndgamesIntro.pending(userId: nil, defaults: defaults))

        XCTAssertEqual(EndgamesIntro.pieceCount("7k/8/5K2/8/8/8/8/1Q6 w - - 0 1"), 3)
    }

    // MARK: - Helpers

    private func waitFor(_ condition: @escaping @MainActor () -> Bool, timeout: TimeInterval = 5) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while !condition() {
            if Date() > deadline { XCTFail("timed out"); return }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
    }
}

/// `ScriptedEngine` whose score can change between moves.
private final class SwitchableEngine: PlayoutEngine, @unchecked Sendable {
    var userCp: Int
    init(userCp: Int) { self.userCp = userCp }

    func evaluate(fen: String, depth: Int, movetimeMs: Int?, timeout: TimeInterval) async throws -> EngineEval {
        let whiteToMove = fen.split(separator: " ").dropFirst().first == "w"
        let legal = ChessLogic.legalMoves(fen)
        let preferred = whiteToMove ? "a1a7" : "h8g8"
        let best = legal.contains(preferred) ? preferred : legal.first
        return EngineEval(scoreCp: whiteToMove ? userCp : -userCp, bestMove: best, pv: best.map { [$0] } ?? [], depth: 30)
    }
}
