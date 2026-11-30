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

/// The BrandMark drawn in SwiftUI so each part can animate: four squares in
/// (top, middle, bottom, left), then the knight's dashed trajectory.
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
            Path { p in
                p.move(to: CGPoint(x: 20 * u, y: 100 * u))
                p.addQuadCurve(to: CGPoint(x: 60 * u, y: 20 * u), control: CGPoint(x: 20 * u, y: 50 * u))
            }
            .trim(from: 0, to: step >= 5 ? 1 : 0)
            .stroke(PC.ink, style: StrokeStyle(lineWidth: 2.4 * u, dash: [4 * u, 4 * u]))
            Circle().fill(PC.ink).frame(width: 8 * u, height: 8 * u).position(x: 20 * u, y: 100 * u).opacity(step >= 4 ? 1 : 0)
            Circle().fill(PC.ink).frame(width: 8 * u, height: 8 * u).position(x: 60 * u, y: 20 * u).opacity(step >= 5 ? 1 : 0)
        }
        .frame(width: 80 * u, height: 120 * u, alignment: .topLeading)
        .accessibilityLabel("PatternChess")
    }

    private func square(x: CGFloat, y: CGFloat, gold: Color, visible: Bool, u: CGFloat) -> some View {
        Rectangle()
            .fill(gold)
            .frame(width: 40 * u, height: 40 * u)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 2 * u))
            .background(Rectangle().fill(PC.ink).offset(x: 3 * u, y: 3 * u))
            .offset(x: x * u, y: visible ? y * u : y * u - 30 * u)
            .opacity(visible ? 1 : 0)
            .scaleEffect(visible ? 1 : 0.6)
    }
}
