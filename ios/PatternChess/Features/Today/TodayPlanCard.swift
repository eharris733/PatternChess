import SwiftUI

/// "Today's workout" (DailyHabitCard.tsx): one panel with a row per goal, in
/// the player's own order, and one button for the next one. The right side
/// says where each goal stands; a finished one says only Done. Any row can be
/// opened at any time, Play included. "Change my plan" is always there.
struct TodayPlanCard: View {
    var onChangePlan: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync

    var body: some View {
        let plan = app.plan
        let failed = app.countsFailure != nil
        VStack(alignment: .leading, spacing: 10) {
            Text(PlanCopy.title)
                .font(PCFont.headingMD)
                .accessibilityAddTraits(.isHeader)

            if let notice = app.streakNotice {
                HStack(spacing: 10) {
                    Icon(.freeze, size: 26)
                    Text(notice).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Button { app.clearStreakNotice() } label: { Glyph(.close, size: 13).frame(width: PC.tap, height: PC.tap) }
                        .buttonStyle(PCRowButtonStyle())
                        .accessibilityLabel("Dismiss")
                }
                .padding(.leading, 12)
                .background(PC.surface3)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                .accessibilityIdentifier("streak-notice")
            }

            VStack(spacing: 0) {
                if plan.drillsPending || failed {
                    ForEach(0..<4, id: \.self) { i in
                        if i > 0 { RowDivider() }
                        loadingRow
                    }
                } else {
                    ForEach(plan.rows, id: \.id) { row in
                        if row.id != plan.rows.first?.id { RowDivider() }
                        if row.state == .loading {
                            loadingRow
                        } else {
                            PlanRow(row: row, isNext: row.id == plan.nextStep,
                                    resetsAt: row.limitLocked ? app.counts?.resetsAt : nil) { open(row, plan: plan) }
                        }
                    }
                }
            }
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .background(Rectangle().fill(PC.ink).offset(x: PC.shadowOffset, y: PC.shadowOffset))

            if !plan.pending, !failed, let next = plan.nextStep {
                let locked = PlanRun.quotaKind(next).map { app.quota[$0].locked } ?? false
                Button { router.openPlanStep(next, app: app) } label: {
                    HStack(spacing: 6) {
                        if locked { Glyph(.lock, size: 14) }
                        Text(plan.startLabel(next))
                    }
                }
                .buttonStyle(.pcPrimary)
                .padding(.top, 6)
                .accessibilityIdentifier("plan-start")
            }
            PlanLinks(plan: plan, onChangePlan: onChangePlan)
        }
        .foregroundStyle(PC.ink)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("plan-card")
    }

    private var loadingRow: some View {
        HStack(spacing: 12) {
            Skeleton(width: 32, height: 32)
            Skeleton(width: 120, height: 18)
            Spacer()
            Skeleton(width: 56, height: 14)
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 60)
    }

    /// A row's own tap: an open goal starts a plan run; a finished one opens
    /// more of it, outside the plan; a used-up free limit opens its sheet.
    private func open(_ row: PlanStepRow, plan: DailyPlan) {
        if let kind = PlanRun.quotaKind(row.id), app.quota[kind].locked {
            router.paywall = .dailyLimit(kind)
            return
        }
        guard row.state != .open else {
            router.openPlanStep(row.id, app: app)
            return
        }
        switch row.id {
        case .train: router.tab = .train
        case .openings:
            InsightsRequest.shared.chapter = .openings
            router.tab = .insights
        case .endgames: router.openEndgames()
        case .play, .lesson: router.openPlanStep(row.id, app: app)
        }
    }
}

/// The links under the plan: change it, look for new games, drop the course.
struct PlanLinks: View {
    let plan: DailyPlan
    var onChangePlan: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(SyncCoordinator.self) private var sync

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 20) {
                link(ChangePlanCopy.title, id: "change-plan-open", action: onChangePlan)
                if plan.shown.contains(.play), app.hasLinkedAccount, !plan.allDone {
                    if sync.running {
                        Text("Checking for new games…").font(PCFont.small).frame(minHeight: PC.tap)
                    } else {
                        link("Check for new games", id: "check-new-games") { sync.start(app: app, analyzeLimit: 20) }
                    }
                }
            }
            if plan.showLesson, !plan.allDone {
                link(PlanCopy.removeCourse, id: "plan-remove-course") { Task { try? await app.courses.setFocus(nil) } }
            }
        }
        .foregroundStyle(PC.ink)
    }

    private func link(_ text: String, id: String, action: @escaping () -> Void) -> some View {
        RowLink(text: text, id: id, action: action)
    }
}

/// One goal: icon, name, and where it stands. The next one is tinted with a
/// bar on its left edge.
private struct PlanRow: View {
    let row: PlanStepRow
    let isNext: Bool
    /// A free player's used-up limit: "Unlocks in 4h 12m".
    let resetsAt: Date?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Icon(row.id.icon, size: 32)
                VStack(alignment: .leading, spacing: 2) {
                    Text(row.label).font(PCFont.bodyStrong)
                    if let detail = row.detail {
                        Text(detail).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    }
                    if let moves = row.moves { Text(moves).font(PCFont.mono(13, .semibold)).monospacedDigit() }
                    if let resetsAt { CountdownText(until: resetsAt).font(PCFont.mono(13)) }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 6)
                HStack(spacing: 6) {
                    if row.complete { Glyph(.check, size: 15) }
                    Text(row.countText).monospacedDigit().lineLimit(1)
                }
                .font(PCFont.mono(14, .bold))
                .foregroundStyle(row.complete ? PC.correctText : PC.ink)
                .layoutPriority(1)
            }
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
            .background(isNext ? PC.action.opacity(0.15) : .clear)
            .overlay(alignment: .leading) { if isNext { Rectangle().fill(PC.action).frame(width: 5) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier("plan-step-\(row.id.rawValue)")
    }
}
