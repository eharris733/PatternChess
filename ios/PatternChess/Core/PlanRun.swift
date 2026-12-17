import Foundation

/// The plan run: Today's Start button walks every step in order (Blunders →
/// Openings → Endgames → Play). Each session stops at what its step still
/// needs today, then the hand-off (`PlanInterstitialView`) offers the next one
/// and waits for a tap: nothing starts by itself, so achievement and reward
/// popups stay readable (review round 2, 2026-12-16). Ports
/// src/hooks/usePlanStepStart.ts — change both sides together.
enum PlanRun {
    /// What a plan-run session may still hand out (`planRunCaps`): a Train run
    /// stops at the positions goal and never hands out opening drills; an
    /// Openings run stops at the openings goal.
    static func caps(openings: Bool, plan: DailyPlan) -> (positions: Int?, openings: Int?) {
        if openings { return (nil, max(0, plan.openingsGoal - plan.openingsToday)) }
        return (max(0, plan.goals.positionsPerDay - plan.drillsToday), 0)
    }

    /// The tighter of two optional caps (nil = unlimited). `minCap`.
    static func minCap(_ a: Int?, _ b: Int?) -> Int? {
        switch (a, b) {
        case (nil, nil): return nil
        case (let a?, nil): return a
        case (nil, let b?): return b
        case (let a?, let b?): return min(a, b)
        }
    }

    /// The first unfinished step other than `finished`, in plan order
    /// (`stepAfter(plan, finished, true)`).
    static func nextStep(after finished: PlanStepId, plan: DailyPlan) -> PlanStepId? {
        plan.unfinished.first { $0 != finished }
    }

    /// The headline for a finished step (the hand-off's `limit.title.*` /
    /// `planRun.done.endgames`).
    static func doneLine(_ step: PlanStepId, plan: DailyPlan) -> String {
        switch step {
        case .train: return "Today's blunders: done"
        case .openings: return "Today's opening reviews: done"
        case .endgames: return "Endgames done"
        default: return "Session done"
        }
    }

    /// A step's title and button label (`nextStepCopy`).
    static func copy(_ step: PlanStepId, plan: DailyPlan) -> (title: String, action: String) {
        switch step {
        case .lesson: return (PlanCopy.lessonTitle, PlanCopy.lessonStart)
        case .train: return (PlanCopy.trainTitle(plan.goals.positionsPerDay), plan.practiceNext ? PlanCopy.practiceAhead : PlanCopy.train)
        case .openings: return (PlanCopy.openingsTitle(plan.openingsGoal), plan.openingsDue > 0 ? PlanCopy.review : PlanCopy.practice)
        case .endgames: return (PlanCopy.endgamesTitle(plan.endgamesGoal), PlanCopy.play)
        case .play: return (PlanCopy.playTitle(plan.goals.gamesPerDay), PlanCopy.play)
        }
    }

    /// The daily limit a step draws on (`quotaKindForStep`).
    static func quotaKind(_ step: PlanStepId) -> QuotaKind? {
        switch step {
        case .train: return .positions
        case .openings: return .openings
        case .endgames: return .endgames
        default: return nil
        }
    }
}
