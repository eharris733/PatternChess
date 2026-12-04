import SwiftUI

/// A guest account (typed a username on GuestStartView, no sign-up yet): set
/// the username, import + analyze on the phone (pipelined first import), show
/// the first position as soon as a good one is in (FirstPosition), drill, and
/// after `DailyLimit.guestFreePositions` the sign-up wall. Signing up moves
/// everything onto the real account (functions/_shared/guestMerge.ts).
struct GuestTrainingRoot: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    @Environment(AuthStore.self) private var auth

    enum Stage: Equatable { case settingUp, importing, training, empty, failed(String) }

    @State private var stage: Stage = .settingUp
    @State private var firstSeenAt: Date?
    @State private var attempted = 0
    @State private var solved = 0
    @State private var wall: Wall?
    @State private var confirmEnd = false

    struct Wall: Identifiable, Equatable {
        /// The session is over: no close button.
        var final: Bool
        var id: Bool { final }
    }

    var body: some View {
        VStack(spacing: 0) {
            GuestTopBar(
                used: attempted,
                onSave: { wall = Wall(final: false) },
                onNotYou: { confirmEnd = true }
            )
            switch stage {
            case .settingUp, .importing:
                FirstImportScreen()
            case .training:
                NavigationStack {
                    DrillView(focus: .due, guest: .init(
                        onProgress: { a, s in
                            attempted = a
                            solved = s
                            auth.guestProgress = (a, s)
                        },
                        onWall: { if wall?.final != true { wall = Wall(final: true) } }
                    ))
                }
            case .empty:
                PCEmptyState(
                    title: "No positions to train yet",
                    message: "We didn't find a big enough mistake in your recent games. Sign up free and new games are checked as you play them.",
                    systemImage: "magnifyingglass"
                )
                Button("Sign up free") { wall = Wall(final: false) }
                    .buttonStyle(.pcPrimary)
                    .padding(20)
            case .failed(let message):
                VStack(spacing: 14) {
                    Spacer()
                    Text(message).font(PCFont.body).multilineTextAlignment(.center)
                    Button("Try again") { Task { await setUp() } }.buttonStyle(.pcPrimary)
                    Spacer()
                }
                .foregroundStyle(PC.ink)
                .padding(24)
            }
        }
        .pcScreen()
        .task { await setUp() }
        .task(id: stage) { await watchForFirstPosition() }
        .sheet(item: $wall) { w in
            GuestSignupWall(final: w.final, attempted: attempted, solved: solved, found: sync.blundersFound)
                .environment(auth)
                .interactiveDismissDisabled(w.final)
        }
        .confirmationDialog("Start over with another username?", isPresented: $confirmEnd, titleVisibility: .visible) {
            Button("Start over", role: .destructive) { Task { await auth.endGuest() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The games and positions found so far are deleted.")
        }
    }

    /// The username from GuestStartView goes on the guest's profile, then the
    /// first import starts. A guest that already has one (app relaunched) just syncs.
    private func setUp() async {
        switch stage {
        case .settingUp, .failed: stage = .settingUp
        default: return
        }
        if !app.hasLinkedAccount {
            guard let start = router.guestStart else {
                // A guest with no username (the app quit mid-way): start over.
                await auth.endGuest()
                return
            }
            let field: ProfileField = start.platform == .chesscom ? .chesscomUsername : .lichessUsername
            let other: ProfileField = start.platform == .chesscom ? .lichessUsername : .chesscomUsername
            var patch: [ProfileField: RPCValue?] = [field: .string(start.username), other: nil]
            patch.merge(ImportDefaults.guestPatch) { _, new in new }
            if let rating = FeedbackDefaults.rating(fromPerfs: start.perfs), let id = app.profile?.id {
                patch.merge(FeedbackDefaults.forRating(rating).patch) { _, new in new }
                UserDefaults.standard.set(true, forKey: FeedbackDefaults.appliedKey(id))
            }
            do {
                if let updated = try await API.updateProfile(patch) { app.apply(profile: updated) } else { await app.refresh() }
            } catch {
                stage = .failed("We couldn't save your username. Check your connection and try again.")
                return
            }
        }
        stage = .importing
        if sync.phase == .idle { sync.start(app: app, analyzeLimit: SyncCoordinator.firstSyncGames) }
    }

    /// Polls the due queue while importing until `FirstPosition.ready`.
    private func watchForFirstPosition() async {
        guard stage == .importing else { return }
        while !Task.isCancelled, stage == .importing {
            if let rows = try? await API.dueBlunders() {
                let tactics = rows.filter { $0.drillKind == .tactic }
                if !tactics.isEmpty, firstSeenAt == nil { firstSeenAt = Date() }
                let importDone = sync.phase == .done || sync.phase == .failed
                let input = FirstPosition.Input(
                    positions: tactics.count,
                    maxSwing: tactics.compactMap(\.evalSwing).max() ?? 0,
                    gamesAnalyzed: sync.gamesAnalyzed,
                    importDone: importDone,
                    sinceFirst: firstSeenAt.map { Date().timeIntervalSince($0) }
                )
                if FirstPosition.ready(input) {
                    let since = router.guestStart?.startedAt ?? sync.startedAt
                    Analytics.capture("guest_first_position_ready", [
                        "ms_since_start": since.map { Int(Date().timeIntervalSince($0) * 1000) } ?? -1,
                        "games_analyzed": sync.gamesAnalyzed,
                        "top_swing": input.maxSwing,
                    ])
                    stage = .training
                    return
                }
                if importDone, tactics.isEmpty {
                    stage = .empty
                    return
                }
            }
            try? await Task.sleep(for: .seconds(2))
        }
    }
}

/// The guest's top bar: brand, "N/5", Save progress, Not you?.
private struct GuestTopBar: View {
    var used: Int
    var onSave: () -> Void
    var onNotYou: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            BrandMark(size: 26)
            Text("\(min(used, DailyLimit.guestFreePositions))/\(DailyLimit.guestFreePositions)")
                .font(PCFont.mono(14, .semibold))
                .accessibilityLabel("\(used) of \(DailyLimit.guestFreePositions) free positions")
                .accessibilityIdentifier("guest-count")
            Spacer()
            Button("Not you?", action: onNotYou)
                .font(PCFont.mono(12, .medium))
                .accessibilityIdentifier("guest-not-you")
            Button("Save progress", action: onSave)
                .buttonStyle(.pc(.ink))
                .fixedSize()
                .accessibilityIdentifier("guest-save")
        }
        .foregroundStyle(PC.ink)
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .overlay(alignment: .bottom) { Rectangle().fill(PC.ink).frame(height: 1) }
    }
}
