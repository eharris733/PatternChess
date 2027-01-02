import SwiftUI

/// The Games tab: synced games newest first with their mistake counts
/// (Chessigma's Games list, our data). Tap a game to step through it.
struct GamesView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    @State private var games: [GameRow] = []
    @State private var counts: [String: Int] = [:]
    @State private var loaded = false
    @State private var error: Error?
    @State private var filter: Filter = .all
    @State private var brilliancies: [BrillianceRow] = []
    /// Rows shown (50 at a time, like the web), so a long history never lays out at once.
    @State private var limit = GamesView.pageSize

    static let pageSize = 50
    /// Every row is this tall, so the lazy list never re-estimates heights while scrolling.
    static let rowHeight: CGFloat = 78

    enum Filter: String, CaseIterable { case all = "All", mistakes = "Mistakes", losses = "Losses", brilliant = "Brilliant" }

    var body: some View {
        ScrollView {
            // A plain VStack: the list shows 50 rows at a time, and a lazy stack
            // re-estimates rows above the fold while scrolling, which made it jump.
            VStack(alignment: .leading, spacing: 12) {
                TopBar(title: "Games")
                vaultHeader
                accounts
                PCSegmented(options: Filter.allCases, selection: $filter) { $0.rawValue }
                if !loaded {
                    if let error {
                        PCErrorCard(title: "Couldn't load your games", error: error) { Task { await load() } }
                    } else {
                        SkeletonCards(count: 6, height: 44)
                    }
                } else if filter == .brilliant {
                    brilliantList
                } else if filtered.isEmpty {
                    if games.isEmpty {
                        PCEmptyState(
                            title: "No games yet",
                            message: app.hasLinkedAccount ? "Play one, and it shows up here checked for blunders." : "Add your Lichess or Chess.com account to bring them in.",
                            icon: .games,
                            actionTitle: app.hasLinkedAccount ? nil : "Add my account",
                            action: app.hasLinkedAccount ? nil : { router.showAccount = true }
                        )
                    } else {
                        PCEmptyState(title: filter == .losses ? "No losses here" : "No mistakes here", icon: .clean)
                    }
                } else {
                    ForEach(filtered.prefix(limit)) { game in
                        NavigationLink(value: game) {
                            GameRowView(game: game, mistakes: counts[game.id] ?? 0, brilliant: brilliantByGame[game.id] ?? 0)
                                .accessibilityIdentifier("game-row")
                        }
                        .buttonStyle(PCListCardStyle())
                    }
                    if filtered.count > limit {
                        Button("Show more (\(filtered.count - limit) left)") { limit += Self.pageSize }
                            .buttonStyle(.pc(.secondary))
                            .accessibilityIdentifier("games-show-more")
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .navigationDestination(for: GameRow.self) { GameReviewView(game: $0) }
        .navigationDestination(for: BrillianceRow.self) { b in
            if let game = games.first(where: { $0.id == b.gameId }) {
                GameReviewView(game: game, startPly: b.ply + 1)
            }
        }
        .onChange(of: filter) { limit = Self.pageSize }
        .refreshable {
            if app.hasLinkedAccount { sync.start(app: app, analyzeLimit: 20) }
            await load()
        }
        .task(id: "\(sync.finishedRuns)|\(router.botGame == nil)") { await load() }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    private var brilliantByGame: [String: Int] {
        brilliancies.reduce(into: [:]) { if $1.isBrilliant { $0[$1.gameId, default: 0] += 1 } }
    }

    /// The castle's records (the web's Vault header).
    private var vaultHeader: some View {
        VStack(spacing: 0) {
            Bunting()
            HStack(spacing: 12) {
                VaultArt.chest(46)
                    .frame(width: 58, height: 58)
                    .background(VaultArt.parchment)
                    .overlay(Rectangle().strokeBorder(VaultArt.frame, lineWidth: 3))
                VStack(alignment: .leading, spacing: 2) {
                    Text("The Vault").font(PCFont.headingMD).accessibilityAddTraits(.isHeader)
                    Text(loaded ? "\(games.count.formatted()) game\(games.count == 1 ? "" : "s") in your castle's records" : "Your castle's records")
                        .font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
            }
            .padding(12)
        }
        .foregroundStyle(PC.ink)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("vault-header")
    }

    private var filtered: [GameRow] {
        switch filter {
        case .all: games
        case .mistakes: games.filter { (counts[$0.id] ?? 0) > 0 }
        case .losses: games.filter { GameRowView.outcome($0) == "loss" }
        case .brilliant: []
        }
    }

    /// Brilliant and Great moves from your games; tap one to open the game at it.
    @ViewBuilder private var brilliantList: some View {
        let shown = brilliancies.filter { b in games.contains { $0.id == b.gameId } }
        if shown.isEmpty {
            PCEmptyState(title: "No brilliant moves yet",
                         message: "Brilliant and Great moves from your games land here as they're analyzed and reviewed.",
                         icon: .clean)
        } else {
            ForEach(shown.prefix(limit)) { b in
                NavigationLink(value: b) {
                    BrillianceRowView(row: b, opponent: games.first { $0.id == b.gameId }?.opponent)
                        .accessibilityIdentifier("brilliance-row")
                }
                .buttonStyle(PCListCardStyle())
            }
            if shown.count > limit {
                Button("Show more (\(shown.count - limit) left)") { limit += Self.pageSize }
                    .buttonStyle(.pc(.secondary))
            }
        }
    }

    private var accounts: some View {
        HStack(spacing: 8) {
            if let l = app.profile?.lichessUsername, !l.isEmpty {
                AccountChip(logo: "logo-lichess", template: true, name: l)
            }
            if let c = app.profile?.chesscomUsername, !c.isEmpty {
                AccountChip(logo: "logo-chesscom", template: false, name: c)
            }
            Spacer(minLength: 0)
        }
    }

    private func load() async {
        do {
            async let g = API.games()
            async let c = try? API.blunderCountsByGame()
            async let b = try? API.brilliancies()
            let fresh = try await g.sorted { ($0.playedAt ?? "") > ($1.playedAt ?? "") }
            let freshCounts = await c ?? [:]
            let freshBrilliant = await b ?? []
            // Only touch state that changed: a reload after sync must not re-lay out the list under the finger.
            if fresh != games { games = fresh }
            if freshCounts != counts { counts = freshCounts }
            if freshBrilliant != brilliancies { brilliancies = freshBrilliant }
            loaded = true
        } catch {
            if !Task.isCancelled { self.error = error }
        }
    }
}

struct AccountChip: View {
    var logo: String
    var template: Bool
    var name: String
    var body: some View {
        HStack(spacing: 5) {
            Image(logo).renderingMode(template ? .template : .original).resizable().frame(width: 16, height: 16)
            Text(name).font(PCFont.mono(13, .medium)).lineLimit(1).truncationMode(.tail)
        }
        .foregroundStyle(PC.ink)
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
    }
}

struct GameRowView: View {
    let game: GameRow
    let mistakes: Int
    /// Brilliant moves in this game.
    var brilliant = 0

    static func outcome(_ g: GameRow) -> String? { GameOutcome.of(g) }

    var body: some View {
        let outcome = Self.outcome(game)
        HStack(spacing: 12) {
            VaultArt.shield(outcome, 36)
                .frame(width: 50, height: 50)
                .background(VaultArt.parchment)
                .overlay(Rectangle().strokeBorder(VaultArt.frame, lineWidth: 3))
                .accessibilityElement()
                .accessibilityLabel(outcome == "win" ? "Victory" : outcome == "loss" ? "Defeat" : outcome == "draw" ? "Draw" : "No result")
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(game.opponent ?? "Opponent").font(PCFont.headingMD).lineLimit(1)
                    // verbatim: a rating never gets a thousands separator.
                    if let r = game.opponentRating { Text(verbatim: "\(r)").font(PCFont.mono(13)) }
                }
                // Always takes its line, so every row is the same height.
                Text(game.openingFamily ?? game.openingName ?? " ").font(PCFont.small).lineLimit(1)
                HStack(spacing: 8) {
                    if let tc = TimeControlBucket.describe(game.timeControl) { Text(tc) }
                    if let d = PlayedDateCache.shortDate(game.playedAt) { Text(d) }
                }
                .font(PCFont.mono(12))
                .lineLimit(1)
            }
            Spacer(minLength: 4)
            if brilliant > 0 {
                HStack(spacing: 4) {
                    VaultArt.gem(22)
                    Text("\(brilliant)").font(PCFont.mono(16, .semibold))
                }
                .accessibilityElement()
                .accessibilityLabel("\(brilliant) brilliant")
            }
            if mistakes > 0 {
                HStack(spacing: 4) {
                    VaultArt.brokenSword(24)
                    Text("\(mistakes)").font(PCFont.mono(16, .semibold))
                }
                .accessibilityElement()
                .accessibilityLabel("\(mistakes) mistake\(mistakes == 1 ? "" : "s")")
            } else if game.isAnalyzed {
                Icon(.clean, size: 30).accessibilityLabel("No mistakes")
            } else {
                Text("Queued").font(PCFont.mono(12))
            }
        }
        .foregroundStyle(PC.ink)
        .padding(.leading, 10)
        .padding(.trailing, 12)
        .frame(height: GamesView.rowHeight)
    }
}

/// "Dec 9" per `played_at`, formatted once (the list re-renders rows while scrolling).
@MainActor
enum PlayedDateCache {
    private static var cache: [String: String] = [:]
    static func shortDate(_ iso: String?) -> String? {
        guard let iso else { return nil }
        if let hit = cache[iso] { return hit }
        guard let d = ISODate.parse(iso) else { return nil }
        let text = d.formatted(.dateTime.month(.abbreviated).day())
        cache[iso] = text
        return text
    }
}

/// A card for a list row: the card look, without the press nudge and buzz
/// (both fired on every scroll that started on a row).
struct PCListCardStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(configuration.isPressed ? PC.surface3 : PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .background(Rectangle().fill(PC.shadow).offset(x: PC.shadowOffset, y: PC.shadowOffset))
            .padding(.trailing, PC.shadowOffset)
            .padding(.bottom, PC.shadowOffset)
            .contentShape(Rectangle())
    }
}

/// One Brilliant / Great move in the Games tab's Brilliant filter.
struct BrillianceRowView: View {
    let row: BrillianceRow
    let opponent: String?

    var body: some View {
        HStack(spacing: 12) {
            Text(row.isBrilliant ? "!!" : "!")
                .font(PCFont.mono(20, .bold))
                .foregroundStyle(row.isBrilliant ? PC.ink : .white)
                .frame(width: 42, height: GamesView.rowHeight)
                .background(row.isBrilliant ? PC.inaccuracy : Color(red: 0.13, green: 0.55, blue: 0.50))
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(row.isBrilliant ? "Brilliant" : "Great").font(PCFont.headingMD)
                    Text(row.moveText).font(PCFont.mono(14, .semibold))
                }
                Text("vs \(opponent ?? "Opponent")").font(PCFont.small).lineLimit(1)
                Text("Eval \(row.evalText)").font(PCFont.mono(12)).lineLimit(1)
            }
            Spacer(minLength: 4)
            Glyph(.forward, size: 16)
        }
        .foregroundStyle(PC.ink)
        .padding(.trailing, 12)
        .frame(height: GamesView.rowHeight)
        .accessibilityElement(children: .combine)
    }
}
