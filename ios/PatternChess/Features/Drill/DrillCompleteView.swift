import SwiftUI

/// End of a run: recall, today's plan state and what's next (the web's
/// TrainingCompleteScreen: "Today's plan: done" only when the whole plan is).
struct DrillCompleteView: View {
    let session: DrillSession
    let focus: DrillFocus
    var planRun = false
    let onClose: () -> Void
    var onRestart: (DrillFocus) -> Void = { _ in }
    /// Plan run: open the next step (PlanRun).
    var onPlanStep: (PlanStepId) -> Void = { _ in }
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(AuthStore.self) private var auth
    @State private var planStopped = false
    /// Asking for the daily plan: once, on the first day's first summary.
    @State private var asking = false
    @State private var confetti = 0
    /// Today's counts have caught up with this run (judging the next step needs them).
    @State private var countsFresh = false

    var body: some View {
        let plan = app.plan
        Group {
            if planRun && !planStopped {
                if !countsFresh {
                    PCLoadingFill()
                } else if !plan.allDone, let next = plan.nextStep {
                    interstitial(next: next, plan: plan)
                } else {
                    summary(plan)
                }
            } else {
                summary(plan)
            }
        }
        .task {
            guard planRun else { return }
            await app.refreshCounts()
            // The first day asks for a plan before moving on to the next step.
            if shouldAsk { planStopped = true }
            countsFresh = true
        }
    }

    private func interstitial(next: PlanStepId, plan: DailyPlan) -> some View {
        let copy = PlanRun.copy(next, plan: plan)
        let kind = PlanRun.quotaKind(next)
        let locked = kind.map { app.quota[$0].locked } ?? false
        return PlanInterstitialView(
            doneLine: PlanRun.doneLine(focus == .openings ? .openings : .train, plan: plan),
            nextTitle: copy.title,
            icon: next.icon,
            action: copy.action,
            // Lessons leave the app: wait for the tap.
            auto: next != .lesson,
            locked: locked,
            onGo: {
                if let kind, app.quota[kind].locked {
                    router.paywall = .dailyLimit(kind)
                    planStopped = true
                    return
                }
                onPlanStep(next)
                if next == .lesson { planStopped = true }
            },
            onStop: { planStopped = true }
        )
    }

    private func summary(_ plan: DailyPlan) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if asking { shortScore(plan) } else { score(plan) }

                if !asking, let streak = app.profile?.currentStreakDays, streak > 0, session.totalAttempted > 0 {
                    HStack(spacing: 12) {
                        Icon(.streak, size: 44)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(streak == 1 ? "Your streak starts today" : "\(streak) days in a row").font(PCFont.headingMD)
                            if let notice = app.streakNotice { Text(notice).font(PCFont.small) }
                        }
                        Spacer(minLength: 0)
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard(padding: 12)
                }

                // The account's first day: the daily commitment, asked once the
                // player has felt a session (web TrainingCompleteScreen.firstDay).
                if asking {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("How much do you want to train?").font(PCFont.headingLG)
                        Text("This sets your daily plan. Change it any time.").font(PCFont.body)
                        CommitmentPicker()
                    }
                    .foregroundStyle(PC.ink)
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("first-day-commitment")
                } else if limitReached {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Today's blunders: done").font(PCFont.headingMD)
                        if let resets = app.counts?.resetsAt {
                            CountdownText(until: resets).font(PCFont.mono(14))
                        }
                        Button("Train unlimited") { router.paywall = .dailyLimit(.positions) }
                            .buttonStyle(.pc(.secondary, compact: true))
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard()
                }
                if !asking, let next = nextRow(plan) {
                    Button { onPlanStep(next.id) } label: {
                        HStack(spacing: 12) {
                            Icon(next.id.icon, size: 44)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Next in today's plan").font(PCFont.label)
                                Text(next.title).font(PCFont.headingMD)
                            }
                            Spacer(minLength: 0)
                            Glyph(.forward, size: 16)
                        }
                        .foregroundStyle(PC.ink)
                    }
                    .buttonStyle(.pcCard(padding: 12))
                    .accessibilityIdentifier("complete-next-step")
                }
            }
            .padding(16)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            PCBottomBar { actions }
        }
        .overlay { ConfettiView(trigger: confetti) }
        .onAppear {
            // Stay here: a bigger plan picked below mustn't restart the run.
            planStopped = true
            if shouldAsk {
                asking = true
                UserDefaults.standard.set(true, forKey: commitmentKey)
            }
            Analytics.capture("training_session_completed", [
                "positions_attempted": session.totalAttempted,
                "positions_correct": session.totalCorrect,
                "capped": session.cappedOut,
                "plan_run": planRun,
                "first_day": firstDay,
            ])
            guard plan.allDone else { return }
            confetti += 1
            Haptics.unlock()
            Sounds.play(.achievement)
        }
        .onDisappear { app.clearStreakNotice() }
    }

    /// The first day's score in one row: the plan picker needs the space.
    private func shortScore(_ plan: DailyPlan) -> some View {
        HStack(spacing: 14) {
            Icon(plan.allDone ? .medal : .correct, size: 60)
            VStack(alignment: .leading, spacing: 2) {
                Text(plan.allDone ? "Today's plan: done" : "Session done")
                    .font(PCFont.headingLG)
                    .accessibilityIdentifier("complete-title")
                Text("\(session.totalCorrect) of \(session.totalAttempted) solved").font(PCFont.mono(16, .semibold))
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(PC.ink)
    }

    private func score(_ plan: DailyPlan) -> some View {
        VStack(spacing: 10) {
            Icon(session.totalAttempted == 0 ? .clean : plan.allDone ? .medal : .correct, size: 96)
            Text(session.totalAttempted == 0 ? "Nothing to train here" : plan.allDone ? "Today's plan: done" : "Session done")
                .font(PCFont.display)
                .multilineTextAlignment(.center)
                .accessibilityIdentifier("complete-title")
            if session.totalAttempted > 0 {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    CountUp(value: session.totalCorrect, font: PCFont.mono(44, .semibold))
                    Text("of \(session.totalAttempted) solved").font(PCFont.headingMD)
                }
                PCProgressBar(value: Double(session.totalCorrect) / Double(session.totalAttempted), tint: PC.correct, height: 18)
            } else {
                Text(emptyCopy).font(PCFont.body).multilineTextAlignment(.center)
            }
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 12)
    }

    /// A focus is sticky: keep going with the same kind of positions; an empty
    /// run always offers practice ahead.
    @ViewBuilder private var actions: some View {
        let trained = session.totalAttempted > 0
        let canGoOn = !limitReached
        if asking {
            Button("Save my plan") { onClose() }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("complete-done")
        } else if canGoOn {
            if trained {
                Button("Keep training") { onRestart(keepFocus) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("complete-keep")
            } else if focus != .practiceAhead, focus != .openings {
                Button("Practice ahead") { onRestart(.practiceAhead) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("complete-practice")
            }
            Button("Done", action: onClose)
                .buttonStyle(trained || (focus != .practiceAhead && focus != .openings) ? .pcSecondary : .pcPrimary)
                .accessibilityIdentifier("complete-done")
        } else {
            Button("Done", action: onClose)
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("complete-done")
        }
    }

    /// What "Keep training" opens. A fixed set of positions is finished, so it
    /// goes on with the queue; an emptied queue goes on with what's due next.
    private var keepFocus: DrillFocus {
        switch focus {
        case .due, .positions: (app.counts?.dueTrain ?? 0) > 0 ? .due : .practiceAhead
        default: focus
        }
    }

    private func nextRow(_ plan: DailyPlan) -> PlanStepRow? {
        guard !planRun || planStopped, !plan.allDone, !plan.restPending else { return nil }
        return plan.rows.first { $0.state == .open && !$0.limitLocked && $0.id != .lesson }
    }

    /// The account was made today and this session trained something.
    private var firstDay: Bool {
        guard session.totalAttempted > 0, let created = auth.user?.createdAt else { return false }
        return Calendar.current.isDateInToday(created)
    }

    private var shouldAsk: Bool { firstDay && !UserDefaults.standard.bool(forKey: commitmentKey) }

    private var commitmentKey: String { "pc:commitment-asked:\(auth.user?.id ?? "")" }

    /// A free player's positions are used up. In a plan run the Train goal is
    /// the step's own stop, not a limit to upsell (it equals the free limit).
    private var limitReached: Bool {
        let q = app.quota
        return !q.unlimited && q.positions.locked && !planRun
    }

    private var emptyCopy: String {
        switch focus {
        case .due: "You're caught up. Keep going with the positions due next."
        case .openings: "No opening drills yet. They come from games where you left theory."
        case .practiceAhead: "Nothing coming up yet. Play a game and we'll find fresh material."
        default: "Nothing to drill here yet."
        }
    }
}
