import SwiftUI

/// Training: how drills behave (the web's SettingToggleCards) and your recent sessions.
struct TrainingSection: View {
    @Environment(AppModel.self) private var app
    @AppStorage("pc:haptics") private var haptics = true

    var body: some View {
        AccountSection(title: "Training") {
            PCToggleRow(title: "Autoplay the lines after a miss", isOn: app.binding(\.autoplayRefutation, .autoplayRefutation, default: true))
            PCToggleRow(title: "Show the answer after a miss", isOn: app.binding(\.showAnswerOnMiss, .showAnswerOnMiss, default: false))
            PCToggleRow(title: "Hide extra info when solving", isOn: Binding(
                get: { !(app.profile?.revealBeforeSolve ?? false) },
                set: { v in Task { await app.update([.revealBeforeSolve: .bool(!v)]) } }
            ))
            PCToggleRow(title: "Show raw engine evals", detail: "Adds the engine number (+1.2) next to the win chances.",
                        isOn: app.binding(\.showEngineEvals, .showEngineEvals, default: false))
                .accessibilityIdentifier("show-engine-evals")
            PCToggleRow(title: "Play sounds", isOn: app.binding(\.soundsEnabled, .soundsEnabled, default: true))
            PCToggleRow(title: "Haptics", isOn: $haptics)
        }
        RecentSessionsView()
    }
}

/// `profile.recentSessions`: the last ten sessions, date | correct/attempted · recall · minutes.
private struct RecentSessionsView: View {
    @Environment(AppModel.self) private var app
    @State private var sessions: [TrainingSessionRow]?

    var body: some View {
        Group {
            if let sessions, !sessions.isEmpty {
                AccountSection(title: "Recent sessions") {
                    VStack(spacing: 0) {
                        ForEach(Array(sessions.enumerated()), id: \.element.id) { i, s in
                            if i > 0 { Divider().overlay(PC.ink.opacity(0.15)) }
                            row(s)
                        }
                    }
                }
            }
        }
        .task(id: app.profile?.id) { sessions = try? await API.recentSessions(limit: 10) }
    }

    private func row(_ s: TrainingSessionRow) -> some View {
        let start = s.startedDate
        let end = s.endedDate ?? start
        let minutes = start.flatMap { st in end.map { Int((max(0, $0.timeIntervalSince(st)) / 60).rounded()) } } ?? 0
        let recall = s.attempted > 0 ? Int((Double(s.correct) / Double(s.attempted) * 100).rounded()) : 0
        return HStack {
            Text(start.map { $0.formatted(date: .numeric, time: .omitted) } ?? s.localDate)
            Spacer(minLength: 8)
            Text("\(s.correct)/\(s.attempted) · \(recall)% · \(minutes)m")
        }
        .font(PCFont.mono(13))
        .foregroundStyle(PC.ink)
        .padding(.vertical, 8)
        .accessibilityElement(children: .combine)
    }
}
