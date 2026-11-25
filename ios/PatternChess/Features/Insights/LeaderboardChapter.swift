import SwiftUI

/// Leaderboards (the web's /leaderboards, `leaderboard.get`): positions solved,
/// mastered, openings, endgames, Elo gained and streaks, this week or all time,
/// with your own row pinned. Labels are chess handles or display names, never ids.
struct LeaderboardChapter: View {
    @State private var metric: LeaderboardMetric = .solved
    @State private var window: LeaderboardWindow = .week
    @State private var board: Leaderboard?
    @State private var error: String?

    private static let metricLabel: [LeaderboardMetric: String] = [
        .solved: "Positions", .mastered: "Mastered", .openings: "Openings",
        .endgames: "Endgames", .elo: "Elo gained", .streak: "Streak",
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(LeaderboardMetric.allCases, id: \.self) { m in
                        Button { metric = m } label: {
                            Text(Self.metricLabel[m] ?? m.rawValue)
                                .font(PCFont.mono(12, m == metric ? .semibold : .regular))
                                .padding(.horizontal, 10).padding(.vertical, 6)
                                .background(m == metric ? PC.ink : PC.surface)
                                .foregroundStyle(m == metric ? PC.paper : PC.ink)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            Picker("Window", selection: $window) {
                Text("This week").tag(LeaderboardWindow.week)
                Text("All time").tag(LeaderboardWindow.all)
            }
            .pickerStyle(.segmented)

            if let board {
                VStack(spacing: 0) {
                    ForEach(board.rows, id: \.rank) { row in rowView(row) }
                    if let me = board.me, !board.rows.contains(where: { $0.isMe }) {
                        Rectangle().fill(PC.ink).frame(height: 1)
                        rowView(me)
                    }
                    if board.rows.isEmpty {
                        Text("No one on this board yet. Train a position and you're on it.")
                            .font(PCFont.body).padding(14)
                    }
                }
                .foregroundStyle(PC.ink)
                .pcCard(padding: 0)
            } else if let error {
                Text(error).font(PCFont.body).pcCard(shadow: false)
            } else {
                ProgressView().frame(maxWidth: .infinity, minHeight: 160)
            }
        }
        .task(id: "\(metric.rawValue)-\(window.rawValue)") { await load() }
    }

    private func rowView(_ row: LeaderboardRow) -> some View {
        HStack(spacing: 12) {
            Text("\(row.rank)")
                .font(PCFont.mono(14, .semibold))
                .frame(width: 30, alignment: .leading)
            Text(row.label).font(PCFont.body).lineLimit(1)
            if row.supporter != nil {
                Image(systemName: "heart.fill").font(.system(size: 10)).foregroundStyle(PC.accent)
            }
            Spacer()
            Text(value(row)).font(PCFont.mono(14, .semibold))
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(row.isMe ? PC.accentLight.opacity(0.35) : .clear)
        .accessibilityElement(children: .combine)
    }

    private func value(_ row: LeaderboardRow) -> String {
        let v = Int(row.value.rounded())
        switch metric {
        case .elo: return v > 0 ? "+\(v)" : "\(v)"
        case .streak: return "\(v)d"
        default: return "\(v)"
        }
    }

    private func load() async {
        board = nil
        error = nil
        do {
            board = try await API.leaderboard(metric: metric, window: window, limit: 20)
        } catch {
            self.error = (error as? APIError)?.message ?? "Couldn't load the leaderboard."
        }
    }
}
