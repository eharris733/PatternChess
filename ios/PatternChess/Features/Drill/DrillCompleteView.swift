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
    @State private var showPaywall = false
    @State private var planStopped = false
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
                VStack(alignment: .leading, spacing: 8) {
                    Text(plan.allDone ? "Today's plan: done" : "Session done")
                        .font(PCFont.headingXL)
                        .foregroundStyle(PC.ink)
                        .accessibilityIdentifier("complete-title")
                    if session.totalAttempted > 0 {
                        let pct = Int((Double(session.totalCorrect) / Double(session.totalAttempted) * 100).rounded())
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            CountUp(value: pct, font: PCFont.mono(40, .semibold), suffix: "%")
                            Text("recall").font(PCFont.label)
                        }
                        .foregroundStyle(PC.ink)
                        Text("\(session.totalCorrect)/\(session.totalAttempted) correct")
                            .font(PCFont.mono(15, .medium))
                            .foregroundStyle(PC.ink)
                    } else {
                        Text(emptyCopy)
                            .font(PCFont.body)
                            .foregroundStyle(PC.ink)
                    }
                }
                .pcCard()

                if let streak = app.profile?.currentStreakDays, streak > 0, session.totalAttempted > 0 {
                    HStack(spacing: 10) {
                        Image(systemName: "flame.fill").foregroundStyle(PC.accent)
                        Text("Day \(streak) in the books.").font(PCFont.headingMD).foregroundStyle(PC.ink)
                    }
                    .pcCard(shadow: false)
                }
                if let notice = app.streakNotice {
                    Text(notice).font(PCFont.body).foregroundStyle(PC.ink).pcCard(shadow: false)
                }

                // The account's first day: the daily commitment, asked once the
                // player has felt a session (web TrainingCompleteScreen.firstDay).
                if firstDay {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("How many positions a day?").font(PCFont.headingMD)
                        Text("Your daily plan follows this. Change it any time in your account.").font(PCFont.small)
                        CommitmentPicker()
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard(shadow: false)
                    .accessibilityIdentifier("first-day-commitment")
                }

                if limitReached {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Today's blunders: done").font(PCFont.headingMD)
                        if let resets = app.counts?.resetsAt {
                            Text("Unlocks in \(DailyLimit.formatCountdown(until: resets))")
                                .font(PCFont.mono(13))
                        }
                        Button("Train unlimited") { showPaywall = true }
                            .buttonStyle(.pcPrimary)
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard()
                } else if !planRun, !plan.allDone, let next = plan.rows.first(where: { $0.state == .open }) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Next in today's plan").font(PCFont.label)
                        Text(next.title).font(PCFont.headingMD)
                        if let count = next.count { Text(count).font(PCFont.mono(13)) }
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard(shadow: false)
                }

                if !limitReached {
                    // A focus is sticky: keep going with the same kind of
                    // positions; an empty run always offers practice ahead.
                    if session.totalAttempted > 0 {
                        Button("Keep training") { onRestart(focus) }
                            .buttonStyle(.pcPrimary)
                            .accessibilityIdentifier("complete-keep")
                    }
                    if focus == .due || session.totalAttempted == 0, focus != .practiceAhead {
                        Button("Practice ahead") { onRestart(focus == .openings ? .openings : .practiceAhead) }
                            .buttonStyle(.pcSecondary)
                            .accessibilityIdentifier("complete-practice")
                    }
                }
                Button("Done", action: onClose)
                    .buttonStyle(session.totalAttempted > 0 && !limitReached ? .pcSecondary : .pcPrimary)
                    .accessibilityIdentifier("complete-done")
            }
            .padding(16)
        }
        .overlay { ConfettiView(trigger: confetti) }
        .onAppear {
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
        .sheet(isPresented: $showPaywall) { PaywallView(reason: .dailyLimit(.positions)) }
        .onDisappear { app.clearStreakNotice() }
    }

    /// The account was made today and this session trained something.
    private var firstDay: Bool {
        guard session.totalAttempted > 0, !planRun, let created = auth.user?.createdAt else { return false }
        return Calendar.current.isDateInToday(created)
    }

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
