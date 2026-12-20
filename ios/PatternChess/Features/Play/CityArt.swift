import SwiftUI

// Checkham City, drawn (src/components/play/CityArt.tsx): a night sky and
// skyline per villain (in roster order), the bishop signal and the rain. The
// landmarks and clues are the web's own SVGs (ios/scripts/export-play-art.mjs).

enum CityArt {
    static let ink = Color(PC.rgb(20, 20, 26))
    static let gold = Color(PC.rgb(242, 201, 76))
    static let caption = Color(PC.rgb(255, 243, 196))
    static let stamp = Color(PC.rgb(196, 40, 32))

    static let skies: [(String, String)] = [
        ("#16264A", "#3E6A94"), ("#0F2B2A", "#2F7A4E"), ("#1E1640", "#5F438C"), ("#1B2A2E", "#587D52"),
        ("#15161C", "#565B68"), ("#1D1238", "#6B2D5C"), ("#0E0E16", "#3C3550"), ("#2A0A16", "#A3242B"),
    ]

    struct Building: Equatable { var x: Int, y: Int, w: Int, h: Int }
    struct Window: Equatable { var x: Int, y: Int }

    static func far(_ i: Int) -> [Building] {
        var out: [Building] = [], x = -20, n = 0
        while x < 1240 {
            let w = 60 + (n * 37 + i * 23) % 60, h = 90 + (n * 53 + i * 41) % 150
            out.append(Building(x: x, y: 300 - h, w: w, h: h + 160))
            x += w + 4; n += 1
        }
        return out
    }

    /// The near row, with the windows that glow: gold once the district is safe.
    static func near(_ i: Int, lit: Bool) -> (buildings: [Building], windows: [Window]) {
        var out: [Building] = [], windows: [Window] = [], x = -40, n = 0
        while x < 1240 {
            let w = 90 + (n * 47 + i * 31) % 70, h = 70 + (n * 61 + i * 29) % 130, y = 360 - h
            out.append(Building(x: x, y: y, w: w, h: h + 80))
            for wy in stride(from: y + 14, to: 350, by: 24) {
                for wx in stride(from: x + 12, to: x + w - 14, by: 22) {
                    // JavaScript's % keeps the sign, like Swift's.
                    let k = (wx * 7 + wy * 13 + n * 5) % 11
                    if lit ? k < 7 : k < 2 { windows.append(Window(x: wx, y: wy)) }
                }
            }
            x += w + 6; n += 1
        }
        return (out, windows)
    }
}

/// A row of buildings (1200×400, sliced to fill from the bottom).
struct Skyline: View {
    let i: Int
    let lit: Bool

    var body: some View {
        Canvas { ctx, size in
            let s = max(size.width / 1200, size.height / 400)
            let ox = (size.width - 1200 * s) / 2, oy = size.height - 400 * s
            func rect(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> CGRect {
                CGRect(x: ox + x * s, y: oy + y * s, width: w * s, height: h * s)
            }
            let sky = CityArt.skies[min(max(i, 0), CityArt.skies.count - 1)]
            let all = rect(0, 0, 1200, 400)
            ctx.fill(Path(all), with: .linearGradient(
                Gradient(colors: [Color(hex: sky.0), Color(hex: sky.1)]),
                startPoint: CGPoint(x: 0, y: all.minY), endPoint: CGPoint(x: 0, y: all.maxY)))
            // Halftone: a 9-unit grid turned 30°.
            var dots = Path()
            let c = cos(Double.pi / 6), d = sin(Double.pi / 6), r = 1.5 * s
            for a in -50..<140 {
                for b in -80..<50 {
                    let u = Double(a) * 9 + 3, v = Double(b) * 9 + 3
                    let p = CGPoint(x: ox + (u * c - v * d) * s, y: oy + (u * d + v * c) * s)
                    guard p.x > -r, p.x < size.width + r, p.y > -r, p.y < size.height else { continue }
                    dots.addEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r))
                }
            }
            ctx.fill(dots, with: .color(CityArt.ink.opacity(0.28)))
            for b in CityArt.far(i) {
                ctx.fill(Path(rect(Double(b.x), Double(b.y), Double(b.w), Double(b.h))), with: .color(CityArt.ink.opacity(0.35)))
            }
            let near = CityArt.near(i, lit: lit)
            for b in near.buildings {
                ctx.fill(Path(rect(Double(b.x), Double(b.y), Double(b.w), Double(b.h))), with: .color(CityArt.ink.opacity(0.78)))
            }
            let glow = lit ? Color(PC.rgb(255, 211, 106)).opacity(0.95) : Color(PC.rgb(143, 163, 200)).opacity(0.35)
            for w in near.windows {
                ctx.fill(Path(rect(Double(w.x), Double(w.y), 9, 12)), with: .color(glow))
            }
            ctx.fill(Path(rect(0, 352, 1200, 50)), with: .color(CityArt.ink))
        }
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }
}

/// The bishop signal over the rooftops; `box` is the part of the 1200×400 sky
/// in view (the web's viewBox), and the beam sways.
struct CitySignal: View {
    let box: CGRect
    @State private var sway = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geo in
            let s = max(geo.size.width / box.width, geo.size.height / box.height)
            let ox = geo.size.width / 2 - box.midX * s, oy = geo.size.height / 2 - box.midY * s
            Image("city-signal")
                .resizable()
                .frame(width: 310 * s, height: 400 * s)
                .rotationEffect(.degrees(sway ? -5 : 0), anchor: UnitPoint(x: 20 / 310, y: 1))
                .animation(reduceMotion ? nil : .easeInOut(duration: 4.5).repeatForever(autoreverses: true), value: sway)
                .offset(x: ox + 740 * s, y: oy + 20 * s)
        }
        .onAppear { if !reduceMotion { sway = true } }
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }
}

/// Short slanted streaks, falling.
struct CityRain: View {
    @State private var falling = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// One dash period along the streaks: moving by it looks endless.
    private static let step = CGSize(width: -18.1, height: 67.6)

    var body: some View {
        Streaks()
            .stroke(Color.white.opacity(0.16), style: StrokeStyle(lineWidth: 1.5, dash: [26, 44]))
            .offset(falling ? Self.step : .zero)
            .animation(reduceMotion ? nil : .linear(duration: 0.55).repeatForever(autoreverses: false), value: falling)
            .clipped()
            .onAppear { if !reduceMotion { falling = true } }
            .accessibilityHidden(true)
            .allowsHitTesting(false)
    }

    private struct Streaks: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            let slope = tan(15 * Double.pi / 180)
            let top = r.minY - 140, bottom = r.maxY + 80
            var x = r.minX, n = 0.0
            while x < r.maxX + (bottom - top) * slope {
                // Each streak starts a little lower than the last: no rows.
                let y = top + (n * 29).truncatingRemainder(dividingBy: 70)
                p.move(to: CGPoint(x: x - (y - top) * slope, y: y))
                p.addLine(to: CGPoint(x: x - (bottom - top) * slope, y: bottom))
                x += 62; n += 1
            }
            return p
        }
    }
}
