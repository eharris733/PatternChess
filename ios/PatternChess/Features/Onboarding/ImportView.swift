import SwiftUI

/// Onboarding step 2 (src/components/OnboardingImport.tsx): import with live
/// progress, analysis on the phone, the first position as soon as one is
/// found, and the daily commitment. Only real progress, never a staged one.
struct ImportView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    var onFinish: () -> Void = {}

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                BrandLockup(size: 20).padding(.top, 12)
                Text(headline)
                    .font(PCFont.headingXL)
                    .foregroundStyle(PC.ink)
                Text("We're importing your last 200 games and finding the blunders you'll train against. Your first position is usually ready in a minute or two, and the rest keep arriving while you train.")
                    .font(PCFont.body)
                    .foregroundStyle(PC.ink)

                if sync.running || sync.phase == .idle {
                    ScanBoardView()
                }

                VStack(alignment: .leading, spacing: 14) {
                    StepRow(title: "Importing games", detail: importDetail, state: importState)
                    StepRow(title: "Hunting for blunders", detail: huntDetail, state: huntState)
                }
                .pcCard()
                .accessibilityIdentifier("import-progress")

                if let id = sync.firstBlunderId {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Your first position is ready").font(PCFont.headingLG)
                        Text("You missed something in one of your games. Can you find it now?").font(PCFont.body)
                        Button("Solve it now") { router.startDrill(.positions([id]), app: app) }
                            .buttonStyle(.pcPrimary)
                            .accessibilityIdentifier("solve-first")
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard()
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("How much will you commit each day?").font(PCFont.headingMD)
                    Text("Your daily plan follows this. Change it any time in your account.").font(PCFont.small)
                    CommitmentPicker()
                }
                .foregroundStyle(PC.ink)
                .pcCard(shadow: false)

                FeedbackHelpCard(gamesImported: sync.phase == .analyzing || sync.phase == .done)

                if sync.phase == .failed {
                    Text(sync.statusLine).font(PCFont.small).foregroundStyle(PC.incorrect)
                    Button("Try again") { sync.start(app: app) }.buttonStyle(.pcSecondary)
                }

                Button("Start today's plan", action: onFinish)
                    .buttonStyle(.pcPrimary)
                    .disabled(!canStart)
                    .accessibilityIdentifier("start-plan")
                if sync.running && canStart {
                    Text("More fuel on the way: we're still analyzing.").font(PCFont.small).foregroundStyle(PC.ink)
                }
            }
            .padding(20)
        }
        .pcScreen()
        .task {
            if sync.phase == .idle { sync.start(app: app) }
        }
    }

    private var canStart: Bool { sync.blundersFound > 0 || sync.phase == .done || sync.phase == .failed }

    private var headline: String {
        sync.blundersFound > 0 ? "\(sync.blundersFound) blunder\(sync.blundersFound == 1 ? "" : "s") found" : "Building your plan"
    }

    private var importState: StepRow.State {
        switch sync.phase {
        case .idle, .importing: .active
        case .failed where sync.newGames == 0: .failed
        default: .done
        }
    }

    private var importDetail: String {
        sync.phase == .importing || sync.phase == .idle ? sync.importProgress.line : "\(sync.newGames) games imported"
    }

    private var huntState: StepRow.State {
        switch sync.phase {
        case .analyzing: .active
        case .done: .done
        default: .waiting
        }
    }

    private var huntDetail: String {
        let found = sync.blundersFound
        let foundLine = found == 1 ? "1 blunder found so far" : "\(found) blunders found so far"
        guard let a = sync.analysis, sync.phase == .analyzing else {
            return sync.phase == .done ? (found == 1 ? "1 blunder found" : "\(found) blunders found") : "Waiting for games"
        }
        return "Game \(min(a.gameIndex + 1, a.gamesTotal)) of \(a.gamesTotal) · \(foundLine)"
    }
}

private struct StepRow: View {
    enum State { case waiting, active, done, failed }
    let title: String
    let detail: String
    let state: State

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ZStack {
                switch state {
                case .done: Image(systemName: "checkmark").foregroundStyle(.white)
                case .active: PCLoader(size: 16)
                case .failed: Image(systemName: "exclamationmark").foregroundStyle(.white)
                case .waiting: EmptyView()
                }
            }
            .frame(width: 26, height: 26)
            .background(state == .done ? PC.correct : state == .failed ? PC.incorrect : PC.surface3)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(PCFont.headingMD)
                Text(detail).font(PCFont.mono(12))
            }
            .foregroundStyle(PC.ink)
            .opacity(state == .waiting ? 0.6 : 1)
        }
    }
}

/// Onboarding: the drill feedback defaults by rating (FeedbackDefaults, ports
/// src/components/OnboardingFeedbackHelp.tsx). The connect step sets them from
/// the account lookup; without a rating there, the imported games decide once
/// they're in. One switch for all three prefs, with a line saying what it does.
struct FeedbackHelpCard: View {
    var gamesImported: Bool
    @Environment(AppModel.self) private var app
    @State private var rating: Int?

    var body: some View {
        let on = helpOn
        VStack(alignment: .leading, spacing: 8) {
            PCToggleRow(title: "Help after a miss", isOn: Binding(get: { on }, set: { write(FeedbackDefaults.forHelp($0)) }))
                .accessibilityIdentifier("feedback-help")
            Text(line(on: on)).font(PCFont.small).foregroundStyle(PC.ink)
        }
        .pcCard(shadow: false)
        .task(id: gamesImported) { await applyFromGames() }
    }

    private var helpOn: Bool {
        FeedbackDefaults.Prefs(
            autoplayRefutation: app.profile?.autoplayRefutation ?? true,
            showAnswerOnMiss: app.profile?.showAnswerOnMiss ?? false,
            revealBeforeSolve: app.profile?.revealBeforeSolve ?? false
        ).helpOn
    }

    private func line(on: Bool) -> String {
        let t = FeedbackDefaults.helpRatingThreshold
        if let rating, on == (rating < t) {
            return on
                ? "Under \(t): after a miss we replay the refutation and show the answer. Change it any time in settings."
                : "\(t) and up: after a miss you try again on your own, with no replay or answer. Change it any time in settings."
        }
        return on
            ? "After a miss we replay the refutation and show the answer. Change it any time in settings."
            : "After a miss you try again on your own, with no replay or answer. Change it any time in settings."
    }

    private var appliedKey: String? { app.profile.map { FeedbackDefaults.appliedKey($0.id) } }

    private func write(_ prefs: FeedbackDefaults.Prefs) {
        if let appliedKey { UserDefaults.standard.set(true, forKey: appliedKey) }
        Haptics.select()
        Task { await app.update(prefs.patch) }
    }

    /// Once per account, after the import: the games' rating decides unless
    /// the connect step (or the player) already did.
    private func applyFromGames() async {
        guard gamesImported, let appliedKey else { return }
        let rows = (try? await API.allGameStatRows()) ?? []
        rating = FeedbackDefaults.rating(fromGames: rows.map { ($0.timeControl, $0.userRating, $0.rated) })
        guard let rating, !UserDefaults.standard.bool(forKey: appliedKey) else { return }
        UserDefaults.standard.set(true, forKey: appliedKey)
        await app.update(FeedbackDefaults.forRating(rating).patch)
    }
}
