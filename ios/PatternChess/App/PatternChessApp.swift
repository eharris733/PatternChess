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
        .preferredColorScheme(appearance.scheme)
    }
}

struct SplashView: View {
    var body: some View {
        VStack(spacing: 16) {
            BrandMark(size: 72)
            ProgressView()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .pcScreen()
    }
}
