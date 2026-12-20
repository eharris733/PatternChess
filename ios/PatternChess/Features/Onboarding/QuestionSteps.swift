import SwiftUI

// The onboarding questions (the web's /start, 2026-12-16): time controls,
// target rating, minutes a day, focus, then the plan. Everything after the
// time controls is asked while the games load; the plan's button appears once
// the first position is in.

extension OnboardingStep {
    /// Position in the header's boxes: the username is box 1.
    var headerIndex: Int { (OnboardingStep.allCases.firstIndex(of: self) ?? 0) + 2 }
}

/// One question per screen: title, hint, the answer, and the buttons at the bottom.
struct QuestionScreen<Content: View>: View {
    var title: String
    var hint: String? = nil
    var next: String
    var nextID: String
    var nextDisabled = false
    var busy = false
    var onNext: () -> Void
    var onSkip: (() -> Void)? = nil
    var skipID: String = "onb-skip"
    /// In place of the buttons until there is something to go on to.
    var waiting: AnyView? = nil
    @ViewBuilder var content: () -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(title)
                        .font(PCFont.headingXL)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("onb-title")
                    if let hint { Text(hint).font(PCFont.body).fixedSize(horizontal: false, vertical: true) }
                }
                content()
            }
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            PCBottomBar(rule: false) {
                if let waiting { waiting } else { HStack(spacing: 16) {
                    Button(action: onNext) {
                        if busy { PCLoader(size: 22) } else { Text(next) }
                    }
                    .buttonStyle(.pcPrimary)
                    .disabled(nextDisabled || busy)
                    .accessibilityIdentifier(nextID)
                    if let onSkip {
                        Button("Skip", action: onSkip)
                            .buttonStyle(PCRowButtonStyle())
                            .font(PCFont.label)
                            .underline()
                            .frame(minWidth: PC.tap, minHeight: PC.tap)
                            .accessibilityIdentifier(skipID)
                    }
                } }
            }
        }
    }
}

// MARK: - Time controls

/// "Which games should we train on?": one or more time controls, with the
/// player's ratings, the most played one picked. Continue starts the import.
struct TimeControlStep: View {
    var busy: Bool
    var error: String?
    var onContinue: () -> Void
    private var store: OnboardingStore { .shared }

    var body: some View {
        let s = store.state
        let rows = s?.ratings ?? []
        let picked = s?.picked ?? []
        QuestionScreen(
            title: "Which games should we train on?",
            hint: "Pick one or more. We start with your 20 newest rated games.",
            next: busy ? "Getting your games…" : "Continue",
            nextID: "onb-tc-next",
            nextDisabled: picked.isEmpty,
            busy: busy,
            onNext: onContinue
        ) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                ForEach(rows, id: \.tc) { row in
                    tile(row, on: picked.contains(row.tc))
                }
            }
            if let error {
                Text(error)
                    .font(PCFont.label)
                    .foregroundStyle(PC.incorrectText)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("onb-tc-error")
            }
        }
    }

    private func tile(_ row: TimeControlRating, on: Bool) -> some View {
        // Nothing to train on there.
        let empty = OnboardingPicks.isEmpty(row, in: store.state?.ratings ?? [])
        return Button {
            Haptics.select()
            store.update { s in
                if let i = s.picked.firstIndex(of: row.tc) { s.picked.remove(at: i) } else { s.picked.append(row.tc) }
            }
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Icon(row.tc.icon, size: 30)
                    Text(row.tc.label).font(PCFont.label)
                    Spacer(minLength: 0)
                    if on { Glyph(.check, size: 16) }
                }
                Text(row.rating.map { String($0) } ?? "–")
                    .font(PCFont.mono(28, .semibold, relativeTo: .title2))
                    .monospacedDigit()
                Text(row.unknown == true ? " " : row.games > 0 ? "\(row.games.formatted()) game\(row.games == 1 ? "" : "s")" : "No games yet")
                    .font(PCFont.small)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(PC.ink)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(on ? PC.surface3 : PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: on ? 4 : PC.hairline))
        }
        .buttonStyle(PCRowButtonStyle())
        .disabled(empty && !on)
        .opacity(empty && !on ? 0.5 : 1)
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("onb-tc-\(row.tc.rawValue)")
    }
}

extension TimeControlCategory {
    var icon: PCIcon {
        switch self {
        case .bullet: .bullet
        case .blitz: .blitz
        case .rapid: .rapid
        case .classical: .clock
        }
    }
}

// MARK: - Target rating

/// "Where do you want your blitz rating?": a slider from now to +700 over the
/// rating curve, with "About the top N% of Lichess blitz players" when Lichess
/// gave a percentile, or our own estimate for Chess.com. Skippable.
struct TargetStep: View {
    var onNext: () -> Void
    @State private var pool: RatingTargetMath.Pool?
    private var store: OnboardingStore { .shared }

    var body: some View {
        let s = store.state
        let main = s.flatMap { OnboardingPicks.mainTimeControl($0.ratings, $0.picked) }
        let current = s.flatMap { OnboardingPicks.currentRating($0.ratings, $0.picked) }
        if let s, let main, let current {
            content(s, main: main, current: current)
                .task(id: "\(main.rawValue)|\(current)") { await loadPool(s, main: main, current: current) }
        } else {
            // Nothing to aim from: on to the minutes.
            Color.clear.onAppear {
                store.update { $0.step = .minutes }
            }
        }
    }

    private func content(_ s: OnboardingStore.State, main: TimeControlCategory, current: Int) -> some View {
        let range = RatingTargetMath.range(current: current)
        let value = s.target ?? range.start
        let tc = main.label.lowercased()
        let lo = pool.map { RatingTargetMath.histogramStart($0, rangeMin: range.min) } ?? Double(range.min)
        let hi = Double(range.max)
        let bars = pool.map { RatingTargetMath.histogram($0, from: lo, to: hi, buckets: 36) }
        let offset = (Double(range.min) - lo) / (hi - lo)
        return QuestionScreen(
            title: "Where do you want your \(tc) rating?",
            hint: "You're \(current) now.",
            next: "Continue",
            nextID: "onb-target-next",
            onNext: {
                store.update { $0.target = value }
                Analytics.capture("onboarding_answered", ["step": "target", "target": value, "from": current, "tc": main.rawValue, "flow": "ios"])
                onNext()
            },
            onSkip: {
                store.update { $0.target = nil }
                onNext()
            },
            skipID: "onb-target-skip"
        ) {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline) {
                    Text(String(value))
                        .font(PCFont.mono(40, .bold, relativeTo: .largeTitle))
                        .monospacedDigit()
                        .contentTransition(.numericText())
                        .accessibilityIdentifier("onb-target-value")
                    Spacer()
                    Text("+\(value - current)").font(PCFont.mono(16, .semibold)).monospacedDigit()
                }
                if let bars {
                    HStack(alignment: .bottom, spacing: 1) {
                        ForEach(Array(bars.enumerated()), id: \.offset) { _, b in
                            Rectangle()
                                .fill(b.rating >= Double(current) && b.rating <= Double(value) ? PC.action : PC.ink.opacity(0.2))
                                .frame(maxWidth: .infinity)
                                .frame(height: max(3, 64 * b.height))
                        }
                    }
                    .frame(height: 64, alignment: .bottom)
                    .accessibilityHidden(true)
                    .accessibilityIdentifier("onb-target-histogram")
                }
                GeometryReader { geo in
                    let lead = bars == nil ? 0 : geo.size.width * offset
                    Slider(
                        value: Binding(
                            get: { Double(value) },
                            set: { v in store.update { $0.target = Int(v) } }
                        ),
                        in: Double(range.min)...Double(range.max),
                        step: 10
                    )
                    .tint(PC.action)
                    .frame(width: geo.size.width - lead)
                    .offset(x: lead)
                    .accessibilityLabel("Target \(tc) rating")
                    .accessibilityValue(String(value))
                    .accessibilityIdentifier("onb-target-slider")
                }
                .frame(height: 32)
                if let pool {
                    Text("About the top \(RatingTargetMath.formatTopPercent(RatingTargetMath.topPercent(pool, value)))% of \(s.platform == ChessPlatform.chesscom.rawValue ? "Chess.com \(tc) players (our estimate)" : "Lichess \(tc) players").")
                        .font(PCFont.body)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("onb-target-top")
                }
            }
            .pcCard(padding: 16, shadow: true)
        }
    }

    private func loadPool(_ s: OnboardingStore.State, main: TimeControlCategory, current: Int) async {
        if s.platform == ChessPlatform.chesscom.rawValue { pool = RatingTargetMath.chesscomPool(main) }
        guard s.platform == ChessPlatform.lichess.rawValue, pool == nil,
              let pct = await PlayerLookup.lichessPercentile(s.username, main), !Task.isCancelled else { return }
        withAnimation(.easeOut(duration: 0.25)) { pool = RatingTargetMath.pool(rating: current, percentile: pct, tc: main) }
    }
}

// MARK: - Minutes a day

/// "How much time a day?": 5 / 10 / 15 / 20 minutes, which are the plans
/// Consistent / Improver / Serious / Prodigy. Skippable (Improver).
struct MinutesStep: View {
    var onNext: () -> Void
    private var store: OnboardingStore { .shared }
    private let levels = DailyGoal.commitmentPresetOrder

    var body: some View {
        let s = store.state
        let level = s?.level ?? .regular
        let minutes = DailyGoal.commitmentMinutes[level] ?? 10
        QuestionScreen(
            title: "How much time a day?",
            hint: s?.target.map { "Your plan to \($0) fits the time you have." },
            next: "Continue",
            nextID: "onb-minutes-next",
            onNext: {
                Analytics.capture("onboarding_answered", ["step": "minutes", "level": level.rawValue, "minutes": minutes, "flow": "ios"])
                onNext()
            },
            onSkip: {
                store.update { $0.level = .regular }
                onNext()
            },
            skipID: "onb-minutes-skip"
        ) {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline) {
                    Text("\(minutes) min a day")
                        .font(PCFont.mono(32, .bold, relativeTo: .largeTitle))
                        .contentTransition(.numericText())
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .accessibilityIdentifier("onb-minutes-value")
                    Spacer()
                    Text(level.label).font(PCFont.label).accessibilityIdentifier("onb-minutes-level")
                }
                Slider(
                    value: Binding(
                        get: { Double(levels.firstIndex(of: level) ?? 1) },
                        set: { v in
                            let next = levels[min(levels.count - 1, max(0, Int(v.rounded())))]
                            if next != level { Haptics.select() }
                            store.update { $0.level = next }
                        }
                    ),
                    in: 0...Double(levels.count - 1),
                    step: 1
                )
                .tint(PC.action)
                .accessibilityLabel("Time a day")
                .accessibilityValue("\(minutes) min a day")
                .accessibilityIdentifier("onb-minutes-slider")
                HStack {
                    ForEach(levels, id: \.self) { l in
                        Text("\(DailyGoal.commitmentMinutes[l] ?? 0)")
                            .font(PCFont.mono(12, .semibold))
                            .frame(maxWidth: .infinity)
                    }
                }
                .accessibilityHidden(true)
            }
            .pcCard(padding: 16, shadow: true)
            .animation(.easeOut(duration: 0.2), value: level)
        }
    }
}

// MARK: - Focus

/// "What do you want to work on most?": up to three. Saves the answers.
struct FocusStep: View {
    var onNext: () -> Void
    private var store: OnboardingStore { .shared }

    var body: some View {
        let focus = store.state?.focus ?? []
        let full = focus.count >= FocusArea.maxPicks
        QuestionScreen(
            title: "What do you want to work on most?",
            hint: "Pick up to 3.",
            next: "See my plan",
            nextID: "onb-focus-next",
            onNext: {
                Analytics.capture("onboarding_answered", ["step": "focus", "focus": focus.map(\.rawValue), "flow": "ios"])
                onNext()
            }
        ) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                ForEach(FocusArea.allCases, id: \.self) { area in
                    let on = focus.contains(area)
                    Button {
                        Haptics.select()
                        store.update { s in
                            if let i = s.focus.firstIndex(of: area) { s.focus.remove(at: i) }
                            else if s.focus.count < FocusArea.maxPicks { s.focus.append(area) }
                        }
                    } label: {
                        HStack(spacing: 6) {
                            Text(area.label)
                                .font(PCFont.mono(15, .semibold))
                                .lineLimit(1)
                                .minimumScaleFactor(0.75)
                            Spacer(minLength: 0)
                            if on { Glyph(.check, size: 14) }
                        }
                        .foregroundStyle(PC.ink)
                        .padding(.horizontal, 12)
                        .frame(maxWidth: .infinity, minHeight: 52)
                        .background(on ? PC.surface3 : PC.surface)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: on ? 4 : PC.hairline))
                    }
                    .buttonStyle(PCRowButtonStyle())
                    .disabled(!on && full)
                    .opacity(!on && full ? 0.4 : 1)
                    .accessibilityAddTraits(on ? .isSelected : [])
                    .accessibilityIdentifier("onb-focus-\(area.rawValue)")
                }
            }
        }
    }
}

// MARK: - The plan

/// "Your plan to 1870": the day's steps in focus order. One place, one state
/// at the bottom: how close the first position is, then "Start training".
struct PlanStep: View {
    var input: PlanBuild.Input
    /// A position is ready to drill (FirstScan).
    var found: Bool
    var failedMessage: String?
    var onRetry: () -> Void
    var onStart: () -> Void
    @State private var changedAt = Date()
    /// Once "Start training" shows it stays: an import that picks up again
    /// never takes the button from under a finger.
    @State private var offered = false
    private var store: OnboardingStore { .shared }
    private var key: String { "\(input.phase)|\(input.fetched)|\(input.analyzeIndex)|\(input.blundersFound)" }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let still = context.date.timeIntervalSince(changedAt)
            let stall = found ? nil : failedMessage ?? PlanBuild.stall(input, secondsSinceChange: still).map(stallLine)
            // A failed import never traps anyone here: training has its own way on.
            let ready = offered || found || PlanBuild.percent(input) >= 100 || stall != nil
                || (input.phase == .idle && still >= PlanBuild.idleReadySeconds)
            screen(ready: ready, stall: stall)
                .onChange(of: ready, initial: true) { if ready { offered = true } }
        }
        .onChange(of: key) { changedAt = Date() }
    }

    private func stallLine(_ s: PlanBuild.Stall) -> String {
        switch s {
        case .site: "\(store.platform?.label ?? "The chess site") is slow to send your games."
        case .engine: "Checking your games is slow on this device."
        }
    }

    @ViewBuilder private func screen(ready: Bool, stall: String?) -> some View {
        let s = store.state
        let level = s?.level ?? .regular
        let rows = PlanBuild.rows(level: level, focus: s?.focus ?? [])
        QuestionScreen(
            title: s?.target.map { "Your plan to \($0)" } ?? "Your plan for today",
            hint: "About \(DailyGoal.commitmentMinutes[level] ?? 10) minutes a day, all from your own games.",
            next: "Start training",
            nextID: "onb-plan-start",
            onNext: onStart,
            waiting: ready ? nil : AnyView(BuildLine(percent: PlanBuild.percent(input)))
        ) {
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.element.id) { i, row in
                    HStack(spacing: 12) {
                        Text("\(i + 1)").font(PCFont.mono(15, .semibold)).frame(width: 20, alignment: .leading)
                        Icon(icon(row.id), size: 32)
                        Text(row.title).font(PCFont.bodyStrong)
                        Spacer(minLength: 8)
                        Text(row.detail)
                            .font(PCFont.mono(14, .semibold))
                            .multilineTextAlignment(.trailing)
                            .lineLimit(2)
                            .minimumScaleFactor(0.8)
                    }
                    .padding(.vertical, 12)
                    .overlay(alignment: .top) {
                        if i > 0 { Rectangle().fill(PC.ink.opacity(0.2)).frame(height: PC.hairline) }
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("onb-plan-\(row.id)")
                }
            }
            .padding(.vertical, 2)
            .pcCard(padding: 14, shadow: true)
            if let stall {
                HStack(spacing: 10) {
                    Text(stall).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Button("Retry") {
                        changedAt = Date()
                        onRetry()
                    }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("onb-build-retry")
                }
                .padding(10)
                .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.3), lineWidth: PC.border))
                .accessibilityIdentifier("onb-build-stall")
            }
        }
    }

    private func icon(_ id: String) -> PCIcon {
        switch id {
        case "openings": .openings
        case "endgames": .endgames
        case "play": .play
        default: .train
        }
    }
}

// MARK: - Build progress

/// "Finding your first position", where the button will be.
struct BuildLine: View {
    var percent: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Finding your first position")
                .font(PCFont.label)
                .accessibilityIdentifier("onb-build-line")
            PCProgressBar(value: Double(percent) / 100)
        }
        .foregroundStyle(PC.ink)
        .frame(minHeight: 56)
        .animation(.easeOut(duration: 0.25), value: percent)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("onb-build")
    }
}

extension PlanBuild.Input {
    /// The first import as the build line counts it.
    @MainActor init(sync: SyncCoordinator) {
        let phase: PlanBuild.Phase = switch sync.phase {
        case .idle: .idle
        case .importing: .fetching
        case .analyzing: .analyzing
        case .done: .done
        case .failed: .error
        }
        self.init(
            phase: phase,
            fetched: max(sync.importProgress.fetched, sync.importProgress.inserted),
            analyzeIndex: sync.gamesAnalyzed,
            blundersFound: sync.blundersFound
        )
    }
}

// MARK: - The questions while the games load

/// Target → minutes → focus → plan for an account whose import has started
/// (a guest, or a new account). The scan runs under it; "Start training"
/// opens the first position, or hands over to the waiting screen
/// (`onWait`) when none is in yet.
struct OnboardingQuestions: View {
    var onStart: (_ leadId: String) -> Void
    var onWait: () -> Void
    var onChangeUsername: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(SyncCoordinator.self) private var sync
    @State private var scan = FirstScan()
    @State private var attempt = 0
    @State private var confirmChange = false
    private var store: OnboardingStore { .shared }

    var body: some View {
        let step = store.state?.step ?? .minutes
        VStack(spacing: 0) {
            OnboardingHeader(
                step: step.headerIndex,
                onBack: backAction(step),
                trailing: ("Not you?", "onboarding-not-you", { confirmChange = true })
            )
            Group {
                switch step {
                case .tc, .target: TargetStep(onNext: { go(.minutes) })
                case .minutes: MinutesStep(onNext: { go(.focus) })
                case .focus: FocusStep(onNext: {
                    store.saveAnswers(app: app)
                    go(.plan)
                })
                case .plan: PlanStep(
                    input: PlanBuild.Input(sync: sync),
                    found: scan.state == .ready,
                    failedMessage: sync.phase == .failed || scan.state == .failed ? sync.statusLine : nil,
                    onRetry: retry, onStart: start
                )
                }
            }
            .id(step)
            .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))
        }
        .animation(.easeInOut(duration: 0.25), value: step)
        .pcScreen()
        .task(id: attempt) {
            if !sync.running, sync.phase == .idle || attempt > 0 {
                sync.start(app: app, analyzeLimit: SyncCoordinator.firstSyncGames)
            }
            await scan.watch(sync: sync, knownGames: app.gameCount ?? 0)
        }
        .onChange(of: step, initial: true) { _, s in
            Analytics.capture("onboarding_step_viewed", ["step": s.rawValue, "flow": "ios"])
        }
        .pcConfirm(
            isPresented: $confirmChange, title: "Use another username?",
            message: "The games and positions found so far are deleted.",
            confirm: "Start over", cancel: "Keep this one", action: onChangeUsername
        )
    }

    private func previous(_ step: OnboardingStep) -> OnboardingStep? {
        let hasTarget = store.state.map { OnboardingPicks.currentRating($0.ratings, $0.picked) != nil } ?? false
        switch step {
        case .tc, .target: return nil
        case .minutes: return hasTarget ? .target : nil
        case .focus: return .minutes
        case .plan: return .focus
        }
    }

    private func backAction(_ step: OnboardingStep) -> (() -> Void)? {
        guard let prev = previous(step) else { return nil }
        return { go(prev) }
    }

    private func go(_ step: OnboardingStep) {
        store.update { $0.step = step }
    }

    private func retry() {
        Task {
            _ = await sync.stop()
            scan.reset()
            attempt += 1
        }
    }

    private func start() {
        Analytics.capture("onboarding_answered", ["step": "plan", "build_pct": scan.state == .ready ? 100 : PlanBuild.percent(.init(sync: sync)), "flow": "ios"])
        store.markWalkthroughPending()
        if !app.isGuestAccount, let id = app.profile?.id { AccountQuestions.markDone(id) }
        store.update { $0.finished = true }
        if scan.state == .ready, let lead = scan.lead { onStart(lead.id) } else { onWait() }
    }
}
