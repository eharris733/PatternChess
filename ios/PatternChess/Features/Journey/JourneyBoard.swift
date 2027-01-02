import SwiftUI

/// The map (JourneyBoard.tsx): every square with its prize, the squares a
/// knight's move away lit with their price, dotted L paths to them, and the
/// knight that jumps.
struct JourneyBoard: View {
    var map: JourneyMapDef
    var at: String
    var claimed: Set<String>
    var options: [JumpOption]
    var loadout: [String]
    var levels: [String: Int] = [:]
    var parts: AvatarParts
    var selected: String?
    /// Set to a square to play the jump there.
    var jumpTo: String?
    var showPaths = true
    var spotlightKnight = false
    /// A square to point a bouncing arrow at: the tour's free first jump.
    var pointAt: String?
    var onPick: (JumpOption) -> Void
    /// A Baron square out of reach: shows its gear.
    var onCrown: (String) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// The knight's offset in squares while it jumps, and its lift.
    @State private var shift: CGSize = .zero
    @State private var lift: CGFloat = 0
    @State private var bounce = false

    /// How long `jumpTo` takes to play.
    static let jumpSeconds = 0.56

    static func xy(_ sq: String) -> (Int, Int) {
        let c = Array(sq.utf8)
        guard c.count == 2 else { return (0, 0) }
        return (Int(c[0]) - 97, Int(c[1]) - 49)
    }

    static func name(_ x: Int, _ y: Int) -> String { "\(Character(UnicodeScalar(UInt8(97 + x))))\(y + 1)" }

    /// The corner of a knight's L: the long leg first.
    static func corner(_ a: (Int, Int), _ b: (Int, Int)) -> (Int, Int) { abs(b.0 - a.0) == 2 ? (b.0, a.1) : (a.0, b.1) }

    var body: some View {
        let n = map.size
        let byName = Dictionary(uniqueKeysWithValues: options.map { ($0.sq, $0) })
        GeometryReader { geo in
            let cell = geo.size.width / CGFloat(n)
            ZStack(alignment: .topLeading) {
                ForEach(0..<(n * n), id: \.self) { i in
                    let x = i % n, y = n - 1 - i / n
                    let sq = Self.name(x, y)
                    squareView(sq, dark: (x + y) % 2 == 0, option: byName[sq], cell: cell)
                        .frame(width: cell, height: cell)
                        .offset(x: CGFloat(x) * cell, y: CGFloat(n - 1 - y) * cell)
                }
                if showPaths, jumpTo == nil { paths(cell: cell) }
                let (kx, ky) = Self.xy(at)
                PixelPictureView(picture: JourneyEngine.shared.knight(loadout, parts, banner: false, levels: levels), size: cell)
                    .tutorialTarget(when: spotlightKnight)
                    .offset(x: (CGFloat(kx) + shift.width) * cell, y: (CGFloat(n - 1 - ky) + shift.height - lift) * cell)
                    .allowsHitTesting(false)
                    .accessibilityElement()
                    .accessibilityLabel("Your knight, on \(at)")
                    .accessibilityIdentifier("journey-knight")
                if let pointAt, jumpTo == nil {
                    let (px, py) = Self.xy(pointAt)
                    PointArrow()
                        .frame(width: cell * 0.8, height: cell * 0.8)
                        .offset(x: (CGFloat(px) + 0.1) * cell, y: (CGFloat(n - 1 - py) - 0.62 + (bounce ? 0.12 : 0)) * cell)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                        .onAppear {
                            guard !reduceMotion else { return }
                            withAnimation(.easeInOut(duration: 0.5).repeatForever(autoreverses: true)) { bounce = true }
                        }
                }
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .background(Color(hex: map.look.ground))
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("journey-board")
        .onChange(of: jumpTo) { _, to in
            guard let to, !reduceMotion else { return }
            jump(to)
        }
        .onChange(of: at) { shift = .zero; lift = 0 }
        .onChange(of: map.id) { shift = .zero; lift = 0 }
    }

    private func jump(_ to: String) {
        let a = Self.xy(at), b = Self.xy(to), c = Self.corner(a, b)
        withAnimation(.easeIn(duration: Self.jumpSeconds * 0.55)) {
            shift = CGSize(width: c.0 - a.0, height: a.1 - c.1)
            lift = 0.4
        } completion: {
            withAnimation(.easeOut(duration: Self.jumpSeconds * 0.45)) {
                shift = CGSize(width: b.0 - a.0, height: a.1 - b.1)
                lift = 0
            }
        }
    }

    private func paths(cell: CGFloat) -> some View {
        let n = CGFloat(map.size)
        let a = Self.xy(at)
        func point(_ p: (Int, Int)) -> CGPoint { CGPoint(x: (CGFloat(p.0) + 0.5) * cell, y: (n - 0.5 - CGFloat(p.1)) * cell) }
        return ForEach(options.filter { $0.kind != .travel }) { o in
            let b = Self.xy(o.sq)
            Path { p in
                p.move(to: point(a))
                p.addLine(to: point(Self.corner(a, b)))
                // Stops at the square's edge, clear of its prize and price.
                let c = point(Self.corner(a, b)), e = point(b), len = max(1, hypot(e.x - c.x, e.y - c.y))
                p.addLine(to: CGPoint(x: e.x - (e.x - c.x) / len * cell * 0.5, y: e.y - (e.y - c.y) / len * cell * 0.5))
            }
            .stroke(o.square.crown ? Color(hex: "#8B6914") : Color(hex: "#1C1612"),
                    style: StrokeStyle(lineWidth: selected == o.sq ? 4 : 2.5, lineCap: .square, dash: [1, 7]))
            .opacity(selected == nil || selected == o.sq ? 0.8 : 0.3)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func squareView(_ sq: String, dark: Bool, option: JumpOption?, cell: CGFloat) -> some View {
        let square = map.squares[sq]
        let here = at == sq
        let prize = sq == map.start ? nil : square?.prize
        let isClaimed = claimed.contains(sq)
        let crown = square?.crown == true && !isClaimed
        let lit = option != nil && option?.kind != .travel
        return Button {
            if let option { onPick(option) } else if crown { onCrown(sq) }
        } label: {
            ZStack {
                Rectangle().fill(Color(hex: dark ? map.look.dark : map.look.light))
                if lit { Rectangle().fill(Color(hex: "#FFE27A").opacity(selected == sq ? 0.95 : 0.6)) }
                if !here {
                    PrizeIcon(prize: prize, size: cell * (lit ? 0.56 : 0.6))
                        .opacity(isClaimed ? 0.35 : lit ? 1 : 0.6)
                        .offset(y: lit ? -cell * 0.13 : 0)
                }
                if isClaimed, !here {
                    Glyph(.check, size: cell * 0.3).foregroundStyle(Color(hex: "#1F5F1F"))
                }
                if crown {
                    CoinIcon(size: max(12, cell * 0.26))
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing).padding(2)
                }
                if lit, let option { tag(option, cell: cell) }
            }
            .overlay {
                if lit || crown {
                    Rectangle().strokeBorder(crown ? Color(hex: "#C49B2A") : Color(hex: "#1C1612"), lineWidth: selected == sq ? 4 : 2)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled((option == nil && !crown) || here)
        .accessibilityLabel(label(sq, prize, option))
        .accessibilityIdentifier("sq-\(sq)")
        .accessibilityHidden(option == nil && !crown)
    }

    private func tag(_ o: JumpOption, cell: CGFloat) -> some View {
        let baron = o.kind == .locked || (o.square.crown && o.kind == .closed)
        return HStack(spacing: 2) {
            if !baron, o.cost > 0, cell >= 56 { CoinIcon(size: 12) }
            Text(baron ? "Baron" : o.cost == 0 ? "Free" : "\(o.cost)")
                .font(.custom("JetBrainsMono-Bold", fixedSize: 12))
                .lineLimit(1)
        }
        .foregroundStyle(baron ? Color(hex: "#F4D477") : Color(hex: "#1C1612"))
        .padding(.horizontal, 3)
        .frame(maxWidth: .infinity, minHeight: 15)
        .background(baron ? Color(hex: "#2A1A12") : o.cost == 0 ? Color(hex: "#BFE8B0") : .white.opacity(o.kind == .short ? 0.6 : 1))
        .frame(maxHeight: .infinity, alignment: .bottom)
        .padding(2)
    }

    private func label(_ sq: String, _ prize: JourneyPrize?, _ o: JumpOption?) -> String {
        guard let prize else { return "\(sq): start" }
        let what = JourneyCopy.title(prize, map: map.id)
        guard let o else { return "\(sq): \(what), Baron square" }
        switch o.kind {
        case .travel: return "\(sq): \(what), travel"
        case .locked: return "\(sq): \(what), Baron square"
        default: return o.cost == 0 ? "\(sq): \(what), free" : "\(sq): \(what), \(o.cost) gold"
        }
    }
}

/// The gold arrow that points at the first free jump.
private struct PointArrow: View {
    var body: some View {
        let shape = Path { p in
            p.addLines([(6, 1), (10, 1), (10, 8), (13, 8), (8, 14), (3, 8), (6, 8)].map { CGPoint(x: $0.0, y: $0.1) })
            p.closeSubpath()
        }
        GeometryReader { geo in
            let scaled = shape.applying(CGAffineTransform(scaleX: geo.size.width / 16, y: geo.size.height / 16))
            scaled.fill(Color(hex: "#E8B43A"))
            scaled.stroke(Color(hex: "#1A1A1A"), lineWidth: 2)
        }
    }
}

extension JourneyBoard {
    /// Where the tour's arrow points: a free square, lowest rank first, then rightmost.
    static func tourSquare(_ options: [JumpOption]) -> String? {
        options.filter { $0.cost == 0 && $0.kind != .travel }
            .min { a, b in
                let p = xy(a.sq), q = xy(b.sq)
                return (p.1, -p.0) < (q.1, -q.0)
            }?.sq
    }
}
