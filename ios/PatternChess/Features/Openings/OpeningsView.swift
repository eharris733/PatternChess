import SwiftUI

/// What the Openings screens read: the theory exits (`openings.list`), the
/// opening drills and the player's record per opening. The scan that finds
/// the exits runs on the web.
@MainActor
@Observable
final class OpeningsModel {
    private(set) var entries: [OpeningReport.Entry]?
    private(set) var timeControls: [TimeControlCategory]?
    private(set) var error: Error?
    /// The scan has been over some of this player's games.
    private(set) var hasReport = false

    func load(profile: ProfileRow?) async {
        do {
            async let deviations = API.openingDeviations()
            async let drills = API.drillsOfKind(.opening)
            async let table = OpeningTable.load(profile: profile)
            let (d, b, t) = try await (deviations, drills, table)
            entries = OpeningReport.entries(deviations: d, drills: b, table: t)
            timeControls = t.timeControls
            hasReport = !d.isEmpty
            error = nil
        } catch {
            if entries == nil { self.error = error }
        }
    }

    func entry(_ key: String) -> OpeningReport.Entry? { entries?.first { $0.key == key } }
}

extension OpeningTable {
    /// The player's record from their finished games, in the time controls they train.
    static func load(profile: ProfileRow?) async -> Table {
        let rows = (try? await API.allGameStatRows()) ?? []
        return make(rows.map(Game.init), preferred: TimeControlCategory.parseList(profile?.preferredTimeControls))
    }
}

/// The Openings cover: "Your openings" → one opening (OpeningsRoute.tsx).
struct OpeningsRoot: View {
    let request: AppRouter.OpeningsRequest
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    @Environment(SupporterStore.self) private var store
    @Environment(AuthStore.self) private var auth
    @Environment(\.dismiss) private var dismiss
    @State private var model = OpeningsModel()
    @State private var path: [String] = []
    @State private var drill: AppRouter.DrillRequest?

    var body: some View {
        NavigationStack(path: $path) {
            OpeningsListView(model: model, onClose: { dismiss() }, onOpen: { path.append($0) })
                .navigationDestination(for: String.self) { key in
                    OpeningScreen(model: model, key: key, onDrill: start)
                }
        }
        .paywallSheet(when: drill == nil)
        .task {
            if path.isEmpty, let key = request.key { path = [key] }
            await model.load(profile: app.profile)
        }
        .fullScreenCover(item: $drill, onDismiss: { Task { await model.load(profile: app.profile) } }) { req in
            NavigationStack { DrillView(focus: req.focus, backLabel: "Back to Openings") }
                .paywallSheet()
                .environment(app)
                .environment(router)
                .environment(sync)
                .environment(store)
                .environment(auth)
        }
    }

    /// Drills these positions, or the daily-limit sheet when today's are used up.
    private func start(_ session: OpeningPicks.Session) {
        if app.quota.openings.locked, !app.quota.unlimited {
            router.paywall = .dailyLimit(.openings)
            return
        }
        drill = AppRouter.DrillRequest(focus: .opening(session))
        Task {
            try? await API.incrementOpeningReviews()
            await app.reloadProfile()
        }
    }
}

/// "Your openings": the most-played four with their boards, the rest folded.
struct OpeningsListView: View {
    let model: OpeningsModel
    let onClose: () -> Void
    let onOpen: (String) -> Void
    @Environment(AppModel.self) private var app
    @State private var othersOpen = false

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Openings", icon: .openings, leading: .close, leadingID: "openings-close", onLeading: onClose)
            if let entries = model.entries {
                if !model.hasReport {
                    PCEmptyState(
                        title: "No opening report yet",
                        message: "It comes from checking your games against opening theory on patternchess.com.",
                        icon: .openings
                    )
                    .frame(maxHeight: .infinity)
                    .accessibilityIdentifier("openings-empty")
                } else {
                    list(entries)
                }
            } else if let error = model.error {
                PCErrorState(title: "Couldn't load your opening analysis", error: error) {
                    Task { await model.load(profile: app.profile) }
                }
            } else {
                SkeletonCards(count: 4, height: 96).padding(16)
                Spacer(minLength: 0)
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    private func list(_ entries: [OpeningReport.Entry]) -> some View {
        let (top, others) = OpeningReport.split(entries)
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                Text(model.timeControls.map { "Your openings in \(OpeningTable.words($0))" } ?? "Your openings")
                    .font(PCFont.headingXL)
                    .foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("openings-title")
                ForEach(top) { card($0) }
                if !others.isEmpty {
                    Button {
                        withAnimation(.snappy) { othersOpen.toggle() }
                    } label: {
                        HStack {
                            Text("Other openings (\(others.count))").font(PCFont.bodyStrong)
                            Spacer()
                            Glyph(othersOpen ? .up : .down, size: 16)
                        }
                        .foregroundStyle(PC.ink)
                        .frame(minHeight: PC.tap)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(PCRowButtonStyle())
                    .accessibilityIdentifier("openings-others")
                    if othersOpen { ForEach(others) { card($0) } }
                }
                Text("Opening statistics from the Lichess broadcast database (both players rated 2200+, CC BY-SA 4.0) and the Lichess Elite Database, with move checks from the Lichess evaluation database and Stockfish.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)
                    .padding(.top, 8)
            }
            .padding(16)
        }
        .refreshable { await model.load(profile: app.profile) }
        .accessibilityIdentifier("openings-list")
    }

    private func card(_ e: OpeningReport.Entry) -> some View {
        Button { onOpen(e.key) } label: {
            OpeningCard(entry: e, leftOut: app.profile?.openingFocus?.isLeftOut(e.key) ?? false)
        }
        .buttonStyle(.pcCard(padding: 10))
        .accessibilityIdentifier("opening-card")
    }
}

/// One opening: its board from the player's side, the record, what's left to
/// fix (OpeningCard.tsx).
struct OpeningCard: View {
    let entry: OpeningReport.Entry
    let leftOut: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ChessBoardView(fen: OpeningReport.boardFen(entry.family), orientation: entry.side, showCoordinates: false, sounds: false)
                .frame(width: 104, height: 104)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 5) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    SideSwatch(side: entry.side).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }
                    Text(entry.family).font(PCFont.headingMD).lineLimit(2).minimumScaleFactor(0.85)
                        .multilineTextAlignment(.leading)
                }
                Text([entry.games == 1 ? "1 game" : "\(entry.games) games", entry.wonPct.map { "\($0)% won" }]
                    .compactMap { $0 }.joined(separator: " · "))
                    .font(PCFont.mono(13))
                    .monospacedDigit()
                Text(entry.state).font(PCFont.bodyStrong)
                if leftOut { Pill(text: "Not in your plan") }
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// One opening: the board, the record in a sentence, "Drill N", and the moves
/// where the player left theory (OpeningDetail).
struct OpeningScreen: View {
    let model: OpeningsModel
    let key: String
    let onDrill: (OpeningPicks.Session) -> Void
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @State private var showMoves = false

    private var leftOut: Bool { app.profile?.openingFocus?.isLeftOut(key) ?? false }

    /// A course that teaches this opening for this side.
    private var course: Course? {
        app.courses.courses.first {
            $0.topic.type == "opening" && $0.topic.keys.contains(OpeningKey.family(key))
                && ($0.topic.color == nil || $0.topic.color == OpeningKey.side(key).rawValue)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: OpeningKey.family(key), leading: .back, leadingID: "opening-back", onLeading: { dismiss() })
            if let entry = model.entry(key) {
                content(entry)
            } else if model.entries == nil, model.error == nil {
                PCLoadingFill()
            } else {
                PCEmptyState(title: "Nothing to show yet", icon: .openings).frame(maxHeight: .infinity)
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    private func content(_ e: OpeningReport.Entry) -> some View {
        let locked = !app.quota.unlimited && app.quota.openings.locked
        return ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ChessBoardView(fen: OpeningReport.boardFen(e.family), orientation: e.side, sounds: false)
                    .aspectRatio(1, contentMode: .fit)
                    .frame(maxWidth: 300)
                    .allowsHitTesting(false)
                    .frame(maxWidth: .infinity)
                    .accessibilityHidden(true)
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    SideSwatch(side: e.side).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }
                    Text(e.summary)
                        .font(PCFont.body)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("opening-summary")
                }
                if leftOut { Pill(text: "Not in your plan") }
                VStack(spacing: 0) {
                    if let course {
                        row("Learn the \(e.family)", glyph: .forward, id: "opening-learn") { router.openCourses(slug: course.slug) }
                    }
                    if !e.leaks.isEmpty {
                        row(showMoves ? "Hide the moves" : "Show the moves", glyph: showMoves ? .up : .down, id: "opening-moves") {
                            withAnimation(.snappy) { showMoves.toggle() }
                        }
                    }
                    if showMoves {
                        LazyVStack(spacing: 12) {
                            ForEach(e.leaks) { leak in
                                LeakCard(leak: leak, side: e.side, drill: e.drills.first { $0.id == leak.blunderId }, locked: locked) { id in
                                    onDrill(.init(key: key, ids: [id]))
                                }
                            }
                        }
                        .padding(.vertical, 12)
                    }
                    row(leftOut ? "Put back in my plan" : "Leave out of my plan", glyph: leftOut ? .plus : .close, id: "opening-leave-out") {
                        let next = OpeningFocus.setting(app.profile?.openingFocus, key: key, leftOut: !leftOut)
                        Task { await app.update([.openingFocus: next.rpcValue]) }
                    }
                }
            }
            .foregroundStyle(PC.ink)
            .padding(16)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !e.toDrill.isEmpty {
                PCBottomBar {
                    Button {
                        onDrill(.init(key: key, ids: e.toDrill.map(\.id)))
                    } label: {
                        if locked { GlyphLabel("Drill \(e.toDrill.count)", .lock) } else { Text("Drill \(e.toDrill.count)") }
                    }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("opening-drill")
                    if locked, let resets = app.counts?.resetsAt { CountdownText(until: resets).font(PCFont.mono(13)) }
                }
            }
        }
    }

    private func row(_ title: String, glyph: PCGlyph, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Text(title).font(PCFont.bodyStrong)
                Spacer()
                Glyph(glyph, size: 14)
            }
            .foregroundStyle(PC.ink)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(PCRowButtonStyle())
        .overlay(alignment: .bottom) { Rectangle().fill(PC.ink.opacity(0.15)).frame(height: 1) }
        .accessibilityIdentifier(id)
    }
}

/// One exit (DeviationCard.tsx): the move played in red, the book moves in
/// green, who plays them, and where its drill stands.
struct LeakCard: View {
    let leak: OpeningReport.Leak
    let side: BoardSide
    let drill: BlunderRow?
    let locked: Bool
    let onTrain: (String) -> Void

    private var book: [TheoryMove] { Array(leak.theoryMoves.filter { ($0.games ?? 0) > 0 }.prefix(3)) }

    private var arrows: [BoardArrow] {
        let played = UCIMove(leak.playedUci).map { [BoardArrow(from: $0.from, to: $0.to, color: PC.incorrect.opacity(0.85))] } ?? []
        return book.compactMap { UCIMove($0.uci) }.map { BoardArrow(from: $0.from, to: $0.to) } + played
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 12) {
                ChessBoardView(fen: leak.fenBefore, orientation: side, arrows: arrows, showCoordinates: false, sounds: false)
                    .frame(width: 132, height: 132)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 5) {
                    Text("You played \(Text(leak.moveLabel).font(PCFont.mono(16, .bold)))").font(PCFont.bodyStrong)
                    Text(leak.count == 1 ? "once" : "in \(leak.count) games").font(PCFont.small)
                    Text(leak.reason.label).font(PCFont.small)
                    if let drill {
                        MasteryDots(filled: drill.cycle, failed: drill.failedLast)
                        Text(drill.srBucket.label).font(PCFont.small)
                    } else if leak.avgChancesLost == nil {
                        Text("Engine check pending").font(PCFont.small)
                    }
                }
                Spacer(minLength: 0)
            }
            if book.isEmpty {
                Text("Strong players have no clear main move here.").font(PCFont.small)
            } else {
                VStack(alignment: .leading, spacing: 5) {
                    Text(BookCopy.playersHeading(tier: book.first?.tier)).font(PCFont.label)
                    ForEach(book, id: \.uci) { BookBar(move: $0, mine: false) }
                }
            }
            if let drill {
                Button { onTrain(drill.id) } label: {
                    if locked { GlyphLabel("Train", .lock) } else { Text("Train") }
                }
                .buttonStyle(.pcSecondary)
                .accessibilityIdentifier("opening-leak-train")
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("opening-leak")
    }
}
