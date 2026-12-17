import SwiftUI

/// A guest account (typed a username, no sign-up yet): set the username and
/// time controls, ask the rest of the onboarding questions while the phone
/// scans, show the plan, drill, and after
/// `DailyLimit.guestFreePositions` the sign-up wall. Signing up moves
/// everything onto the real account (functions/_shared/guestMerge.ts).
struct GuestTrainingRoot: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    @Environment(AuthStore.self) private var auth

    enum Stage: Equatable { case settingUp, questions, scanning, training, failed }

    @State private var stage: Stage = .settingUp
    @State private var setupError: Error?
    @State private var leadId: String?
    /// How each free position went, first to last. Kept on the phone, so a
    /// relaunched guest's score still adds up.
    @State private var results: [Bool] = []
    @State private var attempted = 0
    @State private var solvedThisSession = 0
    @State private var wall: Wall?

    struct Wall: Identifiable, Equatable {
        /// The session is over: no close button.
        var final: Bool
        var id: Bool { final }
    }

    private var solved: Int { results.filter { $0 }.count }
    private var resultsKey: String { "pc:guest-results:\(auth.user?.id ?? "")" }

    var body: some View {
        VStack(spacing: 0) {
            switch stage {
            case .settingUp:
                OnboardingHeader(step: (OnboardingStore.shared.state?.step ?? .target).headerIndex)
                PCLoadingFill(label: "Getting your games…")
            case .questions:
                OnboardingQuestions(
                    onStart: { id in
                        leadId = id
                        stage = .training
                    },
                    onWait: { stage = .scanning },
                    onChangeUsername: startOver
                )
            case .scanning:
                FirstScanFlow(
                    onStart: { id in
                        leadId = id
                        stage = .training
                    },
                    onSkip: { wall = Wall(final: false) },
                    skipTitle: "Sign up free",
                    cleanMessage: "We didn't find a big enough mistake in your recent games. Sign up free and new games are checked as you play them.",
                    onChangeUsername: startOver,
                    autoStart: OnboardingStore.shared.state?.finished == true
                )
            case .training:
                GuestTopBar(results: results, attempted: attempted, onSave: { wall = Wall(final: false) })
                NavigationStack {
                    DrillView(focus: .due, lead: leadId, guest: .init(
                        onProgress: record,
                        onWall: { if wall?.final != true { wall = Wall(final: true) } }
                    ))
                }
            case .failed:
                PCErrorState(title: "We couldn't save your username", error: setupError) { Task { await setUp() } }
            }
        }
        .pcScreen()
        .task { await setUp() }
        .sheet(item: $wall) { w in
            GuestSignupWall(
                final: w.final, results: results, attempted: attempted,
                waiting: max(sync.blundersFound - attempted, app.counts?.dueTrain ?? 0),
                analyzing: sync.running,
                planTarget: OnboardingStore.shared.targetLine,
                onStartOver: startOver
            )
            .environment(auth)
            .interactiveDismissDisabled(w.final)
        }
    }

    private func startOver() {
        wall = nil
        OnboardingStore.shared.clear()
        Task {
            _ = await sync.stop()
            UserDefaults.standard.removeObject(forKey: resultsKey)
            router.askUsername = true
            await auth.endGuest()
        }
    }

    /// Called as a position is answered: one more box, green or red.
    private func record(_ nowAttempted: Int, _ sessionSolved: Int) {
        if nowAttempted > max(attempted, results.count) {
            results.append(sessionSolved > solvedThisSession)
            UserDefaults.standard.set(results, forKey: resultsKey)
        }
        attempted = nowAttempted
        solvedThisSession = sessionSolved
        auth.guestProgress = (attempted, solved)
    }

    /// The username goes on the guest's profile, then the first import starts.
    /// A guest that already has one (app relaunched) just scans on.
    private func setUp() async {
        guard stage == .settingUp || stage == .failed else { return }
        stage = .settingUp
        results = (UserDefaults.standard.array(forKey: resultsKey) as? [Bool]) ?? []
        if !app.hasLinkedAccount {
            guard let start = router.guestStart else {
                // A guest with no username (the app quit mid-way): start over.
                await auth.endGuest()
                return
            }
            var patch: [ProfileField: RPCValue?] = [
                start.platform.profileField: .string(start.username), start.platform.other.profileField: nil,
            ]
            // The time controls picked in onboarding (the defaults without them).
            let onboarding = OnboardingStore.shared
            let picked = onboarding.inProgress(for: start.username) ? onboarding.state?.picked ?? [] : []
            patch.merge(ImportDefaults.onboardingPatch(timeControls: OnboardingPicks.importTimeControls(start.platform, picked))) { _, new in new }
            if let rating = FeedbackDefaults.rating(fromPerfs: start.perfs), let id = app.profile?.id {
                patch.merge(FeedbackDefaults.forRating(rating).patch) { _, new in new }
                UserDefaults.standard.set(true, forKey: FeedbackDefaults.appliedKey(id))
            }
            do {
                if let updated = try await API.updateProfile(patch) { app.apply(profile: updated) } else { await app.refresh() }
            } catch {
                setupError = error
                stage = .failed
                return
            }
        }
        // Still answering the questions (or the app was closed mid-way).
        let username = [app.profile?.lichessUsername, app.profile?.chesscomUsername].compactMap { $0 }.first { !$0.isEmpty }
        if OnboardingStore.shared.inProgress(for: username), results.isEmpty {
            stage = .questions
            return
        }
        // Already drilling before the app was closed: pick up there.
        if let used = app.counts?.positionsToday, used > 0 || !results.isEmpty {
            attempted = max(used, results.count)
            auth.guestProgress = (attempted, solved)
            if sync.phase == .idle { sync.start(app: app, analyzeLimit: SyncCoordinator.firstSyncGames) }
            stage = .training
            return
        }
        stage = .scanning
    }
}

/// Over a guest's drill: five boxes that fill as they go, and Save.
private struct GuestTopBar: View {
    var results: [Bool]
    var attempted: Int
    var onSave: () -> Void

    var body: some View {
        HStack(spacing: 14) {
            BrandMark(size: 28)
            StepProgress(
                done: max(attempted, results.count), total: DailyLimit.guestFreePositions,
                // Without a result for each one, plain gold.
                results: results.count >= attempted ? results : nil
            )
            .accessibilityElement()
            .accessibilityLabel("\(attempted) of \(DailyLimit.guestFreePositions) free positions")
            .accessibilityIdentifier("guest-count")
            Button("Save", action: onSave)
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .accessibilityLabel("Save progress")
                .accessibilityIdentifier("guest-save")
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 6)
        .overlay(alignment: .bottom) { Rectangle().fill(PC.ink).frame(height: PC.border) }
    }
}
