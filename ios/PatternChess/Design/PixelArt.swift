import SwiftUI

/// The web's pixel art as crisp squares (no smoothing at any size).
struct PixelPictureView: View {
    var picture: PixelPicture
    var size: CGFloat

    var body: some View {
        Canvas { context, canvas in
            let unit = canvas.width / CGFloat(max(1, picture.size))
            for r in picture.runs {
                // Snapped to whole points so neighbouring runs meet with no seam.
                let x0 = (CGFloat(r.x) * unit).rounded(.down), x1 = (CGFloat(r.x + r.w) * unit).rounded(.up)
                let y0 = (CGFloat(r.y) * unit).rounded(.down), y1 = (CGFloat(r.y + 1) * unit).rounded(.up)
                context.fill(Path(CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)),
                             with: .color(Color(hex: r.color)), style: FillStyle(antialiased: false))
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// A small picture from letters, one per pixel (CoinIcon, PixelFlameIcon).
private struct LetterPixels: View {
    var rows: [String]
    var colors: [Character: Color]
    var width: CGFloat

    var body: some View {
        let cols = rows.first?.count ?? 1
        Canvas { ctx, size in
            let u = size.width / CGFloat(cols)
            for (y, row) in rows.enumerated() {
                for (x, c) in row.enumerated() {
                    guard let color = colors[c] else { continue }
                    ctx.fill(Path(CGRect(x: CGFloat(x) * u, y: CGFloat(y) * u, width: u + 0.3, height: u + 0.3)), with: .color(color))
                }
            }
        }
        .frame(width: width, height: width * CGFloat(rows.count) / CGFloat(cols))
        .accessibilityHidden(true)
    }
}

/// The gold coin with a crown (CoinIcon.tsx): gold, and the Baron mark.
struct CoinIcon: View {
    var size: CGFloat = 18
    private static let rows = [
        "....XXXX....", "..XXLLLLXX..", ".XHLLLLLLLX.", ".XLLLLLLLLX.", "XLLDLDDLDLLX", "XLLDDDDDDLLX",
        "XLLDDDDDDLLX", "XLLLLLLLLLLX", ".XLLLLLLLLX.", ".XLLLLLLLLX.", "..XXLLLLXX..", "....XXXX....",
    ]
    var body: some View {
        LetterPixels(rows: Self.rows, colors: ["X": PC.goldDark, "D": PC.goldDark, "L": Color(hex: "#E4B842"), "H": .white.opacity(0.75)], width: size)
    }
}

/// The 8-bit flame of the gold multiplier (PixelFlameIcon.tsx).
struct PixelFlame: View {
    var width: CGFloat = 22
    private static let rows = ["...r....", "..rr....", "..ror...", ".roor.r.", ".rooorr.", "roooyorr", "rooyyoor", "royyyyor", ".ryyyyr.", "..rrrr.."]
    var body: some View {
        LetterPixels(rows: Self.rows, colors: ["r": Color(hex: "#B33A0B"), "o": Color(hex: "#F2711C"), "y": Color(hex: "#F9CF4A")], width: width)
    }
}

/// A map's start square.
struct StartFlag: View {
    var size: CGFloat
    private static let rows = [
        "............", "...KKKKKKK..", "...KBBBBBK..", "...KBBBBBK..", "...KBBBBBK..", "...KKKKKKK..",
        "...K........", "...K........", "...K........", "...K........", "...K........", ".KKKKK......",
    ]
    var body: some View { LetterPixels(rows: Self.rows, colors: ["K": Color(hex: "#1C1612"), "B": Color(hex: "#2F4FA0")], width: size) }
}

struct GearIcon: View {
    var id: String
    var size: CGFloat
    var body: some View { PixelPictureView(picture: JourneyEngine.shared.picture(item: id), size: size) }
}

/// What a square holds (nil: the start flag).
struct PrizeIcon: View {
    var prize: JourneyPrize?
    var size: CGFloat
    var body: some View {
        if let prize { PixelPictureView(picture: JourneyEngine.shared.picture(prize: prize), size: size) } else { StartFlag(size: size) }
    }
}

/// A rank's shield.
struct RankShield: View {
    var rank: Int
    var size: CGFloat
    var body: some View { PixelPictureView(picture: JourneyEngine.shared.picture(badge: rank), size: size) }
}

/// Head and shoulders of a player's knight: their face and the gear they show.
/// Barons get the gold frame on a dark ground.
struct KnightBust: View {
    var parts: AvatarParts
    var loadout: [String] = []
    var baron = false
    var size: CGFloat
    var body: some View {
        PixelPictureView(picture: JourneyEngine.shared.bust(loadout, parts, baron: baron), size: size)
            .overlay(Rectangle().strokeBorder(baron ? Color(hex: "#C49B2A") : PC.ink, lineWidth: baron ? 3 : PC.border))
    }
}

/// Gold in the top bar; opens the map.
struct GoldChip: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    var body: some View {
        if app.gold.on, !app.isGuestAccount {
            Button { router.openJourney() } label: {
                HStack(spacing: 4) {
                    CoinIcon(size: 18)
                    Text(JourneyEngine.shared.short(app.gold.balance))
                        .font(PCFont.mono(14, .semibold)).foregroundStyle(PC.ink)
                        .contentTransition(.numericText())
                }
                .fixedSize()
                .frame(minHeight: PC.tap)
            }
            .buttonStyle(PCRowButtonStyle())
            .accessibilityLabel("\(app.gold.balance) gold. Your knight's journey")
            .accessibilityIdentifier("gold-chip")
        }
    }
}

/// "+12" with a coin over the screen that just earned it.
private struct GoldPopModifier: ViewModifier {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pop: GoldPayout?

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .top) {
                if let pop {
                    HStack(spacing: 6) {
                        CoinIcon(size: 20)
                        Text("+\(pop.breakdown.total)").font(PCFont.mono(17, .bold))
                    }
                    .foregroundStyle(PC.ink)
                    .padding(.horizontal, 12).padding(.vertical, 6)
                    .background(PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.goldDark, lineWidth: PC.border))
                    .padding(.top, 58)
                    .transition(reduceMotion ? .opacity : .move(edge: .top).combined(with: .opacity))
                    .accessibilityLabel("\(pop.breakdown.total) gold earned")
                    .accessibilityIdentifier("gold-pop")
                    .allowsHitTesting(false)
                }
            }
            .animation(.snappy, value: pop)
            .onChange(of: app.gold.latest) { _, p in pop = p }
            .task(id: pop?.id) {
                guard pop != nil else { return }
                try? await Task.sleep(for: .seconds(1.3))
                if !Task.isCancelled { pop = nil }
            }
    }
}

extension View {
    func goldPop() -> some View { modifier(GoldPopModifier()) }
}
