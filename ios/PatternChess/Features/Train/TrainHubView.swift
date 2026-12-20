import SwiftUI

/// The Blunders tab (renamed from Train, 2026-12-16 review): opens straight
/// into today's queue, a drill embedded in the tab. The picker is behind
/// "Choose a focus".
struct TrainHubView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    /// The drill loads the first time the tab is shown, not at launch.
    @State private var opened = false
    @State private var focus: DrillFocus = .due
    @State private var run = UUID()
    @State private var picking = false

    var body: some View {
        Group {
            if opened {
                DrillView(focus: focus, embedded: true, onChooseFocus: { picking = true })
                    .id(run)
            } else {
                Color.clear.pcScreen()
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .onChange(of: router.tab, initial: true) { _, tab in
            if tab == .train { opened = true }
        }
        .sheet(isPresented: $picking) {
            FocusPickerView(onPick: pick)
                .environment(app)
                .environment(router)
        }
    }

    /// A focus from the picker runs here in the tab; Openings and Endgames have their own screens.
    private func pick(_ choice: FocusPickerView.Choice) {
        picking = false
        Task { @MainActor in
            // Let the sheet go before anything else presents.
            try? await Task.sleep(for: .milliseconds(350))
            switch choice {
            case .endgames:
                if app.quota.endgames.locked { router.paywall = .dailyLimit(.endgames) } else { router.openEndgames() }
            case .openings: router.openOpenings()
            case .drill(let next):
                let kind = next.quotaKind
                if !app.quota.unlimited, app.quota[kind].locked {
                    router.paywall = .dailyLimit(kind)
                    return
                }
                focus = next
                run = UUID()
            }
        }
    }
}

/// "Choose a focus": PatternChess's activities (the due queue, openings,
/// endgames, practice ahead) and the positions by theme.
struct FocusPickerView: View {
    enum Choice { case drill(DrillFocus), openings, endgames }

    var onPick: (Choice) -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var motifs: MotifCounts?
    @State private var motifsFailed = false
    @State private var segment: Segment = .mixed

    enum Segment: String, CaseIterable { case mixed = "Mixed", themes = "Themes" }

    private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Choose a focus", leading: .close, onLeading: { dismiss() })
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    PCSegmented(options: Segment.allCases, selection: $segment) { $0.rawValue }
                    if segment == .mixed {
                        grid
                        if !app.courses.courses.isEmpty { CoursesCard() }
                    } else { themes }
                }
                .padding(16)
            }
        }
        .pcScreen()
        .refreshable { await reload() }
        .task { await reload() }
        .accessibilityIdentifier("focus-picker")
    }

    private var grid: some View {
        LazyVGrid(columns: columns, spacing: 12) {
            ToolCard(icon: .train, title: "Blunders", subtitle: "Mistakes from your games, on a schedule",
                     status: dueStatus, statusDone: app.counts.map { $0.dueTrain == 0 && $0.positionsToday > 0 } ?? false,
                     locked: app.quota.positions.locked) {
                onPick(.drill((app.counts?.dueTrain ?? 0) > 0 ? .due : .practiceAhead))
            }
            .accessibilityIdentifier("tool-due")
            ToolCard(icon: .openings, title: "Openings", subtitle: "Where you left theory",
                     status: openingsStatus, statusDone: app.counts.map { $0.dueOpenings == 0 && $0.openingReviewsToday > 0 } ?? false,
                     locked: false) {
                onPick(.openings)
            }
            .accessibilityIdentifier("tool-openings")
            ToolCard(icon: .endgames, title: "Endgames", subtitle: "Hold the points you dropped",
                     status: endgamesStatus, statusDone: (app.counts?.dueEndgames ?? 0) == 0 && (app.counts?.endgamePlayoutsToday ?? 0) > 0,
                     locked: app.quota.endgames.locked) {
                onPick(.endgames)
            }
            .accessibilityIdentifier("tool-endgames")
            ToolCard(icon: .ahead, title: "Practice ahead", subtitle: "Positions due soon",
                     status: upcomingStatus, statusDone: false,
                     locked: app.quota.positions.locked) {
                onPick(.drill(.practiceAhead))
            }
            .accessibilityIdentifier("tool-practice")
        }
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
        if c.dueOpenings > 0 { return "\(c.dueOpenings) due" }
        return c.openingReviewsToday > 0 ? "Trained today" : "None due"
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

    @ViewBuilder private var themes: some View {
        if let motifs {
            let sorted = motifs.counts.filter { $0.value > 0 }.sorted { $0.value > $1.value }
            if sorted.isEmpty {
                PCEmptyState(title: "No themes yet", message: "Forks, pins and the rest show up here once your games are checked.", icon: .train)
            } else {
                VStack(spacing: 10) {
                    ForEach(sorted, id: \.key) { motif, count in
                        Button {
                            onPick(.drill(.motif(motif)))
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

/// Courses on the Train tab: your course (its next lesson), else an invitation.
private struct CoursesCard: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    var body: some View {
        let store = app.courses
        let focus = store.focus ?? store.lastPlayed
        let next = focus.flatMap { CoursePacing.nextDay(total: $0.days.count, done: store.done($0.slug)) }
        Button {
            if let focus { router.openCourses(slug: focus.slug, day: next?.day) } else { router.openCourses() }
        } label: {
            HStack(alignment: .center, spacing: 12) {
                if let course = focus ?? store.courses.first {
                    CourseThumbnail(course: course, compact: true)
                        .frame(width: 104)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Courses").font(PCFont.headingMD)
                    if let focus {
                        Text(focus.title).font(PCFont.small).lineLimit(2)
                        Text(next.map { "Next: day \($0.day)" } ?? "Finished").font(PCFont.mono(13, .semibold))
                    } else {
                        Text("Video lessons from chess creators, matched to your games").font(PCFont.small).lineLimit(3)
                    }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Glyph(.forward, size: 14)
            }
            .foregroundStyle(PC.ink)
        }
        .buttonStyle(.pcCard(padding: 14))
        .accessibilityIdentifier("tool-courses")
    }
}

