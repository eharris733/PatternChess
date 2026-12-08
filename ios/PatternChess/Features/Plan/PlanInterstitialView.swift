import SwiftUI

/// Between two steps of a plan run: "10 positions trained. Next: Review 3
/// openings", a 3-second countdown bar, "Go now" and "Stop here". Ports
/// src/components/plan/PlanInterstitial.tsx. With `auto` off (a step that
/// links out, or one the daily limit locks) it waits for the button.
struct PlanInterstitialView: View {
    let doneLine: String
    let nextTitle: String
    var icon: PCIcon? = nil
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
            Icon(.correct, size: 104)

            Text(doneLine)
                .font(PCFont.display)
                .foregroundStyle(PC.ink)
                .multilineTextAlignment(.center)
                .accessibilityIdentifier("plan-interstitial-done")

            VStack(spacing: 12) {
                HStack(spacing: 12) {
                    if let icon { Icon(icon, size: 48) }
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Next").font(PCFont.label)
                        Text(nextTitle)
                            .font(PCFont.headingMD)
                            .accessibilityIdentifier("plan-interstitial-next")
                    }
                    Spacer(minLength: 0)
                    if counting { Text("\(left)").font(PCFont.number).monospacedDigit() }
                }
                if counting {
                    // Full, then empty over the countdown.
                    GeometryReader { geo in
                        Rectangle().fill(PC.action).frame(width: geo.size.width * ring)
                    }
                    .frame(height: 12)
                    .background(PC.surface3)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    .accessibilityElement()
                    .accessibilityLabel("Starts in \(left) seconds")
                    .accessibilityIdentifier("plan-countdown")
                }
            }
            .foregroundStyle(PC.ink)
            .pcCard()

            Spacer(minLength: 12)

            VStack(spacing: 10) {
                Button {
                    go()
                } label: {
                    HStack(spacing: 6) {
                        if locked { Glyph(.lock, size: 14) }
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
