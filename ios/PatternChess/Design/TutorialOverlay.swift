import SwiftUI

/// One tip of a first-visit tutorial (src/components/TutorialOverlay.tsx).
struct TutorialTip: Equatable {
    /// 1-based.
    var step: Int
    var steps: Int
    var text: String
    /// Accessibility identifier root: `<id>`, `<id>-text`, `<id>-next`, `<id>-skip`.
    var id: String
}

/// The view a tutorial spotlights (`.tutorialTarget()`), read by `.tutorialOverlay`.
struct TutorialTargetKey: PreferenceKey {
    static var defaultValue: Anchor<CGRect>?
    static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) {
        value = value ?? nextValue()
    }
}

extension View {
    /// Marks this view as the one a tutorial tip talks about.
    func tutorialTarget(when active: Bool = true) -> some View {
        // Transforms, so an inactive target around an active one doesn't hide it.
        transformAnchorPreference(key: TutorialTargetKey.self, value: .bounds) { if active { $0 = $1 } }
    }

    /// A first-visit tutorial over this screen: everything dims except the
    /// `.tutorialTarget()` view, and a card beside it reads the tip with Skip
    /// and Next ("Got it" on the last). It takes every tap, so the tips are
    /// read before the screen is used. Nil hides it.
    func tutorialOverlay(_ tip: TutorialTip?, onNext: @escaping () -> Void, onSkip: @escaping () -> Void) -> some View {
        overlayPreferenceValue(TutorialTargetKey.self) { anchor in
            if let tip {
                GeometryReader { proxy in
                    TutorialOverlay(tip: tip, target: anchor.map { proxy[$0] }, onNext: onNext, onSkip: onSkip)
                }
                // The proxy's space starts at the top of the screen, so the
                // target rect and the dim line up under the status bar too.
                .ignoresSafeArea()
                .transition(.opacity)
            }
        }
    }
}

/// The dim, the spotlight and the card. Placed under the target when there's
/// room, else above it, else pinned to the foot (the web's `cardStyle`; on a
/// phone the board fills the width, so beside it never fits).
struct TutorialOverlay: View {
    var tip: TutorialTip
    /// The spotlighted rect in this view's space (nil: the whole screen dims).
    var target: CGRect?
    var onNext: () -> Void
    var onSkip: () -> Void

    /// The dim's colour (`rgba(20, 18, 16, 0.62)`), shared with anything
    /// outside this view that must dim with it (the tab bar).
    static let dim = Color(red: 20 / 255, green: 18 / 255, blue: 16 / 255).opacity(0.62)
    private static let pad: CGFloat = 8
    private static let gap: CGFloat = 16

    @State private var cardHeight: CGFloat = 190

    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            let hole = target?.insetBy(dx: -Self.pad, dy: -Self.pad)
            ZStack(alignment: .topLeading) {
                // Every tap lands here: nothing under the tutorial is usable.
                DimShape(hole: hole)
                    .fill(Self.dim, style: FillStyle(eoFill: true))
                    .contentShape(Rectangle())
                    .onTapGesture {}
                if let hole {
                    Rectangle()
                        .strokeBorder(PC.surface, lineWidth: PC.border)
                        .frame(width: hole.width, height: hole.height)
                        .offset(x: hole.minX, y: hole.minY)
                        .allowsHitTesting(false)
                }
                card
                    .frame(width: min(340, size.width - 24))
                    .background(GeometryReader { g in
                        Color.clear.onAppear { cardHeight = g.size.height }
                            .onChange(of: g.size.height) { _, h in cardHeight = h }
                    })
                    .offset(cardOffset(in: size, hole: hole))
            }
            .animation(.easeOut(duration: 0.2), value: hole)
        }
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isModal)
        .accessibilityIdentifier(tip.id)
    }

    private func cardOffset(in size: CGSize, hole: CGRect?) -> CGSize {
        let width = min(340, size.width - 24)
        let centredX = { (r: CGRect) in max(12, min(size.width - width - 12, r.midX - width / 2)) }
        guard let hole else { return CGSize(width: (size.width - width) / 2, height: size.height - cardHeight - 40) }
        if size.height - hole.maxY >= cardHeight + Self.gap + 24 {
            return CGSize(width: centredX(hole), height: hole.maxY + Self.gap / 2)
        }
        if hole.minY >= cardHeight + Self.gap + 24 {
            return CGSize(width: centredX(hole), height: hole.minY - cardHeight - Self.gap / 2)
        }
        return CGSize(width: centredX(hole), height: size.height - cardHeight - 40)
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 6) {
                ForEach(0..<tip.steps, id: \.self) { i in
                    Rectangle()
                        .fill(i < tip.step ? PC.ink : PC.ink.opacity(0.18))
                        .frame(width: 24, height: 6)
                }
                Spacer(minLength: 0)
                Text("\(tip.step)/\(tip.steps)")
                    .font(PCFont.mono(13, .semibold))
                    .monospacedDigit()
            }
            .accessibilityHidden(true)
            Text(tip.text)
                .font(PCFont.inter(18, .medium, relativeTo: .body))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("\(tip.id)-text")
            HStack(spacing: 12) {
                Button("Skip", action: onSkip)
                    .buttonStyle(.pc(.plain, fullWidth: false, compact: true))
                    .accessibilityIdentifier("\(tip.id)-skip")
                Spacer(minLength: 0)
                Button(tip.step < tip.steps ? "Next" : "Got it", action: onNext)
                    .buttonStyle(.pc(.primary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("\(tip.id)-next")
            }
        }
        .foregroundStyle(PC.ink)
        .padding(20)
        // A shape, not a style: a plain colour would run on into the safe area at the foot.
        .background { Rectangle().fill(PC.surface) }
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .background(Rectangle().fill(PC.ink).offset(x: PC.shadowOffset, y: PC.shadowOffset))
    }
}

/// The whole screen with a hole cut out (even-odd fill).
private struct DimShape: Shape {
    var hole: CGRect?

    func path(in rect: CGRect) -> Path {
        var p = Path(rect)
        if let hole { p.addRect(hole) }
        return p
    }
}
