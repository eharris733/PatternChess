import SwiftUI

/// Signed out: the welcome screen, then the username. Typing it starts a guest
/// account; an account is asked for only after `DailyLimit.guestFreePositions`
/// positions (GuestSignupWall).
struct StartFlow: View {
    @Environment(AuthStore.self) private var auth
    @Environment(AppRouter.self) private var router
    @State private var askingUsername = false
    @State private var showSignIn = false

    var body: some View {
        Group {
            if askingUsername {
                VStack(spacing: 0) {
                    OnboardingHeader(
                        step: 1,
                        onBack: { askingUsername = false },
                        trailing: ("Log in", "start-log-in", { showSignIn = true })
                    )
                    UsernameStep(
                        cta: "Find my blunders",
                        initial: router.typedUsername,
                        onSubmit: start,
                        onTyped: { router.typedUsername = $0 }
                    )
                }
                .transition(.move(edge: .trailing))
            } else {
                WelcomeView(
                    onStart: { askingUsername = true },
                    onSignIn: { showSignIn = true },
                    onPlayBot: {
                        router.tab = .play
                        router.browseBots = true
                    }
                )
                .transition(.move(edge: .leading))
            }
        }
        .animation(.easeInOut(duration: 0.25), value: askingUsername)
        .pcScreen()
        .sheet(isPresented: $showSignIn) {
            SignInSheet(reason: nil).environment(auth)
        }
        .onAppear { if router.askUsername { router.askUsername = false; askingUsername = true } }
    }

    private func start(_ platform: ChessPlatform, _ player: PlayerLookup) async -> String? {
        // Set before the session flips the root: GuestTrainingRoot reads it.
        router.guestStart = .init(platform: platform, username: player.username, perfs: player.perfs, startedAt: Date())
        do {
            try await auth.startGuest()
            Analytics.capture("guest_started", ["platform": platform.rawValue])
            return nil
        } catch AuthStore.GuestStartError.rateLimited {
            router.guestStart = nil
            return "Too many tries from this network. Log in instead, or try again in an hour."
        } catch AuthStore.GuestStartError.failed(let message) {
            router.guestStart = nil
            return message
        } catch {
            router.guestStart = nil
            return "Couldn't start. Try again."
        }
    }
}

struct WelcomeView: View {
    var onStart: () -> Void
    var onSignIn: () -> Void
    var onPlayBot: () -> Void
    /// What the lockup, caption and headline take; grows with the text size.
    @ScaledMetric(relativeTo: .largeTitle) private var textSpace: CGFloat = 270

    var body: some View {
        GeometryReader { geo in
            ScrollView {
                VStack(spacing: 20) {
                    BrandLockup(size: 26).padding(.top, 12)
                    Spacer(minLength: 0)
                    WelcomeBoard()
                        .frame(maxWidth: min(geo.size.width - 40, max(200, geo.size.height - textSpace)))
                    Spacer(minLength: 0)
                    VStack(spacing: 10) {
                        Text("Stop procrastinating your improvement")
                            .font(PCFont.display)
                            .fixedSize(horizontal: false, vertical: true)
                        Text("Train the blunders from your own games.")
                            .font(PCFont.body)
                    }
                    .multilineTextAlignment(.center)
                }
                .foregroundStyle(PC.ink)
                .padding(.horizontal, 20)
                .padding(.bottom, 8)
                .frame(maxWidth: .infinity, minHeight: geo.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            PCBottomBar(rule: false) {
                Button("Get started", action: onStart)
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("start-begin")
                Button("I have an account", action: onSignIn)
                    .buttonStyle(.pcSecondary)
                    .accessibilityIdentifier("start-have-account")
                Button("Just play a bot", action: onPlayBot)
                    .buttonStyle(PCRowButtonStyle())
                    .font(PCFont.label)
                    .underline()
                    .frame(minHeight: PC.tap)
                    .foregroundStyle(PC.ink)
                    .accessibilityIdentifier("start-play-bot")
            }
        }
        .pcScreen()
    }
}

/// The idea in one loop: the move played in the game (3.Nf3?? drops the
/// queen), then the one that was there (Qxf7 mate).
private struct WelcomeBoard: View {
    private struct Frame {
        var fen: String
        var move: String?
        var badge: BoardBadge?
        var caption: String
        var hold: Double
    }

    private static let start = "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4"
    private static let frames: [Frame] = [
        Frame(fen: start, caption: "Your game", hold: 1.1),
        Frame(fen: "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/5N2/PPPP1PPP/RNB1K2R b KQkq - 5 4",
              move: "g1f3", badge: BoardBadge(square: "f3", icon: .blunder), caption: "You played Nf3", hold: 1.5),
        Frame(fen: "r1bqkb1r/pppp1ppp/2n5/4p2n/2B1P3/5N2/PPPP1PPP/RNB1K2R w KQkq - 0 5",
              move: "f6h5", caption: "And lost your queen", hold: 1.5),
        Frame(fen: start, caption: "Now train it", hold: 1.2),
        Frame(fen: "r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4",
              move: "h5f7", badge: BoardBadge(square: "f7", icon: .correct), caption: "Qxf7 is mate", hold: 2.4),
    ]

    @State private var index = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let f = Self.frames[index]
        VStack(spacing: 12) {
            ChessBoardView(fen: f.fen, lastMove: f.move.flatMap(UCIMove.init), showCoordinates: false, sounds: false, badge: f.badge)
                .background(Rectangle().fill(PC.shadow).offset(x: PC.shadowOffset, y: PC.shadowOffset))
                .allowsHitTesting(false)
            Text(f.caption)
                .font(PCFont.headingMD)
                .contentTransition(.opacity)
                .animation(.easeOut(duration: 0.2), value: index)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("A game where you missed mate, then the same position as training")
        .task {
            if reduceMotion { index = Self.frames.count - 1; return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(Self.frames[index].hold))
                if Task.isCancelled { return }
                index = (index + 1) % Self.frames.count
            }
        }
    }
}
