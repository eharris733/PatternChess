import Foundation

/// The plan run: Today's Start button walks the goals in the player's order.
/// Each session stops at what its step still needs today, then its complete
/// screen offers the next goal (`PlanHandoff`) and waits for a tap: nothing
/// starts by itself, so achievement and reward popups stay readable. Ports
/// src/hooks/usePlanStepStart.ts — change both sides together.
enum PlanRun {
    /// What a plan-run session may still hand out (`quota.planLeft`): a Train
    /// run stops at the positions goal and never hands out opening drills; an
    /// Openings run stops at the openings goal. Never more than the free limit leaves.
    static func caps(openings: Bool, plan: DailyPlan) -> (positions: Int?, openings: Int?) {
        if openings { return (nil, plan.quota.planLeftOpenings) }
        return (plan.quota.planLeftPositions, 0)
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

/// What the end of a session offers. Ports TrainingCompleteScreen's decisions
/// (src/components/training/TrainingCompleteScreen.tsx, 2026-12-19): one main
/// button — the plan's next goal, or more of the same once the plan is done —
/// with no countdown and no screen in between. Pure; the complete screens draw it.
struct PlanHandoff: Equatable, Sendable {
    enum Button: Equatable, Sendable {
        /// The plan's next goal ("Start openings").
        case step(PlanStepId)
        /// The free limit is used up: open the daily-limit sheet ("Train unlimited").
        case limit(QuotaKind)
        /// More of the same: "12 more blunders", or "Keep going" when `more` is 0.
        case keepGoing(more: Int)
    }

    /// The session finished the whole plan: "Today's workout: done", the summary and Recommended.
    var planDone: Bool
    /// The plan was already done: tag the session "Extra".
    var extra: Bool
    /// The free limit stopped a session that wasn't a plan run: show the limit's copy and countdown.
    var limited: Bool
    var button: Button

    struct Session: Equatable, Sendable {
        /// Part of a plan run, and the goal it drilled.
        var planRun = false
        var runStep: PlanStepId? = nil
        /// An openings session (a run's Openings step, or started by hand).
        var openings = false
        /// The session had a focus, so "Keep going" doesn't continue the main queue.
        var focused = false
        /// The daily cap stopped it, and which one.
        var cappedOut = false
        var cappedKind: QuotaKind? = nil
        /// The first session today to see the finished plan (claimed once a day).
        var firstPlanDone = false
    }

    /// `plan` must be the refreshed plan: call it once today's counts include this session.
    static func after(_ session: Session, plan: DailyPlan) -> PlanHandoff {
        let unlimited = plan.quota.unlimited
        let settled = !plan.pending
        let allDone = settled && plan.allDone
        let finished = session.planRun && (session.runStep.map { !plan.unfinished.contains($0) } ?? false)
        let next = settled && !allDone
            ? DailyPlanner.stepAfter(plan, current: session.planRun ? session.runStep : nil, currentDone: finished)
            : nil
        let nudge = next.flatMap { step in
            session.planRun || !(step == .train && (!session.focused || session.cappedOut)) ? step : nil
        }
        let limited = session.cappedOut && !session.planRun && !unlimited
        // An openings session started by hand offers openings, until today's are used up.
        let goOn = nudge.flatMap { session.planRun || !session.openings || limited ? $0 : nil }
        let button: Button
        if let goOn {
            button = .step(goOn)
        } else if session.cappedOut && !unlimited {
            button = .limit(session.cappedKind ?? .positions)
        } else {
            button = .keepGoing(more: session.openings ? 0 : min(plan.dueCount, plan.quota.positions.remaining ?? .max))
        }
        return PlanHandoff(
            planDone: allDone && (session.planRun || session.firstPlanDone),
            extra: allDone && !session.planRun,
            limited: limited,
            button: button
        )
    }

    /// The main button's label (`planRun.go.*`, `limit.cta`, `train.complete.*`).
    var label: String {
        switch button {
        case .step(let id): PlanCopy.go(id)
        case .limit: "Train unlimited"
        case .keepGoing(let more):
            more <= 0 ? PlanCopy.keepGoing : "\(more) more \(more == 1 ? "blunder" : "blunders")"
        }
    }
}
