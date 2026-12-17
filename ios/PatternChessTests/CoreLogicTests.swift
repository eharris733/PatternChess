import XCTest
@testable import PatternChess

/// Mirrors the web's Vitest cases for the ported Core logic:
/// src/chess/winningChances.test.ts, src/chess/formatEval.test.ts (moveCost),
/// src/state/drills/applyDrillResult.test.ts, functions/_shared/rpc/training.test.ts (SR guard),
/// src/lib/dailyGoal.test.ts, src/lib/dailyLimit.test.ts, src/services/streakService.test.ts.
final class CoreLogicTests: XCTestCase {
    private func iso(_ s: String) -> Date { ISODate.parse(s)! }

    /// Pinned calendar so day arithmetic doesn't depend on the test machine's zone.
    private var utcCalendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }

    private func plusDays(_ d: Date, _ n: Int) -> Date {
        utcCalendar.date(byAdding: .day, value: n, to: d)!
    }

    // MARK: - ISODate

    func testISODateRoundTripsMilliseconds() {
        let s = "2026-11-25T15:15:10.546Z"
        XCTAssertEqual(ISODate.format(iso(s)), s)
        XCTAssertEqual(ISODate.format(iso("2026-01-15T03:30:00Z")), "2026-01-15T03:30:00.000Z")
        XCTAssertEqual(ISODate.format(iso("2026-01-15T03:30:00.5+02:00")), "2026-01-15T01:30:00.500Z")
        XCTAssertEqual(ISODate.format(iso("2026-11-25 15:15:10")), "2026-11-25T15:15:10.000Z")
        XCTAssertNil(ISODate.parse("not a date"))
    }

    // MARK: - WinningChances

    func testWinPercent() {
        XCTAssertEqual(WinningChances.winPercent(0), 50, accuracy: 1e-6)
        XCTAssertEqual(WinningChances.winPercent(300) + WinningChances.winPercent(-300), 100, accuracy: 1e-6)
        XCTAssertGreaterThan(WinningChances.winPercent(100), WinningChances.winPercent(0))
        XCTAssertGreaterThan(WinningChances.winPercent(1000), WinningChances.winPercent(100))
        XCTAssertLessThanOrEqual(WinningChances.winPercent(100_000), 100)
        XCTAssertGreaterThan(WinningChances.winPercent(100_000), 99)
        XCTAssertGreaterThanOrEqual(WinningChances.winPercent(-100_000), 0)
        XCTAssertLessThan(WinningChances.winPercent(-100_000), 1)
    }

    func testWinningChancesLost() {
        XCTAssertEqual(WinningChances.winningChancesLost(evalBefore: 0, evalAfter: 0), 0, accuracy: 1e-6)
        XCTAssertGreaterThan(WinningChances.winningChancesLost(evalBefore: 300, evalAfter: 300), 0)
        XCTAssertLessThan(WinningChances.winningChancesLost(evalBefore: 0, evalAfter: -300), 0)
    }

    func testClassifyThresholds() {
        let i = WinningChances.inaccuracyThresholdPercent
        let m = WinningChances.mistakeThresholdPercent
        let b = WinningChances.blunderThresholdPercent
        XCTAssertLessThan(i, m)
        XCTAssertLessThan(m, b)
        XCTAssertEqual(WinningChances.classify(i - 0.01), .good)
        XCTAssertEqual(WinningChances.classify(0), .good)
        XCTAssertEqual(WinningChances.classify(i), .inaccuracy)
        XCTAssertEqual(WinningChances.classify(m), .mistake)
        XCTAssertEqual(WinningChances.classify(b), .blunder)
        XCTAssertEqual(WinningChances.classify(m - 0.01), .inaccuracy)
        XCTAssertEqual(WinningChances.classify(b - 0.01), .mistake)
        XCTAssertEqual(MoveClassification.good.label, "Sound")
    }

    func testTrainableAndAccept() {
        let m = WinningChances.mistakeThresholdPercent
        XCTAssertTrue(WinningChances.isTrainable(m))
        XCTAssertTrue(WinningChances.isTrainable(m + 5))
        XCTAssertFalse(WinningChances.isTrainable(m - 0.01))
        XCTAssertFalse(WinningChances.isTrainable(WinningChances.inaccuracyThresholdPercent))
        XCTAssertTrue(WinningChances.isAcceptable(5))
        XCTAssertTrue(WinningChances.isAcceptable(-5))
        XCTAssertFalse(WinningChances.isAcceptable(5.01))
    }

    func testClassifySwingAndRounding() {
        let r = WinningChances.classifySwing(evalBefore: 300, evalAfter: 300)
        XCTAssertEqual(r.chancesLost, WinningChances.winningChancesLost(evalBefore: 300, evalAfter: 300), accuracy: 1e-6)
        XCTAssertEqual(r.classification, WinningChances.classify(r.chancesLost))
        let lost = WinningChances.winningChancesLost(evalBefore: 250, evalAfter: 250)
        XCTAssertEqual(WinningChances.roundedChancesLost(evalBefore: 250, evalAfter: 250), Int((lost + 0.5).rounded(.down)))
        XCTAssertEqual(WinningChances.jsRound(-2.5), -2)
        XCTAssertEqual(WinningChances.jsRound(2.5), 3)
    }

    func testCpLossAndCpForColor() {
        XCTAssertEqual(WinningChances.cpLoss(evalBefore: 0, evalAfter: 0), 0)
        XCTAssertEqual(WinningChances.cpLoss(evalBefore: 200, evalAfter: 200), 400)
        XCTAssertEqual(WinningChances.cpForColor(150, sideToMove: .white, color: .white), 150)
        XCTAssertEqual(WinningChances.cpForColor(150, sideToMove: .black, color: .black), 150)
        XCTAssertEqual(WinningChances.cpForColor(150, sideToMove: .white, color: .black), -150)
        XCTAssertEqual(WinningChances.cpForColor(150, sideToMove: .black, color: .white), -150)
    }

    func testMateScores() {
        XCTAssertEqual(WinningChances.cpFromMate(3), 9997)
        XCTAssertEqual(WinningChances.cpFromMate(-2), -9998)
        XCTAssertEqual(WinningChances.moveCost(evalBefore: 80, evalAfter: 240), .cp(320))
        XCTAssertEqual(WinningChances.moveCost(evalBefore: -94, evalAfter: 9999), .allowsMate(moves: 1))
        XCTAssertEqual(WinningChances.moveCost(evalBefore: 9997, evalAfter: 150), .missedMate(moves: 3))
        XCTAssertEqual(WinningChances.moveCost(evalBefore: 9997, evalAfter: -9995), .cp(2))
        XCTAssertEqual(WinningChances.moveCost(evalBefore: 0, evalAfter: 1_248_768), .allowsMate(moves: nil))
    }

    // MARK: - Spaced repetition

    func testLadderAndBuckets() {
        XCTAssertEqual(SpacedRepetition.spacedRepetitionDays, [1, 3, 7, 21])
        XCTAssertEqual(SpacedRepetition.intervalDaysForCycle(0), 1)
        XCTAssertEqual(SpacedRepetition.intervalDaysForCycle(3), 21)
        XCTAssertEqual(SpacedRepetition.intervalDaysForCycle(4), 56)
        XCTAssertEqual(SpacedRepetition.intervalDaysForCycle(-1), 1)
        XCTAssertEqual(SpacedRepetition.srBucket(timesAttempted: 0, lastDrillFailed: true, cycleNumber: 4), .new)
        XCTAssertEqual(SpacedRepetition.srBucket(timesAttempted: 3, lastDrillFailed: true, cycleNumber: 4), .tryAgain)
        XCTAssertEqual(SpacedRepetition.srBucket(timesAttempted: 3, lastDrillFailed: false, cycleNumber: 4), .mastered)
        XCTAssertEqual(SpacedRepetition.srBucket(timesAttempted: 3, lastDrillFailed: false, cycleNumber: 3), .learning)
        XCTAssertTrue(SpacedRepetition.isMastered(cycleNumber: 4, timesCorrect: 4, timesAttempted: 5))
        XCTAssertFalse(SpacedRepetition.isMastered(cycleNumber: 4, timesCorrect: 3, timesAttempted: 5))
        XCTAssertFalse(SpacedRepetition.isMastered(cycleNumber: 3, timesCorrect: 3, timesAttempted: 3))
        XCTAssertEqual(SrBucket.allCases.map(\.label), ["New", "Learning", "Try again", "Mastered"])
    }

    func testClimbsOneRungAndCapsAtMastery() {
        let cal = utcCalendar
        let start = Date()
        var s = SrState(cycleNumber: SpacedRepetition.ladderLength - 1)
        SpacedRepetition.advanceSr(&s, success: true, isFirstAttempt: true, now: start, calendar: cal)
        XCTAssertEqual(s.cycleNumber, SpacedRepetition.ladderLength)
        SpacedRepetition.advanceSr(&s, success: true, isFirstAttempt: true, now: s.nextDrillAt!.addingTimeInterval(0.001), calendar: cal)
        XCTAssertEqual(s.cycleNumber, SpacedRepetition.ladderLength)
        XCTAssertEqual(s.timesCorrect, 2)
        XCTAssertEqual(s.timesAttempted, 2)
    }

    func testResetsOnFirstAttemptFail() {
        var s = SrState(cycleNumber: 3)
        SpacedRepetition.advanceSr(&s, success: false, isFirstAttempt: true, calendar: utcCalendar)
        XCTAssertEqual(s.cycleNumber, 0)
        XCTAssertTrue(s.lastDrillFailed)
    }

    func testRetriesCountAttemptsButNeverMoveTheLadder() {
        var s = SrState(cycleNumber: 2, lastDrillFailed: true)
        let at = iso("2026-10-02T12:00:00Z")
        SpacedRepetition.advanceSr(&s, success: true, isFirstAttempt: false, now: at, calendar: utcCalendar)
        XCTAssertEqual(s.cycleNumber, 2)
        XCTAssertTrue(s.lastDrillFailed)
        XCTAssertEqual(s.timesAttempted, 1)
        XCTAssertEqual(s.lastDrilledAt, at)
    }

    func testFirstAttemptSolveReschedulesFromNow() {
        let now = iso("2026-11-23T12:00:00Z")
        var s = SrState(cycleNumber: 1, nextDrillAt: iso("2026-11-22T12:00:00Z"))
        let out = SpacedRepetition.advanceSr(&s, success: true, isFirstAttempt: true, now: now, calendar: utcCalendar)
        XCTAssertFalse(out.practice)
        XCTAssertEqual(s.cycleNumber, 2)
        XCTAssertEqual(s.nextDrillAt, plusDays(now, SpacedRepetition.spacedRepetitionDays[2]))
    }

    func testEarlySolveIsPractice() {
        let now = iso("2026-11-23T12:00:00Z")
        let later = iso("2026-11-30T12:00:00Z")
        var s = SrState(cycleNumber: 2, timesCorrect: 2, timesAttempted: 2, nextDrillAt: later)
        let out = SpacedRepetition.advanceSr(&s, success: true, isFirstAttempt: true, now: now, calendar: utcCalendar)
        XCTAssertTrue(out.practice)
        XCTAssertEqual(s.cycleNumber, 2)
        XCTAssertEqual(s.timesCorrect, 2)
        XCTAssertEqual(s.timesAttempted, 2)
        XCTAssertEqual(s.nextDrillAt, later)
        XCTAssertEqual(s.lastDrilledAt, now)
    }

    func testDrillingANotDuePositionNeverMastersIt() {
        let now = iso("2026-11-23T12:00:00Z")
        var s = SrState(cycleNumber: 1, nextDrillAt: iso("2026-11-30T12:00:00Z"))
        for i in 0..<10 {
            SpacedRepetition.advanceSr(&s, success: true, isFirstAttempt: true, now: now.addingTimeInterval(Double(i) * 60), calendar: utcCalendar)
        }
        XCTAssertEqual(s.cycleNumber, 1)
    }

    func testEarlyMissResetsLikeAnyMiss() {
        let now = iso("2026-11-23T12:00:00Z")
        var s = SrState(cycleNumber: 3, nextDrillAt: iso("2026-11-30T12:00:00Z"))
        let out = SpacedRepetition.advanceSr(&s, success: false, isFirstAttempt: true, now: now, calendar: utcCalendar)
        XCTAssertFalse(out.practice)
        XCTAssertEqual(s.cycleNumber, 0)
        XCTAssertTrue(s.lastDrillFailed)
        XCTAssertEqual(s.timesAttempted, 1)
        XCTAssertEqual(s.nextDrillAt, plusDays(now, SpacedRepetition.spacedRepetitionDays[0]))
    }

    func testBlunderPatchShapeAndValues() throws {
        let now = iso("2026-11-23T12:00:00.123Z")
        var s = SrState(cycleNumber: 2, timesCorrect: 4, timesAttempted: 4, nextDrillAt: iso("2026-11-22T12:00:00Z"))
        let (outcome, patch) = SpacedRepetition.applyDrillResult(&s, success: true, isFirstAttempt: true, now: now, calendar: utcCalendar)
        XCTAssertFalse(outcome.practice)
        XCTAssertEqual(patch, BlunderDrillPatch(
            cycleNumber: 3,
            lastDrilledAt: "2026-11-23T12:00:00.123Z",
            nextDrillAt: "2026-12-14T12:00:00.123Z", // cycle 3 → 21 days
            timesCorrect: 5,
            timesAttempted: 5,
            lastDrillFailed: false
        ))
        let data = try JSONEncoder().encode(BlunderUpdateAfterDrillArgs(id: "b1", patch: patch))
        let json = try JSONSerialization.jsonObject(with: data) as! [String: Any]
        XCTAssertEqual(json["id"] as? String, "b1")
        let p = json["patch"] as! [String: Any]
        XCTAssertEqual(Set(p.keys), ["cycle_number", "last_drilled_at", "next_drill_at", "times_correct", "times_attempted", "last_drill_failed"])
        XCTAssertEqual(p["last_drill_failed"] as? Bool, false)
        // The server keeps the whole write (a due row climbs one rung).
        XCTAssertEqual(SpacedRepetition.serverGuardedCycle(storedCycle: 2, storedNextDrillAt: iso("2026-11-22T12:00:00Z"), patchCycle: patch.cycleNumber, now: now), 3)
    }

    func testPracticePatchKeepsTheStoredDueDate() {
        let now = iso("2026-11-23T12:00:00Z")
        var s = SrState(cycleNumber: 2, timesCorrect: 2, timesAttempted: 2, nextDrillAt: iso("2026-11-30T12:00:00Z"))
        let (outcome, patch) = SpacedRepetition.applyDrillResult(&s, success: true, isFirstAttempt: true, now: now, calendar: utcCalendar)
        XCTAssertTrue(outcome.practice)
        XCTAssertEqual(patch.cycleNumber, 2)
        XCTAssertEqual(patch.nextDrillAt, "2026-11-30T12:00:00.000Z")
        XCTAssertEqual(patch.lastDrilledAt, "2026-11-23T12:00:00.000Z")
    }

    func testUnscheduledRetryFallsBackToNextDrillDate() {
        let now = iso("2026-11-23T12:00:00Z")
        var s = SrState(cycleNumber: 1)
        let (_, patch) = SpacedRepetition.applyDrillResult(&s, success: true, isFirstAttempt: false, now: now, calendar: utcCalendar)
        XCTAssertEqual(patch.nextDrillAt, "2026-11-26T12:00:00.000Z")
        XCTAssertEqual(patch.timesAttempted, 1)
    }

    func testScenarioResult() {
        let now = iso("2026-11-23T12:00:00Z")
        var sc = ScenarioSrState(sr: SrState(cycleNumber: 0), status: .passed, attempts: 2, lastPlayedAt: nil)
        let (_, patch) = SpacedRepetition.applyScenarioResult(&sc, success: false, isFirstAttempt: true, now: now, calendar: utcCalendar)
        XCTAssertEqual(sc.status, .passed) // a pass is sticky
        XCTAssertEqual(patch.attempts, 3)
        XCTAssertEqual(patch.cycleNumber, 0)
        XCTAssertTrue(patch.lastDrillFailed)
        XCTAssertEqual(patch.lastPlayedAt, "2026-11-23T12:00:00.000Z")
        XCTAssertEqual(patch.nextDrillAt, "2026-11-24T12:00:00.000Z")
        var fresh = ScenarioSrState(sr: SrState(), status: .pending, attempts: 0, lastPlayedAt: nil)
        _ = SpacedRepetition.applyScenarioResult(&fresh, success: false, isFirstAttempt: true, now: now, calendar: utcCalendar)
        XCTAssertEqual(fresh.status, .failed)
    }

    func testServerGuard() {
        let now = iso("2026-11-23T12:00:00.000Z")
        let due = iso("2026-11-22T12:00:00.000Z")
        let notDue = iso("2026-11-30T12:00:00.000Z")
        XCTAssertEqual(SpacedRepetition.serverGuardedCycle(storedCycle: 2, storedNextDrillAt: due, patchCycle: 3, now: now), 3)
        XCTAssertEqual(SpacedRepetition.serverGuardedCycle(storedCycle: 2, storedNextDrillAt: due, patchCycle: 4, now: now), 3)
        XCTAssertNil(SpacedRepetition.serverGuardedCycle(storedCycle: 2, storedNextDrillAt: notDue, patchCycle: 3, now: now))
        XCTAssertEqual(SpacedRepetition.serverGuardedCycle(storedCycle: 2, storedNextDrillAt: notDue, patchCycle: 0, now: now), 0)
        XCTAssertEqual(SpacedRepetition.serverGuardedCycle(storedCycle: 2, storedNextDrillAt: iso("2026-11-23T12:05:00.000Z"), patchCycle: 3, now: now), 3)
    }

    // MARK: - Labels

    func testLabels() {
        XCTAssertEqual(Labels.srBucket["tryAgain"], "Try again")
        XCTAssertEqual(Labels.drillKind["opening"], "Opening")
        XCTAssertEqual(Labels.phase["middlegame"], "Middlegame")
        XCTAssertEqual(Labels.motif["backRankWeakness"], "Back-rank weakness")
        XCTAssertEqual(Labels.motif.count, 15)
        XCTAssertEqual(Labels.endgameType["rook-minor"], "Rook + minor piece")
        XCTAssertEqual(Labels.deviationReason["engine_rejected"], "Popular but unsound")
        XCTAssertEqual(Labels.moveClassification["good"], "Sound")
        XCTAssertEqual(Labels.scenarioStatus["passed"], "Rescued")
        XCTAssertEqual(Labels.commitment["obsessed"], "Prodigy")
        XCTAssertEqual(Motif.parse(["missedFork", "bogus"]), [.missedFork])
        XCTAssertEqual(DrillKind(parsing: "weird"), .tactic)
        XCTAssertEqual(BlunderPhase(parsing: nil), .middlegame)
    }

    // MARK: - Daily goal

    func testGoalsFor() {
        XCTAssertEqual(DailyGoal.goalsFor(.serious), DailyGoals(level: .serious, positionsPerDay: 15, gamesPerDay: 1))
        XCTAssertEqual(
            DailyGoal.goalsFor(.custom, custom: GoalNumbers(positionsPerDay: 500, gamesPerDay: -3)),
            DailyGoals(level: .custom, positionsPerDay: 100, gamesPerDay: 0)
        )
    }

    func testDailyGoalsFromJson() {
        XCTAssertEqual(DailyGoal.dailyGoalsFromJson(commitmentLevel: nil, dailyPositionsGoal: nil, dailyGamesGoal: nil), DailyGoal.defaultDailyGoals)
        XCTAssertEqual(
            DailyGoal.dailyGoalsFromJson(commitmentLevel: "casual", dailyPositionsGoal: 7, dailyGamesGoal: 2),
            DailyGoals(level: .casual, positionsPerDay: 7, gamesPerDay: 2)
        )
        XCTAssertEqual(DailyGoal.dailyGoalsFromJson(commitmentLevel: "hardcore", dailyPositionsGoal: 12, dailyGamesGoal: 1).level, .regular)
    }

    func testPlanSummary() {
        XCTAssertEqual(DailyGoal.planSummary(positionsPerDay: 10, gamesPerDay: 1), "10 blunders, 3 opening reviews, 2 endgames, 1 game")
        XCTAssertEqual(DailyGoal.planSummary(DailyGoal.goalsFor(.casual)), "5 blunders, 1 opening review, 1 endgame, 1 game")
        XCTAssertEqual(DailyGoal.planSummary(DailyGoal.goalsFor(.serious)), "15 blunders, 3 opening reviews, 2 endgames, 1 game")
        XCTAssertEqual(DailyGoal.planSummary(DailyGoal.goalsFor(.obsessed)), "20 blunders, 5 opening reviews, 2 endgames, 2 games")
        XCTAssertEqual(DailyGoal.planSummary(positionsPerDay: 1, gamesPerDay: 0), "1 blunder, 3 opening reviews, 2 endgames")
        XCTAssertEqual(DailyGoal.planSummaryParts(positionsPerDay: 5, gamesPerDay: 0).map(\.unit), [.positions, .openings, .endgames])
    }

    func testSupporterPlans() {
        for level in DailyGoal.commitmentPresetOrder { XCTAssertFalse(DailyGoal.needsSupporter(DailyGoal.goalsFor(level))) }
        XCTAssertFalse(DailyGoal.needsSupporter(DailyGoal.goalsFor(.custom, custom: GoalNumbers(positionsPerDay: 20, gamesPerDay: 1))))
        XCTAssertTrue(DailyGoal.needsSupporter(DailyGoal.goalsFor(.custom, custom: GoalNumbers(positionsPerDay: 21, gamesPerDay: 1))))
        let oldObsessed = DailyGoal.dailyGoalsFromJson(commitmentLevel: "obsessed", dailyPositionsGoal: 30, dailyGamesGoal: 3)
        XCTAssertEqual(DailyGoal.effectiveGoals(oldObsessed, isSupporter: false), DailyGoals(level: .obsessed, positionsPerDay: 20, gamesPerDay: 3))
        XCTAssertEqual(
            DailyGoal.effectiveGoals(DailyGoal.goalsFor(.custom, custom: GoalNumbers(positionsPerDay: 50, gamesPerDay: 4)), isSupporter: false),
            DailyGoals(level: .custom, positionsPerDay: 20, gamesPerDay: 4)
        )
        XCTAssertEqual(DailyGoal.effectiveGoals(oldObsessed, isSupporter: true), oldObsessed)
        XCTAssertEqual([CommitmentLevel.casual, .regular, .serious, .obsessed, .custom].map { DailyGoal.openingsPerDay(for: $0) }, [1, 3, 3, 5, 3])
        XCTAssertEqual([CommitmentLevel.casual, .regular, .serious, .obsessed, .custom].map { DailyGoal.playoutsPerDay(for: $0) }, [1, 2, 2, 2, 2])
        XCTAssertEqual(DailyGoal.effectiveGoals(DailyGoal.goalsFor(.regular), isSupporter: false), DailyGoal.goalsFor(.regular))
        XCTAssertEqual(CommitmentLevel.casual.tagline, "About 5 minutes a day.")
    }

    func testDailyGoalProgress() {
        let p = DailyGoal.dailyGoalProgress(done: 12, goal: 10)
        XCTAssertEqual(p, DailyGoalProgress(done: 12, goal: 10, remaining: 0, fraction: 1, met: true))
        XCTAssertEqual(DailyGoal.dailyGoalProgress(done: -1, goal: 0).goal, 1)
    }

    // MARK: - Daily limit

    func testNextLocalMidnight() {
        let now = iso("2026-01-15T03:30:00.000Z")
        XCTAssertEqual(ISODate.format(DailyLimit.nextLocalMidnight(tz: "America/New_York", now: now)), "2026-01-15T05:00:00.000Z")
        XCTAssertEqual(ISODate.format(DailyLimit.nextLocalMidnight(tz: "UTC", now: now)), "2026-01-16T00:00:00.000Z")
        XCTAssertEqual(ISODate.format(DailyLimit.nextLocalMidnight(tz: "Asia/Tokyo", now: now)), "2026-01-15T15:00:00.000Z")
        XCTAssertEqual(ISODate.format(DailyLimit.nextLocalMidnight(tz: "Not/AZone", now: now)), "2026-01-16T00:00:00.000Z")
    }

    func testFormatCountdown() {
        XCTAssertEqual(DailyLimit.formatCountdown(ms: Double(4 * 3600 + 12 * 60 + 30) * 1000), "4h 12m")
        XCTAssertEqual(DailyLimit.formatCountdown(ms: Double(12 * 60 + 5) * 1000), "12m 05s")
        XCTAssertEqual(DailyLimit.formatCountdown(ms: 45_000), "45s")
        XCTAssertEqual(DailyLimit.formatCountdown(ms: -5), "0s")
    }

    // MARK: - Streak

    private let tz = "America/New_York"
    private var streakNow: Date { iso("2026-11-20T17:00:00Z") }
    private var today: String { LocalDate.localDate(tz: tz, date: streakNow) }

    private func streakInputs(
        current: Int = 5, longest: Int = 5, last: String?? = .none, freezes: Int = 0
    ) -> StreakInputs {
        let lastDate: String? = last ?? LocalDate.addDays(today, -1)
        return StreakInputs(currentStreakDays: current, longestStreakDays: longest, lastDrillLocalDate: lastDate, timezone: tz, streakFreezes: freezes)
    }

    func testLocalDates() {
        XCTAssertEqual(today, "2026-11-20")
        XCTAssertEqual(LocalDate.daysBetween("2026-11-19", "2026-11-20"), 1)
        XCTAssertEqual(LocalDate.daysBetween("2026-10-31", "2026-11-02"), 2)
        XCTAssertEqual(LocalDate.daysBetween("2026-03-07", "2026-03-09"), 2)
        XCTAssertEqual(LocalDate.daysBetween("2026-11-20", "2026-11-18"), -2)
        XCTAssertEqual(LocalDate.addDays("2026-12-31", 1), "2027-01-01")
        XCTAssertEqual(LocalDate.addDays("2024-03-01", -1), "2024-02-29")
        XCTAssertEqual(LocalDate.addDays("garbage", 1), "garbage")
    }

    func testStreakSameDayIsNoOp() {
        let r = Streak.computeNextStreak(streakInputs(last: .some(today)), now: streakNow)
        XCTAssertFalse(r.changed)
        XCTAssertEqual(r.currentStreakDays, 5)
    }

    func testStreakExtendsAfterYesterday() {
        let r = Streak.computeNextStreak(streakInputs(), now: streakNow)
        XCTAssertEqual(r.currentStreakDays, 6)
        XCTAssertEqual(r.freezesUsed, 0)
        XCTAssertEqual(r.lastDrillLocalDate, today)
    }

    func testStreakResetsAfterMissedDayWithoutFreezes() {
        let r = Streak.computeNextStreak(streakInputs(last: .some(LocalDate.addDays(today, -2))), now: streakNow)
        XCTAssertEqual(r.currentStreakDays, 1)
        XCTAssertEqual(r.freezesUsed, 0)
    }

    func testStreakSpendsFreezes() {
        let r = Streak.computeNextStreak(streakInputs(last: .some(LocalDate.addDays(today, -3)), freezes: 2), now: streakNow)
        XCTAssertEqual(r.currentStreakDays, 6)
        XCTAssertEqual(r.freezesUsed, 2)
        XCTAssertEqual(r.streakFreezes, 0)
        XCTAssertTrue(r.changed)
    }

    func testStreakResetsWhenGapExceedsFreezes() {
        let r = Streak.computeNextStreak(streakInputs(last: .some(LocalDate.addDays(today, -4)), freezes: 2), now: streakNow)
        XCTAssertEqual(r.currentStreakDays, 1)
        XCTAssertEqual(r.freezesUsed, 0)
        XCTAssertEqual(r.streakFreezes, 2)
    }

    func testStreakEarnsFreezeAtMultipleOfSeven() {
        let r = Streak.computeNextStreak(streakInputs(current: 6, longest: 6), now: streakNow)
        XCTAssertEqual(r.currentStreakDays, 7)
        XCTAssertTrue(r.freezeEarned)
        XCTAssertEqual(r.streakFreezes, 1)
        XCTAssertEqual(r.longestStreakDays, 7)
    }

    func testStreakNeverBanksPastCap() {
        let r = Streak.computeNextStreak(streakInputs(current: 13, longest: 13, freezes: Streak.maxFreezes), now: streakNow)
        XCTAssertEqual(r.currentStreakDays, 14)
        XCTAssertFalse(r.freezeEarned)
        XCTAssertEqual(r.streakFreezes, Streak.maxFreezes)
    }

    func testStreakNoFreezeOnSameDayRepeat() {
        let r = Streak.computeNextStreak(streakInputs(current: 7, longest: 7, last: .some(today)), now: streakNow)
        XCTAssertFalse(r.freezeEarned)
        XCTAssertFalse(r.changed)
    }

    func testStreakFirstStreak() {
        let r = Streak.computeNextStreak(streakInputs(current: 0, longest: 0, last: .some(nil), freezes: 1), now: streakNow)
        XCTAssertEqual(r.currentStreakDays, 1)
        XCTAssertEqual(r.freezesUsed, 0)
        XCTAssertEqual(r.streakFreezes, 1)
    }

    func testStreakTimezoneChangeNeverResets() {
        let r = Streak.computeNextStreak(streakInputs(last: .some(LocalDate.addDays(today, 1))), now: streakNow)
        XCTAssertEqual(r.currentStreakDays, 5)
    }

    func testStreakInjectedToday() {
        let r = Streak.computeNextStreak(
            StreakInputs(currentStreakDays: 3, longestStreakDays: 9, lastDrillLocalDate: "2026-11-24", timezone: "UTC", streakFreezes: nil),
            today: "2026-11-25", timezone: "UTC"
        )
        XCTAssertEqual(r.currentStreakDays, 4)
        XCTAssertEqual(r.longestStreakDays, 9)
        XCTAssertTrue(r.changed)
    }

    func testStreakStatus() {
        XCTAssertEqual(Streak.streakStatus(streakInputs(last: .some(today)), now: streakNow), StreakStatus(alive: true, trainedToday: true, freezesNeeded: 0))
        XCTAssertTrue(Streak.streakStatus(streakInputs(), now: streakNow).alive)
        XCTAssertEqual(
            Streak.streakStatus(streakInputs(last: .some(LocalDate.addDays(today, -2)), freezes: 1), now: streakNow),
            StreakStatus(alive: true, trainedToday: false, freezesNeeded: 1)
        )
        XCTAssertFalse(Streak.streakStatus(streakInputs(last: .some(LocalDate.addDays(today, -3)), freezes: 1), now: streakNow).alive)
    }

    // MARK: - Daily plan

    private func planInput() -> DailyPlanInput {
        var i = DailyPlanInput(today: "2026-11-25")
        i.storedGoals = DailyGoal.goalsFor(.regular)
        i.hasPlayTarget = true
        i.dueCount = 4
        i.openingDrillCount = 5
        i.openingsDue = 2
        i.scenarioCount = 1
        return i
    }

    func testPlanOrderAndCopy() {
        let plan = DailyPlanner.compute(planInput())
        XCTAssertEqual(plan.rows.map(\.id), [.train, .openings, .endgames, .play])
        XCTAssertEqual(plan.rows[0].title, "Fix 10 blunders")
        XCTAssertEqual(plan.rows[0].detail, "4 in queue")
        XCTAssertEqual(plan.rows[0].count, "0/10")
        XCTAssertEqual(plan.rows[0].action, "Train")
        XCTAssertEqual(plan.rows[1].title, "Review 3 openings")
        XCTAssertEqual(plan.rows[1].action, "Review")
        XCTAssertEqual(plan.rows[2].title, "Play 1 endgame")
        XCTAssertEqual(plan.rows[2].detail, "Queue clear: practice ahead")
        XCTAssertEqual(plan.rows[3].title, "Play 1 game")
        XCTAssertEqual(plan.rows[3].state, .locked)
        XCTAssertEqual(plan.rows[3].detail, "Unlocks when your plan is done.")
        XCTAssertTrue(plan.playLocked)
        XCTAssertEqual(plan.nextStep, .train)
        XCTAssertEqual(plan.progressText, "0/4 done")
        XCTAssertFalse(plan.allDone)
    }

    func testPlanIdleStepsNeverBlock() {
        var i = planInput()
        i.dueCount = 0
        i.upcomingCount = 0
        i.openingDrillCount = 0
        i.openingsDue = 0
        i.scenarioCount = 0
        let plan = DailyPlanner.compute(i)
        XCTAssertTrue(plan.trainIdle)
        XCTAssertEqual(plan.rows[0].state, .idle)
        XCTAssertEqual(plan.rows[0].detail, "None yet")
        XCTAssertEqual(plan.rows[1].title, "Review openings")
        XCTAssertEqual(plan.rows[1].state, .idle)
        XCTAssertEqual(plan.rows[2].title, "Play endgames")
        XCTAssertFalse(plan.playLocked)
        XCTAssertEqual(plan.stepsTotal, 1)
        XCTAssertEqual(plan.nextStep, .play)
        XCTAssertEqual(plan.rows[3].detail, "Check for new games")
    }

    func testPlanAllDoneAndPracticeAhead() {
        var i = planInput()
        i.drillsToday = 10
        i.dueCount = 0
        i.upcomingCount = 6
        i.openingsToday = 5
        i.playoutsToday = 1
        i.gamesToday = 1
        let plan = DailyPlanner.compute(i)
        XCTAssertTrue(plan.allDone)
        XCTAssertNil(plan.nextStep)
        XCTAssertEqual(plan.progressText, "Plan done")
        XCTAssertEqual(plan.keepGoingAction, "Practice ahead")
        XCTAssertEqual(plan.rows[0].action, "Practice ahead")
        XCTAssertEqual(plan.rows[0].actionShort, "Practice")
        XCTAssertEqual(plan.rows[0].detail, "Queue clear: practice ahead")
        XCTAssertTrue(plan.rows.allSatisfy { $0.state == .done })
        // Free player: every limit is used up.
        XCTAssertTrue(plan.quota.positions.locked)
        XCTAssertTrue(plan.quota.openings.locked)
        XCTAssertFalse(plan.quota.endgames.locked) // 1 of 2 play-outs
        XCTAssertTrue(plan.rows[0].limitLocked)
        // Supporters have no limits.
        i.isSupporter = true
        let s = DailyPlanner.compute(i)
        XCTAssertFalse(s.quota.positions.locked)
        XCTAssertNil(s.quota.positions.remaining)
    }

    func testPlanLapsedSupporterGoalsAndPending() {
        var i = planInput()
        let oldObsessed = DailyGoal.dailyGoalsFromJson(commitmentLevel: "obsessed", dailyPositionsGoal: 30, dailyGamesGoal: 3)
        i.storedGoals = oldObsessed
        XCTAssertEqual(DailyPlanner.compute(i).goals, DailyGoals(level: .obsessed, positionsPerDay: 20, gamesPerDay: 3))
        i.supporterPending = true
        XCTAssertEqual(DailyPlanner.compute(i).goals, oldObsessed)
        i.supporterPending = false
        i.openingsPending = true
        let p = DailyPlanner.compute(i)
        XCTAssertTrue(p.pending)
        XCTAssertNil(p.nextStep)
        XCTAssertNil(p.progressText)
        XCTAssertEqual(p.rows[1].state, .loading)
    }

    func testPlanLesson() {
        var i = planInput()
        i.lesson = PlanLessonInput(courseSlug: "caro", courseTitle: "Caro-Kann", dayTitles: ["Intro", "Advance", "Panov"], done: [])
        var plan = DailyPlanner.compute(i)
        XCTAssertEqual(plan.rows.first?.id, .lesson)
        XCTAssertEqual(plan.rows.first?.detail, "Caro-Kann · Day 1: Intro")
        XCTAssertEqual(plan.rows.first?.action, "Start")
        XCTAssertEqual(plan.lessonTarget, "/courses/caro/1")
        XCTAssertEqual(plan.nextStep, .lesson)

        i.lesson?.done = [CourseDayDone(day: 1, localDate: "2026-11-25")]
        plan = DailyPlanner.compute(i)
        XCTAssertEqual(plan.rows.first?.detail, "Caro-Kann: done for today")
        XCTAssertEqual(plan.rows.first?.action, "Next lesson")
        XCTAssertEqual(plan.rows.first?.actionShort, "Next")
        XCTAssertEqual(plan.lessonTarget, "/courses/caro/2")

        // Day 3 is supporter-only: a free player who finished day 2 earlier sees no lesson step.
        i.lesson?.done = [CourseDayDone(day: 1, localDate: "2026-11-20"), CourseDayDone(day: 2, localDate: "2026-11-21")]
        plan = DailyPlanner.compute(i)
        XCTAssertFalse(plan.showLesson)
        XCTAssertEqual(plan.rows.first?.id, .train)
        i.isSupporter = true
        XCTAssertTrue(DailyPlanner.compute(i).showLesson)
    }

    func testPlanCopyPlurals() {
        XCTAssertEqual(PlanCopy.trainTitle(1), "Fix 1 blunder")
        XCTAssertEqual(PlanCopy.trainTitle(0), "Fix 0 blunders")
        XCTAssertEqual(PlanCopy.nextUnlock(3), "Next unlock in 3 positions")
        XCTAssertEqual(DailyPlanner.playTarget(lichess: nil, chesscom: "x")?.platform, "chesscom")
    }
}
