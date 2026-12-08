import SwiftUI

/// The Train tab: Chessigma's grid of tools with a status line each, holding
/// PatternChess's activities (due queue, openings, endgames, practice ahead),
/// then "Mixed / Themes" (the woodpecker split) by motif.
struct TrainHubView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.openURL) private var openURL
    @State private var motifs: MotifCounts?
    @State private var motifsFailed = false
    @State private var segment: Segment = .mixed

    enum Segment: String, CaseIterable { case mixed = "Mixed", themes = "Themes" }

    private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                TopBar(title: "Train")
                PCSegmented(options: Segment.allCases, selection: $segment) { $0.rawValue }

                if segment == .mixed {
                    LazyVGrid(columns: columns, spacing: 12) {
                        ToolCard(icon: .train, title: "Your positions", subtitle: "Mistakes from your games, on a schedule",
                                 status: dueStatus, statusDone: app.counts.map { $0.dueTrain == 0 && $0.positionsToday > 0 } ?? false,
                                 locked: app.quota.positions.locked) {
                            router.startDrill((app.counts?.dueTrain ?? 0) > 0 ? .due : .practiceAhead, app: app)
                        }
                        .accessibilityIdentifier("tool-due")
                        ToolCard(icon: .openings, title: "Openings", subtitle: "Where you left theory",
                                 status: openingsStatus, statusDone: app.counts.map { $0.dueOpenings == 0 && $0.openingReviewsToday > 0 } ?? false,
                                 locked: app.quota.openings.locked) {
                            router.startDrill(.openings, app: app)
                        }
                        .accessibilityIdentifier("tool-openings")
                        ToolCard(icon: .endgames, title: "Endgames", subtitle: "Hold the points you dropped",
                                 status: endgamesStatus, statusDone: (app.counts?.dueEndgames ?? 0) == 0 && (app.counts?.endgamePlayoutsToday ?? 0) > 0,
                                 locked: app.quota.endgames.locked) {
                            router.openEndgames()
                        }
                        .accessibilityIdentifier("tool-endgames")
                        ToolCard(icon: .ahead, title: "Practice ahead", subtitle: "Positions due soon",
                                 status: upcomingStatus, statusDone: false,
                                 locked: app.quota.positions.locked) {
                            router.startDrill(.practiceAhead, app: app)
                        }
                        .accessibilityIdentifier("tool-practice")
                    }
                    howItWorks
                } else {
                    themes
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable { await reload() }
        .task { await reload() }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    private func reload() async {
        async let m = try? API.motifCounts()
        await app.refreshCounts()
        let loaded = await m
        if let loaded { motifs = loaded }
        motifsFailed = loaded == nil
    }

    private var dueStatus: String {
        guard let c = app.counts else { return " " }
        return c.dueTrain > 0 ? "\(c.dueTrain) due" : "Queue clear"
    }

    private var openingsStatus: String {
        guard let c = app.counts else { return " " }
        if c.openingDrillCount == 0 { return "None yet" }
        return c.dueOpenings > 0 ? "\(c.dueOpenings) due" : "Trained today".onlyIf(c.openingReviewsToday > 0) ?? "None due"
    }

    private var endgamesStatus: String {
        guard let c = app.counts else { return " " }
        if c.endgameScenarioCount == 0 { return "None yet" }
        return c.dueEndgames > 0 ? "\(c.dueEndgames) due" : "\(c.endgameScenarioCount) saved"
    }

    private var upcomingStatus: String {
        guard let c = app.counts else { return " " }
        if let up = c.upcomingTrain { return up > 0 ? "\(up) coming up" : "Nothing yet" }
        return c.dueTrain > 0 ? "After your queue" : " "
    }

    private var howItWorks: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("How training works").font(PCFont.headingMD)
            Text("Every position is a mistake from one of your games. Solve it on the first try and it comes back after 1, 3, 7 and 21 days, then every 8 weeks. Miss it and it starts over tomorrow.")
                .font(PCFont.body)
        }
        .foregroundStyle(PC.ink)
        .pcCard()
    }

    @ViewBuilder private var themes: some View {
        if let motifs {
            let sorted = motifs.counts.filter { $0.value > 0 }.sorted { $0.value > $1.value }
            if sorted.isEmpty {
                PCEmptyState(title: "No themes yet", message: "Forks, pins and the rest show up here once your games are checked.", icon: .train)
            } else {
                VStack(spacing: 10) {
                    ForEach(sorted, id: \.key) { motif, count in
                        Button {
                            router.startDrill(.motif(motif), app: app)
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(Labels.motif[motif] ?? motif).font(PCFont.headingMD)
                                    Text("\(count) position\(count == 1 ? "" : "s")").font(PCFont.mono(13))
                                }
                                .multilineTextAlignment(.leading)
                                Spacer()
                                PCProgressBar(value: motifs.tagged > 0 ? Double(count) / Double(motifs.tagged) : 0)
                                    .frame(width: 90)
                                Glyph(.forward, size: 14)
                            }
                            .foregroundStyle(PC.ink)
                        }
                        .buttonStyle(.pcCard(padding: 14))
                        .accessibilityIdentifier("theme-\(motif)")
                    }
                }
            }
        } else if motifsFailed {
            PCErrorCard(title: "Couldn't load your themes") { Task { await reload() } }
        } else {
            SkeletonCards()
        }
    }
}

private extension String {
    func onlyIf(_ condition: Bool) -> String? { condition ? self : nil }
}

/// One tool in the grid: icon, title, one-line subtitle, status line.
struct ToolCard: View {
    var icon: PCIcon
    var title: String
    var subtitle: String
    var status: String
    /// Trained today with nothing left due: a green check.
    var statusDone: Bool
    var locked: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .top) {
                    Icon(icon, size: 56)
                    Spacer(minLength: 0)
                    if locked { LockBadge() }
                }
                Text(title).font(PCFont.headingMD).lineLimit(1).minimumScaleFactor(0.8)
                Text(subtitle).font(PCFont.small).lineLimit(2, reservesSpace: true).multilineTextAlignment(.leading)
                HStack(spacing: 5) {
                    if statusDone { Glyph(.check, size: 13).foregroundStyle(PC.correctText) }
                    Text(status).font(PCFont.mono(13, .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                }
                .padding(.top, 2)
            }
            .foregroundStyle(PC.ink)
        }
        .buttonStyle(.pcCard(padding: 14))
    }
}
