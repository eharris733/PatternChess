import XCTest
@testable import PatternChess

/// The guest onboarding ports: src/lib/firstPosition.test.ts, the guest cap in
/// useDailyQuota, and trainingStore.mergeQueue (trainingStore.mergeQueue.test.ts).
@MainActor
final class GuestFlowTests: XCTestCase {
    // MARK: FirstPosition

    private func input(positions: Int = 1, maxSwing: Int = 10, games: Int = 1, done: Bool = false, since: TimeInterval? = nil) -> FirstPosition.Input {
        .init(positions: positions, maxSwing: maxSwing, gamesAnalyzed: games, importDone: done, sinceFirst: since)
    }

    func testNeverReadyWithoutAPosition() {
        XCTAssertFalse(FirstPosition.ready(input(positions: 0, maxSwing: 80, games: 20, done: true)))
    }

    func testReadyOnGamesSwingTimeOrTheImportEnding() {
        XCTAssertFalse(FirstPosition.ready(input()))
        XCTAssertTrue(FirstPosition.ready(input(games: 3)))
        XCTAssertTrue(FirstPosition.ready(input(maxSwing: 30)))
        XCTAssertFalse(FirstPosition.ready(input(since: 19)))
        XCTAssertTrue(FirstPosition.ready(input(since: 20)))
        XCTAssertTrue(FirstPosition.ready(input(done: true)))
    }

    // MARK: Guest cap

    func testAGuestGetsFivePositionsWhateverThePlan() {
        var i = DailyPlanInput(today: "2026-12-03")
        i.storedGoals = DailyGoal.goalsFor(.serious)
        i.guest = true
        i.drillsToday = 4
        var plan = DailyPlanner.compute(i)
        XCTAssertEqual(plan.quota.positions.limit, DailyLimit.guestFreePositions)
        XCTAssertFalse(plan.quota.positions.locked)
        i.drillsToday = 5
        plan = DailyPlanner.compute(i)
        XCTAssertTrue(plan.quota.positions.locked)
        i.guest = false
        XCTAssertEqual(DailyPlanner.compute(i).quota.positions.limit, DailyGoal.goalsFor(.serious).positionsPerDay)
    }

    // MARK: mergeQueue

    /// White to move, Qxf7# is the answer (stored, so no engine).
    private func row(_ id: String, swing: Int = 20) -> BlunderRow {
        let json = #"""
        {"id":"\#(id)","fen":"r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
         "move_number":4,"played_move":"h2h3","side_to_move":"white","kind":"tactic","eval_swing":\#(swing),
         "correct_moves":[{"move":"h5f7"}],"solution_line":{"pv":["h5f7"],"playedPv":[]}}
        """#
        return try! JSONDecoder().decode(BlunderRow.self, from: Data(json.utf8))
    }

    private func session(_ items: [BlunderRow]) -> DrillSession {
        let s = DrillSession(items: items, recorder: nil)
        s.useEngine = false
        s.autoplayRefutation = false
        return s
    }

    func testNewPositionsQueueBehindTheBoardInRankOrder() {
        let s = session([row("a"), row("b")])
        s.play(UCIMove("h5f7")!)
        XCTAssertEqual(s.phase, .correct)
        s.mergeQueue([row("b"), row("c", swing: 5), row("d", swing: 50)]) { $0.sorted { ($0.evalSwing ?? 0) > ($1.evalSwing ?? 0) } }
        XCTAssertEqual(s.items.map(\.id), ["a", "d", "b", "c"])
        XCTAssertEqual(s.current?.id, "a", "the position on the board stays")
    }

    func testASessionThatRanOutCarriesOn() {
        let s = session([])
        XCTAssertEqual(s.phase, .complete)
        s.mergeQueue([row("a")])
        XCTAssertEqual(s.phase, .solving)
        XCTAssertEqual(s.current?.id, "a")
    }

    func testACappedSessionTakesNoMore() {
        let s = session([row("a")])
        s.shouldStopBeforeNext = { _ in true }
        s.play(UCIMove("h5f7")!)
        s.next()
        XCTAssertEqual(s.phase, .complete)
        XCTAssertFalse(s.cappedOut, "ran out, not capped")
        s.mergeQueue([row("b")])
        XCTAssertTrue(s.cappedOut)
        XCTAssertEqual(s.phase, .complete)
        s.mergeQueue([row("c")])
        XCTAssertEqual(s.phase, .complete)
    }
}

/// src/lib/importDefaults.test.ts
final class ImportDefaultsTests: XCTestCase {
    func testTheNewAccountDefaultIsRatedBlitzRapidClassical() {
        XCTAssertTrue(ImportDefaults.isDefault(ratedOnly: true, timeControls: ["blitz", "rapid", "classical"]))
        XCTAssertTrue(ImportDefaults.isDefault(ratedOnly: true, timeControls: ["classical", "blitz", "rapid"]))
    }

    func testAnythingThePlayerChangedIsNot() {
        XCTAssertFalse(ImportDefaults.isDefault(ratedOnly: false, timeControls: ["blitz", "rapid", "classical"]))
        XCTAssertFalse(ImportDefaults.isDefault(ratedOnly: true, timeControls: ["blitz", "rapid"]))
        XCTAssertFalse(ImportDefaults.isDefault(ratedOnly: true, timeControls: ["bullet", "blitz", "rapid", "classical"]))
        XCTAssertFalse(ImportDefaults.isDefault(ratedOnly: nil, timeControls: nil))
    }
}
