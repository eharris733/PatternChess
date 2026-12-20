import SwiftUI

/// "Blitz 1742 → 1870  +22 this week" (GoalLine.tsx): one plain line under the
/// greeting, where the player stands against the target set in onboarding.
/// Hidden until a rated game is in.
struct GoalLineView: View {
    let line: GoalLine?
    var loading = false

    var body: some View {
        if let line {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(line.tc.label)
                Text(verbatim: String(line.current)).fontWeight(.bold).accessibilityIdentifier("goal-current")
                if let target = line.target {
                    Text("→").accessibilityHidden(true)
                    Text(verbatim: String(target)).fontWeight(.bold).accessibilityIdentifier("goal-target")
                }
                if let change = line.weekChange, change != 0 {
                    Text(GoalLine.weekText(change))
                        .fontWeight(.bold)
                        .foregroundStyle(change > 0 ? PC.correctText : PC.ink)
                        .padding(.leading, 8)
                        .accessibilityIdentifier("goal-week")
                }
            }
            .font(PCFont.body)
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .foregroundStyle(PC.ink)
            .accessibilityElement(children: .combine)
            .accessibilityLabel(accessibilityText(line))
            .accessibilityIdentifier("goal-line")
        } else if loading {
            Skeleton(width: 220, height: 20)
        }
    }

    private func accessibilityText(_ line: GoalLine) -> String {
        var text = "\(line.tc.label) \(line.current)"
        if let t = line.target { text += ", target \(t)" }
        if let c = line.weekChange, c != 0 { text += ", \(GoalLine.weekText(c))" }
        return text
    }
}
