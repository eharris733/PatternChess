import Foundation

/// "Change my plan": the rules behind the rows. Ports ChangePlanPanel.tsx.
enum PlanEdit {
    /// The goals with a number (the lesson is one a day), in the presets' order.
    static let counted: [PlanStepId] = [.train, .openings, .endgames, .play]

    struct Range: Equatable { var max: Int; var free: Int; var step: Int }

    /// `RANGE`.
    static func range(_ id: PlanStepId) -> Range {
        switch id {
        case .train: Range(max: 100, free: DailyGoal.freeMaxPositions, step: 5)
        case .openings: Range(max: PlanPrefs.openingsRange.upperBound, free: DailyGoal.freeMaxOpenings, step: 1)
        case .endgames: Range(max: PlanPrefs.endgamesRange.upperBound, free: DailyGoal.freeMaxEndgames, step: 1)
        case .play: Range(max: 10, free: 10, step: 1)
        case .lesson: Range(max: 1, free: 1, step: 1)
        }
    }

    /// `countsOf`.
    static func counts(_ goals: DailyGoals) -> [PlanStepId: Int] {
        [.train: goals.positionsPerDay, .openings: DailyGoal.openingsPerDay(goals),
         .endgames: DailyGoal.playoutsPerDay(goals), .play: max(1, goals.gamesPerDay)]
    }

    /// One press of + or −: blunders move to the next multiple of five, the
    /// rest by one. 0 leaves the goal out.
    static func stepCount(_ id: PlanStepId, _ n: Int, by: Int) -> Int {
        let r = range(id)
        let next = by > 0 ? (n / r.step + 1) * r.step : ((n + r.step - 1) / r.step - 1) * r.step
        return min(r.max, max(0, next))
    }

    /// The list with the goal at `from` moved to `to`.
    static func move(_ order: [PlanStepId], from: Int, to: Int) -> [PlanStepId] {
        var next = order
        next.insert(next.remove(at: from), at: to)
        return next
    }

    /// The level the suggested plan comes from.
    static func base(_ stored: DailyGoals, prefs: PlanPrefs?) -> CommitmentLevel {
        stored.level != .custom ? stored.level : prefs?.base.flatMap(CommitmentLevel.init(rawValue:)) ?? .regular
    }

    /// Every goal has a row: the player's in their order, then the ones left out.
    static func startOrder(_ prefs: PlanPrefs?, focus: [String]?) -> [PlanStepId] {
        var seen = Set<PlanStepId>()
        return (PlanPrefs.planOrder(prefs, focus: focus) + PlanPrefs.defaultPlanOrder(nil)).filter { seen.insert($0).inserted }
    }

    static func startCounts(_ stored: DailyGoals, prefs: PlanPrefs?) -> [PlanStepId: Int] {
        var own = counts(stored)
        for id in counted where PlanPrefs.stepRemoved(prefs, id) { own[id] = 0 }
        if stored.gamesPerDay == 0 { own[.play] = 0 }
        return own
    }

    /// `planToSave`: the plan keeps its level's name while every goal the
    /// player kept still has that level's number, else it's Custom. `plan` is
    /// nil when nothing differs from the suggested plan.
    static func toSave(
        order: [PlanStepId], counts: [PlanStepId: Int], suggested: [PlanStepId], base: CommitmentLevel
    ) -> (goals: DailyGoals, plan: PlanPrefs?) {
        let preset = self.counts(DailyGoal.goalsFor(base))
        let custom = counted.contains { order.contains($0) && preset[$0] != counts[$0] }
        let openings = custom ? counts[.openings] : nil
        let endgames = custom ? counts[.endgames] : nil
        let goals = DailyGoals(
            level: custom ? .custom : base, positionsPerDay: counts[.train] ?? 0,
            gamesPerDay: order.contains(.play) ? counts[.play] ?? 0 : 0, openings: openings, endgames: endgames
        )
        let sameOrder = order.filter { $0 != .lesson } == suggested.filter { $0 != .lesson }
        return (goals, sameOrder && !custom ? nil : PlanPrefs(order: order, openings: openings, endgames: endgames, base: base.rawValue))
    }

    /// The whole save: goals left out keep their old number for when they come back.
    static func save(
        order: [PlanStepId], counts: [PlanStepId: Int], stored: DailyGoals, focus: [String]?, base: CommitmentLevel
    ) -> (goals: DailyGoals, plan: PlanPrefs?) {
        let was = self.counts(stored)
        var full = counts
        for id in counted where full[id] ?? 0 == 0 { full[id] = was[id] }
        return toSave(order: order.filter { $0 == .lesson || counts[$0] ?? 0 > 0 }, counts: full,
                      suggested: PlanPrefs.defaultPlanOrder(focus), base: base)
    }
}
