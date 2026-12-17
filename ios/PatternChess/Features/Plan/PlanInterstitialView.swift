import SwiftUI

/// The hand-off between two steps of a plan run (the web's `PlanHandoff` in
/// src/components/insights/PlanRunNext.tsx): the finished step's headline,
/// "Next: Openings", today's checklist with the finished steps ticked and the
/// next one marked, one "Start openings" button and "Stay here".
///
/// Nothing starts by itself (review round 2, 2026-12-16: a countdown hid the
/// achievements and rewards that pop up after a step), so the player moves on
/// with a tap. Play is a tap too, never automatic. Rewards earned in the
/// session pop up here (`rewardReveal`), over a screen that waits.
struct PlanInterstitialView: View {
    let doneLine: String
    let nextTitle: String
    var icon: PCIcon? = nil
    let action: String
    /// Kept for callers written for the old countdown; nothing advances by itself now.
    var auto: Bool = true
    var locked: Bool = false
    /// The step the button starts. nil = worked out from `nextTitle` (the
    /// step whose title it is), else the plan's next step.
    var step: PlanStepId? = nil
    let onGo: () -> Void
    let onStop: () -> Void

    @Environment(AppModel.self) private var app
    @State private var fired = false

    var body: some View {
        let plan = app.plan
        let next = resolvedStep(plan)
        ScrollView {
            VStack(spacing: 18) {
                Icon(.correct, size: 88)
                    .padding(.top, 12)

                Text(doneLine)
                    .font(PCFont.headingXL)
                    .foregroundStyle(PC.ink)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("plan-interstitial-done")

                if let next {
                    Text(PlanCopy.nextTitle(next))
                        .font(PCFont.headingLG)
                        .foregroundStyle(PC.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("plan-interstitial-next")
                    HandoffChecklist(plan: plan, next: next, nextTitle: nextTitle)
                }
            }
            .padding(16)
        }
        .safeAreaInset(edge: .bottom) {
            PCBottomBar {
                Button {
                    guard !fired else { return }
                    fired = true
                    onGo()
                } label: {
                    HStack(spacing: 6) {
                        if locked { Glyph(.lock, size: 14) }
                        Text(next.map(PlanCopy.go) ?? action)
                    }
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("plan-go")
                Button(PlanCopy.stayHere, action: onStop)
                    .buttonStyle(.pcSecondary)
                    .accessibilityIdentifier("plan-stop")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .pcScreen()
        .accessibilityIdentifier("plan-interstitial")
        .onAppear { Haptics.success() }
        // A session can cross a path rung: the reward pops up over this screen,
        // which waits for the tap.
        .rewardReveal(refreshTotals: true)
    }

    private func resolvedStep(_ plan: DailyPlan) -> PlanStepId? {
        if let step { return step }
        let byTitle = PlanStepId.allCases.first { PlanRun.copy($0, plan: plan).title == nextTitle }
        return byTitle ?? plan.nextStep
    }
}

/// Today's checklist on the hand-off: each counted step with a box (ticked
/// once done), the next one on gold with its title and the "Next" tag.
private struct HandoffChecklist: View {
    let plan: DailyPlan
    let next: PlanStepId
    let nextTitle: String

    var body: some View {
        // The next step is always listed, even when the counts that would add it are still loading.
        let steps = plan.steps.contains { $0.id == next } ? plan.steps : plan.steps + [PlanStepStatus(id: next, done: false)]
        VStack(spacing: 0) {
            ForEach(Array(steps.enumerated()), id: \.element.id) { i, s in
                let isNext = s.id == next
                HStack(spacing: 12) {
                    Rectangle()
                        .fill(s.done ? PC.goldDark : PC.surface)
                        .frame(width: 26, height: 26)
                        .overlay(Rectangle().strokeBorder(s.done ? PC.goldDark : PC.ink.opacity(0.4), lineWidth: PC.border))
                        .overlay { if s.done { Glyph(.check, size: 15).foregroundStyle(PC.surface) } }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(PlanCopy.stepLabel(s.id)).font(PCFont.label)
                        if isNext {
                            Text(nextTitle).font(PCFont.small)
                        } else if s.done {
                            Text(PlanCopy.stepDone).font(PCFont.small)
                        }
                    }
                    Spacer(minLength: 4)
                    if isNext {
                        Pill(text: PlanCopy.nextTag.uppercased(), fill: PC.action, fg: PC.onAction)
                    }
                }
                .foregroundStyle(PC.ink)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(isNext ? PC.action.opacity(0.15) : PC.surface)
                .overlay(alignment: .bottom) {
                    if i < steps.count - 1 { Rectangle().fill(PC.ink.opacity(0.15)).frame(height: 1) }
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("handoff-\(s.id.rawValue)")
            }
        }
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .accessibilityIdentifier("handoff-checklist")
    }
}
