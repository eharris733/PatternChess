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
        var icon: PCIcon {
            switch self {
            case .overview: .insights
            case .blunders: .blunder
            case .openings: .openings
            case .endgames: .endgames
            case .leaderboard: .leaderboard
            }
        }
    }

    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    @State private var chapter: Chapter = .overview
    @State private var data = InsightsData()
    @State private var request = InsightsRequest.shared

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                TopBar(title: "Insights")
                chapterTabs
                switch chapter {
                case .overview:
                    // Lifetime numbers moved here from Today ("Your stats").
                    StatsStrip()
                    OverviewChapter(data: data)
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
        // Today's Explore tiles open a chapter ("See openings").
        .onChange(of: request.chapter, initial: true) { _, requested in
            guard let requested else { return }
            chapter = requested
            request.chapter = nil
        }
        .task(id: sync.finishedRuns) { await data.load(force: data.loaded) }
        .onAppear {
            #if DEBUG
            // Screenshots: PC_DEBUG_CHAPTER=Leaderboard opens that chapter.
            if let c = ProcessInfo.processInfo.environment["PC_DEBUG_CHAPTER"].flatMap(Chapter.init(rawValue:)) { chapter = c }
            #endif
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    private var chapterTabs: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Chapter.allCases) { c in
                        let active = c == chapter
                        Button {
                            chapter = c
                            withAnimation { proxy.scrollTo(c.id, anchor: .center) }
                        } label: {
                            VStack(spacing: 4) {
                                Icon(c.icon, size: 34)
                                Text(c.rawValue)
                                    .font(PCFont.inter(13, active ? .bold : .medium, relativeTo: .caption))
                                    .lineLimit(1)
                            }
                            .foregroundStyle(PC.ink)
                            .padding(.horizontal, 10)
                            .frame(minWidth: 84)
                            .padding(.vertical, 8)
                            .background(active ? PC.action.opacity(0.35) : PC.surface)
                            .background(PC.surface)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: active ? PC.border : PC.hairline))
                        }
                        .buttonStyle(PCRowButtonStyle())
                        .id(c.id)
                        .accessibilityAddTraits(active ? .isSelected : [])
                        .accessibilityIdentifier("chapter-\(c.rawValue.lowercased())")
                    }
                }
                .padding(.horizontal, 16)
            }
            .padding(.horizontal, -16)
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
    private(set) var error: Error?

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
            scenarios = EndgameScenarioStore.shared.trainable(await s ?? [])
            loaded = true
            error = nil
        } catch {
            if !Task.isCancelled { self.error = error }
        }
    }

    var tacticRows: [BlunderStatRow] { blunders.filter { ($0.kind ?? "tactic") == "tactic" } }
    var analyzedGames: [GameRow] { games.filter(\.isAnalyzed) }

    /// "win" | "loss" | "draw" from the player's side.
    func outcome(_ g: GameRow) -> String? { GameOutcome.of(g) }
}

private struct EmptyChapter: View {
    var title: String
    var text: String
    var icon: PCIcon
    var body: some View {
        PCEmptyState(title: title, message: text, icon: icon)
    }
}

private struct LoadingOrError: View {
    let data: InsightsData
    var body: some View {
        if let e = data.error {
            PCErrorCard(title: "Couldn't load your insights", error: e) { Task { await data.load(force: true) } }
        } else {
            SkeletonCards(count: 3, height: 60)
        }
    }
}

/// "1 game", "3 games".
private func counted(_ n: Int, _ noun: String) -> String { "\(n) \(noun)\(n == 1 ? "" : "s")" }

// MARK: Overview

/// A chapter another tab asked Insights to open.
@MainActor
@Observable
final class InsightsRequest {
    static let shared = InsightsRequest()
    var chapter: InsightsView.Chapter?
}

/// Lifetime numbers; hidden until something is earned (no row of zeros).
private struct StatsStrip: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        if let totals = app.totals, totals.positions > 0 {
            HStack(spacing: 10) {
                StatTile(icon: .train, value: totals.positions.formatted(), label: "Positions trained")
                StatTile(icon: .today, value: totals.activeDays.formatted(), label: "Active days")
                StatTile(icon: .streak, value: (app.profile?.longestStreakDays ?? 0).formatted(), label: "Best streak")
            }
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("stats-strip")
        }
    }
}

private struct OverviewChapter: View {
    let data: InsightsData

    var body: some View {
        if !data.loaded {
            LoadingOrError(data: data)
        } else if data.games.isEmpty {
            EmptyChapter(title: "Nothing to show yet", text: "Your insights fill in as your games are checked.", icon: .insights)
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
            Text(mainBucket.map { "\($0.label) rating" } ?? "Rating").font(PCFont.headingMD)
            if let last = points.last {
                Text(verbatim: "\(last.1)").font(PCFont.mono(40, .semibold))
                Chart(points, id: \.0) { p in
                    LineMark(x: .value("Date", p.0), y: .value("Rating", p.1))
                        .foregroundStyle(PC.accent)
                        .lineStyle(StrokeStyle(lineWidth: 3, lineJoin: .round))
                        .interpolationMethod(.linear)
                }
                .chartXAxis {
                    let days = last.0.timeIntervalSince(points[0].0) / 86_400
                    // One label per date it names: days on a short span, then
                    // months, then months with their year.
                    AxisMarks(values: days < 75 ? .automatic(desiredCount: 3) : .stride(by: .month, count: max(1, Int((days / 30 / 4).rounded(.up))))) {
                        AxisValueLabel(format: days < 75 ? .dateTime.month(.abbreviated).day() : days < 330 ? .dateTime.month(.abbreviated) : .dateTime.month(.abbreviated).year())
                            .font(PCFont.mono(12)).foregroundStyle(PC.ink)
                    }
                }
                .chartYAxis {
                    AxisMarks(values: .automatic(desiredCount: 4)) { v in
                        AxisGridLine(stroke: StrokeStyle(lineWidth: 1)).foregroundStyle(PC.ink.opacity(0.15))
                        // verbatim: ratings have no thousands separator.
                        AxisValueLabel { if let n = v.as(Int.self) { Text(verbatim: "\(n)") } }
                            .font(PCFont.mono(12)).foregroundStyle(PC.ink)
                    }
                }
                .chartYScale(domain: .automatic(includesZero: false))
                .frame(height: 170)
                .accessibilityLabel("Rating over time, now \(last.1)")
                if let hi = points.map(\.1).max(), let lo = points.map(\.1).min() {
                    Text(verbatim: "Highest \(hi) · Lowest \(lo)").font(PCFont.mono(13))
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
            Text("Results in \(counted(outcomes.count, "game"))").font(PCFont.headingMD)
            GeometryReader { geo in
                HStack(spacing: 0) {
                    Rectangle().fill(PC.correct).frame(width: geo.size.width * CGFloat(wins) / CGFloat(total))
                    Rectangle().fill(PC.surface3).frame(width: geo.size.width * CGFloat(draws) / CGFloat(total))
                    Rectangle().fill(PC.incorrect).frame(width: geo.size.width * CGFloat(losses) / CGFloat(total))
                }
            }
            .frame(height: 24)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .clipped()
            HStack(spacing: 14) {
                Text("\(wins) won").font(PCFont.mono(14, .semibold))
                Text("\(draws) drawn").font(PCFont.mono(14, .semibold))
                Text("\(losses) lost").font(PCFont.mono(14, .semibold))
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard()
    }

    private var blundersPerGame: some View {
        let analyzed = data.analyzedGames.count
        let tactics = data.tacticRows.count
        return VStack(alignment: .leading, spacing: 6) {
            Text("Mistakes per game").font(PCFont.headingMD)
            Text(analyzed > 0 ? String(format: "%.1f", Double(tactics) / Double(analyzed)) : "–").font(PCFont.mono(40, .semibold))
            Text("\(counted(tactics, "mistake")) to train from \(counted(analyzed, "game")).").font(PCFont.small)
        }
        .foregroundStyle(PC.ink)
        .pcCard()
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
            EmptyChapter(title: "No mistakes yet", text: "They show up here as your games are checked.", icon: .clean)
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
                            Glyph(.forward, size: 13)
                        }
                        PCProgressBar(value: Double(count) / Double(denom))
                    }
                    .foregroundStyle(PC.ink)
                    .frame(minHeight: PC.tap)
                }
                .buttonStyle(PCRowButtonStyle())
            }
            if rows.isEmpty { Text("Forks, pins and the rest show up once your games get a deeper check.").font(PCFont.small) }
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
                        Rectangle().fill(PC.action)
                            .frame(height: max(4, 110 * share))
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                        Icon(p == "opening" ? .openings : p == "endgame" ? .endgames : .middlegame, size: 30)
                        Text(Labels.phase[p] ?? p).font(PCFont.small)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .frame(height: 200, alignment: .bottom)
        }
        .foregroundStyle(PC.ink)
        .pcCard()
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
            EmptyChapter(title: "No opening report yet", text: "It comes from checking your games against opening theory on patternchess.com.", icon: .openings)
        } else {
            VStack(alignment: .leading, spacing: 12) {
                Text("Where you leave theory").font(PCFont.headingMD).foregroundStyle(PC.ink)
                ForEach(leaks.prefix(10)) { leak in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 8) {
                            Rectangle().fill(leak.color == "black" ? Color.black : Color.white)
                                .frame(width: 18, height: 18)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                            Text(leak.family).font(PCFont.headingMD)
                        }
                        Text(leak.exits == 0
                            ? "\(counted(leak.games, "game")) as \(leak.color.capitalized). You never left theory first."
                            : "\(counted(leak.games, "game")) as \(leak.color.capitalized). You left theory first in \(leak.exits).")
                            .font(PCFont.small)
                        if !leak.drillIds.isEmpty {
                            Button("Drill \(counted(leak.drillIds.count, "position"))") {
                                router.startDrill(.positions(leak.drillIds), app: app)
                            }
                            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        }
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard(padding: 14)
                }
            }
        }
    }
}

// MARK: Endgames

private struct EndgamesChapter: View {
    let data: InsightsData
    @Environment(AppRouter.self) private var router

    var body: some View {
        if !data.loaded {
            LoadingOrError(data: data)
        } else if data.scenarios.isEmpty {
            EmptyChapter(title: "No dropped endgames", text: "When a won or drawn endgame slips away, it shows up here.", icon: .endgames)
        } else {
            let wins = data.scenarios.filter { $0.deservedResult == "win" }.count
            let draws = data.scenarios.count - wins
            let passed = data.scenarios.filter { $0.status == "passed" }.count
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Points dropped in endgames").font(PCFont.headingMD)
                    HStack(spacing: 8) {
                        StatTile(icon: .medal, value: "\(wins)", label: wins == 1 ? "Win dropped" : "Wins dropped")
                        StatTile(icon: .endgames, value: "\(draws)", label: draws == 1 ? "Draw dropped" : "Draws dropped")
                        StatTile(icon: .correct, value: "\(passed)", label: "Won back")
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    Button("Play them out") { router.openEndgames() }
                        .buttonStyle(.pcSecondary)
                }
                .foregroundStyle(PC.ink)
                .pcCard()
            }
        }
    }
}
