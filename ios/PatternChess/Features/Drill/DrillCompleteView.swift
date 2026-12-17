import SwiftUI

/// End of a run (the web's TrainingCompleteScreen, 2026-12-16 review item 10):
/// "Blunders: 8 of 10 first try", the segments, "The 2 you missed come back
/// tomorrow.", one main button ("10 more blunders", or the plan's next step)
/// and "Back to Today". A plan run hands off to the next step on a tap; the
/// session that finishes the whole plan says "Today's plan: done".
struct DrillCompleteView: View {
    let session: DrillSession
    let focus: DrillFocus
    var planRun = false
    /// The Blunders tab: "Back to Today" switches tab instead of closing.
    var embedded = false
    let onClose: () -> Void
    var onRestart: (DrillFocus) -> Void = { _ in }
    /// Open a plan step (in place for Train / Openings).
    var onPlanStep: (PlanStepId) -> Void = { _ in }
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var confetti = 0
    /// Today's counts have caught up with this run (judging the plan needs them).
    @State private var settled = false
    @State private var planDone = false

    /// The first session that finishes the whole plan says so, once a day.
    static let planDoneKey = "pc:plan-done-shown"

    static func claimPlanDone(today: String, defaults: UserDefaults = .standard) -> Bool {
        if defaults.string(forKey: planDoneKey) == today { return false }
        defaults.set(today, forKey: planDoneKey)
        return true
    }

    private var kind: DrillCopy.SessionKind { focus == .openings ? .openings : .blunders }
    private var runStep: PlanStepId { focus == .openings ? .openings : .train }

    var body: some View {
        let plan = app.plan
        Group {
            if session.totalAttempted == 0 && !session.cappedOut {
                empty
            } else if !settled {
                PCLoadingFill()
            } else if planDone || (planRun && plan.allDone) {
                planDoneScreen(plan)
            } else if planRun, stepFinished(plan), let next = nudge(plan) {
                handoff(plan, next: next)
            } else {
                summary(plan)
            }
        }
        .task {
            await app.refreshCounts()
            settled = true
            let plan = app.plan
            if plan.allDone, session.totalAttempted > 0, Self.claimPlanDone(today: plan.today) { planDone = true }
            Analytics.capture("training_session_completed", [
                "positions_attempted": session.totalAttempted,
                "positions_correct": session.totalCorrect,
                "capped": session.cappedOut,
                "plan_run": planRun,
            ])
            if planDone || (planRun && plan.allDone) {
                confetti += 1
                Haptics.unlock()
                Sounds.play(.achievement)
            }
        }
        .overlay { ConfettiView(trigger: confetti) }
        .onDisappear { app.clearStreakNotice() }
    }

    // MARK: Plan

    /// Whether the run's step is done, from the refreshed counts.
    private func stepFinished(_ plan: DailyPlan) -> Bool {
        runStep == .openings ? plan.openingsDone : plan.trainDone
    }

    /// The next unfinished step, unless "N more blunders" already is it (or
    /// the Train step is capped for today). A plan run always moves on.
    private func nudge(_ plan: DailyPlan) -> PlanStepId? {
        guard settled, !plan.allDone else { return nil }
        let next = planRun
            ? (stepFinished(plan) ? PlanRun.nextStep(after: runStep, plan: plan) : runStep)
            : plan.nextStep
        guard let next else { return nil }
        if planRun { return next }
        if next == .train && (focus == .due || capped != nil) { return nil }
        if let kind = PlanRun.quotaKind(next), app.quota[kind].locked { return nil }
        return next
    }

    /// The daily limit that stopped this session (free players outside a plan run).
    private var capped: QuotaKind? {
        guard session.cappedOut, !app.quota.unlimited, !planRun else { return nil }
        return kind == .openings ? .openings : .positions
    }

    // MARK: Screens

    private var scoreLine: String {
        DrillCopy.headline(kind: kind, correct: session.totalCorrect, attempted: session.totalAttempted, capped: nil)
    }

    private func summary(_ plan: DailyPlan) -> some View {
        let next = nudge(plan)
        return screen {
            if plan.allDone && !planRun {
                Pill(text: "Extra", fill: PC.action, fg: PC.onAction).accessibilityIdentifier("complete-extra")
            }
            Text(DrillCopy.headline(kind: kind, correct: session.totalCorrect, attempted: session.totalAttempted, capped: capped))
                .font(PCFont.headingXL)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("complete-title")
            if capped != nil, session.totalAttempted > 0 {
                Text(scoreLine).font(PCFont.bodyStrong)
            }
            if !session.sessionLog.isEmpty {
                SessionSegments(results: session.sessionLog, total: session.sessionLog.count)
            }
            if let missed = DrillCopy.missedBack(session.sessionLog) {
                Text(missed).font(PCFont.body).accessibilityIdentifier("complete-missed")
            }
            if capped != nil, let resets = app.counts?.resetsAt {
                CountdownText(until: resets).font(PCFont.mono(14))
            }
            streakLine(plan)
            if let next { nextCard(plan, next: next, primary: true) }
        } actions: {
            if let capped {
                Button("Train unlimited") { router.paywall = .dailyLimit(capped) }
                    .buttonStyle(next == nil ? .pcPrimary : .pcSecondary)
                    .accessibilityIdentifier("training-capped-upsell")
            } else {
                Button(DrillCopy.moreButton(kind: kind, positionsPerDay: plan.goals.positionsPerDay)) { onRestart(keepFocus) }
                    .buttonStyle(next == nil ? .pcPrimary : .pcSecondary)
                    .accessibilityIdentifier("complete-keep")
            }
            backButton(primary: false)
        }
    }

    private func handoff(_ plan: DailyPlan, next: PlanStepId) -> some View {
        screen {
            Text(DrillCopy.limitTitle(runStep == .openings ? .openings : .positions))
                .font(PCFont.headingXL)
                .accessibilityIdentifier("complete-title")
            Text(scoreLine).font(PCFont.bodyStrong)
            if !session.sessionLog.isEmpty {
                SessionSegments(results: session.sessionLog, total: session.sessionLog.count)
            }
            streakLine(plan)
            nextCard(plan, next: next, primary: true)
        } actions: {
            backButton(primary: false)
        }
    }

    private func planDoneScreen(_ plan: DailyPlan) -> some View {
        screen {
            HStack(spacing: 14) {
                Icon(.medal, size: 60)
                Text(DrillCopy.planDone).font(PCFont.headingXL).accessibilityIdentifier("complete-title")
            }
            Text(scoreLine).font(PCFont.bodyStrong)
            if !session.sessionLog.isEmpty {
                SessionSegments(results: session.sessionLog, total: session.sessionLog.count)
            }
            if let missed = DrillCopy.missedBack(session.sessionLog) { Text(missed).font(PCFont.body) }
            streakLine(plan)
        } actions: {
            backButton(primary: true)
        }
    }

    /// Nothing to drill: the empty state, always with somewhere to go.
    private var empty: some View {
        let ahead = focus != .practiceAhead && focus != .openings
        return screen {
            VStack(spacing: 12) {
                Icon(.clean, size: 88)
                Text(ahead ? "You're caught up" : "Nothing left to practice")
                    .font(PCFont.headingXL)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("complete-title")
                Text(ahead ? "Keep going with the positions due next. Results count like any review."
                           : "Nothing to drill yet. Play a game and we'll find fresh material.")
                    .font(PCFont.body)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            .padding(.top, 24)
        } actions: {
            if ahead {
                Button("Practice ahead") { onRestart(.practiceAhead) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("complete-practice")
            }
            backButton(primary: !ahead)
        }
    }

    // MARK: Parts

    private func screen<Content: View, Actions: View>(
        @ViewBuilder _ content: () -> Content,
        @ViewBuilder actions: () -> Actions
    ) -> some View {
        let bar = actions()
        return ScrollView {
            VStack(alignment: .leading, spacing: 14) { content() }
                .foregroundStyle(PC.ink)
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { PCBottomBar { bar } }
        .accessibilityIdentifier("training-complete")
    }

    @ViewBuilder private func streakLine(_ plan: DailyPlan) -> some View {
        if let streak = app.profile?.currentStreakDays, streak > 0, app.profile?.lastDrillLocalDate == plan.today {
            HStack(spacing: 10) {
                Icon(.streak, size: 32)
                Text(DrillCopy.streakDay(streak)).font(PCFont.bodyStrong)
            }
        }
    }

    /// "Next in today's plan" with the step and its button.
    private func nextCard(_ plan: DailyPlan, next: PlanStepId, primary: Bool) -> some View {
        let copy = PlanRun.copy(next, plan: plan)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                Icon(next.icon, size: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(DrillCopy.nextInPlan).font(PCFont.label)
                    Text(copy.title).font(PCFont.headingMD)
                }
                Spacer(minLength: 0)
            }
            Button(copy.action) { onPlanStep(next) }
                .buttonStyle(primary ? .pcPrimary : .pcSecondary)
                .accessibilityIdentifier("plan-run-go")
        }
        .pcCard(padding: 12)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("complete-next-step")
    }

    private func backButton(primary: Bool) -> some View {
        Button(DrillCopy.backToToday, action: onClose)
            .buttonStyle(primary ? .pcPrimary : .pcSecondary)
            .accessibilityIdentifier("complete-done")
    }

    /// What "N more blunders" opens. A fixed set of positions is finished, so
    /// it goes on with the queue; an emptied queue goes on with what's due next.
    private var keepFocus: DrillFocus {
        switch focus {
        case .due, .positions: (app.counts?.dueTrain ?? 0) > 0 ? .due : .practiceAhead
        default: focus
        }
    }
}
