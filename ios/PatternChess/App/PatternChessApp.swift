import SwiftUI

@main
struct PatternChessApp: App {
    @State private var auth = AuthStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(auth)
                .tint(PC.accent)
                .task { await auth.restore() }
        }
    }
}

struct RootView: View {
    @Environment(AuthStore.self) private var auth
    @AppStorage("pc:appearance") private var appearance: AppearanceSetting = .system
    @State private var look = LookModel.shared

    var body: some View {
        Group {
            switch auth.phase {
            case .loading:
                SplashView()
            case .signedOut:
                SignInView()
            case .signedIn:
                SignedInRoot()
            }
        }
        .animation(.easeInOut(duration: 0.2), value: auth.phase)
        // A themed page (anything but Default) sets its own light or dark.
        .preferredColorScheme(look.forcedScheme ?? appearance.scheme)
    }
}

/// Launch: the brand mark builds itself square by square (the knight's path
/// last), then the lockup name settles in under it.
struct SplashView: View {
    @State private var step = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 22) {
            AnimatedBrandMark(step: step, size: 110)
            (Text("Pattern").foregroundColor(PC.ink) + Text("Chess").italic().foregroundColor(PC.goldLight))
                .font(.custom("Georgia", size: 30))
                .opacity(step >= 5 ? 1 : 0)
                .offset(y: step >= 5 ? 0 : 8)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .pcScreen()
        .task {
            if reduceMotion { step = 5; return }
            for s in 1...5 {
                try? await Task.sleep(for: .milliseconds(s == 1 ? 60 : 130))
                withAnimation(.spring(duration: 0.35, bounce: 0.35)) { step = s }
            }
        }
    }
}

/// The BrandMark (src/components/BrandLogo.tsx, the bundled `brand-mark`)
/// drawn in SwiftUI so each part can animate: the 120-unit viewBox shifted by
/// translate(20, 0); four flat gold squares drop in (top, middle, bottom,
/// left), the thin ink grid lines and the start dot follow, then the knight's
/// dashed trajectory draws itself to the end dot.
struct AnimatedBrandMark: View {
    var step: Int
    var size: CGFloat = 110

    var body: some View {
        let u = size / 120
        ZStack(alignment: .topLeading) {
            square(x: 40, y: 0, gold: PC.goldLight, visible: step >= 1, u: u)
            square(x: 40, y: 40, gold: PC.goldDark, visible: step >= 2, u: u)
            square(x: 40, y: 80, gold: PC.goldLight, visible: step >= 3, u: u)
            square(x: 0, y: 80, gold: PC.goldDark, visible: step >= 4, u: u)
            // M 0 80 L 80 80 M 40 0 L 40 120 M 40 40 L 80 40, stroke 1.5
            Path { p in
                p.move(to: pt(0, 80, u)); p.addLine(to: pt(80, 80, u))
                p.move(to: pt(40, 0, u)); p.addLine(to: pt(40, 120, u))
                p.move(to: pt(40, 40, u)); p.addLine(to: pt(80, 40, u))
            }
            .stroke(PC.ink, lineWidth: 1.5 * u)
            .opacity(step >= 4 ? 1 : 0)
            // M 20 100 Q 20 50 60 20, stroke 2, dash 3 4, opacity 0.75
            Path { p in
                p.move(to: pt(20, 100, u))
                p.addQuadCurve(to: pt(60, 20, u), control: pt(20, 50, u))
            }
            .trim(from: 0, to: step >= 5 ? 1 : 0)
            .stroke(PC.ink, style: StrokeStyle(lineWidth: 2 * u, dash: [3 * u, 4 * u]))
            .opacity(0.75)
            dot(20, 100, u).opacity(step >= 4 ? 1 : 0)
            dot(60, 20, u).opacity(step >= 5 ? 1 : 0)
        }
        .frame(width: size, height: size, alignment: .topLeading)
        .accessibilityElement()
        .accessibilityLabel("PatternChess")
    }

    /// A point in the mark's own units, after translate(20, 0).
    private func pt(_ x: CGFloat, _ y: CGFloat, _ u: CGFloat) -> CGPoint {
        CGPoint(x: (x + 20) * u, y: y * u)
    }

    private func dot(_ x: CGFloat, _ y: CGFloat, _ u: CGFloat) -> some View {
        Circle().fill(PC.ink).frame(width: 8 * u, height: 8 * u).position(pt(x, y, u))
    }

    private func square(x: CGFloat, y: CGFloat, gold: Color, visible: Bool, u: CGFloat) -> some View {
        Rectangle()
            .fill(gold)
            .frame(width: 40 * u, height: 40 * u)
            .offset(x: (x + 20) * u, y: visible ? y * u : y * u - 30 * u)
            .opacity(visible ? 1 : 0)
            .scaleEffect(visible ? 1 : 0.6)
    }
}
