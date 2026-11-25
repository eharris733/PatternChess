import SwiftUI

/// End of a run: recall, today's plan state and what's next (the web's
/// TrainingCompleteScreen: "Today's plan: done" only when the whole plan is).
struct DrillCompleteView: View {
    let session: DrillSession
    let focus: DrillFocus
    let onClose: () -> Void
    var onRestart: (DrillFocus) -> Void = { _ in }
    @Environment(AppModel.self) private var app
    @State private var showPaywall = false

    var body: some View {
        let plan = app.plan
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(plan.allDone ? "Today's plan: done" : "Session done")
                        .font(PCFont.headingXL)
                        .foregroundStyle(PC.ink)
                        .accessibilityIdentifier("complete-title")
                    if session.totalAttempted > 0 {
                        let pct = Int((Double(session.totalCorrect) / Double(session.totalAttempted) * 100).rounded())
                        Text("\(pct)% recall · \(session.totalCorrect)/\(session.totalAttempted) correct")
                            .font(PCFont.mono(15, .medium))
                            .foregroundStyle(PC.ink)
                    } else {
                        Text(emptyCopy)
                            .font(PCFont.body)
                            .foregroundStyle(PC.ink)
                    }
                }
                .pcCard()

                if let streak = app.profile?.currentStreakDays, streak > 0, session.totalAttempted > 0 {
                    HStack(spacing: 10) {
                        Image(systemName: "flame.fill").foregroundStyle(PC.accent)
                        Text("Day \(streak) in the books.").font(PCFont.headingMD).foregroundStyle(PC.ink)
                    }
                    .pcCard(shadow: false)
                }
                if let notice = app.streakNotice {
                    Text(notice).font(PCFont.body).foregroundStyle(PC.ink).pcCard(shadow: false)
                }

                if limitReached {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Today's positions: done").font(PCFont.headingMD)
                        if let resets = app.counts?.resetsAt {
                            Text("Unlocks in \(DailyLimit.formatCountdown(until: resets))")
                                .font(PCFont.mono(13))
                        }
                        Button("Train unlimited") { showPaywall = true }
                            .buttonStyle(.pcPrimary)
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard()
                } else if !plan.allDone, let next = plan.rows.first(where: { $0.state == .open }) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Next in today's plan").font(PCFont.label)
                        Text(next.title).font(PCFont.headingMD)
                        if let count = next.count { Text(count).font(PCFont.mono(13)) }
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard(shadow: false)
                }

                if !limitReached {
                    // A focus is sticky: keep going with the same kind of
                    // positions; an empty run always offers practice ahead.
                    if session.totalAttempted > 0 {
                        Button("Keep training") { onRestart(focus) }
                            .buttonStyle(.pcPrimary)
                            .accessibilityIdentifier("complete-keep")
                    }
                    if focus == .due || session.totalAttempted == 0, focus != .practiceAhead {
                        Button("Practice ahead") { onRestart(focus == .openings ? .openings : .practiceAhead) }
                            .buttonStyle(.pcSecondary)
                            .accessibilityIdentifier("complete-practice")
                    }
                }
                Button("Done", action: onClose)
                    .buttonStyle(session.totalAttempted > 0 && !limitReached ? .pcSecondary : .pcPrimary)
                    .accessibilityIdentifier("complete-done")
            }
            .padding(16)
        }
        .sheet(isPresented: $showPaywall) { PaywallView(reason: .dailyLimit(.positions)) }
        .onDisappear { app.clearStreakNotice() }
    }

    private var limitReached: Bool {
        let q = app.quota
        return !q.unlimited && q.positions.locked
    }

    private var emptyCopy: String {
        switch focus {
        case .due: "You're caught up. Keep going with the positions due next."
        case .openings: "No opening drills yet. They come from games where you left theory."
        case .practiceAhead: "Nothing coming up yet. Play a game and we'll find fresh material."
        default: "Nothing to drill here yet."
        }
    }
}
