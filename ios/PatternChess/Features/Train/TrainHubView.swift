import SwiftUI

/// The Train tab: Chessigma's grid of tools with a status line each, holding
/// PatternChess's activities (due queue, openings, endgames, practice ahead),
/// then "Mixed / Themes" (the woodpecker split) by motif.
struct TrainHubView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.openURL) private var openURL
    @State private var motifs: MotifCounts?
    @State private var segment: Segment = .mixed

    enum Segment: String, CaseIterable { case mixed = "Mixed", themes = "Themes" }

    private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                TopBar(title: "Train")
                Picker("Mode", selection: $segment) {
                    ForEach(Segment.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)

                if segment == .mixed {
                    LazyVGrid(columns: columns, spacing: 12) {
                        ToolCard(icon: "target", title: "Your positions", subtitle: "Mistakes from your games, on a schedule",
                                 status: dueStatus, statusDone: (app.counts?.dueTrain ?? 0) == 0,
                                 locked: app.quota.positions.locked) {
                            router.startDrill((app.counts?.dueTrain ?? 0) > 0 ? .due : .practiceAhead, app: app)
                        }
                        .accessibilityIdentifier("tool-due")
                        ToolCard(icon: "book.closed", title: "Openings", subtitle: "Where you left theory",
                                 status: openingsStatus, statusDone: (app.counts?.dueOpenings ?? 0) == 0,
                                 locked: app.quota.openings.locked) {
                            router.startDrill(.openings, app: app)
                        }
                        .accessibilityIdentifier("tool-openings")
                        ToolCard(icon: "crown", title: "Endgames", subtitle: "Hold the points you dropped",
                                 status: endgamesStatus, statusDone: (app.counts?.dueEndgames ?? 0) == 0 && (app.counts?.endgamePlayoutsToday ?? 0) > 0,
                                 locked: app.quota.endgames.locked) {
                            router.showEndgames = true
                        }
                        ToolCard(icon: "forward", title: "Practice ahead", subtitle: "Positions due soon",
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
        motifs = await m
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
        .pcCard(shadow: false)
    }

    @ViewBuilder private var themes: some View {
        if let motifs {
            let sorted = motifs.counts.filter { $0.value > 0 }.sorted { $0.value > $1.value }
            if sorted.isEmpty {
                Text("Themes appear once your games are analyzed.")
                    .font(PCFont.body).foregroundStyle(PC.ink).pcCard(shadow: false)
            } else {
                VStack(spacing: 10) {
                    ForEach(sorted, id: \.key) { motif, count in
                        Button {
                            router.startDrill(.motif(motif), app: app)
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(Labels.motif[motif] ?? motif).font(PCFont.headingMD)
                                    Text("\(count) position\(count == 1 ? "" : "s")").font(PCFont.mono(12))
                                }
                                Spacer()
                                PCProgressBar(value: motifs.tagged > 0 ? Double(count) / Double(motifs.tagged) : 0)
                                    .frame(width: 90)
                                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold))
                            }
                            .foregroundStyle(PC.ink)
                            .pcCard(padding: 14, shadow: false)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("theme-\(motif)")
                    }
                }
            }
        } else {
            ProgressView().frame(maxWidth: .infinity, minHeight: 120)
        }
    }
}

private extension String {
    func onlyIf(_ condition: Bool) -> String? { condition ? self : nil }
}

/// One tool in the grid: icon, title, one-line subtitle, status line.
struct ToolCard: View {
    var icon: String
    var title: String
    var subtitle: String
    var status: String
    var statusDone: Bool
    var locked: Bool
    var badge: String? = nil
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Image(systemName: icon)
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundStyle(PC.accent)
                    Spacer()
                    if locked { LockBadge() } else if let badge { Pill(text: badge) }
                }
                Text(title).font(PCFont.headingMD).foregroundStyle(PC.ink)
                Text(subtitle).font(PCFont.small).foregroundStyle(PC.ink).lineLimit(2, reservesSpace: true)
                HStack(spacing: 5) {
                    Image(systemName: statusDone ? "checkmark.circle.fill" : "circle")
                        .font(.system(size: 11))
                        .foregroundStyle(statusDone ? PC.correct : PC.ink)
                    Text(status).font(PCFont.mono(12, .medium)).foregroundStyle(PC.ink)
                }
            }
            .pcCard(padding: 14)
        }
        .buttonStyle(.plain)
    }
}
