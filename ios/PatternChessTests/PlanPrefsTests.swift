import XCTest
@testable import PatternChess

/// src/lib/planPrefs.test.ts and src/components/today/ChangePlanPanel.test.ts.
final class PlanPrefsTests: XCTestCase {
    func testDefaultOrderPutsTheFocusFirst() {
        XCTAssertEqual(PlanPrefs.defaultPlanOrder(nil), [.train, .openings, .endgames, .lesson, .play])
        XCTAssertEqual(PlanPrefs.defaultPlanOrder(["endgames"]).first, .endgames)
        XCTAssertEqual(Array(PlanPrefs.defaultPlanOrder(["openings", "endgames"]).prefix(3)), [.openings, .endgames, .train])
        XCTAssertEqual(Array(PlanPrefs.defaultPlanOrder(["tactics", "endgames"]).prefix(3)), [.train, .endgames, .openings])
    }

    func testPlanOrderKeepsThePlayersOwn() {
        let order = PlanPrefs.planOrder(PlanPrefs(order: [.play, .endgames]), focus: ["openings"])
        XCTAssertEqual(order.filter { $0 != .lesson }, [.play, .endgames])
        XCTAssertTrue(PlanPrefs.stepRemoved(PlanPrefs(order: [.play]), .train))
        XCTAssertFalse(PlanPrefs.stepRemoved(nil, .train))
        XCTAssertEqual(PlanPrefs.planOrder(PlanPrefs(order: [.endgames, .play]), focus: nil), [.endgames, .lesson, .play])
    }

    func testDecodingSanitizes() throws {
        func read(_ json: String) -> PlanPrefs? { try? JSONDecoder().decode(PlanPrefs.self, from: Data(json.utf8)) }
        XCTAssertEqual(read(#"{"order":["train","train","chores"],"openings":900,"endgames":0}"#), PlanPrefs(order: [.train], openings: 20, endgames: 1))
        XCTAssertNil(read(#"{"order":[]}"#))
        XCTAssertNil(read(#"{"order":["lesson"]}"#))
        XCTAssertNil(read("null"))
        // An odd value never costs the player their profile.
        let p = try JSONDecoder().decode(ProfileRow.self, from: Data(#"{"id":"u","daily_plan":{"order":7}}"#.utf8))
        XCTAssertNil(p.dailyPlan)
    }

    // MARK: planToSave

    private let suggested = PlanPrefs.defaultPlanOrder(nil)
    private let improver: [PlanStepId: Int] = [.train: 10, .openings: 3, .endgames: 2, .play: 1]

    func testTheSuggestedPlanStoresNothingOfItsOwn() {
        let s = PlanEdit.toSave(order: suggested, counts: improver, suggested: suggested, base: .regular)
        XCTAssertEqual(s.goals, DailyGoals(level: .regular, positionsPerDay: 10, gamesPerDay: 1))
        XCTAssertNil(s.plan)
    }

    func testOnlyTheOrderChangedKeepsThePlansName() {
        let order = PlanPrefs.defaultPlanOrder(["endgames"])
        let s = PlanEdit.toSave(order: order, counts: improver, suggested: suggested, base: .regular)
        XCTAssertEqual(s.goals.level, .regular)
        XCTAssertEqual(s.plan, PlanPrefs(order: order, base: "regular"))
    }

    func testOwnCountsAreCustom() {
        let s = PlanEdit.toSave(order: suggested, counts: improver.merging([.openings: 5]) { $1 }, suggested: suggested, base: .regular)
        XCTAssertEqual(s.goals, DailyGoals(level: .custom, positionsPerDay: 10, gamesPerDay: 1, openings: 5, endgames: 2))
        XCTAssertEqual(s.plan, PlanPrefs(order: suggested, openings: 5, endgames: 2, base: "regular"))
    }

    func testNeverTakesAnotherLevelsName() {
        let s = PlanEdit.toSave(order: [.train, .play], counts: improver.merging([.train: 15]) { $1 }, suggested: suggested, base: .regular)
        XCTAssertEqual(s.goals.level, .custom)
    }

    func testARemovedPlayGoalAsksForNoGames() {
        let s = PlanEdit.toSave(order: [.endgames, .train], counts: improver, suggested: suggested, base: .regular)
        XCTAssertEqual(s.goals.gamesPerDay, 0)
        XCTAssertEqual(s.plan?.order, [.endgames, .train])
    }

    func testAGoalAtZeroLeavesThePlanAndKeepsItsNumber() {
        let stored = DailyGoal.goalsFor(.regular)
        let s = PlanEdit.save(order: suggested, counts: improver.merging([.openings: 0]) { $1 }, stored: stored, focus: nil, base: .regular)
        XCTAssertEqual(s.plan?.order, [.train, .endgames, .lesson, .play])
        XCTAssertEqual(s.goals.level, .regular)
        XCTAssertEqual(PlanEdit.startCounts(stored, prefs: s.plan)[.openings], 0)
        XCTAssertEqual(PlanEdit.startOrder(s.plan, focus: nil).last, .openings)
    }

    func testStepCount() {
        XCTAssertEqual([PlanEdit.stepCount(.train, 10, by: 1), PlanEdit.stepCount(.train, 7, by: 1),
                        PlanEdit.stepCount(.train, 7, by: -1), PlanEdit.stepCount(.train, 5, by: -1)], [15, 10, 5, 0])
        XCTAssertEqual([PlanEdit.stepCount(.openings, 3, by: 1), PlanEdit.stepCount(.endgames, 1, by: -1),
                        PlanEdit.stepCount(.endgames, 0, by: 1)], [4, 0, 1])
    }

    func testMove() {
        XCTAssertEqual(PlanEdit.move([.train, .openings, .endgames], from: 2, to: 0), [.endgames, .train, .openings])
        XCTAssertEqual(PlanEdit.move([.train, .openings, .endgames], from: 0, to: 1), [.openings, .train, .endgames])
    }
}
