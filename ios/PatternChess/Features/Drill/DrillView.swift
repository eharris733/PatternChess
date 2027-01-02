import SwiftUI

/// What a drill run trains (the web's `TrainingFocus`, trimmed).
enum DrillFocus: Hashable {
    case due                 // the main queue (no openings, like the Train step)
    case openings            // opening drills that are due
    case opening(OpeningPicks.Session) // one opening, picked or kept going
    case practiceAhead       // not-yet-due positions, soonest first
    case positions([String]) // specific ids (Vault, a game's mistakes)
    case motif(String)       // live tactic positions with this motif

    /// Runs on opening drills: the openings limit and end card apply.
    var isOpenings: Bool {
        switch self {
        case .openings, .opening: true
        default: false
        }
    }

    var quotaKind: QuotaKind { isOpenings ? .openings : .positions }

    var icon: PCIcon {
        switch self {
        case .openings, .opening: .openings
        case .practiceAhead: .ahead
        default: .train
        }
    }

    var title: String {
        switch self {
        case .due: "Blunders"
        case .openings, .opening: "Openings"
        case .practiceAhead: "Practice ahead"
        case .positions: "Your positions"
        case .motif(let m): (Labels.motif[m] ?? m)
        }
    }
}

/// What the drill panel reads besides the session: the player's opening
/// exits and games (opening drills: "In 3 games you played…", "Your games")
/// and each position's game (whose it is: "From your blitz game against…").
@MainActor
@Observable
final class DrillContext {
    private(set) var deviations: [OpeningDeviationRow]?
    private(set) var games: [String: GameRow]?
    /// Single games by id, looked up for the source line.
    private(set) var sources: [String: GameRow] = [:]
    private var asked = Set<String>()
    private var loadingDeviations = false
    private var loadingGames = false

    init(deviations: [OpeningDeviationRow]? = nil, games: [GameRow]? = nil) {
        self.deviations = deviations
        self.games = games.map { Dictionary($0.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a }) }
    }

    func loadDeviations() async {
        guard deviations == nil, !loadingDeviations else { return }
        loadingDeviations = true
        deviations = (try? await API.openingDeviations()) ?? []
        loadingDeviations = false
    }

    func loadGames() async {
        guard games == nil, !loadingGames else { return }
        loadingGames = true
        let rows = (try? await API.games()) ?? []
        games = Dictionary(rows.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        loadingGames = false
    }

    /// The position's game, once known.
    func game(for item: BlunderRow) -> GameRow? {
        item.gameId.flatMap { sources[$0] ?? games?[$0] }
    }

    /// Looks up a position's game (once); false when there is none.
    func loadGame(for item: BlunderRow) async {
        guard let id = item.gameId, sources[id] == nil, games?[id] == nil, asked.insert(id).inserted else { return }
        if let row = try? await API.game(id: id) { sources[id] = row } else { asked.remove(id) }
    }

    /// "From your blitz game against magnus, Dec 3."
    func source(for item: BlunderRow) -> String? {
        game(for: item).flatMap { DrillCopy.source(opponent: $0.opponent, playedAt: $0.playedDate, timeControl: $0.timeControl) }
    }

    func opponent(for item: BlunderRow) -> String? {
        game(for: item)?.opponent.flatMap { $0.isEmpty || $0 == "?" ? nil : $0 }
    }

    /// Opening drill id → the games that left theory with its move.
    var exitGames: [String: Int] {
        var out: [String: Int] = [:]
        for d in deviations ?? [] where d.status == "user_left" {
            if let id = d.blunderId { out[id, default: 0] += 1 }
        }
        return out
    }

    /// `positionGameIds`: the drill's own game plus every game whose theory
    /// exit was from the same position, newest first.
    func positionGames(for item: BlunderRow) -> [GameRow] {
        guard let games else { return [] }
        let epd = ChessLogic.epd(item.fen)
        var ids = Set<String>()
        if let own = item.gameId { ids.insert(own) }
        for d in deviations ?? [] where d.fenBefore.map(ChessLogic.epd) == epd { ids.insert(d.gameId) }
        return ids.compactMap { games[$0] }
            .sorted { ($0.playedDate ?? .distantPast) > ($1.playedDate ?? .distantPast) }
    }
}

/// The drill screen: "Today's blunders" with "6 left" and a thin bar, whose
/// move it is and three tries, a full-width board, the panel under it, and
/// the action bar. In the Blunders tab (`embedded`) it has "Choose a focus"
/// in place of the close button.
struct DrillView: View {
    @State private var focus: DrillFocus
    /// Part of a plan run: the run stops at the step's goal, then moves on.
    @State private var planRun: Bool
    /// The campaign's tactics stop before this challenger.
    @State private var campaignStop: String?
    /// A guest account's session (GuestTrainingRoot): no header (the guest top
    /// bar has it), new positions join while the first import runs, and the end
    /// of the session is the sign-up wall instead of the summary.
    private let guest: GuestHooks?
    /// Open on this position (the one the results screen showed).
    private let lead: String?
    /// The Blunders tab: no close, "Choose a focus", "Back to Today" switches tab.
    private let embedded: Bool
    private let onChooseFocus: () -> Void
    /// The way back at the end of a session ("Back to Openings" from there).
    private let backLabel: String

    struct GuestHooks {
        /// Positions tried / solved so far, for the top bar and the wall.
        var onProgress: (_ attempted: Int, _ solved: Int) -> Void
        /// The session capped out or ran out of positions for good.
        var onWall: () -> Void
    }

    init(focus: DrillFocus, planRun: Bool = false, lead: String? = nil, campaignStop: String? = nil, guest: GuestHooks? = nil,
         embedded: Bool = false, backLabel: String = DrillCopy.backToToday, onChooseFocus: @escaping () -> Void = {}) {
        self.backLabel = backLabel
        _focus = State(initialValue: focus)
        _planRun = State(initialValue: planRun)
        _campaignStop = State(initialValue: campaignStop)
        self.lead = lead
        self.guest = guest
        self.embedded = embedded
        self.onChooseFocus = onChooseFocus
    }
    @Environment(SyncCoordinator.self) private var sync
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var session: DrillSession?
    @State private var recorder: LiveDrillRecorder?
    @State private var context = DrillContext()
    @State private var loadError: Error?
    /// Positions drilled since this screen opened, so "Keep training" moves on.
    @State private var seen = Set<String>()
    @State private var walkthrough = WalkthroughState()
    /// This session is what today's plan still asks for ("Today's blunders").
    @State private var today = false
    /// The opening tip is on screen (the first opening drill on this device).
    @State private var openingTip = false

    var body: some View {
        VStack(spacing: 0) {
            if guest == nil { header }
            if let session, guest != nil, session.phase == .complete {
                GuestSessionEnd(waiting: !guestDone(session))
            } else if let session {
                if session.phase == .complete {
                    DrillCompleteView(
                        session: session,
                        focus: focus,
                        planRun: planRun,
                        campaignStop: campaignStop,
                        embedded: embedded,
                        backLabel: backLabel,
                        onClose: close,
                        onRestart: restart,
                        onPlanStep: goToPlanStep
                    )
                } else {
                    DrillBody(session: session, context: context, extraArrows: walkthrough.arrows(session),
                              tip: walkthrough.current(session), showEvals: app.profile?.showEngineEvals ?? false,
                              openingTip: openingTip, onCloseOpeningTip: { openingTip = false })
                }
            } else if let loadError {
                PCErrorState(title: "Couldn't load your positions", error: loadError) {
                    self.loadError = nil
                    Task { await start() }
                }
            } else {
                PCLoadingFill()
            }
        }
        .pcScreen()
        .tutorialOverlay(session.flatMap { walkthrough.tip(for: $0) }, onNext: walkthrough.next, onSkip: walkthrough.close)
        .toolbar(.hidden, for: .navigationBar)
        .task { await start() }
        .task(id: guest != nil) { await followImport() }
        .onChange(of: session.map { "\($0.phase)|\($0.index)" }) {
            guard let session else { return }
            if session.phase == .complete, session.totalAttempted > 0, let campaignStop { Campaign.markDone(app.profile?.id, bot: campaignStop) }
            walkthrough.observe(session, context: context)
            updateOpeningTip(session)
        }
        .task(id: session?.current?.id) {
            // This position's game and the next one's, so its line is there at once.
            guard let session, !DrillView.seeded else { return }
            for item in session.items.dropFirst(session.index).prefix(2) where item.drillKind != .opening {
                await context.loadGame(for: item)
            }
        }
        .onChange(of: walkthrough.visible(session)) { _, visible in router.tutorialShowing = visible }
        .onDisappear { router.tutorialShowing = false }
        .onChange(of: session.map { "\($0.phase)|\($0.goalAttempted)|\($0.goalCorrect)|\($0.cappedOut)" }) {
            guard let guest, let session else { return }
            guest.onProgress(guestUsedBefore + session.goalAttempted, session.goalCorrect)
            if session.phase == .complete, guestDone(session) { guest.onWall() }
        }
        .onChange(of: sync.running) { _, running in
            // The import ended with the session waiting for positions: that's all of them.
            guard let guest, let session, !running, session.phase == .complete else { return }
            guest.onWall()
        }
        .onChange(of: router.drill == nil) { _, closed in
            // The Blunders tab under a drill that just closed: an untouched
            // session reloads, so it never offers what was just drilled.
            guard embedded, closed, let session, session.attemptedIds.isEmpty else { return }
            restart(focus, planRun: false)
        }
    }

    /// DEBUG fixture positions: their game ids don't exist anywhere.
    private static var seeded: Bool {
        #if DEBUG
        DrillFixture.items != nil
        #else
        false
        #endif
    }

    /// Shown from the first opening drill until it's answered or "Got it".
    private func updateOpeningTip(_ session: DrillSession) {
        let active = session.isOpening && [.introducing, .solving, .checking, .incorrect].contains(session.phase)
        if active, OpeningDrillTip.pending() {
            OpeningDrillTip.finish()
            openingTip = true
        } else if !active {
            openingTip = false
        }
    }

    /// Positions the guest tried before this session (today's count when it
    /// started; the live count also includes this session's).
    @State private var guestUsedBefore = 0

    /// A guest's session is over for good: the free positions are used, or
    /// the import is over and nothing is left to drill.
    private func guestDone(_ session: DrillSession) -> Bool {
        session.cappedOut || !sync.running
            || guestUsedBefore + session.goalAttempted >= DailyLimit.guestFreePositions
    }

    /// A guest's first import is still analyzing: every 4 s, add the new
    /// positions to the running session in showcase order (the web's
    /// TrainingRoute refetch + `mergeQueue`).
    private func followImport() async {
        guard guest != nil else { return }
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(4))
            guard sync.running || session?.phase == .complete else { continue }
            guard let session, let rows = try? await API.dueBlunders() else { continue }
            session.mergeQueue(rows.filter { $0.drillKind == .tactic }, rank: Showcase.order)
            if !sync.running, session.phase != .complete { return }
        }
    }

    private var header: some View {
        DrillHeader(
            session: session,
            title: campaignStop == nil ? focus.title : "Tactics stop",
            today: today,
            embedded: embedded,
            onClose: close,
            onChooseFocus: onChooseFocus,
            onDelete: deleteCurrent
        )
    }

    private func close() {
        Task { await recorder?.finish() }
        if embedded {
            router.tab = .today
            restart(.due, planRun: false)
        } else {
            dismiss()
        }
    }

    private func deleteCurrent() {
        guard let session, let item = session.current else { return }
        Task {
            do {
                try await API.deleteBlunder(id: item.id)
                if session.current?.id == item.id { session.removeCurrent() }
                Haptics.success()
                await app.refreshCounts()
            } catch {
                Haptics.error()
            }
        }
    }

    /// The plan run moves on: Train and Openings restart this screen in place,
    /// Endgames and lessons hand over to their own screens.
    private func goToPlanStep(_ step: PlanStepId) {
        let plan = app.plan
        switch step {
        case .train: restart(plan.practiceNext ? .practiceAhead : .due, planRun: true)
        case .openings: restart(.openings, planRun: true)
        case .endgames:
            Task { await recorder?.finish() }
            router.openEndgames(planRun: true)
        case .play:
            router.openPlanStep(.play, app: app)
        case .lesson:
            Task { await recorder?.finish() }
            router.openPlanStep(.lesson, app: app)
        }
    }

    /// "N more blunders" / "Practice ahead": a fresh run after the writes
    /// settle (the web remounts TrainingSession after flushTrainingWrites()).
    /// Keep training goes past the plan's ask, so it leaves the plan run.
    private func restart(_ next: DrillFocus) { restart(next, planRun: false) }

    private func restart(_ next: DrillFocus, planRun nextPlanRun: Bool) {
        Task {
            await recorder?.finish()
            seen.formUnion(session?.attemptedIds ?? [])
            planRun = nextPlanRun
            campaignStop = nil
            focus = next
            session = nil
            recorder = nil
            loadError = nil
            await start()
        }
    }

    private func start() async {
        guard session == nil else { return }
        do {
            let items = try await loadItems()
            app.gold.startSession()
            let recorder = LiveDrillRecorder(app: app)
            var live: DrillRecorder? = recorder
            #if DEBUG
            if DrillFixture.items != nil { live = nil }
            #endif
            let s = DrillSession(items: items, recorder: live)
            // Drill feedback prefs, same default as the web (useDrillFeedbackPrefs).
            s.autoplayRefutation = app.profile?.autoplayRefutation ?? true
            s.revealGameMove = app.profile?.revealBeforeSolve ?? false
            // Free daily limits (src/lib/dailyLimit.ts): stop before a position
            // of a kind that's used up today.
            let quota = app.quota
            today = guest == nil && planSized
            let startPositions = app.counts?.positionsToday ?? 0
            let startOpenings = app.counts?.openingReviewsToday ?? 0
            guestUsedBefore = startPositions
            s.moreMayCome = guest != nil
            if guest != nil { s.sessionCap = max(0, DailyLimit.guestFreePositions - startPositions) }
            s.shouldStopBeforeNext = { [weak s] next in
                guard !quota.unlimited, let s else { return false }
                if next.drillKind == .opening {
                    return startOpenings + (s.totalAttempted - s.goalAttempted) >= quota.openings.limit
                }
                return startPositions + s.goalAttempted >= quota.positions.limit
            }
            self.recorder = recorder
            self.session = s
            walkthrough.observe(s, context: context)
            updateOpeningTip(s)
            #if DEBUG
            if DrillFixture.items != nil {
                await DrillFixture.script(s, walkthrough: walkthrough)
                return
            }
            #endif
            if items.contains(where: { $0.drillKind == .opening }) {
                await context.loadDeviations()
                s.openingExitGames = context.exitGames
            }
        } catch {
            loadError = error
        }
    }

    /// The next positions due, skipping the ones just practiced (practice
    /// doesn't move a position's date, so they'd come straight back). Once all
    /// of them have been seen, around again.
    private func upcoming(kind: DrillKind? = nil, excludeKind: DrillKind? = nil) async throws -> [BlunderRow] {
        let rows = try await API.upcomingBlunders(kind: kind, excludeKind: excludeKind, limit: min(200, 10 + seen.count))
        let fresh = rows.filter { !seen.contains($0.id) }
        return Array((fresh.isEmpty ? rows : fresh).prefix(10))
    }

    /// Blunders opens on what today's plan still asks for; once that's done,
    /// on everything due. Every plan-run step is sized by the plan.
    private var planSized: Bool { planRun || (focus == .due && !app.plan.trainDone) }

    private func loadItems() async throws -> [BlunderRow] {
        #if DEBUG
        if let fixture = DrillFixture.items { return fixture }
        #endif
        let quota = app.quota
        var items: [BlunderRow]
        switch focus {
        case .due:
            // The Train step leaves opening drills to Openings; endgame play-outs
            // aren't on iOS yet, so those stay for the web.
            items = try await API.dueBlunders().filter { $0.drillKind == .tactic }
            // A plan run covers the whole step in one session: a due queue
            // shorter than the goal is topped up with what's due next.
            if planSized, guest == nil, items.count < (PlanRun.caps(openings: false, plan: app.plan).positions ?? 0) {
                let have = Set(items.map(\.id))
                items += try await upcoming(excludeKind: .opening).filter { $0.drillKind == .tactic && !have.contains($0.id) }
            }
            // A new player's first positions lead with their biggest swings
            // (src/lib/showcase.ts): only until 30 first-attempt positions.
            if Showcase.inShowcase(positionsTrained: app.totals?.positions) {
                items = Showcase.order(items)
            }
            if let lead, seen.isEmpty { items = Showcase.leadWith(items, ids: [lead]) }
        case .openings:
            items = try await openingItems()
        case .opening(let one):
            let rows = try await API.blundersByIds(one.ids).filter { $0.drillKind == .opening }
            items = one.ids.compactMap { id in rows.first { $0.id == id } }
        case .practiceAhead:
            items = try await upcoming(excludeKind: .opening).filter { $0.drillKind == .tactic }
        case .positions(let ids):
            items = try await API.blundersByIds(ids).filter { $0.drillKind != .endgame }
        case .motif(let motif):
            items = try await API.allLiveBlunders().filter { $0.drillKind == .tactic && ($0.motifs ?? []).contains(motif) }
            items.sort { ($0.nextDrillDate ?? .distantPast) < ($1.nextDrillDate ?? .distantPast) }
            items = Array(items.prefix(20))
        }
        // Free limits, and in a plan run what the step still needs today.
        let plan = PlanRun.caps(openings: focus.isOpenings, plan: app.plan)
        let freePositions = quota.unlimited ? nil : max(0, quota.positions.limit - quota.positions.used)
        let freeOpenings = quota.unlimited ? nil : max(0, quota.openings.limit - quota.openings.used)
        let positionsCap = PlanRun.minCap(freePositions, planSized && guest == nil ? plan.positions : nil)
        let openingsCap = PlanRun.minCap(freeOpenings, planRun ? plan.openings : nil)
        if positionsCap != nil || openingsCap != nil {
            let left = positionsCap ?? .max
            let openingsLeft = openingsCap ?? .max
            var positions = 0, openings = 0
            items = items.filter { item in
                if item.drillKind == .opening {
                    openings += 1
                    return openings <= openingsLeft
                }
                positions += 1
                return positions <= left
            }
        }
        return items
    }

    /// Opening drills due, or the soonest ones when none are (never a dead
    /// end). The plan's step leaves out the openings the player left out, puts
    /// the most-played first and never spends a review on one done today.
    private func openingItems() async throws -> [BlunderRow] {
        if !planRun {
            let due = try await API.drillsOfKind(.opening).filter { $0.isDue() }
            return due.isEmpty ? try await upcoming(kind: .opening) : due
        }
        let day = app.plan.today
        let tz = app.tz
        let fresh = { (d: BlunderRow) in d.lastDrilledDate.map { LocalDate.localDate(tz: tz, date: $0) != day } ?? true }
        let rows = try await API.drillsOfKind(.opening).filter { $0.isDue() && fresh($0) }
        // Due reviews first, then practice ahead, so one session covers the step.
        let have = Set(rows.map(\.id))
        let ahead = rows.count < (PlanRun.caps(openings: true, plan: app.plan).openings ?? 0)
            ? try await upcoming(kind: .opening).filter { fresh($0) && !have.contains($0.id) } : []
        let table = await OpeningTable.load(profile: app.profile)
        let focus = app.profile?.openingFocus
        return OpeningKey.planDrills(rows, focus: focus, games: table.gamesByKey)
            + OpeningKey.planDrills(ahead, focus: focus, games: table.gamesByKey)
    }
}

/// The first drill after onboarding as a tutorial over the screen
/// (src/components/training/DrillWalkthrough.tsx). Shown once (`DrillWalkthrough.key`).
@MainActor
@Observable
final class WalkthroughState {
    private let active: Bool
    private(set) var step = 0
    private(set) var closed = false
    private(set) var opponent: String?
    private var itemId: String?

    init(defaults: UserDefaults = .standard) { active = DrillWalkthrough.pending(defaults) }

    /// Starts on the first tactic position the player can solve, and uses the walkthrough up.
    func observe(_ session: DrillSession, context: DrillContext) {
        guard active, !closed, step == 0, session.phase == .solving, let item = session.current,
              item.drillKind == .tactic else { return }
        DrillWalkthrough.finish()
        itemId = item.id
        step = 1
        Task { @MainActor in
            await context.loadGame(for: item)
            self.opponent = context.opponent(for: item)
        }
    }

    func visible(_ session: DrillSession?) -> Bool {
        guard active, !closed, step > 0, let item = session?.current, item.id == itemId else { return false }
        return session?.phase == .solving
    }

    func current(_ session: DrillSession) -> DrillWalkthrough.Tip? {
        let tips = DrillWalkthrough.tips(reveal: session.revealGameMove)
        return visible(session) && step <= tips.count ? tips[step - 1] : nil
    }

    func tip(for session: DrillSession) -> TutorialTip? {
        guard let current = current(session) else { return nil }
        steps = DrillWalkthrough.tips(reveal: session.revealGameMove).count
        return TutorialTip(
            step: step,
            steps: steps,
            text: DrillWalkthrough.text(current, opponent: opponent, playedSan: session.playedSan ?? "", side: session.playerSide),
            id: "drill-walkthrough"
        )
    }

    /// The move that was played, in red, while its tip shows.
    func arrows(_ session: DrillSession) -> [BoardArrow] {
        guard current(session) == .played, let item = session.current,
              let m = UCIMove(DrillLine.normalize(item.playedMove)) else { return [] }
        return [BoardArrow(from: m.from, to: m.to, color: PC.incorrect.opacity(0.85))]
    }

    @ObservationIgnored private var steps = 4

    func next() {
        if step < steps { step += 1 } else { closed = true }
    }

    func close() { closed = true }
}

/// "Today's blunders", "6 left", the ⋯ menu and a thin bar (SessionCounter).
private struct DrillHeader: View {
    let session: DrillSession?
    let title: String
    let today: Bool
    let embedded: Bool
    let onClose: () -> Void
    let onChooseFocus: () -> Void
    let onDelete: () -> Void
    @State private var confirmDelete = false

    private var running: Bool { session.map { $0.phase != .complete } ?? false }

    private var heading: String {
        guard running, let session else { return title }
        return DrillCopy.title(opening: session.isOpening, today: today, returning: session.isReturning)
    }

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                if !embedded {
                    Button(action: onClose) {
                        Glyph(.close, size: 18)
                            .foregroundStyle(PC.ink)
                            .frame(width: PC.tap, height: PC.tap)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(PCRowButtonStyle())
                    .accessibilityLabel("Close")
                    .accessibilityIdentifier("drill-close")
                }
                Text(heading)
                    .font(PCFont.headingMD)
                    .foregroundStyle(PC.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .padding(.leading, embedded ? 10 : 0)
                    .accessibilityIdentifier("drill-title")
                if running, let session {
                    Text(DrillCopy.left(session.left))
                        .font(PCFont.mono(14, .semibold))
                        .monospacedDigit()
                        .foregroundStyle(PC.ink)
                        .fixedSize()
                        .accessibilityIdentifier("drill-counter")
                }
                Spacer(minLength: 4)
                if embedded {
                    Button("Choose a focus", action: onChooseFocus)
                        .font(PCFont.inter(14, .semibold, relativeTo: .subheadline))
                        .underline()
                        .foregroundStyle(PC.ink)
                        .frame(minHeight: PC.tap)
                        .accessibilityIdentifier("choose-focus")
                }
                if running, let item = session?.current {
                    DrillMenu(item: item, side: session?.playerSide ?? .white) { confirmDelete = true }
                }
            }
            .padding(.leading, embedded ? 6 : 6)
            .padding(.trailing, 14)
            if running, let session {
                PCProgressBar(value: session.sessionTotal > 0 ? Double(session.sessionTotal - session.left) / Double(session.sessionTotal) : 0,
                              tint: PC.correct, height: 8)
                    .accessibilityIdentifier("session-progress")
                    .padding(.horizontal, 16)
                    .padding(.bottom, 8)
            }
        }
        .padding(.top, 4)
        .background(PC.bg.ignoresSafeArea(edges: .top))
        .overlay(alignment: .bottom) { Rectangle().fill(PC.ink).frame(height: PC.border) }
        .zIndex(1)
        .pcConfirm(
            isPresented: $confirmDelete,
            title: "Delete this position?",
            message: "This permanently removes the position from your training. You won't be asked to drill it again. This can't be undone.",
            confirm: "Delete",
            action: onDelete
        )
    }
}

/// Share, Analyze and Delete, out of the way (the web's `DrillMenu`).
private struct DrillMenu: View {
    let item: BlunderRow
    let side: BoardSide
    let onDelete: () -> Void
    @Environment(\.openURL) private var openURL
    @Environment(AppModel.self) private var app

    var body: some View {
        Menu {
            if let url = PuzzleShare.url(for: item, referralCode: app.profile?.referralCode) {
                ShareLink(item: url) { Text("Share puzzle") }
            }
            if let url = PuzzleShare.lichessAnalysis(fen: item.fen, side: side) {
                Button("Analyze") { openURL(url) }
            }
            Button("Delete position", role: .destructive, action: onDelete)
        } label: {
            HStack(spacing: 3) {
                ForEach(0..<3, id: \.self) { _ in Circle().fill(PC.ink).frame(width: 4.5, height: 4.5) }
            }
            .frame(width: 36, height: 36)
            .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.35), lineWidth: PC.border))
            .frame(width: PC.tap, height: PC.tap)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("More")
        .accessibilityIdentifier("drill-menu")
    }
}

/// One segment per position: green = solved first try, red = missed, gold =
/// the one on the board, empty = still to come (`SessionSegments`).
struct SessionSegments: View {
    var results: [Bool]
    var total: Int
    var current = false

    var body: some View {
        let segments = DrillCopy.segments(results: results, total: total, current: current)
        HStack(spacing: 3) {
            ForEach(Array(segments.enumerated()), id: \.offset) { _, s in
                Rectangle()
                    .fill(color(s))
                    .frame(maxWidth: .infinity)
                    .frame(height: 8)
            }
        }
        .accessibilityElement()
        .accessibilityLabel("\(results.filter { $0 }.count) solved, \(results.filter { !$0 }.count) missed, \(segments.count) in this session")
        .accessibilityIdentifier("session-segments")
    }

    private func color(_ s: DrillCopy.Segment) -> Color {
        switch s {
        case .solved: PC.correct
        case .missed: PC.incorrect
        case .current: PC.goldDark
        case .pending: PC.ink.opacity(0.15)
        }
    }
}

/// Wraps pills onto new lines.
struct FlowRow: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, maxX: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > width + 0.5 { x = 0; y += rowHeight + spacing; rowHeight = 0 }
            x += size.width + spacing
            maxX = max(maxX, x - spacing)
            rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: maxX, height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowHeight: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(.unspecified)
            if x > bounds.minX && x + size.width > bounds.maxX + 0.5 { x = bounds.minX; y += rowHeight + spacing; rowHeight = 0 }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}

/// A guest's session ended: waiting for more positions from the import, or
/// the sign-up wall is up (GuestTrainingRoot shows it over this).
private struct GuestSessionEnd: View {
    var waiting: Bool

    var body: some View {
        VStack(spacing: 14) {
            Spacer()
            if waiting {
                PCLoader()
                Text("Finding more of your positions…")
                    .font(PCFont.headingMD)
                    .foregroundStyle(PC.ink)
                    .accessibilityIdentifier("guest-waiting")
            } else {
                BrandMark(size: 44)
                Text("Save your progress to keep going")
                    .font(PCFont.headingMD)
                    .foregroundStyle(PC.ink)
            }
            Spacer()
        }
        .frame(maxWidth: .infinity)
        .padding(24)
    }
}
