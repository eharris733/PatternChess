import SwiftUI

// The pieces both maps share (src/components/play/Pathway.tsx): the route
// line, your portrait on the map, progress pips, and arriving where you are.

/// How one stop on a pathway stands for this player.
enum StopState { case beaten, here, open, ahead }

/// One box per opponent, filled when beaten.
struct PathwayPips: View {
    let done: Int
    let of: Int

    var body: some View {
        HStack(spacing: 4) {
            ForEach(0..<of, id: \.self) { i in
                Rectangle().fill(i < done ? CityArt.gold : Color.black.opacity(0.3))
                    .frame(height: 10)
                    .overlay(Rectangle().strokeBorder(Color.white.opacity(0.8), lineWidth: 1))
            }
        }
        .accessibilityElement()
        .accessibilityLabel("\(done) of \(of) beaten")
    }
}

/// Your route through one stop: gold where you've been, dotted ahead.
struct RouteLine: View {
    /// The road bends left here.
    let left: Bool
    let state: StopState

    var body: some View {
        ZStack {
            leg(top: true, on: state == .beaten || state == .here)
            leg(top: false, on: state == .beaten)
        }
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }

    private func leg(top: Bool, on: Bool) -> some View {
        Leg(left: left, top: top)
            .stroke(on ? CityArt.gold : Color.white.opacity(0.55),
                    style: StrokeStyle(lineWidth: 6, lineCap: .round, dash: on ? [] : [3, 13]))
    }

    private struct Leg: Shape {
        let left: Bool, top: Bool
        func path(in r: CGRect) -> Path {
            func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: r.minX + r.width * x, y: r.minY + r.height * y) }
            let bend = at(left ? 0.27 : 0.73, 0.5)
            var p = Path()
            p.move(to: top ? at(0.5, -0.02) : bend)
            p.addLine(to: top ? bend : at(0.5, 1.02))
            return p
        }
    }
}

/// Your portrait, standing on the map.
struct YouAreHere: View {
    let image: String
    @State private var up = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 0) {
            Image(image).resizable()
                .frame(width: 48, height: 48)
                .padding(2)
                .background(CityArt.gold)
            Pointer().fill(CityArt.gold).frame(width: 16, height: 10)
        }
        .offset(y: up ? -8 : 0)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.9).repeatForever(autoreverses: true), value: up)
        .onAppear { if !reduceMotion { up = true } }
        .accessibilityElement()
        .accessibilityLabel("You are here")
        .accessibilityIdentifier("you-are-here")
        .allowsHitTesting(false)
    }

    private struct Pointer: Shape {
        func path(in r: CGRect) -> Path {
            Path { p in
                p.move(to: CGPoint(x: r.minX, y: r.minY))
                p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
                p.addLine(to: CGPoint(x: r.midX, y: r.maxY))
                p.closeSubpath()
            }
        }
    }
}

struct BeatenTick: View {
    var body: some View {
        Glyph(.check, size: 16)
            .foregroundStyle(.white)
            .frame(width: 28, height: 28)
            .background(PC.correct)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .accessibilityHidden(true)
    }
}

/// A button's look inside a card that is itself the button.
struct CardAction: View {
    let title: String
    let primary: Bool

    var body: some View {
        Button(title) {}
            .buttonStyle(.pc(primary ? .primary : .secondary, fullWidth: false, compact: true))
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// A lock and what opens it.
struct StopLock: View {
    let text: String
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Glyph(.lock, size: 13)
            Text(text).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(PC.ink)
    }
}

extension View {
    /// A place not reached yet: darker and greyer (`brightness() grayscale()`).
    func aheadArt(_ ahead: Bool, brightness: Double, saturation: Double) -> some View {
        colorMultiply(ahead ? Color(white: brightness) : .white).saturation(ahead ? saturation : 1)
    }

    /// The next place lights up after the stamp lands on the last one.
    func wakes(_ waking: Bool) -> some View { modifier(Wake(waking: waking)) }
}

private struct Wake: ViewModifier {
    let waking: Bool
    @State private var awake = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .colorMultiply(awake ? .white : Color(white: 0.35))
            .saturation(awake ? 1 : 0.2)
            .onChange(of: waking, initial: true) { _, on in
                guard on, !reduceMotion else { return }
                awake = false
                withAnimation(.easeInOut(duration: 1.5).delay(1.2)) { awake = true }
            }
    }
}

/// Scrolls a map to where you are (`useArrival`). A glide that hasn't started
/// yet stops when the player touches the page.
struct PathwayScroller: ViewModifier {
    let pathway: PathwayId
    /// False while loading, and when the top itself needs the player.
    let ready: Bool
    let won: String?
    let here: String?
    /// Bumped by "Where am I?".
    let goHere: Int
    let proxy: ScrollViewProxy
    @State private var task: Task<Void, Never>?
    @State private var arrived = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .simultaneousGesture(DragGesture(minimumDistance: 1).onChanged { _ in task?.cancel() })
            .onChange(of: ready, initial: true) { _, now in if now, !arrived { arrive() } }
            .onChange(of: won) { _, id in if id != nil, ready { arrive() } }
            .onChange(of: goHere) { _, _ in glide(to: here) }
            .onDisappear { task?.cancel() }
    }

    private func arrive() {
        arrived = true
        let first = PathwayArrival.visited.insert(pathway).inserted
        let plan = PathwayArrival.plan(firstVisit: first, won: won, here: here, reduceMotion: reduceMotion)
        task?.cancel()
        task = Task {
            if let start = plan.start {
                // One turn of the run loop: the stops must be laid out first.
                try? await Task.sleep(for: .milliseconds(30))
                guard !Task.isCancelled else { return }
                proxy.scrollTo(start, anchor: .center)
            }
            guard let target = plan.glide else { return }
            try? await Task.sleep(for: .seconds(plan.delay))
            guard !Task.isCancelled else { return }
            glide(to: target)
        }
    }

    private func glide(to id: String?) {
        guard let id else { return }
        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.9)) { proxy.scrollTo(id, anchor: .center) }
    }
}

/// The serif of the story's titles (Georgia on the web too).
extension PCFont {
    static func serif(_ size: CGFloat, relativeTo style: Font.TextStyle = .title) -> Font {
        .custom("Georgia", size: size, relativeTo: style)
    }
}
