import SwiftUI

/// Today's plan (the web's DailyHabitCard, 2026-12-16 review item 4): a
/// checklist in plan order (Blunders → Openings → Endgames → Play, the middle
/// two in the order of the onboarding focus picks), each step "N/M today",
/// and ONE button that starts the next unfinished step as a plan run, marked
/// "Next" in the list. Each row opens its own step too (a finished one is
/// extra practice). Play stays locked until the rest is done; a step with no
/// material yet is idle and never blocks.
struct TodayPlanCard: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync

    var body: some View {
        let plan = app.plan
        let failed = app.countsFailure != nil
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(PlanCopy.titleLevel(plan.goals.level))
                    .font(PCFont.label)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("commitment-level")
                Spacer()
                if plan.restPending || failed {
                    Skeleton(width: 40, height: 12)
                } else {
                    Text("\(plan.stepsDone)/\(plan.stepsTotal)")
                        .font(PCFont.mono(14, .semibold))
                        .monospacedDigit()
                        .accessibilityLabel("\(plan.stepsDone) of \(plan.stepsTotal) steps done")
                        .accessibilityIdentifier("plan-progress")
                }
            }
            .foregroundStyle(PC.ink)

            if plan.drillsPending && !failed {
                ForEach(0..<4, id: \.self) { _ in Skeleton(height: 56) }
            } else {
                VStack(spacing: 8) {
                    ForEach(plan.rows.filter { $0.id != .lesson }, id: \.id) { row in
                        if row.state == .loading {
                            Skeleton(height: 56)
                        } else {
                            PlanChecklistRow(
                                row: row,
                                detail: plan.checklistDetail(row.id, nextVillain: nextVillain, syncing: sync.running),
                                isNext: row.id == plan.nextStep,
                                resetsAt: row.limitLocked ? app.counts?.resetsAt : nil,
                                checkGames: row.id == .play && row.state != .locked && row.state != .done
                                    && app.hasLinkedAccount && !sync.running
                                    ? { sync.start(app: app, analyzeLimit: 20) } : nil
                            ) { open(row, plan: plan) }
                        }
                    }
                }
            }

            if !plan.restPending, !failed, let next = plan.nextStep, next != .lesson {
                let locked = PlanRun.quotaKind(next).map { app.quota[$0].locked } ?? false
                Button {
                    router.openPlanStep(next, app: app)
                } label: {
                    HStack(spacing: 6) {
                        if locked { Glyph(.lock, size: 14) }
                        Text(PlanCopy.go(next))
                    }
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("plan-start")
            }
        }
        .pcCard(shadow: true)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("plan-card")
    }

    private var nextVillain: String? {
        Pathways.nextOpponent(beaten: app.botsBeaten, pathway: Pathways.last())?.name
    }

    /// A row's own tap: an open step starts a plan run; a finished one means
    /// more of it, outside the plan; a used-up free limit opens its sheet.
    private func open(_ row: PlanStepRow, plan: DailyPlan) {
        if row.limitLocked, let kind = PlanRun.quotaKind(row.id) {
            router.paywall = .dailyLimit(kind)
            return
        }
        guard row.state == .done else {
            router.openPlanStep(row.id, app: app)
            return
        }
        switch row.id {
        case .train: router.startDrill(plan.practiceNext ? .practiceAhead : .due, app: app)
        case .openings: router.startDrill(.openings, app: app)
        case .endgames: router.openEndgames()
        case .play: router.tab = .play
        case .lesson: break
        }
    }
}

/// One step: its count ("3/10 today", a tick once done, a lock while Play
/// waits), the step name and one short line, and "Next" on the step the
/// Start button opens.
private struct PlanChecklistRow: View {
    let row: PlanStepRow
    let detail: String?
    let isNext: Bool
    /// A free player's used-up limit: "Unlocks in 4h 12m".
    let resetsAt: Date?
    /// Play: "Check for new games", beside the row (never nested in its button).
    let checkGames: (() -> Void)?
    let action: () -> Void

    private var blocked: Bool { row.state == .locked }
    private var complete: Bool { row.state == .done }
    private var idle: Bool { row.state == .idle }

    var body: some View {
        HStack(spacing: 0) {
            Button(action: action) {
                HStack(spacing: 12) {
                    count
                        .frame(width: 52)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(row.label).font(PCFont.bodyStrong)
                        if let resetsAt {
                            CountdownText(until: resetsAt).font(PCFont.mono(13))
                        } else if complete {
                            Text(PlanCopy.stepDone).font(PCFont.small)
                        } else if let detail {
                            Text(detail).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .foregroundStyle(PC.ink)
                    Spacer(minLength: 4)
                    if isNext {
                        Pill(text: PlanCopy.nextTag.uppercased(), fill: PC.action, fg: PC.onAction)
                            .accessibilityIdentifier("plan-next-tag")
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(PCRowButtonStyle())
            .disabled(blocked || idle)
            if let checkGames {
                Button("Check for new games", action: checkGames)
                    .font(PCFont.inter(13, .medium, relativeTo: .caption))
                    .underline()
                    .foregroundStyle(PC.ink)
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 96, minHeight: PC.tap)
                    .padding(.trailing, 10)
                    .accessibilityIdentifier("check-new-games")
            }
        }
        .background(isNext ? PC.action.opacity(0.12) : PC.surface)
        .overlay(Rectangle().strokeBorder(isNext ? PC.goldDark : PC.ink.opacity(0.2), lineWidth: PC.border))
        .opacity(blocked ? 0.6 : 1)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("plan-step-\(row.id.rawValue)")
    }

    @ViewBuilder private var count: some View {
        if blocked {
            Glyph(.lock, size: 18).foregroundStyle(PC.ink)
        } else if complete {
            Glyph(.check, size: 22).foregroundStyle(PC.correctText)
        } else if !idle {
            VStack(spacing: 0) {
                Text("\(min(row.done, row.goal))/\(row.goal)")
                    .font(PCFont.mono(16, .bold))
                    .monospacedDigit()
                    .foregroundStyle(PC.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Text(PlanCopy.today).font(PCFont.inter(12, .regular, relativeTo: .caption)).foregroundStyle(PC.ink)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(min(row.done, row.goal)) of \(row.goal) today")
        }
    }
}
