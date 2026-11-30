import SwiftUI

/// The question-led game review (Phase 5 replaces this placeholder).
struct GameQuizView: View {
    let gameId: String
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Review", leading: .close) { dismiss() }
            PCEmptyState(title: "Review", message: "Coming next.", systemImage: "questionmark.circle")
        }
        .pcScreen()
    }
}
