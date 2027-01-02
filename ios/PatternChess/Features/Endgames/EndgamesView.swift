import SwiftUI

/// The Endgames screens (EndgamesRoute): the list of endings by theme, one
/// ending, its lesson, and the play-out over them. It always opens on the
/// list, never straight into a game; a plan run opens it on "Choose an
/// ending", and the ending you pick starts what today's step still needs.
/// Brings its own top bars. Reads `AppModel` from the environment.
struct EndgamesView: View {
    /// Opened as the plan's Endgames step.
    private let planRun: Bool
    private let onClose: () -> Void
    /// The ending another screen opened this on.
    private let openedOn: EndgameTheme?

    init(planRun: Bool = false, theme: EndgameTheme? = nil, onClose: @escaping () -> Void = {}) {
        self.planRun = planRun
        self.onClose = onClose
        openedOn = theme
        _path = State(initialValue: theme.map { [.theme($0)] } ?? [])
    }

    private enum Route: Hashable { case theme(EndgameTheme), lesson(EndgameTheme) }

    struct PlayoutRun: Identifiable {
        let id = UUID()
        var scenarios: [EndgameScenarioRow]
        /// Plan run: play-outs today's step still needs.
        var planNeeded: Int?
        /// "Start" on Due today: Next due walks the run.
        var review = false
        /// The first play-out ever: the bubble over the board.
        var intro = false
    }

    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    @State private var model = EndgamesModel()
    @State private var path: [Route] = []
    @State private var run: PlayoutRun?
    @State private var showPaywall = false
    /// The plan run's choice has been made.
    @State private var chosen = false
    /// The play-out came from an ending's lesson ("Now practice it").
    @State private var fromLesson = false
    /// Changes to bring the list back to its top.
    @State private var listVisit = 0

    private var userId: String? {
        #if DEBUG
        if EndgamesFixture.active { return EndgamesFixture.userId }
        #endif
        return app.profile?.id
    }

    var body: some View {
        NavigationStack(path: $path) {
            root
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .theme(let theme): themeScreen(theme)
                    case .lesson(let theme): lessonScreen(theme)
                    }
                }
        }
        .task {
            model.setUser(userId)
            if model.own == nil { await model.load() }
            await verifyStarts()
            await model.backfillRecord()
        }
        .onChange(of: userId) { model.setUser(userId) }
        .fullScreenCover(item: $run) { run in
            EndgamePlayoutView(
                run: run.scenarios, visit: model.visit, planNeeded: run.planNeeded, review: run.review, intro: run.intro,
                rating: model.playerRating, opponent: model.opponent,
                isLocked: { locked },
                onPick: { model.choose($0) },
                onResult: { model.merge([$0]) },
                onClose: { closed(run) }
            )
            .environment(app)
            .environment(router)
        }
        .sheet(isPresented: $showPaywall) { PaywallView(reason: .dailyLimit(.endgames)) }
    }

    // MARK: Today

    /// Endgames played today, practice ones too.
    private var playedToday: Int {
        let here = model.all.filter { EndgameQueue.playedToday($0, tz: app.tz) }.count
        return max(here, app.quota.endgames.used)
    }

    /// A free player has played today's endgames.
    private var locked: Bool {
        let q = app.quota.endgames
        return q.locked || (!q.pending && q.remaining != nil && playedToday >= q.limit)
    }

    private var goal: Int { app.plan.endgamesGoal }
    private var needed: Int { max(0, goal - max(playedToday, app.plan.playoutsToday)) }
    /// A plan run starts with a choice; a step that needs nothing more is the ordinary list.
    private var choosing: Bool { planRun && !chosen && needed > 0 }

    // MARK: Starting

    private func begin(_ scenarios: [EndgameScenarioRow], review: Bool = false) {
        guard let first = scenarios.first else { return }
        if locked { showPaywall = true; return }
        let plan = choosing ? needed : nil
        let intro = EndgamesIntro.pending(userId: userId) && EndgameQueue.playable(first)
        if intro { EndgamesIntro.finish(userId: userId) }
        chosen = true
        run = PlayoutRun(scenarios: scenarios, planNeeded: plan, review: review && plan == nil, intro: intro)
    }

    /// `playFrom`: one ending; on a plan run, the rest of its kind after it.
    private func play(_ s: EndgameScenarioRow) {
        begin(choosing ? EndgameQueue.run(from: s, in: model.entry(EndgameTheme.of(s)), tz: app.tz) : [s])
    }

    /// Back from the board. A plan run that ran out of its kind before the
    /// step was done (a named ending has one position) goes back to the choice.
    private func closed(_ run: PlayoutRun) {
        if let planned = run.planNeeded {
            chosen = false
            if needed > 0, needed < planned {
                path = []
                listVisit += 1
            }
        } else if !fromLesson, case .theme(let theme)? = path.last {
            // Back to where the visit began: the screen that opened this ending, else the list.
            if path.count == 1, theme == openedOn { onClose() } else { pop() }
        }
        fromLesson = false
        Task { await model.load() }
    }

    /// Re-check new starts on the phone (the web's verifier) while the screen
    /// is open and nothing else needs the engine, then refresh the list.
    private func verifyStarts() async {
        #if DEBUG
        if EndgamesFixture.active { return }
        #endif
        guard let all = try? await API.endgameScenarios(),
              all.contains(where: { $0.verifiedAt == nil && $0.retiredAt == nil }) else { return }
        let changed = await EndgameScenarioStore.shared.verify(all) {
            // A lesson's board asks the engine too.
            run != nil || path.contains { if case .lesson = $0 { true } else { false } }
                || sync.phase == .importing || sync.phase == .analyzing
        }
        if changed, run == nil { await model.reloadOwn() }
    }

    // MARK: Screens

    private var root: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Endgames", icon: .endgames, leading: .close, onLeading: onClose)
            if model.own != nil {
                list
            } else if let error = model.loadError {
                PCErrorState(title: "Couldn't load your endgames", error: error) { Task { await model.load() } }
            } else {
                ScrollView { SkeletonCards(count: 5, height: 110).padding(16) }
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    private func themeScreen(_ theme: EndgameTheme) -> some View {
        EndgameThemeScreen(
            theme: theme, model: model, locked: locked,
            course: app.courses.courses.first { $0.topic.type == "phase" && $0.topic.endgameType == theme.type.rawValue },
            onBack: pop,
            onOpen: { path.append(.theme($0)) },
            onLesson: { path.append(.lesson(theme)) },
            onCourse: { router.openCourses(slug: $0.slug) },
            onPlay: play
        )
    }

    private func lessonScreen(_ theme: EndgameTheme) -> some View {
        EndgameLessonScreen(
            theme: theme, autoplay: app.profile?.autoplayRefutation ?? true,
            onBack: pop,
            onLearned: { model.markLearned(theme) },
            onPractice: {
                pop()
                if let s = model.entry(theme)?.namedPosition { fromLesson = true; play(s) }
            }
        )
    }

    private func pop() { if !path.isEmpty { path.removeLast() } }

    private var list: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(choosing ? EGCopy.choose : EGCopy.pageTitle)
                        .font(PCFont.headingXL)
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("endgames-title")
                    if choosing {
                        Text(EGCopy.chooseCount(done: goal - needed, goal: goal)).font(PCFont.bodyStrong)
                            .accessibilityIdentifier("endgames-choose-count")
                    }
                }
                .foregroundStyle(PC.ink)

                if let opponent = model.opponent {
                    OpponentPicker(opponent: opponent, defaultOpponent: model.defaultOpponent, rating: model.playerRating) {
                        model.choose($0)
                    }
                }
                if locked { limitBanner }
                dueCard
                if (app.gameCount ?? 1) == 0 { noGamesCard }
                EndgameThemeList(model: model) { path.append(.theme($0)) }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .id(listVisit)
        .refreshable { await model.load() }
        .accessibilityIdentifier("endgames-list")
    }

    @ViewBuilder private var dueCard: some View {
        let due = EndgameQueue.due(model.all)
        let soonest = EndgameQueue.soonest(model.all)
        if let next = due.first {
            dueBox(title: "Due today: \(due.count)", detail: model.describe(next)
                + (model.opponent.map { " · against \($0.bot.name) (\($0.strength))" } ?? "")) {
                Button { begin(due, review: true) } label: { startLabel("Start") }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("review-due")
            }
        } else if let soonest, let date = soonest.nextDrillDate {
            dueBox(title: nil, detail: "Next: \(model.describe(soonest)) · back on \(EGCopy.shortDate(date))") {
                Button { play(soonest) } label: { startLabel("Practice") }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("practice-next")
            }
        }
    }

    private func dueBox(title: String?, detail: String, @ViewBuilder button: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                if let title { Text(title).font(PCFont.headingMD) }
                Text(detail)
                    .font(title == nil ? PCFont.bodyStrong : PCFont.body)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("endgames-due-next")
            }
            button()
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .pcCard(padding: 14)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("endgames-due")
    }

    private func startLabel(_ text: String) -> some View {
        HStack(spacing: 6) {
            if locked { Glyph(.lock, size: 14) }
            Text(text)
        }
    }

    private var noGamesCard: some View {
        PCEmptyState(title: "No games yet", message: EGCopy.noGames, icon: .games, actionTitle: "Connect an account") {
            router.endgames = nil
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(450))
                router.showAccount = true
            }
        }
    }

    private var limitBanner: some View {
        HStack(spacing: 12) {
            Icon(.lock, size: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text("Today's endgames: done").font(PCFont.bodyStrong)
                if let resets = app.counts?.resetsAt { CountdownText(until: resets).font(PCFont.mono(13)) }
            }
            Spacer(minLength: 0)
            Button("Go unlimited") { showPaywall = true }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12)
    }
}
