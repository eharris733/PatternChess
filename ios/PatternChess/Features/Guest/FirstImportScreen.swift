import SwiftUI

/// While a guest's first games import and the engine hunts (the web's
/// FirstImportScreen): the scan board and one honest progress line, until the
/// first position is ready (GuestTrainingRoot + FirstPosition).
struct FirstImportScreen: View {
    @Environment(SyncCoordinator.self) private var sync

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(headline)
                    .font(PCFont.headingLG)
                    .foregroundStyle(PC.ink)
                    .accessibilityIdentifier("first-import-headline")
                ScanBoardView()
                Text(progressLine)
                    .font(PCFont.mono(13, .medium))
                    .foregroundStyle(PC.ink)
                    .accessibilityIdentifier("first-import-progress")
                if sync.phase == .failed {
                    Text(sync.statusLine).font(PCFont.small).foregroundStyle(PC.incorrect)
                }
            }
            .padding(16)
        }
    }

    private var headline: String {
        sync.blundersFound > 0 ? "Found one. Getting your best positions ready…" : "Looking for the blunders in your games…"
    }

    private var progressLine: String {
        switch sync.phase {
        case .idle: return "Starting…"
        case .importing: return sync.importProgress.line
        case .analyzing:
            let found = sync.blundersFound
            let games = sync.gamesAnalyzed
            return "\(games) game\(games == 1 ? "" : "s") checked · \(found) blunder\(found == 1 ? "" : "s") found"
        case .done, .failed: return sync.statusLine
        }
    }
}
