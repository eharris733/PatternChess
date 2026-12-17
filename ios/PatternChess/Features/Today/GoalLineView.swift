import SwiftUI

/// "Blitz 1742 → 1870 · +22 this week" (the web's GoalLine): where the
/// player stands against the target set in onboarding. Hidden until a rated
/// game is in.
struct GoalLineView: View {
    let line: GoalLine?
    var loading = false

    var body: some View {
        if let line {
            HStack(spacing: 10) {
                HStack(spacing: 6) {
                    Text(line.tc.label).font(PCFont.body)
                    Text(verbatim: String(line.current)).font(PCFont.mono(17, .bold)).accessibilityIdentifier("goal-current")
                    if let target = line.target {
                        Text("→").font(PCFont.body).accessibilityHidden(true)
                        Text(verbatim: String(target)).font(PCFont.mono(17, .bold)).accessibilityIdentifier("goal-target")
                    }
                }
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                Spacer(minLength: 4)
                if let change = line.weekChange {
                    Text(GoalLine.weekText(change))
                        .font(PCFont.pill)
                        .foregroundStyle(change > 0 ? PC.correctText : PC.ink)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(change > 0 ? PC.correct.opacity(0.12) : PC.surface)
                        .overlay(Rectangle().strokeBorder(change > 0 ? PC.correctText : PC.ink.opacity(0.4), lineWidth: PC.hairline))
                        .accessibilityIdentifier("goal-week")
                }
            }
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .accessibilityElement(children: .combine)
            .accessibilityLabel(accessibilityText(line))
            .accessibilityIdentifier("goal-line")
        } else if loading {
            Skeleton(height: 48)
        }
    }

    private func accessibilityText(_ line: GoalLine) -> String {
        var text = "\(line.tc.label) \(line.current)"
        if let t = line.target { text += ", target \(t)" }
        if let c = line.weekChange { text += ", \(GoalLine.weekText(c))" }
        return text
    }
}
