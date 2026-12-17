import SwiftUI

/// A signed-in player with no games yet: the same questions a guest gets
/// (the web's /start): username, time controls, then target, minutes, focus
/// and the plan while the games load.
struct OnboardingFlow: View {
    /// Done: open training on this position, or the app when there is none.
    var onFinish: (_ leadId: String?) -> Void
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(AuthStore.self) private var auth
    @Environment(SyncCoordinator.self) private var sync
    @State private var confirmSignOut = false
    /// The player the username step found: the time-control step is next.
    @State private var player: PlayerLookup?
    @State private var platform: ChessPlatform = .chesscom
    @State private var saving = false
    @State private var saveError: String?
    private var store: OnboardingStore { .shared }

    var body: some View {
        Group {
            if app.hasLinkedAccount {
                if store.inProgress(for: linkedUsername) {
                    OnboardingQuestions(
                        onStart: { onFinish($0) },
                        onWait: {},
                        onChangeUsername: { Task { await unlink() } }
                    )
                } else {
                    FirstScanFlow(
                        onStart: { onFinish($0) },
                        onSkip: { onFinish(nil) },
                        onChangeUsername: { Task { await unlink() } },
                        autoStart: store.state?.finished == true
                    )
                }
            } else if let player, store.state != nil {
                VStack(spacing: 0) {
                    OnboardingHeader(step: OnboardingStep.tc.headerIndex, onBack: { self.player = nil })
                    TimeControlStep(busy: saving, error: saveError) { Task { await saveTimeControls(player) } }
                }
                .transition(.move(edge: .trailing))
            } else {
                VStack(spacing: 0) {
                    OnboardingHeader(step: 1, trailing: ("Sign out", "onboarding-sign-out", { confirmSignOut = true }))
                    UsernameStep(cta: "Continue", initial: router.typedUsername, onSubmit: pick)
                }
            }
        }
        .animation(.easeInOut(duration: 0.25), value: player?.username)
        .pcScreen()
        .pcConfirm(isPresented: $confirmSignOut, title: "Sign out of PatternChess?", confirm: "Sign out", cancel: "Stay") {
            Task { await auth.signOut() }
        }
    }

    private var linkedUsername: String? {
        [app.profile?.lichessUsername, app.profile?.chesscomUsername].compactMap { $0 }.first { !$0.isEmpty }
    }

    private func pick(_ platform: ChessPlatform, _ player: PlayerLookup) async -> String? {
        store.begin(platform, player)
        self.platform = platform
        saveError = nil
        self.player = player
        return nil
    }

    /// The username and the picked time controls go on the profile; the import starts with the questions.
    private func saveTimeControls(_ player: PlayerLookup) async {
        guard let s = store.state else { return }
        saving = true
        saveError = nil
        let tcs = OnboardingPicks.importTimeControls(platform, s.picked)
        let message = await ChessAccounts.save(platform, player, app: app, extra: ImportDefaults.onboardingPatch(timeControls: tcs))
        saving = false
        if let message {
            saveError = message
            return
        }
        Analytics.capture("onboarding_answered", ["step": "tc", "time_controls": s.picked.map(\.rawValue), "flow": "ios"])
        store.update {
            $0.started = true
            $0.step = OnboardingPicks.stepAfterTimeControls($0.ratings, $0.picked)
        }
    }

    /// Back to the username step: the games this scan added belong to someone
    /// else, so they go (with their positions), and the next name starts fresh.
    private func unlink() async {
        store.clear()
        player = nil
        let ids = await sync.stop()
        if !ids.isEmpty { try? await API.deleteGames(ids: ids) }
        await app.update([
            .chesscomUsername: nil, .lichessUsername: nil,
            .lastSyncedChesscomAt: nil, .lastSyncedLichessAt: nil,
        ])
        await app.reloadProfile()
    }
}

/// Scan → results, or the reason there is nothing to show. Guests and new
/// accounts run the same screens around it.
struct FirstScanFlow: View {
    var onStart: (_ leadId: String) -> Void
    /// Nothing to train yet, go on anyway.
    var onSkip: () -> Void
    var skipTitle = "Open the app"
    var cleanMessage = "We didn't find a big enough mistake in your recent games. New games are checked as you play them."
    var onChangeUsername: () -> Void
    /// After the questions: open training on the first position as soon as
    /// it's in (the web's FirstImportScreen), with no results screen.
    var autoStart = false
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    @State private var scan = FirstScan()
    @State private var lead: BlunderRow?
    @State private var confirmChange = false
    @State private var attempt = 0

    var body: some View {
        VStack(spacing: 0) {
            OnboardingHeader(
                step: autoStart ? OnboardingHeader.steps : lead == nil ? 2 : 3,
                total: autoStart ? OnboardingHeader.steps : 4,
                trailing: ("Not you?", "onboarding-not-you", { confirmChange = true })
            )
            if let lead {
                ResultsStep(lead: lead, rows: scan.rows) {
                    if app.isGuestAccount {
                        Analytics.capture("guest_results_started", ["found": sync.blundersFound, "games": sync.gamesAnalyzed])
                    }
                    onStart(lead.id)
                }
                .transition(.move(edge: .trailing))
            } else {
                switch scan.state {
                case .scanning, .ready:
                    ScanStep(ready: scan.state == .ready, onContinue: showResults)
                case .failed:
                    PCEmptyState(
                        title: "The scan stopped",
                        message: sync.phase == .failed ? sync.statusLine : "We couldn't load your positions. Check your connection.",
                        icon: .offline, actionTitle: "Try again", action: retry
                    )
                case .noGames:
                    PCEmptyState(
                        title: "No games to check",
                        message: "We found no recent standard games for \(username). Variants and games against computers don't count.",
                        icon: .games, actionTitle: "Use another username", action: onChangeUsername
                    )
                    skip
                case .clean:
                    PCEmptyState(title: "No big blunders found", message: cleanMessage, icon: .clean, actionTitle: skipTitle, action: onSkip)
                }
            }
        }
        .animation(.easeInOut(duration: 0.25), value: lead?.id)
        .pcScreen()
        .onChange(of: scan.state, initial: true) { _, state in
            if autoStart, state == .ready, let first = scan.lead { onStart(first.id) }
        }
        .task(id: attempt) {
            if !sync.running, sync.phase == .idle || attempt > 0 {
                sync.start(app: app, analyzeLimit: SyncCoordinator.firstSyncGames)
            }
            await scan.watch(sync: sync, knownGames: app.gameCount ?? 0, onReady: reportReady)
        }
        .pcConfirm(
            isPresented: $confirmChange, title: "Use another username?",
            message: "The games and positions found so far are deleted.",
            confirm: "Start over", cancel: "Keep this one", action: onChangeUsername
        )
    }

    private var skip: some View {
        Button(skipTitle, action: onSkip)
            .buttonStyle(.pcSecondary)
            .padding(20)
            .accessibilityIdentifier("scan-skip")
    }

    private var username: String {
        let names = [app.profile?.chesscomUsername, app.profile?.lichessUsername].compactMap { $0 }.filter { !$0.isEmpty }
        return names.joined(separator: " and ")
    }

    private func showResults() {
        lead = scan.lead
        if app.isGuestAccount {
            Analytics.capture("guest_results_shown", ["found": sync.blundersFound, "games": sync.gamesAnalyzed])
        }
    }

    private func retry() {
        scan.reset()
        attempt += 1
    }

    private func reportReady(_ input: FirstPosition.Input) {
        guard app.isGuestAccount else { return }
        let since = router.guestStart?.startedAt ?? sync.startedAt
        Analytics.capture("guest_first_position_ready", [
            "ms_since_start": since.map { Int(Date().timeIntervalSince($0) * 1000) } ?? -1,
            "games_analyzed": sync.gamesAnalyzed,
            "top_swing": input.maxSwing,
        ])
    }
}

/// Writing a chess username to the profile, with what comes with it.
@MainActor
enum ChessAccounts {
    /// Saves the name; returns a message when it didn't work. The first one
    /// also sets the drill help for the player's rating (FeedbackDefaults).
    static func save(
        _ platform: ChessPlatform, _ player: PlayerLookup, app: AppModel, extra: [ProfileField: RPCValue?] = [:]
    ) async -> String? {
        var patch: [ProfileField: RPCValue?] = [platform.profileField: .string(player.username)]
        patch.merge(extra) { _, new in new }
        // Another player's games: read them from the start, not from the last sync.
        let before = platform == .chesscom ? app.profile?.chesscomUsername : app.profile?.lichessUsername
        if before?.lowercased() != player.username.lowercased() {
            patch[platform == .chesscom ? .lastSyncedChesscomAt : .lastSyncedLichessAt] = .some(nil)
        }
        let key = app.profile.map { FeedbackDefaults.appliedKey($0.id) }
        let rating = FeedbackDefaults.rating(fromPerfs: player.perfs)
        let setsHelp = key.map { !UserDefaults.standard.bool(forKey: $0) } ?? false
        if setsHelp, let rating { patch.merge(FeedbackDefaults.forRating(rating).patch) { _, new in new } }
        do {
            let updated = try await API.updateProfile(patch)
            if let key, rating != nil { UserDefaults.standard.set(true, forKey: key) }
            if let updated { app.apply(profile: updated) } else { await app.refresh() }
            return nil
        } catch {
            return "We couldn't save your username. \(PCErrorState.message(error))"
        }
    }
}
