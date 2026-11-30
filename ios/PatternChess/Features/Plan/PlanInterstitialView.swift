import SwiftUI

/// Between two steps of a plan run: "10 blunders fixed. Next: Review 3
/// openings", a 3-second countdown ring, "Go now" and "Stop here". Ports
/// src/components/plan/PlanInterstitial.tsx. With `auto` off (a step that
/// links out, or one the daily limit locks) it waits for the button.
struct PlanInterstitialView: View {
    let doneLine: String
    let nextTitle: String
    let action: String
    var auto: Bool = true
    var locked: Bool = false
    let onGo: () -> Void
    let onStop: () -> Void

    @State private var left = PlanRun.autoAdvanceSeconds
    @State private var ring: CGFloat = 1
    @State private var fired = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var counting: Bool { auto && !locked }

    var body: some View {
        VStack(spacing: 18) {
            Spacer(minLength: 12)
            ZStack {
                Rectangle().fill(PC.correct)
                Image(systemName: "checkmark")
                    .font(.system(size: 30, weight: .bold))
                    .foregroundStyle(PC.paper)
            }
            .frame(width: 64, height: 64)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .background(Rectangle().fill(PC.ink).offset(x: PC.shadowOffset, y: PC.shadowOffset))

            Text(doneLine)
                .font(PCFont.headingXL)
                .foregroundStyle(PC.ink)
                .multilineTextAlignment(.center)
                .accessibilityIdentifier("plan-interstitial-done")

            VStack(spacing: 4) {
                Text("Next").font(PCFont.label)
                Text(nextTitle)
                    .font(PCFont.headingMD)
                    .accessibilityIdentifier("plan-interstitial-next")
            }
            .foregroundStyle(PC.ink)

            if counting {
                ZStack {
                    Circle().stroke(PC.ink.opacity(0.15), lineWidth: 5)
                    Circle()
                        .trim(from: 0, to: ring)
                        .stroke(PC.goldDark, style: StrokeStyle(lineWidth: 5, lineCap: .butt))
                        .rotationEffect(.degrees(-90))
                    Text("\(left)").font(PCFont.mono(22, .semibold)).foregroundStyle(PC.ink)
                }
                .frame(width: 64, height: 64)
                .accessibilityIdentifier("plan-countdown")
            }

            Spacer(minLength: 12)

            VStack(spacing: 10) {
                Button {
                    go()
                } label: {
                    HStack(spacing: 6) {
                        if locked { Image(systemName: "lock.fill") }
                        Text(counting ? "Go now" : action)
                    }
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("plan-go")
                Button("Stop here", action: onStop)
                    .buttonStyle(.pcSecondary)
                    .accessibilityIdentifier("plan-stop")
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityIdentifier("plan-interstitial")
        .task(id: counting) {
            guard counting else { return }
            Haptics.success()
            withAnimation(reduceMotion ? nil : .linear(duration: Double(PlanRun.autoAdvanceSeconds))) { ring = 0 }
            for remaining in stride(from: PlanRun.autoAdvanceSeconds - 1, through: 0, by: -1) {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { return }
                left = remaining
            }
            go()
        }
    }

    private func go() {
        guard !fired else { return }
        fired = true
        onGo()
    }
}
