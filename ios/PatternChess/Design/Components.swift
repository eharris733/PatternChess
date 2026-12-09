import SwiftUI

// Shared pieces for the branded, "alive" screens: a top bar in place of the
// system navigation bar, a loader and empty state in the site look, and the
// small celebrations (burst, confetti, count-up, shake) that make a solve feel
// like one.

// MARK: - Top bar

/// The header of every pushed and full-screen view (the system nav bar never
/// shows): a square back/close button, an icon and title, a trailing view.
struct PCTopBar<Trailing: View>: View {
    enum Leading { case back, close, none }
    var title: String
    var icon: PCIcon? = nil
    var leading: Leading = .back
    /// Overrides "top-back" / "top-close" for UI tests.
    var leadingID: String? = nil
    var onLeading: () -> Void = {}
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 8) {
            if leading != .none {
                Button(action: onLeading) {
                    Glyph(leading == .back ? .back : .close, size: 18)
                        .foregroundStyle(PC.ink)
                        .frame(width: PC.tap, height: PC.tap)
                        .contentShape(Rectangle())
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityLabel(leading == .back ? "Back" : "Close")
                .accessibilityIdentifier(leadingID ?? (leading == .back ? "top-back" : "top-close"))
            } else {
                Color.clear.frame(width: PC.tap, height: PC.tap)
            }
            Spacer(minLength: 0)
            HStack(spacing: 8) {
                if let icon { Icon(icon, size: 26) }
                Text(title).font(PCFont.headingMD).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(PC.ink)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            trailing().frame(minWidth: PC.tap, minHeight: PC.tap, alignment: .trailing)
        }
        .padding(.leading, 6)
        .padding(.trailing, 14)
        .padding(.vertical, 4)
        // Its own page-coloured band (up under the status bar) with an ink
        // rule, so content scrolling beneath it reads as passing under a bar.
        .background(PC.bg.ignoresSafeArea(edges: .top))
        .overlay(alignment: .bottom) { Rectangle().fill(PC.ink).frame(height: PC.border) }
        .zIndex(1)
    }
}

extension PCTopBar where Trailing == EmptyView {
    init(title: String, icon: PCIcon? = nil, leading: Leading = .back, leadingID: String? = nil, onLeading: @escaping () -> Void = {}) {
        self.init(title: title, icon: icon, leading: leading, leadingID: leadingID, onLeading: onLeading) { EmptyView() }
    }
}

// MARK: - Loader

/// The brand mark's three squares stepping in turn: the loading state on
/// every screen (never a stock spinner).
struct PCLoader: View {
    var size: CGFloat = 44
    var label: String? = nil
    @State private var phase = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 10) {
            let sq = size / 2
            ZStack(alignment: .topLeading) {
                square(0).offset(x: sq, y: 0)
                square(1).offset(x: sq, y: sq)
                square(2).offset(x: 0, y: sq)
            }
            .frame(width: size, height: size, alignment: .topLeading)
            if let label {
                Text(label).font(PCFont.label).foregroundStyle(PC.ink)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label ?? "Loading")
        .task {
            guard !reduceMotion else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(220))
                withAnimation(.easeOut(duration: 0.18)) { phase = (phase + 1) % 3 }
            }
        }
    }

    private func square(_ i: Int) -> some View {
        Rectangle()
            .fill(i == phase ? PC.goldLight : PC.goldDark)
            .frame(width: size / 2, height: size / 2)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
            .scaleEffect(i == phase ? 1.08 : 0.92)
    }
}

/// A loader centred in the space it's given.
struct PCLoadingFill: View {
    var label: String? = nil
    var body: some View {
        VStack { Spacer(); PCLoader(label: label); Spacer() }.frame(maxWidth: .infinity)
    }
}

// MARK: - Empty / error state

/// In place of `ContentUnavailableView`: an icon, a headline, one line, an
/// optional action.
struct PCEmptyState: View {
    var title: String
    var message: String? = nil
    var icon: PCIcon = .clean
    var actionTitle: String? = nil
    var action: (() -> Void)? = nil

    var body: some View {
        VStack(spacing: 14) {
            Icon(icon, size: 88)
            Text(title).font(PCFont.headingLG).multilineTextAlignment(.center)
            if let message {
                Text(message).font(PCFont.body).multilineTextAlignment(.center)
            }
            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .buttonStyle(.pc(.primary, fullWidth: false))
                    .padding(.top, 4)
                    .accessibilityIdentifier("state-action")
            }
        }
        .foregroundStyle(PC.ink)
        .fixedSize(horizontal: false, vertical: true)
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Something didn't load: what, why in plain words, and a way to try again.
struct PCErrorState: View {
    var title: String
    var error: Error? = nil
    var retry: () -> Void

    var body: some View {
        PCEmptyState(title: title, message: Self.message(error), icon: .offline, actionTitle: "Try again", action: retry)
    }

    /// Never a raw system error: offline, or a problem on our side.
    static func message(_ error: Error?) -> String {
        if let api = error as? APIError {
            if api.status == 0 { return "Check your connection and try again." }
            if api.status == 429 { return "Too many requests. Wait a minute and try again." }
            if (400..<500).contains(api.status), !api.message.isEmpty { return api.message }
            return "Something went wrong on our side."
        }
        if error is URLError { return "Check your connection and try again." }
        return "Something went wrong. Try again."
    }
}

/// The same inside a page that has other content.
struct PCErrorCard: View {
    var title: String
    var error: Error? = nil
    var retry: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Icon(.offline, size: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(PCFont.bodyStrong)
                Text(PCErrorState.message(error)).font(PCFont.small)
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Button("Retry", action: retry).buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12)
    }
}

// MARK: - Celebrations

/// Gold squares flying out from the centre (a correct solve, an unlock).
/// Fire it by changing `trigger`.
struct BurstView: View {
    var trigger: Int
    var count = 14
    @State private var progress: CGFloat = 1
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geo in
            let reach = min(geo.size.width, geo.size.height) * 0.55
            ZStack {
                ForEach(0..<count, id: \.self) { i in
                    BurstParticle(index: i, count: count, seed: trigger, reach: reach, progress: progress)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .allowsHitTesting(false)
        .onChange(of: trigger) {
            guard !reduceMotion else { return }
            progress = 0
            withAnimation(.easeOut(duration: 0.7)) { progress = 1 }
        }
    }
}

private struct BurstParticle: View {
    let index: Int
    let count: Int
    let seed: Int
    let reach: CGFloat
    let progress: CGFloat

    private static let colors: [Color] = [PC.goldLight, PC.goldDark, PC.correct]

    var body: some View {
        let angle: Double = Double(index) / Double(count) * 2 * .pi + Double(seed) * 0.7
        let spread: CGFloat = 0.6 + 0.4 * CGFloat((index * 37) % 10) / 10
        let dist: CGFloat = reach * spread * progress
        let dx: CGFloat = CGFloat(cos(angle)) * dist
        let dy: CGFloat = CGFloat(sin(angle)) * dist
        let spin: Double = Double(index) * 23 + Double(progress) * 180
        return Rectangle()
            .fill(Self.colors[index % Self.colors.count])
            .frame(width: 9, height: 9)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
            .rotationEffect(.degrees(spin))
            .offset(x: dx, y: dy)
            .opacity(Double(1 - progress))
    }
}

/// Confetti falling over the screen (the plan done, a bot beaten).
struct ConfettiView: View {
    var trigger: Int
    var count = 60
    @State private var fall: CGFloat = 1
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .topLeading) {
                ForEach(0..<count, id: \.self) { i in
                    ConfettiPiece(index: i, seed: trigger, size: geo.size, fall: fall)
                }
            }
        }
        .allowsHitTesting(false)
        .onChange(of: trigger) {
            guard !reduceMotion else { return }
            fall = 0
            withAnimation(.easeIn(duration: 2.2)) { fall = 1 }
        }
    }
}

private struct ConfettiPiece: View {
    let index: Int
    let seed: Int
    let size: CGSize
    let fall: CGFloat

    private static let palette: [Color] = [PC.goldLight, PC.goldDark, PC.correct, PC.inaccuracy, PC.incorrect]

    var body: some View {
        let baseX: CGFloat = CGFloat((index * 53 + seed * 17) % 100) / 100 * size.width
        let delay: CGFloat = CGFloat((index * 29) % 10) / 10 * 0.35
        let t: CGFloat = max(0, min(1, (fall - delay) / (1 - delay)))
        let sway: CGFloat = CGFloat(sin(Double(t) * 6 + Double(index))) * 18
        let y: CGFloat = -20 + t * (size.height + 40)
        let wide = index % 3 == 0
        return Rectangle()
            .fill(Self.palette[index % Self.palette.count])
            .frame(width: wide ? 10 : 7, height: wide ? 5 : 11)
            .rotationEffect(.degrees(Double(index * 41) + Double(t) * 540))
            .position(x: baseX + sway, y: y)
            .opacity(fall >= 1 ? 0 : 1)
    }
}

/// A number that counts up to its value (stats, recall %).
struct CountUpText: View, Animatable {
    var value: Double
    var font: Font = PCFont.number
    var suffix = ""

    var animatableData: Double {
        get { value }
        set { value = newValue }
    }

    var body: some View {
        Text("\(Int(value.rounded()))\(suffix)").font(font).monospacedDigit()
    }
}

/// Count `value` up from zero when it appears.
struct CountUp: View {
    var value: Int
    var font: Font = PCFont.number
    var suffix = ""
    @State private var shown: Double = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        CountUpText(value: shown, font: font, suffix: suffix)
            .onAppear {
                if reduceMotion { shown = Double(value); return }
                withAnimation(.easeOut(duration: 0.8)) { shown = Double(value) }
            }
            .onChange(of: value) { _, v in withAnimation(.easeOut(duration: 0.5)) { shown = Double(v) } }
            .accessibilityLabel("\(value)\(suffix)")
    }
}

/// Horizontal shake (a miss). Drive it by animating `shakes` up by one.
struct ShakeEffect: GeometryEffect {
    var shakes: CGFloat
    var amplitude: CGFloat = 7

    var animatableData: CGFloat {
        get { shakes }
        set { shakes = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: amplitude * sin(shakes * .pi * 4), y: 0))
    }
}

extension View {
    /// Shakes once each time `count` goes up.
    func shake(_ count: Int) -> some View {
        modifier(ShakeOnChange(count: count))
    }
}

private struct ShakeOnChange: ViewModifier {
    var count: Int
    @State private var animated: CGFloat = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .modifier(ShakeEffect(shakes: animated))
            .onChange(of: count) { _, c in
                guard !reduceMotion else { return }
                withAnimation(.linear(duration: 0.35)) { animated = CGFloat(c) }
            }
    }
}

// MARK: - Comic accents (the bot characters' world)

/// A dot screen, the comic-book halftone used behind characters and headers.
struct Halftone: View {
    var color: Color = PC.ink
    var spacing: CGFloat = 7
    var dot: CGFloat = 1.6

    var body: some View {
        Canvas { ctx, size in
            var y: CGFloat = 0
            var row = 0
            while y < size.height + spacing {
                var x: CGFloat = row % 2 == 0 ? 0 : spacing / 2
                while x < size.width + spacing {
                    ctx.fill(Path(ellipseIn: CGRect(x: x - dot / 2, y: y - dot / 2, width: dot, height: dot)), with: .color(color))
                    x += spacing
                }
                y += spacing * 0.866
                row += 1
            }
        }
        .allowsHitTesting(false)
    }
}

/// A speech bubble with a tail on the leading edge (bot quotes, coach lines).
struct SpeechBubble<Content: View>: View {
    var tailAtTop = false
    @ViewBuilder var content: () -> Content

    var body: some View {
        content()
            .font(PCFont.body)
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background(BubbleShape(tailAtTop: tailAtTop).fill(PC.surface))
            .overlay(BubbleShape(tailAtTop: tailAtTop).stroke(PC.ink, lineWidth: PC.border))
            .padding(.leading, 10)
    }
}

struct BubbleShape: Shape {
    var tailAtTop = false
    var tailOffset: CGFloat = 16
    func path(in r: CGRect) -> Path {
        var p = Path()
        let tailY = tailAtTop ? r.minY + tailOffset : r.midY
        p.move(to: CGPoint(x: r.minX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: tailY + 8))
        p.addLine(to: CGPoint(x: r.minX - 10, y: tailY))
        p.addLine(to: CGPoint(x: r.minX, y: tailY - 8))
        p.closeSubpath()
        return p
    }
}

// MARK: - Pop-in

/// A spring pop when the view first appears or `id` changes (a verdict chip,
/// a badge). Respects Reduce Motion.
private struct PopIn<ID: Hashable>: ViewModifier {
    let id: ID
    @State private var shown = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .scaleEffect(shown || reduceMotion ? 1 : 0.6)
            .opacity(shown || reduceMotion ? 1 : 0)
            .onAppear { animateIn() }
            .onChange(of: id) {
                shown = false
                animateIn()
            }
    }

    private func animateIn() {
        withAnimation(.spring(response: 0.32, dampingFraction: 0.55)) { shown = true }
    }
}

extension View {
    func popIn<ID: Hashable>(id: ID) -> some View { modifier(PopIn(id: id)) }
}
