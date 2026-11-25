import Charts
import SwiftUI

/// Insights: Chessigma's chapter tabs over our own analysis — rating and
/// results, why and when you blunder (motifs, phases), where you leave opening
/// theory, and endgame points dropped. Every number is a share of the
/// player's own data.
struct InsightsView: View {
    enum Chapter: String, CaseIterable, Identifiable {
        case overview = "Overview", blunders = "Blunders", openings = "Openings", endgames = "Endgames", leaderboard = "Leaderboard"
        var id: String { rawValue }
        var icon: String {
            switch self {
            case .overview: "chart.bar"
            case .blunders: "exclamationmark.triangle"
            case .openings: "book.closed"
            case .endgames: "crown"
            case .leaderboard: "trophy"
            }
        }
    }

    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var chapter: Chapter = .overview
    @State private var data = InsightsData()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                TopBar(title: "Insights")
                chapterTabs
                switch chapter {
                case .overview: OverviewChapter(data: data)
                case .blunders: BlundersChapter(data: data)
                case .openings: OpeningsChapter(data: data)
                case .endgames: EndgamesChapter(data: data)
                case .leaderboard: LeaderboardChapter()
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable { await data.load(force: true) }
        .task { await data.load() }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    private var chapterTabs: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Chapter.allCases) { c in
                    let active = c == chapter
                    Button {
                        chapter = c
                        Haptics.select()
                    } label: {
                        Label(c.rawValue, systemImage: c.icon)
                            .font(PCFont.mono(13, active ? .semibold : .regular))
                            .foregroundStyle(PC.ink)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(active ? PC.surface : PC.surface3)
                            .overlay(Rectangle().strokeBorder(active ? PC.accent : PC.ink, lineWidth: active ? 2.5 : 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("chapter-\(c.rawValue.lowercased())")
                }
            }
            .padding(.vertical, 2)
        }
    }
}

@MainActor
@Observable
final class InsightsData {
    private(set) var games: [GameRow] = []
    private(set) var blunders: [BlunderStatRow] = []
    private(set) var motifs: MotifCounts?
    private(set) var deviations: [OpeningDeviationRow] = []
    private(set) var scenarios: [EndgameScenarioRow] = []
    private(set) var loaded = false
    private(set) var error: String?

    func load(force: Bool = false) async {
        if loaded && !force { return }
        do {
            async let g = API.games()
            async let b = API.allBlunderStatRows()
            async let m = try? API.motifCounts()
            async let d = try? API.openingDeviations()
            async let s = try? API.endgameScenarios()
            games = try await g
            blunders = try await b
            motifs = await m
            deviations = await d ?? []
            scenarios = await s ?? []
            loaded = true
            error = nil
        } catch {
            self.error = (error as? APIError)?.message ?? error.localizedDescription
        }
    }

    var tacticRows: [BlunderStatRow] { blunders.filter { ($0.kind ?? "tactic") == "tactic" } }
    var analyzedGames: [GameRow] { games.filter(\.isAnalyzed) }

    /// "win" | "loss" | "draw" from the player's side.
    func outcome(_ g: GameRow) -> String? { GameOutcome.of(g) }
}

private struct EmptyChapter: View {
    var text: String
    var body: some View {
        Text(text).font(PCFont.body).foregroundStyle(PC.ink).pcCard(shadow: false)
    }
}

private struct LoadingOrError: View {
    let data: InsightsData
    var body: some View {
        if let e = data.error {
            EmptyChapter(text: e)
        } else {
            ProgressView().frame(maxWidth: .infinity, minHeight: 160)
        }
    }
}

// MARK: Overview

private struct OverviewChapter: View {
    let data: InsightsData

    var body: some View {
        if !data.loaded {
            LoadingOrError(data: data)
        } else if data.games.isEmpty {
            EmptyChapter(text: "Your insights fill in once your games are synced and analyzed.")
        } else {
            VStack(alignment: .leading, spacing: 14) {
                ratingCard
                resultsCard
                blundersPerGame
            }
        }
    }

    /// The time control with the most games (a rating only means something within one).
    private var mainBucket: TimeControlBucket? {
        let buckets = data.games.compactMap { TimeControlBucket.of($0.timeControl) }
        return Dictionary(grouping: buckets, by: { $0 }).max { $0.value.count < $1.value.count }?.key
    }

    private var ratingPoints: [(Date, Int)] {
        let bucket = mainBucket
        return data.games.compactMap { g in
            guard let d = g.playedDate, let r = g.userRating, g.rated ?? true,
                  TimeControlBucket.of(g.timeControl) == bucket else { return nil }
            return (d, r)
        }
        .sorted { $0.0 < $1.0 }
        .suffix(200)
        .map { $0 }
    }

    private var ratingCard: some View {
        let points = ratingPoints
        return VStack(alignment: .leading, spacing: 10) {
            Text(mainBucket.map { "\($0.label) rating" } ?? "Rating").font(PCFont.label)
            if let last = points.last {
                Text("\(last.1)").font(PCFont.number)
                Chart(points, id: \.0) { p in
                    LineMark(x: .value("Date", p.0), y: .value("Rating", p.1))
                        .foregroundStyle(PC.accent)
                        .interpolationMethod(.monotone)
                }
                .chartYScale(domain: .automatic(includesZero: false))
                .frame(height: 150)
                .accessibilityLabel("Rating over time, now \(last.1)")
                if let hi = points.map(\.1).max(), let lo = points.map(\.1).min() {
                    Text("Highest \(hi) · Lowest \(lo)").font(PCFont.mono(12))
                }
            } else {
                Text("No rated games yet.").font(PCFont.body)
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard()
    }

    private var resultsCard: some View {
        let outcomes = data.games.compactMap(data.outcome)
        let wins = outcomes.filter { $0 == "win" }.count
        let draws = outcomes.filter { $0 == "draw" }.count
        let losses = outcomes.filter { $0 == "loss" }.count
        let total = max(1, outcomes.count)
        return VStack(alignment: .leading, spacing: 10) {
            Text("Your last \(outcomes.count) games").font(PCFont.label)
            GeometryReader { geo in
                HStack(spacing: 0) {
                    Rectangle().fill(PC.correct).frame(width: geo.size.width * CGFloat(wins) / CGFloat(total))
                    Rectangle().fill(PC.surface3).frame(width: geo.size.width * CGFloat(draws) / CGFloat(total))
                    Rectangle().fill(PC.incorrect).frame(width: geo.size.width * CGFloat(losses) / CGFloat(total))
                }
            }
            .frame(height: 12)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
            .clipped()
            HStack(spacing: 14) {
                Text("\(wins) won").font(PCFont.mono(12))
                Text("\(draws) drawn").font(PCFont.mono(12))
                Text("\(losses) lost").font(PCFont.mono(12))
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(shadow: false)
    }

    private var blundersPerGame: some View {
        let analyzed = data.analyzedGames.count
        let tactics = data.tacticRows.count
        return VStack(alignment: .leading, spacing: 6) {
            Text("Mistakes per game").font(PCFont.label)
            Text(analyzed > 0 ? String(format: "%.1f", Double(tactics) / Double(analyzed)) : "–").font(PCFont.number)
            Text("\(tactics) trainable mistakes across \(analyzed) analyzed games.").font(PCFont.small)
        }
        .foregroundStyle(PC.ink)
        .pcCard(shadow: false)
    }
}

// MARK: Blunders

private struct BlundersChapter: View {
    let data: InsightsData
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    var body: some View {
        if !data.loaded {
            LoadingOrError(data: data)
        } else if data.tacticRows.isEmpty {
            EmptyChapter(text: "No mistakes found yet. Analyzed games show up here.")
        } else {
            VStack(alignment: .leading, spacing: 14) {
                whyCard
                whenCard
            }
        }
    }

    private var whyCard: some View {
        let motifs = data.motifs
        let rows = (motifs?.counts ?? [:]).filter { $0.value > 0 }.sorted { $0.value > $1.value }.prefix(6)
        let denom = max(1, motifs?.tagged ?? 0)
        return VStack(alignment: .leading, spacing: 12) {
            Text("Why you blunder").font(PCFont.headingMD)
            ForEach(Array(rows), id: \.key) { motif, count in
                Button {
                    router.startDrill(.motif(motif), app: app)
                } label: {
                    VStack(alignment: .leading, spacing: 5) {
                        HStack {
                            Text(Labels.motif[motif] ?? motif).font(PCFont.body)
                            Spacer()
                            Text("\(Int((Double(count) / Double(denom) * 100).rounded()))%").font(PCFont.mono(13, .semibold))
                            Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
                        }
                        PCProgressBar(value: Double(count) / Double(denom))
                    }
                    .foregroundStyle(PC.ink)
                }
                .buttonStyle(.plain)
            }
            if rows.isEmpty { Text("Motifs appear after the deeper analysis pass.").font(PCFont.small) }
        }
        .foregroundStyle(PC.ink)
        .pcCard()
    }

    private var whenCard: some View {
        let rows = data.tacticRows
        let total = max(1, rows.count)
        let phases = ["opening", "middlegame", "endgame"]
        return VStack(alignment: .leading, spacing: 12) {
            Text("When they happen").font(PCFont.headingMD)
            HStack(alignment: .bottom, spacing: 12) {
                ForEach(phases, id: \.self) { p in
                    let n = rows.filter { ($0.phase ?? "middlegame") == p }.count
                    let share = Double(n) / Double(total)
                    VStack(spacing: 6) {
                        Text("\(Int((share * 100).rounded()))%").font(PCFont.mono(13, .semibold))
                        Rectangle().fill(PC.accent)
                            .frame(height: max(4, 110 * share))
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                        Text(Labels.phase[p] ?? p).font(PCFont.small)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .frame(height: 160, alignment: .bottom)
        }
        .foregroundStyle(PC.ink)
        .pcCard(shadow: false)
    }
}

// MARK: Openings

private struct OpeningsChapter: View {
    let data: InsightsData
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    struct Leak: Identifiable {
        let id: String
        let family: String
        let color: String
        let exits: Int
        let games: Int
        let drillIds: [String]
    }

    private var leaks: [Leak] {
        let byOpening = Dictionary(grouping: data.deviations.filter { $0.openingFamily != nil }) {
            "\($0.openingFamily ?? "")|\($0.userColor ?? "")"
        }
        return byOpening.map { key, rows in
            let exits = rows.filter { $0.status == "user_left" }
            return Leak(id: key, family: rows[0].openingFamily ?? "", color: rows[0].userColor ?? "",
                        exits: exits.count, games: rows.count, drillIds: Array(Set(exits.compactMap(\.blunderId))))
        }
        .filter { $0.games >= 2 }
        .sorted { ($0.exits, $0.games) > ($1.exits, $1.games) }
    }

    var body: some View {
        if !data.loaded {
            LoadingOrError(data: data)
        } else if leaks.isEmpty {
            EmptyChapter(text: "Opening insights appear after we check your games against the book.")
        } else {
            VStack(alignment: .leading, spacing: 12) {
                Text("Where you leave theory").font(PCFont.headingMD).foregroundStyle(PC.ink)
                ForEach(leaks.prefix(10)) { leak in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 8) {
                            Rectangle().fill(leak.color == "black" ? Color.black : Color.white)
                                .frame(width: 12, height: 12)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                            Text(leak.family).font(PCFont.headingMD)
                        }
                        Text("You played it in \(leak.games) games as \(leak.color.capitalized) and left theory with a mistake in \(leak.exits).")
                            .font(PCFont.small)
                        if !leak.drillIds.isEmpty {
                            Button("Drill \(leak.drillIds.count)") {
                                router.startDrill(.positions(leak.drillIds), app: app)
                            }
                            .buttonStyle(.pc(.secondary, fullWidth: false))
                        }
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard(padding: 14, shadow: false)
                }
            }
        }
    }
}

// MARK: Endgames

private struct EndgamesChapter: View {
    let data: InsightsData
    @Environment(\.openURL) private var openURL

    var body: some View {
        if !data.loaded {
            LoadingOrError(data: data)
        } else if data.scenarios.isEmpty {
            EmptyChapter(text: "No dropped endgames yet. When a won or drawn endgame slips away, it shows up here.")
        } else {
            let wins = data.scenarios.filter { $0.deservedResult == "win" }.count
            let draws = data.scenarios.count - wins
            let passed = data.scenarios.filter { $0.status == "passed" }.count
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Points dropped in endgames").font(PCFont.headingMD)
                    Text("\(wins) wins and \(draws) draws slipped away in the endgame. You've rescued \(passed) of them in play-outs.")
                        .font(PCFont.body)
                    Button("Play them out on the web") { openURL(APIConfig.siteURL.appendingPathComponent("endgames")) }
                        .buttonStyle(.pcSecondary)
                }
                .foregroundStyle(PC.ink)
                .pcCard()
            }
        }
    }
}
