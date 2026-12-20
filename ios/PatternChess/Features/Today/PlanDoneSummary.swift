import SwiftUI

/// "Today's workout is done · 3 days" plus what's new today as pills, with the
/// checklist and tomorrow's plan behind Details (the web's PlanDoneSummary).
struct PlanDoneSummary: View {
    let plan: DailyPlan
    let items: [NewTodayItem]
    /// Repeats the goal line in the details (off on Today, which shows it above).
    var goalLine: GoalLine? = nil
    @Environment(AppModel.self) private var app
    @State private var open = false
    @State private var confetti = 0

    var body: some View {
        let streak = app.streakStatus.alive ? (app.profile?.currentStreakDays ?? 0) : 0
        VStack(alignment: .leading, spacing: 10) {
            Button {
                withAnimation(.snappy) { open.toggle() }
            } label: {
                HStack(alignment: .center, spacing: 10) {
                    Glyph(.check, size: 20).foregroundStyle(PC.correctText)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(PlanCopy.doneLine).font(PCFont.headingMD)
                        if streak > 0 {
                            HStack(spacing: 4) {
                                Icon(.streak, size: 20)
                                Text(PlanCopy.streakDays(streak)).font(PCFont.mono(14, .semibold))
                            }
                            .accessibilityIdentifier("plan-done-streak")
                        }
                    }
                    Spacer(minLength: 4)
                    Text(open ? PlanCopy.hide : PlanCopy.details)
                        .font(PCFont.small)
                        .underline()
                }
                .foregroundStyle(PC.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(PCRowButtonStyle())
            .accessibilityHint(open ? "Hides the details" : "Shows today's steps")
            .accessibilityIdentifier("plan-done-toggle")

            if !items.isEmpty {
                PillFlow(spacing: 6) {
                    Text(PlanCopy.newTodayTitle).font(PCFont.label).foregroundStyle(PC.ink)
                    ForEach(items) { item in
                        Text(item.pill)
                            .font(PCFont.pill)
                            .foregroundStyle(PC.correctText)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(PC.correct.opacity(0.12))
                            .overlay(Rectangle().strokeBorder(PC.correctText, lineWidth: PC.hairline))
                    }
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("new-today")
            }

            if open {
                VStack(alignment: .leading, spacing: 12) {
                    VStack(spacing: 0) {
                        ForEach(plan.steps, id: \.id) { s in
                            HStack(spacing: 10) {
                                Glyph(.check, size: 15).foregroundStyle(PC.correctText)
                                Text(PlanCopy.stepLabel(s.id)).font(PCFont.small)
                                Spacer()
                                Text(count(s.id)).font(PCFont.mono(14, .semibold)).monospacedDigit()
                            }
                            .foregroundStyle(PC.ink)
                            .padding(.vertical, 8)
                            .overlay(alignment: .top) { Rectangle().fill(PC.ink.opacity(0.1)).frame(height: 1.5) }
                        }
                    }
                    if let goalLine { GoalLineView(line: goalLine) }
                    ForEach(items) { item in
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Text(item.kindLabel).font(PCFont.mono(13, .bold)).frame(width: 104, alignment: .leading)
                            Text(item.line).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                        }
                        .foregroundStyle(PC.ink)
                    }
                    Text(PlanCopy.tomorrow(DailyGoal.planSummary(plan.goals, steps: plan.shown)))
                        .font(PCFont.small)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("plan-tomorrow")
                }
                .transition(.opacity)
                .accessibilityIdentifier("plan-done-details")
            }
        }
        .pcCard(padding: 14, shadow: true)
        .overlay { ConfettiView(trigger: confetti).allowsHitTesting(false) }
        .onAppear {
            // Confetti once a day, the first time the finished plan is seen here.
            let key = "pc:plan-done-cheered:\(app.profile?.id ?? "")"
            guard UserDefaults.standard.string(forKey: key) != plan.today else { return }
            UserDefaults.standard.set(plan.today, forKey: key)
            confetti += 1
            Haptics.unlock()
            Sounds.play(.achievement)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("plan-done")
    }

    /// `stepCount`: "10/10" per step.
    private func count(_ id: PlanStepId) -> String {
        switch id {
        case .lesson: PlanCopy.stepDone
        case .train: "\(plan.drillsToday)/\(plan.goals.positionsPerDay)"
        case .openings: "\(plan.openingsToday)/\(plan.openingsGoal)"
        case .endgames: "\(plan.playoutsToday)/\(plan.endgamesGoal)"
        case .play: "\(plan.gamesToday)/\(plan.goals.gamesPerDay)"
        }
    }
}

/// Lays children out in rows, wrapping onto the next line when one is full.
private struct PillFlow: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(subviews, width: proposal.width ?? .infinity)
        let width = rows.map(\.width).max() ?? 0
        let height = rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(0, rows.count - 1))
        return CGSize(width: proposal.width ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in arrange(subviews, width: bounds.width) {
            var x = bounds.minX
            for i in row.indices {
                let size = subviews[i].sizeThatFits(.unspecified)
                subviews[i].place(at: CGPoint(x: x, y: y + (row.height - size.height) / 2), proposal: .unspecified)
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row { var indices: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0 }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> [Row] {
        var rows: [Row] = [Row()]
        for i in subviews.indices {
            let size = subviews[i].sizeThatFits(.unspecified)
            let extra = rows[rows.count - 1].indices.isEmpty ? size.width : rows[rows.count - 1].width + spacing + size.width
            if extra > width, !rows[rows.count - 1].indices.isEmpty { rows.append(Row()) }
            var row = rows[rows.count - 1]
            row.width = row.indices.isEmpty ? size.width : row.width + spacing + size.width
            row.height = max(row.height, size.height)
            row.indices.append(i)
            rows[rows.count - 1] = row
        }
        return rows
    }
}
