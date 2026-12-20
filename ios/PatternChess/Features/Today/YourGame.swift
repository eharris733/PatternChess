import SwiftUI

/// "Your game" (YourGame.tsx): six plain rows, each with one short fact about
/// the player. A tap opens the row in place with its bars, one Practice button
/// and a way to see the rest; one row is open at a time and all start closed.
/// A row waits until its numbers mean something.
struct YourGame: View {
    let facts: GameFacts?
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var open: RowId?
    @State private var allMotifs = false
    @State private var showAchievements = false

    enum RowId: String, CaseIterable { case tactics, openings, endgames, winning, time, progress }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Your game").font(PCFont.headingMD).foregroundStyle(PC.ink).accessibilityAddTraits(.isHeader)
            RowPanel {
                if let facts {
                    let ids = rows(facts)
                    ForEach(ids, id: \.self) { id in
                        if id != ids.first { RowDivider() }
                        row(id, facts)
                    }
                } else {
                    ForEach(0..<6, id: \.self) { i in
                        if i > 0 { RowDivider() }
                        HStack(spacing: 12) {
                            Skeleton(width: 32, height: 32)
                            Skeleton(width: 176, height: 24)
                            Spacer()
                        }
                        .padding(.horizontal, 14)
                        .frame(minHeight: 64)
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("your-game")
        .sheet(isPresented: $showAchievements) {
            AchievementsView(onBack: { showAchievements = false }).pcScreen()
                .environment(app)
                .environment(router)
        }
        #if DEBUG
        .onAppear { if let r = DebugLaunch.todayRow.flatMap(RowId.init(rawValue:)) { open = r } }
        #endif
    }

    private func rows(_ f: GameFacts) -> [RowId] {
        RowId.allCases.filter {
            switch $0 {
            case .tactics: f.showsTactics
            case .openings: f.showsOpenings
            case .endgames: f.showsEndgames
            case .winning: f.showsWinning
            case .time: f.showsTime
            case .progress: true
            }
        }
    }

    @ViewBuilder private func row(_ id: RowId, _ f: GameFacts) -> some View {
        switch id {
        case .tactics:
            item(id, .train, "Tactics", f.topMotif.map { "\($0.motif.label): \(plural($0.count, "time", "times"))" }) { tactics(f) }
        case .openings:
            item(id, .openings, "Openings", f.openings.first.map { "\(OpeningKey.family($0.key)): \(won($0))% won" }) { openings(f) }
        case .endgames:
            item(id, .endgames, "Endgames", f.endgames.fact) { endgames(f) }
        case .winning:
            let n = f.states[.missedWin]?.count ?? 0
            item(id, .medal, "Winning positions", n > 0 ? "\(plural(n, "win", "wins")) slipped away" : "You hold on to them") { winning(f) }
        case .time:
            let n = f.lowTime.count
            item(id, .clock, "Time trouble", n > 0 ? "\(plural(n, "blunder", "blunders")) on low time" : "No blunders on low time") { time(f) }
        case .progress:
            let path = PathProgress(trained: app.totals?.positions ?? 0)
            item(id, .insights, "Progress", path.next == nil
                ? PlanCopy.pathPill(path.trained)
                : "\(plural(path.remaining, "position", "positions")) to your next reward") { progress(f, path) }
        }
    }

    private func item<D: View>(_ id: RowId, _ icon: PCIcon, _ title: String, _ fact: String?, @ViewBuilder detail: () -> D) -> some View {
        OpenRow(id: id.rawValue, icon: icon, title: title, fact: fact, open: open == id,
                onToggle: { open = open == id ? nil : id }, detail: detail)
    }

    // MARK: Rows

    @ViewBuilder private func tactics(_ f: GameFacts) -> some View {
        let top = Double(f.motifs.first?.count ?? 1)
        bars {
            ForEach(allMotifs ? f.motifs : Array(f.motifs.prefix(GameFacts.topMotifs)), id: \.motif) { m in
                FactBar(label: m.motif.label, value: "\(m.count)", share: Double(m.count) / top, id: "motif-\(m.motif.rawValue)") {
                    train(.motif(m.motif.rawValue))
                }
            }
        }
        if allMotifs, f.phaseTotal >= GameFacts.minBlunders {
            let total = Double(f.phaseTotal)
            bars {
                Text("When your blunders happen").font(PCFont.bodyStrong)
                ForEach(BlunderPhase.allCases, id: \.self) { p in
                    let ids = f.phases[p] ?? []
                    let share = Double(ids.count) / total
                    FactBar(label: p.label, value: "\(Int((share * 100).rounded()))%", share: share, tick: f.benchmark?[p], id: "phase-\(p.rawValue)",
                            action: ids.isEmpty ? nil : { train(ids: ids) })
                }
                if f.benchmark != nil { Text("The marks show players rated \(f.band).").font(PCFont.small) }
            }
        }
        if let m = f.topMotif { practise("Practice tactics") { train(.motif(m.motif.rawValue)) } }
        if f.motifs.count > GameFacts.topMotifs {
            RowLink(text: allMotifs ? "Show fewer" : "All \(plural(f.motifs.count, "pattern", "patterns"))", id: "tactics-all") {
                withAnimation(.snappy(duration: 0.2)) { allMotifs.toggle() }
            }
        }
    }

    @ViewBuilder private func openings(_ f: GameFacts) -> some View {
        bars {
            ForEach(f.openings.prefix(GameFacts.topOpenings), id: \.key) { r in
                FactBar(label: "\(OpeningKey.family(r.key)), as \(OpeningKey.side(r.key) == .white ? "White" : "Black")",
                        value: "\(won(r))% won", share: Double(won(r)) / 100, id: "opening-row") { showOpenings() }
            }
        }
        if !app.plan.openingsIdle { practise("Practice openings") { router.startDrill(.openings, app: app) } }
        RowLink(text: "All \(plural(f.openings.count, "opening", "openings"))", id: "openings-all", action: showOpenings)
    }

    @ViewBuilder private func endgames(_ f: GameFacts) -> some View {
        let e = f.endgames, total = Double(max(1, f.endgames.total))
        bars {
            if e.wins > 0 { FactBar(label: "Missed wins", value: "\(e.wins)", share: Double(e.wins) / total) }
            if e.draws > 0 { FactBar(label: "Missed draws", value: "\(e.draws)", share: Double(e.draws) / total) }
            FactBar(label: "Rescued", value: PlanCopy.countOf(done: e.rescued, goal: e.total), share: Double(e.rescued) / total)
        }
        practise("Practice endgames") { router.openEndgames() }
        RowLink(text: "Endings to know", id: "endgames-all") { router.openEndgames() }
    }

    @ViewBuilder private func winning(_ f: GameFacts) -> some View {
        Text("Your blunders, by how the game stood").font(PCFont.bodyStrong)
        bars {
            ForEach(GameStats.State.allCases, id: \.self) { s in
                let ids = f.states[s] ?? []
                FactBar(label: s.label, value: "\(ids.count)", share: Double(ids.count) / Double(max(1, f.stateTotal)), id: "state-\(s.rawValue)",
                        action: ids.isEmpty ? nil : { train(ids: ids) })
            }
        }
        if let ids = f.states[.missedWin], !ids.isEmpty { practise("Practice winning") { train(ids: ids) } }
    }

    @ViewBuilder private func time(_ f: GameFacts) -> some View {
        let low = f.lowTime.count
        if low > 0 {
            bars {
                ForEach(BlunderPhase.allCases.reversed(), id: \.self) { p in
                    let n = f.lowTimeByPhase[p] ?? 0
                    FactBar(label: "In the \(p.label.lowercased())", value: "\(n)", share: Double(n) / Double(low))
                }
            }
        }
        if f.timedMoves >= GameFacts.minTimedMoves {
            VStack(alignment: .leading, spacing: 6) {
                Text("Your time per move").font(PCFont.bodyStrong)
                HStack(alignment: .top, spacing: 8) {
                    ForEach(BlunderPhase.allCases, id: \.self) { p in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.label).font(PCFont.small).lineLimit(1).minimumScaleFactor(0.8)
                            Text(f.pace[p].map { "\(Int($0.rounded())) s" } ?? PlanCopy.noneYet).font(PCFont.mono(15, .bold))
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityElement(children: .combine)
                    }
                }
            }
            .accessibilityIdentifier("pace")
        }
        if low > 0 { practise(low == 1 ? "Practice this one" : "Practice these \(min(low, GameFacts.sessionSize))") { train(ids: f.lowTime) } }
        if f.timedMoves >= GameFacts.minTimedMoves, !f.longThinks.isEmpty {
            RowLink(text: "Practice the ones you thought longest on", id: "long-thinks") { train(ids: f.longThinks) }
        }
    }

    @ViewBuilder private func progress(_ f: GameFacts, _ path: PathProgress) -> some View {
        PathBlock(path: path)
        if f.positions > 0 {
            let total = Double(f.positions)
            bars {
                Text("\(plural(f.positions, "position", "positions")) in your vault").font(PCFont.bodyStrong)
                ForEach([SrBucket.new, .learning, .tryAgain, .mastered], id: \.self) { b in
                    let n = f.ladder[b] ?? 0
                    if b != .tryAgain || n > 0 { FactBar(label: b.label, value: "\(n)", share: Double(n) / total) }
                }
                Text(f.rank.next.map { "\(f.rank.current.name) · \(f.rank.remainingToNext) to \($0.name)" } ?? f.rank.current.name)
                    .font(PCFont.small)
                    .accessibilityIdentifier("rank-line")
            }
        }
        HStack(spacing: 20) {
            RowLink(text: "Achievements", id: "progress-achievements") { showAchievements = true }
            RowLink(text: "Rating chart", id: "progress-rating") {
                InsightsRequest.shared.chapter = .overview
                router.tab = .insights
            }
        }
    }

    // MARK: Pieces

    private func bars<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 6, content: content)
    }

    private func practise(_ title: String, action: @escaping () -> Void) -> some View {
        Button(title, action: action).buttonStyle(.pcPrimary).accessibilityIdentifier("row-practice")
    }

    private func won(_ r: OpeningTable.Row) -> Int { OpeningTable.wonPct(games: r.games, wins: r.wins) ?? 0 }
    private func train(_ focus: DrillFocus) { router.startDrill(focus, app: app) }
    private func train(ids: [String]) { train(.positions(Array(ids.prefix(GameFacts.sessionSize)))) }
    private func showOpenings() {
        InsightsRequest.shared.chapter = .openings
        router.tab = .insights
    }
    private func plural(_ n: Int, _ one: String, _ many: String) -> String { "\(n.formatted()) \(n == 1 ? one : many)" }
}
