import SwiftUI

/// The path inside the Progress row (PathCard.tsx): the bar to the next
/// reward, and every step one tap away.
struct PathBlock: View {
    let path: PathProgress
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(PlanCopy.pathPill(path.trained)).font(PCFont.body)
                    Spacer(minLength: 0)
                    if let next = path.next {
                        Text(PlanCopy.countOf(done: path.trained, goal: next)).font(PCFont.mono(14, .bold)).monospacedDigit()
                    }
                }
                if let next = path.next { ProgressLine(share: Double(path.trained) / Double(next)) }
            }
            if let next = path.next {
                HStack(spacing: 14) {
                    ForEach(PathProgress.rewards(at: next)) { r in
                        HStack(spacing: 8) {
                            RewardPreview(item: r.item)
                            Text(RewardReveal.title(r.item)).font(PCFont.small)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            } else {
                Text("You reached the top of the path.").font(PCFont.body)
            }
            Button(open ? "Hide the rewards" : "See every reward") { withAnimation(.snappy(duration: 0.2)) { open.toggle() } }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("path-toggle")
            if open {
                HStack(spacing: 10) {
                    Button("Change your look") { router.showAccount = true }
                        .buttonStyle(.pc(.secondary, compact: true))
                    if !app.isSupporter {
                        Button("Open every step") { router.paywall = .general }
                            .buttonStyle(.pc(.secondary, compact: true))
                    }
                }
                ladder
            }
        }
        .foregroundStyle(PC.ink)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("path-block")
    }

    private var ladder: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(PathProgress.rungs.enumerated()), id: \.element) { i, at in
                let reached = path.trained >= at
                let isNext = i == path.reached
                HStack(alignment: .top, spacing: 14) {
                    VStack(spacing: 0) {
                        Group {
                            if reached { Glyph(.check, size: 16).foregroundStyle(PC.paper) } else { Text("\(i + 1)").font(PCFont.mono(13, .bold)) }
                        }
                        .frame(width: 32, height: 32)
                        .background(reached ? PC.goldDark : PC.surface)
                        .overlay(Rectangle().strokeBorder(reached || isNext ? PC.goldDark : PC.ink.opacity(0.25), lineWidth: PC.border))
                        if i < PathProgress.rungs.count - 1 {
                            Rectangle().fill(reached ? PC.goldDark : PC.ink.opacity(0.15)).frame(width: 2).frame(maxHeight: .infinity)
                        }
                    }
                    VStack(alignment: .leading, spacing: 8) {
                        Text("\(at.formatted()) positions" + (isNext ? " · \(path.remaining) to go" : ""))
                            .font(PCFont.mono(13, .semibold)).monospacedDigit()
                        ForEach(PathProgress.rewards(at: at)) { r in
                            HStack(spacing: 8) {
                                RewardPreview(item: r.item)
                                Text(RewardReveal.title(r.item)).font(PCFont.small)
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                    .padding(.top, 7)
                    .padding(.bottom, 18)
                    Spacer(minLength: 0)
                }
                .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("path-rungs")
    }
}
