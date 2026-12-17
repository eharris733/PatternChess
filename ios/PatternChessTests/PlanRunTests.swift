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

    func testEndgamesFirstWhenPickedFirst() {
        XCTAssertEqual(DailyPlanner.middleStepOrder(nil), [.openings, .endgames])
        XCTAssertEqual(DailyPlanner.middleStepOrder(["tactics", "openings", "endgames"]), [.openings, .endgames])
        XCTAssertEqual(DailyPlanner.middleStepOrder(["endgames", "openings"]), [.endgames, .openings])
        XCTAssertEqual(DailyPlanner.middleStepOrder(["endgames"]), [.endgames, .openings])
        let p = plan { $0.focus = ["endgames", "openings"]; $0.drillsToday = 10 }
        XCTAssertEqual(p.rows.map(\.id), [.train, .endgames, .openings, .play])
        XCTAssertEqual(p.nextStep, .endgames)
        XCTAssertEqual(PlanRun.nextStep(after: .train, plan: p), .endgames)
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

    func testChecklistDetailAndStartCopy() {
        let p = plan()
        XCTAssertEqual(p.checklistDetail(.train, nextVillain: nil, syncing: false), "12 in queue")
        XCTAssertEqual(p.checklistDetail(.openings, nextVillain: nil, syncing: false), "2 in queue")
        XCTAssertNil(p.checklistDetail(.endgames, nextVillain: nil, syncing: false))
        XCTAssertEqual(p.checklistDetail(.play, nextVillain: "Pawnguin", syncing: false), "Unlocks when your plan is done.")
        let idle = plan { $0.openingDrillCount = 0; $0.dueCount = 0 }
        XCTAssertEqual(idle.checklistDetail(.openings, nextVillain: nil, syncing: false), "None yet")
        let open = plan { $0.drillsToday = 10; $0.openingsToday = 3; $0.playoutsToday = 2 }
        XCTAssertEqual(open.checklistDetail(.play, nextVillain: "Pawnguin", syncing: true), "Next: Pawnguin. Checking for new games…")
        XCTAssertEqual(PlanCopy.go(.train), "Start blunders")
        XCTAssertEqual(PlanCopy.go(.openings), "Start openings")
        XCTAssertEqual(PlanCopy.go(.play), "Play a game")
        XCTAssertEqual(PlanCopy.nextTitle(.endgames), "Next: Endgames")
        XCTAssertEqual(PlanCopy.titleLevel(.regular), "Today's plan · Improver")
        XCTAssertEqual(PlanCopy.streakDays(1), "1 day")
        XCTAssertEqual(PlanCopy.streakDays(3), "3 days")
    }
}
