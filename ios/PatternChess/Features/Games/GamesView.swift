import SwiftUI

/// The Games tab: synced games newest first with their mistake counts
/// (Chessigma's Games list, our data). Tap a game to step through it.
struct GamesView: View {
    @Environment(AppModel.self) private var app
    @State private var games: [GameRow] = []
    @State private var counts: [String: Int] = [:]
    @State private var loaded = false
    @State private var error: String?
    @State private var filter: Filter = .all

    enum Filter: String, CaseIterable { case all = "All", mistakes = "With mistakes", losses = "Losses" }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                TopBar(title: "Games")
                accounts
                Picker("Filter", selection: $filter) {
                    ForEach(Filter.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                if !loaded {
                    if let error { Text(error).font(PCFont.body).pcCard(shadow: false) } else { ProgressView().frame(maxWidth: .infinity, minHeight: 160) }
                } else if filtered.isEmpty {
                    Text(games.isEmpty ? "No games yet. They sync from your linked accounts." : "No games match.")
                        .font(PCFont.body).foregroundStyle(PC.ink).pcCard(shadow: false)
                } else {
                    ForEach(filtered) { game in
                        NavigationLink(value: game) {
                            GameRowView(game: game, mistakes: counts[game.id] ?? 0)
                                .accessibilityIdentifier("game-row")
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .navigationDestination(for: GameRow.self) { GameReviewView(game: $0) }
        .refreshable { await load() }
        .task { if !loaded { await load() } }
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
            Spacer()
            Text("\(games.count) games").font(PCFont.mono(12)).foregroundStyle(PC.ink)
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
            self.error = (error as? APIError)?.message ?? error.localizedDescription
        }
    }
}

struct AccountChip: View {
    var logo: String
    var template: Bool
    var name: String
    var body: some View {
        HStack(spacing: 5) {
            Image(logo).renderingMode(template ? .template : .original).resizable().frame(width: 14, height: 14)
            Text(name).font(PCFont.mono(12, .medium))
        }
        .foregroundStyle(PC.ink)
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
    }
}

struct GameRowView: View {
    let game: GameRow
    let mistakes: Int

    static func outcome(_ g: GameRow) -> String? { GameOutcome.of(g) }

    var body: some View {
        let outcome = Self.outcome(game)
        HStack(spacing: 12) {
            Rectangle()
                .fill(outcome == "win" ? PC.correct : outcome == "loss" ? PC.incorrect : PC.surface3)
                .frame(width: 6)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text("vs \(game.opponent ?? "Opponent")").font(PCFont.headingMD).lineLimit(1)
                    if let r = game.opponentRating { Text("(\(r))").font(PCFont.mono(12)) }
                }
                Text(game.openingFamily ?? game.openingName ?? "Opening not classified")
                    .font(PCFont.small).lineLimit(1)
                HStack(spacing: 8) {
                    if let d = game.playedDate { Text(d.formatted(date: .abbreviated, time: .omitted)).font(PCFont.mono(11)) }
                    if let tc = game.timeControl { Text(tc).font(PCFont.mono(11)) }
                }
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                if mistakes > 0 {
                    Pill(text: "\(mistakes) mistake\(mistakes == 1 ? "" : "s")", fill: PC.surface)
                } else if game.isAnalyzed {
                    Pill(text: "Clean", fill: PC.surface)
                } else {
                    Pill(text: "Not analyzed", fill: PC.surface3)
                }
                Image(systemName: "chevron.right").font(.system(size: 12, weight: .semibold))
            }
        }
        .foregroundStyle(PC.ink)
        .padding(.trailing, 12)
        .frame(minHeight: 72)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
    }
}
