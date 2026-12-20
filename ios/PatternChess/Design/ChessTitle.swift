import SwiftUI

/// A chess title beside a name ("NM"): small gold letters, no box. The server
/// reads it from Lichess or Chess.com; nothing lets a player type one.
struct ChessTitle: View {
    var title: String?
    var size: CGFloat = 14

    var body: some View {
        if let title, !title.isEmpty {
            Text(title)
                .font(PCFont.inter(size, .bold))
                .foregroundStyle(PC.accent)
                .lineLimit(1)
                .fixedSize()
                .accessibilityIdentifier("chess-title")
        }
    }
}
