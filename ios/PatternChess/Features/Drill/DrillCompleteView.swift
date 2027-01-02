import SwiftUI

/// End of a run (the web's TrainingCompleteScreen): "12 positions trained",
/// the segments, what moved up a box, one main button (the plan's next step,
/// "Keep going", "8 more blunders") and one way back. The session that
/// finishes the whole plan says "Today's workout: done".
struct DrillCompleteView: View {
    let session: DrillSession
    let focus: DrillFocus
    var planRun = false
    /// This was the campaign's tactics stop before this challenger.
    var campaignStop: String?
    /// The Blunders tab: "Back to Today" switches tab instead of closing.
    var embedded = false
    var backLabel = DrillCopy.backToToday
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
    /// Every opening drill and the player's record, for "Keep going" and the picker.
    @State private var openingDrills: [BlunderRow] = []
    @State private var openingTable = OpeningTable.Table()
    @State private var picking = false

    /// The first session that finishes the whole plan says so, once a day.
    static let planDoneKey = "pc:plan-done-shown"

    static func claimPlanDone(today: String, defaults: UserDefaults = .standard) -> Bool {
        if defaults.string(forKey: planDoneKey) == today { return false }
        defaults.set(today, forKey: planDoneKey)
        return true
    }

    /// Opening drills only, whichever way the session started.
    private var openings: Bool { focus.isOpenings || (!session.items.isEmpty && session.items.allSatisfy { $0.drillKind == .opening }) }
    private var challenger: StoryBot? { session.totalAttempted > 0 ? campaignStop.flatMap { Story.shared.bot($0) } : nil }
    private var runStep: PlanStepId { openings ? .openings : .train }
    private var quotaKind: QuotaKind { openings ? .openings : .positions }
    /// The one opening this session drilled.
    private var sessionOpening: String? { openings ? OpeningPicks.sessionKey(session.items) : nil }
    private var picks: [OpeningPicks.Pick] { OpeningPicks.picks(openingDrills, rows: openingTable.rows) }

    var body: some View {
        let plan = app.plan
        Group {
            if session.totalAttempted == 0 && !session.cappedOut {
                empty
            } else if !settled {
                PCLoadingFill()
            } else if planDone || (planRun && plan.allDone) {
                planDoneScreen(plan)
            } else if picking {
                OpeningPickerView(picks: picks, justPlayed: sessionOpening, onPick: { drill($0.key) }, onBack: { picking = false })
            } else {
                summary(plan)
            }
        }
        .task {
            async let opening: Void = loadOpenings()
            // The plan's counts decide which button this is: wait for them, 4 s at most.
            let refresh = Task { await app.refreshCounts() }
            let cap = Task { try? await Task.sleep(for: .seconds(4)); settled = true }
            await refresh.value
            cap.cancel()
            await opening
            settled = true
            let plan = app.plan
            if session.totalAttempted > 0 { Task { await app.gold.sessionEnded(plan: plan) } }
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

    /// What this end offers (`PlanHandoff`, the web's rules), from the refreshed counts.
    private func nextStep(_ plan: DailyPlan) -> PlanStepId? {
        guard settled else { return nil }
        let handoff = PlanHandoff.after(.init(
            planRun: planRun, runStep: planRun ? runStep : nil, openings: openings, focused: focus != .due,
            cappedOut: session.cappedOut || limited, cappedKind: quotaKind
        ), plan: plan)
        guard case .step(let step) = handoff.button else { return nil }
        if !planRun, let kind = PlanRun.quotaKind(step), app.quota[kind].locked { return nil }
        return step
    }

    /// A free player's daily limit stopped this session, or is used up now.
    private var limited: Bool {
        !app.quota.unlimited && !planRun && (session.cappedOut || app.quota[quotaKind].locked)
    }

    // MARK: Openings

    private func loadOpenings() async {
        guard openings else { return }
        async let drills = try? API.drillsOfKind(.opening)
        async let table = OpeningTable.load(profile: app.profile)
        openingDrills = await drills ?? []
        openingTable = await table
    }

    private func drill(_ key: String) {
        guard let next = OpeningPicks.session(openingDrills, key: key, justPlayed: session.attemptedIds) else { return }
        onRestart(.opening(next))
    }

    /// "Keep going" stays on the opening just played while it has positions.
    private func keepGoing() {
        if let key = sessionOpening, picks.contains(where: { $0.key == key }) { drill(key) } else { onRestart(keepFocus) }
    }

    // MARK: Screens

    private func summary(_ plan: DailyPlan) -> some View {
        let goOn = nextStep(plan)
        let missed = session.sessionLog.filter { !$0 }.count
        return screen {
            if plan.allDone && !planRun {
                Pill(text: "Extra", fill: PC.action, fg: PC.onAction).accessibilityIdentifier("complete-extra")
            }
            Text(DrillCopy.headline(opening: sessionOpening.map(OpeningKey.family), attempted: session.totalAttempted,
                                    limited: limited ? quotaKind : nil))
                .font(PCFont.headingXL)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("complete-title")
            segments
            if session.newlyMastered > 0 {
                HStack(spacing: 12) {
                    MasteryDots(filled: SpacedRepetition.ladderLength).popIn(id: true)
                    Text(DrillCopy.masteredToday(session.newlyMastered)).font(PCFont.bodyStrong)
                }
                .accessibilityIdentifier("complete-mastered")
            }
            if let progress = DrillCopy.progress(correct: session.totalCorrect, missed: missed, boxesUp: session.boxesUp) {
                Text(progress).font(PCFont.body).accessibilityIdentifier("complete-progress")
            }
            GoldTally(planDone: plan.allDone)
            if limited, goOn == nil || session.totalAttempted == 0 {
                VStack(alignment: .leading, spacing: 6) {
                    Text(DrillCopy.limitBody(quotaKind, count: app.quota[quotaKind].limit)).font(PCFont.body)
                    if let resets = app.counts?.resetsAt { CountdownText(until: resets).font(PCFont.mono(14)) }
                }
                .accessibilityIdentifier("training-capped")
            }
        } actions: {
            if let challenger {
                Button("Duel \(challenger.name)") { router.openDuel(challenger.id) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("complete-duel")
            } else if let goOn {
                Button(PlanCopy.go(goOn)) { onPlanStep(goOn) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("plan-run-go")
            } else if limited {
                Button("Train unlimited") { router.paywall = .dailyLimit(quotaKind) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("training-capped-upsell")
            } else if openings {
                Button(DrillCopy.keepGoing, action: keepGoing)
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("complete-keep")
                if picks.count > 1 {
                    Button(DrillCopy.chooseOpening) { picking = true }
                        .buttonStyle(.pcSecondary)
                        .accessibilityIdentifier("choose-opening")
                }
            } else {
                Button(DrillCopy.moreButton(left: moreLeft)) { onRestart(keepFocus) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("complete-keep")
            }
            backButton(primary: false)
        }
    }

    /// What the next session would hold: everything due, up to today's limit.
    private var moreLeft: Int {
        min(app.counts?.dueTrain ?? 0, app.quota.unlimited ? .max : app.quota.positions.remaining ?? .max)
    }

    @ViewBuilder private var segments: some View {
        if !session.sessionLog.isEmpty {
            SessionSegments(results: session.segmentResults, total: session.sessionLog.count)
        }
    }

    private func planDoneScreen(_ plan: DailyPlan) -> some View {
        screen {
            HStack(spacing: 14) {
                Icon(.medal, size: 60)
                Text(DrillCopy.planDone).font(PCFont.headingXL).accessibilityIdentifier("complete-title")
            }
            Text(DrillCopy.headline(opening: nil, attempted: session.totalAttempted, limited: nil)).font(PCFont.bodyStrong)
            segments
            if let streak = app.profile?.currentStreakDays, streak > 0, app.profile?.lastDrillLocalDate == plan.today {
                HStack(spacing: 10) {
                    Icon(.streak, size: 32)
                    Text(DrillCopy.streakDay(streak)).font(PCFont.bodyStrong)
                }
            }
            GoldTally(planDone: true)
        } actions: {
            if let challenger {
                Button("Duel \(challenger.name)") { router.openDuel(challenger.id) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("complete-duel")
            }
            backButton(primary: challenger == nil)
        }
    }

    /// Nothing to drill: the empty state, always with somewhere to go.
    private var empty: some View {
        let ahead = focus != .practiceAhead && !openings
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
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("training-complete")
    }

    private func backButton(primary: Bool) -> some View {
        Button(campaignStop == nil ? backLabel : "Back to the campaign", action: onClose)
            .buttonStyle(primary ? .pcPrimary : .pc(.plain))
            .accessibilityIdentifier("complete-done")
    }

    /// What "N more blunders" opens. A fixed set of positions is finished, so
    /// it goes on with the queue; an emptied queue goes on with what's due next.
    private var keepFocus: DrillFocus {
        switch focus {
        case .due, .positions: (app.counts?.dueTrain ?? 0) > 0 ? .due : .practiceAhead
        case .opening: .openings
        default: focus
        }
    }
}
