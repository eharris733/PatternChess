import SwiftUI

// Shared pieces for the branded, "alive" screens: a top bar in place of the
// system navigation bar, a loader and empty state in the site look, and the
// small celebrations (burst, confetti, count-up, shake) that make a solve feel
// like one.

// MARK: - Top bar

/// The screen header in the site look (the system nav bar never shows):
/// a bordered back/close button, a centred title, an optional trailing view.
struct PCTopBar<Trailing: View>: View {
    enum Leading { case back, close, none }
    var title: String
    var systemImage: String? = nil
    var leading: Leading = .back
    var onLeading: () -> Void = {}
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 12) {
            if leading != .none {
                Button(action: onLeading) {
                    Image(systemName: leading == .back ? "chevron.left" : "xmark")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(PC.ink)
                        .frame(width: 36, height: 36)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                }
                .accessibilityLabel(leading == .back ? "Back" : "Close")
                .accessibilityIdentifier(leading == .back ? "top-back" : "top-close")
            } else {
                Color.clear.frame(width: 36, height: 36)
            }
            Spacer(minLength: 0)
            HStack(spacing: 6) {
                if let systemImage { Image(systemName: systemImage) }
                Text(title).font(PCFont.headingMD).lineLimit(1)
            }
            .foregroundStyle(PC.ink)
            Spacer(minLength: 0)
            trailing().frame(minWidth: 36, alignment: .trailing)
        }
        .padding(.horizontal, 12)
        .padding(.top, 10)
        .padding(.bottom, 8)
        // Its own page-coloured band (up under the status bar) with an ink
        // rule, so content scrolling beneath it reads as passing under a bar
        // instead of being cut off below the title.
        .background(PC.bg.ignoresSafeArea(edges: .top))
        .overlay(alignment: .bottom) { Rectangle().fill(PC.ink).frame(height: PC.border) }
        .zIndex(1)
    }
}

extension PCTopBar where Trailing == EmptyView {
    init(title: String, systemImage: String? = nil, leading: Leading = .back, onLeading: @escaping () -> Void = {}) {
        self.init(title: title, systemImage: systemImage, leading: leading, onLeading: onLeading) { EmptyView() }
    }
}

// MARK: - Loader

/// The brand mark's three squares stepping in turn: the loading state on
/// every screen (never a stock spinner).
struct PCLoader: View {
    var size: CGFloat = 34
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
                Text(label).font(PCFont.mono(12, .medium)).foregroundStyle(PC.ink)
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
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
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

/// In place of `ContentUnavailableView`: an icon tile, a headline, one line,
/// an optional action.
struct PCEmptyState: View {
    var title: String
    var message: String? = nil
    var systemImage: String = "sparkles"
    var actionTitle: String? = nil
    var action: (() -> Void)? = nil

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: systemImage)
                .font(.system(size: 26, weight: .semibold))
                .foregroundStyle(PC.ink)
                .frame(width: 60, height: 60)
                .background(PC.accentLight.opacity(0.35))
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .background(Rectangle().fill(PC.ink).offset(x: PC.shadowOffset, y: PC.shadowOffset))
            Text(title).font(PCFont.headingLG).foregroundStyle(PC.ink).multilineTextAlignment(.center)
            if let message {
                Text(message).font(PCFont.body).foregroundStyle(PC.ink).multilineTextAlignment(.center)
            }
            if let actionTitle, let action {
                Button(actionTitle, action: action).buttonStyle(.pc(.primary, fullWidth: false))
            }
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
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
    func path(in r: CGRect) -> Path {
        var p = Path()
        let tailY = tailAtTop ? r.minY + 14 : r.midY
        p.move(to: CGPoint(x: r.minX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: tailY + 6))
        p.addLine(to: CGPoint(x: r.minX - 10, y: tailY))
        p.addLine(to: CGPoint(x: r.minX, y: tailY - 6))
        p.closeSubpath()
        return p
    }
}
