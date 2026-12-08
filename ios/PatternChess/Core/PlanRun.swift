import Foundation

/// The plan run: "Start today's plan" walks every step in order (Train →
/// Openings → Endgames → Play). Each session stops at what its step still
/// needs today, then a short interstitial moves on. Ports
/// src/components/plan/planRun.ts — change both sides together.
enum PlanRun {
    /// Seconds before the interstitial moves on by itself (`PLAN_AUTO_ADVANCE_S`).
    static let autoAdvanceSeconds = 3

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

    /// The first unfinished step other than `finished`, in plan order (`nextStepAfter`).
    static func nextStep(after finished: PlanStepId, plan: DailyPlan) -> PlanStepId? {
        let open: [(PlanStepId, Bool)] = [
            (.lesson, plan.showLesson && !plan.lessonDoneToday),
            (.train, !plan.trainDone && !plan.trainIdle),
            (.openings, !plan.openingsDone && !plan.openingsIdle),
            (.endgames, !plan.endgamesDone && !plan.endgamesIdle),
            (.play, plan.showPlay && plan.gamesToday < plan.goals.gamesPerDay),
        ]
        return open.first { $0.1 && $0.0 != finished }?.0
    }

    /// The headline for a finished step. The web's `stepDoneLine` says "N
    /// blunders fixed" with the goal; a miss isn't fixed, so here it counts
    /// what was trained.
    static func doneLine(_ step: PlanStepId, plan: DailyPlan) -> String {
        switch step {
        case .train:
            let n = plan.goals.positionsPerDay
            return n == 1 ? "1 position trained" : "\(n) positions trained"
        case .openings: return "Openings done"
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
