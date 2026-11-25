import SwiftUI

/// Step 2: import + analyze with live progress, then the first position.
/// Filled in by the native sync (GameSync) milestone.
struct ImportView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Importing games").font(PCFont.headingXL)
            Text("We're importing your last 200 games and finding the blunders you'll train against.")
                .font(PCFont.body)
            ProgressView()
        }
        .foregroundStyle(PC.ink)
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .pcScreen()
    }
}
