import SwiftUI

/// "Add to repertoire" after a correct opening answer (the web's
/// OpeningVerdictPanel): saves the move for this position and colour
/// (`repertoire.upsert`), after which it is always the answer here.
struct AddToRepertoireButton: View {
    let item: BlunderRow
    let side: BoardSide
    let uci: String
    let san: String
    @State private var state: SaveState = .idle

    enum SaveState { case idle, saving, saved, failed }

    var body: some View {
        Button {
            Task { await save() }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: state == .saved ? "checkmark" : "plus")
                Text(state == .saved ? "\(san) is in your repertoire" : state == .failed ? "Couldn't save. Try again" : "Add \(san) to repertoire")
            }
        }
        .buttonStyle(.pcSecondary)
        .disabled(state == .saving || state == .saved)
        .accessibilityIdentifier("add-repertoire")
    }

    private func save() async {
        state = .saving
        do {
            _ = try await API.upsertRepertoire(color: side.rawValue, epd: ChessLogic.epd(item.fen), uci: uci, san: san)
            state = .saved
            Haptics.success()
        } catch {
            state = .failed
        }
    }
}
