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
        XCTAssertEqual(PlanRun.doneLine(.train, plan: plan()), "10 positions trained")
        XCTAssertEqual(PlanRun.copy(.openings, plan: plan()).title, "Review 3 openings")
        XCTAssertEqual(PlanRun.copy(.openings, plan: plan { $0.openingsDue = 0 }).action, "Practice")
    }
}
