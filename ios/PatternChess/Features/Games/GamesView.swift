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

    enum Filter: String, CaseIterable { case all = "All", mistakes = "With mistakes", losses = "Losses" }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                TopBar(title: "Games")
                accounts
                PCSegmented(options: Filter.allCases, selection: $filter) { $0.rawValue }
                if !loaded {
                    if let error {
                        PCErrorCard(title: "Couldn't load your games", error: error) { Task { await load() } }
                    } else {
                        SkeletonCards(count: 6, height: 44)
                    }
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
                    ForEach(filtered) { game in
                        NavigationLink(value: game) {
                            GameRowView(game: game, mistakes: counts[game.id] ?? 0)
                                .accessibilityIdentifier("game-row")
                        }
                        .buttonStyle(.pcCard(padding: 0))
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .navigationDestination(for: GameRow.self) { GameReviewView(game: $0) }
        .refreshable { await load() }
        .task(id: "\(sync.finishedRuns)|\(router.botGame == nil)") { await load() }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    private var filtered: [GameRow] {
        switch filter {
        case .all: games
        case .mistakes: games.filter { (counts[$0.id] ?? 0) > 0 }
        case .losses: games.filter { GameRowView.outcome($0) == "loss" }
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
            if loaded {
                Text("\(games.count) game\(games.count == 1 ? "" : "s")")
                    .font(PCFont.mono(13)).foregroundStyle(PC.ink).lineLimit(1).fixedSize()
            }
        }
    }

    private func load() async {
        do {
            async let g = API.games()
            async let c = try? API.blunderCountsByGame()
            games = try await g.sorted { ($0.playedAt ?? "") > ($1.playedAt ?? "") }
            counts = await c ?? [:]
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

    static func outcome(_ g: GameRow) -> String? { GameOutcome.of(g) }

    var body: some View {
        let outcome = Self.outcome(game)
        HStack(spacing: 12) {
            Text(outcome == "win" ? "W" : outcome == "loss" ? "L" : outcome == "draw" ? "D" : "–")
                .font(PCFont.mono(20, .semibold))
                .foregroundStyle(outcome == "win" || outcome == "loss" ? .white : PC.ink)
                .frame(width: 42)
                .frame(maxHeight: .infinity)
                .background(outcome == "win" ? PC.correct : outcome == "loss" ? PC.incorrect : PC.surface3)
                .accessibilityLabel(outcome?.capitalized ?? "No result")
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(game.opponent ?? "Opponent").font(PCFont.headingMD).lineLimit(1)
                    // verbatim: a rating never gets a thousands separator.
                    if let r = game.opponentRating { Text(verbatim: "\(r)").font(PCFont.mono(13)) }
                }
                if let opening = game.openingFamily ?? game.openingName {
                    Text(opening).font(PCFont.small).lineLimit(1)
                }
                HStack(spacing: 8) {
                    if let tc = TimeControlBucket.describe(game.timeControl) { Text(tc) }
                    if let d = game.playedDate { Text(d.formatted(.dateTime.month(.abbreviated).day())) }
                }
                .font(PCFont.mono(12))
                .lineLimit(1)
            }
            .padding(.vertical, 10)
            Spacer(minLength: 4)
            if mistakes > 0 {
                HStack(spacing: 4) {
                    Icon(.blunder, size: 26)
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
        .padding(.trailing, 12)
        .fixedSize(horizontal: false, vertical: true)
    }
}
