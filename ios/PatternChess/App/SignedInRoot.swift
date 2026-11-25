import SwiftUI

/// App-wide navigation intents (drills open full screen, paywall and account
/// as sheets), so any screen can start one.
@MainActor
@Observable
final class AppRouter {
    struct DrillRequest: Identifiable {
        let id = UUID()
        let focus: DrillFocus
    }

    var tab: AppTab = .today
    var drill: DrillRequest?
    var paywall: PaywallReason?
    var showAccount = false
    var showEndgames = false

    /// Start a drill run, unless the free daily limit for its kind is used up
    /// (then the daily-limit sheet, like `useQuotaGuard`).
    func startDrill(_ focus: DrillFocus, app: AppModel) {
        let q = app.quota
        if !q.unlimited {
            let kind: QuotaKind = focus == .openings ? .openings : .positions
            let state = kind == .openings ? q.openings : q.positions
            if state.locked {
                paywall = .dailyLimit(kind)
                return
            }
        }
        drill = DrillRequest(focus: focus)
    }
}

extension PaywallReason: Identifiable {
    var id: String { title }
}

/// Everything behind sign-in: loads the profile, then onboarding (no linked
/// account and no games yet) or the tab shell.
struct SignedInRoot: View {
    @Environment(AuthStore.self) private var auth
    @State private var app = AppModel()
    @State private var router = AppRouter()
    @State private var store = SupporterStore()
    @State private var sync = SyncCoordinator()
    /// Latched when the profile first loads with no games (the web's
    /// useOnboardingGate): stays until the player taps "Start today's plan".
    @State private var onboarding: Bool?

    var body: some View {
        Group {
            if app.profile == nil {
                if let error = app.loadError {
                    VStack(spacing: 14) {
                        Text("Couldn't load your account").font(PCFont.headingMD)
                        Text(error).font(PCFont.small)
                        Button("Try again") { Task { await app.load() } }.buttonStyle(.pcPrimary)
                        Button("Sign out") { Task { await auth.signOut() } }.buttonStyle(.pcSecondary)
                    }
                    .foregroundStyle(PC.ink)
                    .padding(24)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .pcScreen()
                } else {
                    SplashView()
                }
            } else if onboarding == true {
                OnboardingFlow(onFinish: finishOnboarding)
            } else if onboarding == nil {
                SplashView()
            } else {
                MainTabs(selection: $router.tab) { tab in
                    switch tab {
                    case .today: AnyView(NavigationStack { TodayView() })
                    case .train: AnyView(NavigationStack { TrainHubView() })
                    case .insights: AnyView(NavigationStack { InsightsView() })
                    case .games: AnyView(NavigationStack { GamesView() })
                    }
                }
            }
        }
        .environment(app)
        .environment(router)
        .environment(store)
        .environment(sync)
        .task {
            store.onVerified = { [app] in await app.reloadSupporter() }
            await app.load()
            if onboarding == nil, app.profile != nil {
                onboarding = (app.gameCount ?? 0) == 0
                // Returning players: pick up new games quietly, like the web on each visit.
                if onboarding == false, app.hasLinkedAccount { sync.start(app: app, analyzeLimit: 20) }
            }
        }
        .fullScreenCover(item: $router.drill) { request in
            NavigationStack { DrillView(focus: request.focus) }
                .environment(sync)
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
        }
        .sheet(item: $router.paywall) { reason in
            PaywallView(reason: reason)
                .environment(app)
                .environment(store)
                .environment(auth)
        }
        .sheet(isPresented: $router.showAccount) {
            AccountView()
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
        }
        .fullScreenCover(isPresented: $router.showEndgames) {
            NavigationStack {
                EndgamesView()
                    .toolbar {
                        ToolbarItem(placement: .topBarLeading) {
                            Button { router.showEndgames = false } label: {
                                Image(systemName: "xmark").foregroundStyle(PC.ink)
                            }
                            .accessibilityLabel("Close")
                            .accessibilityIdentifier("endgames-close")
                        }
                    }
            }
            .environment(app)
            .environment(router)
            .environment(store)
            .environment(auth)
            .environment(sync)
            .onDisappear { Task { await app.refreshCounts() } }
        }
    }

    private func finishOnboarding() {
        onboarding = false
        Task { await app.refresh() }
    }
}
