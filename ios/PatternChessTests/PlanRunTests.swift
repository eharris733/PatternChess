import XCTest
@testable import PatternChess

/// Mirrors src/components/plan/planRun.test.ts.
final class PlanRunTests: XCTestCase {
    /// Regular plan (10 positions, 1 game), 3 opening drills, 2 endgames, an account to play on.
    private func plan(_ edit: (inout DailyPlanInput) -> Void = { _ in }) -> DailyPlan {
        var i = DailyPlanInput(today: "2026-11-29")
        i.storedGoals = DailyGoals(level: .regular, positionsPerDay: 10, gamesPerDay: 1)
        i.hasPlayTarget = true
        i.dueCount = 12
        i.openingDrillCount = 3
        i.openingsDue = 2
        i.scenarioCount = 2
        edit(&i)
        return DailyPlanner.compute(i)
    }

    func testCapsStopATrainRunAtTheGoalWithNoOpenings() {
        let p = plan { $0.drillsToday = 4 }
        XCTAssertEqual(PlanRun.caps(openings: false, plan: p).positions, 6)
        XCTAssertEqual(PlanRun.caps(openings: false, plan: p).openings, 0)
        XCTAssertEqual(PlanRun.caps(openings: false, plan: plan { $0.drillsToday = 12 }).positions, 0)
    }

    func testCapsStopAnOpeningsRunAtTheOpeningsStillNeeded() {
        let c = PlanRun.caps(openings: true, plan: plan { $0.openingsToday = 1 })
        XCTAssertNil(c.positions)
        XCTAssertEqual(c.openings, 2)
    }

    func testMinCapTreatsNilAsUnlimited() {
        XCTAssertNil(PlanRun.minCap(nil, nil))
        XCTAssertEqual(PlanRun.minCap(nil, 5), 5)
        XCTAssertEqual(PlanRun.minCap(3, nil), 3)
        XCTAssertEqual(PlanRun.minCap(3, 5), 3)
    }

    func testNextStepWalksTrainOpeningsEndgamesPlay() {
        XCTAssertEqual(PlanRun.nextStep(after: .train, plan: plan()), .openings)
        XCTAssertEqual(PlanRun.nextStep(after: .openings, plan: plan { $0.drillsToday = 10 }), .endgames)
        XCTAssertEqual(
            PlanRun.nextStep(after: .endgames, plan: plan { $0.drillsToday = 10; $0.openingsToday = 3 }),
            .play
        )
    }

    func testNextStepSkipsIdleStepsAndEndsWhenAllDone() {
        XCTAssertEqual(PlanRun.nextStep(after: .train, plan: plan { $0.openingDrillCount = 0 }), .endgames)
        let done = plan {
            $0.drillsToday = 10
            $0.openingsToday = 3
            $0.playoutsToday = 2
            $0.gamesToday = 1
        }
        XCTAssertNil(PlanRun.nextStep(after: .endgames, plan: done))
    }

    func testNextStepDropsPlayWithNoGamesGoal() {
        let p = plan {
            $0.drillsToday = 10
            $0.openingsToday = 3
            $0.storedGoals = DailyGoals(level: .custom, positionsPerDay: 10, gamesPerDay: 0)
        }
        XCTAssertNil(PlanRun.nextStep(after: .endgames, plan: p))
    }

    func testCopy() {
        XCTAssertEqual(PlanRun.doneLine(.train, plan: plan()), "Today's blunders: done")
        XCTAssertEqual(PlanRun.doneLine(.openings, plan: plan()), "Today's opening reviews: done")
        XCTAssertEqual(PlanRun.copy(.openings, plan: plan()).title, "Review 3 openings")
        XCTAssertEqual(PlanRun.copy(.openings, plan: plan { $0.openingsDue = 0 }).action, "Practice")
    }

    // MARK: Today's checklist and the hand-off (2026-12-16)

    func testStepsAndUnfinishedFollowPlanOrder() {
        let p = plan { $0.drillsToday = 10 }
        XCTAssertEqual(p.steps, [
            PlanStepStatus(id: .train, done: true), PlanStepStatus(id: .openings, done: false),
            PlanStepStatus(id: .endgames, done: false), PlanStepStatus(id: .play, done: false),
        ])
        XCTAssertEqual(p.unfinished, [.openings, .endgames, .play])
        XCTAssertEqual(p.nextStep, .openings)
        XCTAssertEqual(p.rows.map(\.label), ["Blunders", "Openings", "Endgames", "Play"])
    }

    func testTheFocusComesFirst() {
        let p = plan { $0.focus = ["endgames", "openings"] }
        XCTAssertEqual(p.rows.map(\.id), [.endgames, .openings, .train, .play])
        XCTAssertEqual(p.nextStep, .endgames)
        XCTAssertEqual(PlanRun.nextStep(after: .endgames, plan: p), .openings)
    }

    func testThePlayersOwnOrderAndGoalsWin() {
        let p = plan {
            $0.focus = ["openings"]
            $0.prefs = PlanPrefs(order: [.play, .endgames])
        }
        XCTAssertEqual(p.shown, [.play, .endgames])
        XCTAssertEqual(p.nextStep, .play, "Play is never locked")
        XCTAssertEqual(p.stepsTotal, 2)
        XCTAssertTrue(plan {
            $0.prefs = PlanPrefs(order: [.play, .endgames])
            $0.playoutsToday = 2
            $0.gamesToday = 1
        }.allDone)
        XCTAssertFalse(plan { $0.prefs = PlanPrefs(order: [.train]) }.showPlay)
    }

    func testStepAfterRepeatsAnUnfinishedStepThenMovesOn() {
        let p = plan { $0.drillsToday = 4 }
        XCTAssertEqual(DailyPlanner.stepAfter(p, current: .train), .train)
        XCTAssertEqual(DailyPlanner.stepAfter(p, current: .train, currentDone: true), .openings)
        XCTAssertEqual(DailyPlanner.stepAfter(p, current: nil), .train)
        XCTAssertNil(DailyPlanner.stepAfter(plan { $0.openingsPending = true }, current: .train))
    }

    func testDoneLatchKeepsTodayDoneAfterABiggerPlan() {
        // Done on today's counts, then the plan grows to 20 positions.
        var p = plan {
            $0.storedGoals = DailyGoals(level: .serious, positionsPerDay: 15, gamesPerDay: 1)
            $0.drillsToday = 10
            $0.openingsToday = 3
            $0.playoutsToday = 2
            $0.gamesToday = 1
        }
        XCTAssertFalse(p.allDone)
        p = plan {
            $0.storedGoals = DailyGoals(level: .serious, positionsPerDay: 15, gamesPerDay: 1)
            $0.drillsToday = 10
            $0.doneLatched = true
        }
        XCTAssertTrue(p.allDone)
        XCTAssertFalse(p.computedDone)
        XCTAssertNil(p.nextStep)
        XCTAssertTrue(p.unfinished.isEmpty)
        XCTAssertEqual(p.stepsDone, p.stepsTotal)
        // Never over a plan still loading.
        XCTAssertFalse(plan { $0.doneLatched = true; $0.drillsPending = true }.allDone)
    }

    func testDoneLatchStore() {
        let d = UserDefaults(suiteName: "PlanRunTests-\(UUID().uuidString)")!
        XCTAssertFalse(PlanDoneLatch.isLatched(uid: "u1", today: "2026-12-17", defaults: d))
        PlanDoneLatch.record(uid: "u1", today: "2026-12-17", defaults: d)
        XCTAssertTrue(PlanDoneLatch.isLatched(uid: "u1", today: "2026-12-17", defaults: d))
        XCTAssertFalse(PlanDoneLatch.isLatched(uid: "u1", today: "2026-12-18", defaults: d))
        XCTAssertFalse(PlanDoneLatch.isLatched(uid: nil, today: "2026-12-17", defaults: d))
    }

    func testStepAfterSkipsTheStepJustFinished() {
        let p = plan { $0.drillsToday = 10 }
        XCTAssertEqual(DailyPlanner.stepAfter(p, current: .openings, currentDone: true), .endgames)
        XCTAssertEqual(DailyPlanner.stepAfter(p, current: .openings), .openings)
        let last = plan { $0.drillsToday = 10; $0.playoutsToday = 2; $0.gamesToday = 1 }
        XCTAssertNil(DailyPlanner.stepAfter(last, current: .openings, currentDone: true))
    }

    func testStartCopy() {
        XCTAssertEqual(plan().startLabel(.train), "Start blunders")
        XCTAssertEqual(plan { $0.drillsToday = 4 }.startLabel(.train), "Continue: blunders")
        XCTAssertEqual(PlanCopy.go(.openings), "Start openings")
        XCTAssertEqual(PlanCopy.go(.play), "Play a game")
        XCTAssertEqual(PlanCopy.streakDays(1), "1 day")
        XCTAssertEqual(PlanCopy.streakDays(3), "3 days")
    }

    func testCapsNeverPassTheFreeLimit() {
        // A lapsed supporter's 40-blunder plan still stops at 20.
        let p = plan { $0.storedGoals = DailyGoals(level: .custom, positionsPerDay: 40, gamesPerDay: 1, openings: 12); $0.drillsToday = 18; $0.openingDrillCount = 30 }
        XCTAssertEqual(PlanRun.caps(openings: false, plan: p).positions, 2)
        XCTAssertEqual(PlanRun.caps(openings: true, plan: p).openings, 5)
    }

    // MARK: The end of a session (TrainingCompleteScreen)

    func testHandoffInsideARun() {
        let run = PlanHandoff.Session(planRun: true, runStep: .train)
        var h = PlanHandoff.after(run, plan: plan { $0.drillsToday = 10 })
        XCTAssertEqual(h.button, .step(.openings))
        XCTAssertEqual(h.label, "Start openings")
        XCTAssertFalse(h.planDone)
        h = PlanHandoff.after(run, plan: plan { $0.drillsToday = 4 })
        XCTAssertEqual(h.button, .step(.train))
        h = PlanHandoff.after(run, plan: plan { $0.drillsToday = 10; $0.openingsToday = 3; $0.playoutsToday = 2; $0.gamesToday = 1 })
        XCTAssertTrue(h.planDone)
        XCTAssertFalse(h.extra)
        XCTAssertEqual(h.button, .keepGoing(more: 10), "12 due, 10 left of the free 20")
        XCTAssertEqual(h.label, "10 more blunders")
    }

    func testHandoffAtTheLimit() {
        let capped = PlanHandoff.Session(cappedOut: true, cappedKind: .positions)
        let finished = { (i: inout DailyPlanInput) in i.drillsToday = 20; i.openingsToday = 3; i.playoutsToday = 2; i.gamesToday = 1 }
        let h = PlanHandoff.after(capped, plan: plan(finished))
        XCTAssertTrue(h.limited)
        XCTAssertTrue(h.extra)
        XCTAssertEqual(h.button, .limit(.positions))
        XCTAssertEqual(h.label, "Train unlimited")
        let s = PlanHandoff.after(capped, plan: plan { finished(&$0); $0.isSupporter = true; $0.openingDrillCount = 3 })
        XCTAssertFalse(s.limited)
        XCTAssertEqual(s.button, .keepGoing(more: 12))
    }

    func testHandoffOfAnOpeningsSessionStartedByHand() {
        let h = PlanHandoff.after(.init(openings: true, focused: true), plan: plan { $0.openingsToday = 2 })
        XCTAssertEqual(h.button, .keepGoing(more: 0))
        XCTAssertEqual(h.label, "Keep going")
    }
}
