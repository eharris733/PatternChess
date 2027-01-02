import SwiftUI

/// Leaderboards (the web's /leaderboards, `leaderboard.get`): positions solved,
/// mastered, openings, endgames, Elo gained and streaks, this week or all time,
/// with your own row pinned. Labels are chess handles or display names, never ids.
struct LeaderboardChapter: View {
    @Environment(AppModel.self) private var app
    @State private var metric: LeaderboardMetric = .solved
    @State private var window: LeaderboardWindow = {
        #if DEBUG
        // Screenshots: PC_DEBUG_LB_WINDOW=all opens the all-time board.
        if let w = ProcessInfo.processInfo.environment["PC_DEBUG_LB_WINDOW"].flatMap(LeaderboardWindow.init(rawValue:)) { return w }
        #endif
        return .week
    }()
    @State private var board: Leaderboard?
    @State private var error: Error?
    /// Switching boards: the old one stays, dimmed, until the new one is in.
    @State private var switching = false

    private static let metricLabel: [LeaderboardMetric: String] = [
        .gold: "Richest", .solved: "Positions", .mastered: "Mastered", .openings: "Openings",
        .endgames: "Endgames", .elo: "Elo gained", .streak: "Streak",
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(LeaderboardMetric.allCases.filter { $0 != .gold || app.gold.on }, id: \.self) { m in
                        Button { metric = m; if m == .gold { window = .week } } label: {
                            Text(Self.metricLabel[m] ?? m.rawValue)
                                .font(PCFont.mono(14, .semibold))
                                .padding(.horizontal, 12).frame(minHeight: PC.tap)
                                .background(m == metric ? PC.ink : PC.surface)
                                .foregroundStyle(m == metric ? PC.paper : PC.ink)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                        }
                        .buttonStyle(PCRowButtonStyle())
                    }
                }
            }
            PCSegmented(options: [LeaderboardWindow.week, .all], selection: $window) { $0 == .week ? "This week" : "All time" }

            if let board {
                VStack(spacing: 0) {
                    ForEach(board.rows, id: \.rank) { row in rowView(row) }
                    if let me = board.me, !board.rows.contains(where: { $0.isMe }) {
                        Rectangle().fill(PC.ink).frame(height: PC.border)
                        rowView(me)
                    }
                    if board.rows.isEmpty {
                        Text("No one on this board yet. Train a position and you're on it.")
                            .font(PCFont.body).padding(14)
                    }
                }
                .foregroundStyle(PC.ink)
                .pcCard(padding: 0)
                .opacity(switching ? 0.45 : 1)
            } else if let error {
                PCErrorCard(title: "Couldn't load the leaderboard", error: error) { Task { await load() } }
            } else {
                SkeletonCards(count: 6, height: 24)
            }
        }
        .task(id: "\(metric.rawValue)-\(window.rawValue)") { await load() }
    }

    private func rowView(_ row: LeaderboardRow) -> some View {
        HStack(spacing: 12) {
            Text("\(row.rank)")
                .font(PCFont.mono(15, .semibold))
                .foregroundStyle(row.rank <= 3 ? PC.onAction : PC.ink)
                .frame(width: 34, height: 28)
                .background(row.rank <= 3 ? PC.action : .clear)
                .overlay { if row.rank <= 3 { Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline) } }
            let parts = Avatar.resolve(row.face ?? row.avatar, seed: row.label)
            if let loadout = row.loadout, app.gold.on {
                KnightBust(parts: parts, loadout: loadout, baron: row.supporter == "supporter", size: 40)
            } else {
                PixelAvatar(parts: parts, size: 30)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    ChessTitle(title: row.title)
                    Text(row.label).font(PCFont.body).lineLimit(1)
                    if row.supporter != nil {
                        Icon(.supporter, size: 18)
                    }
                }
                if app.gold.on, let n = row.knightRank, let name = JourneyEngine.shared.rankName(n) {
                    HStack(spacing: 4) {
                        RankShield(rank: n, size: 18)
                        Text((row.renown ?? 0) > 0 ? "\(name) ★\(row.renown ?? 0)" : name).font(PCFont.pill).lineLimit(1)
                    }
                    .accessibilityElement(children: .combine)
                }
                FlairBadge(flair: row.flair, compact: true)
            }
            Spacer(minLength: 6)
            if metric == .gold { CoinIcon(size: 16) }
            Text(value(row)).font(PCFont.mono(15, .semibold))
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(row.isMe ? PC.action.opacity(0.25) : .clear)
        .accessibilityElement(children: .combine)
    }

    private func value(_ row: LeaderboardRow) -> String {
        let v = Int(row.value.rounded())
        switch metric {
        case .elo: return v > 0 ? "+\(v)" : "\(v)"
        case .streak: return "\(v)d"
        case .gold: return v.formatted()
        default: return "\(v)"
        }
    }

    private func load() async {
        switching = true
        error = nil
        do {
            board = try await API.leaderboard(metric: metric, window: window, limit: 20)
            switching = false
        } catch {
            // Cancelled: another board was picked and is loading.
            guard !Task.isCancelled else { return }
            board = nil
            switching = false
            self.error = error
        }
    }
}
