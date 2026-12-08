#if DEBUG
import SwiftUI

/// Every icon and component on one page (`PC_DEBUG_SHEET=gallery`; combine
/// with `PC_DEBUG_THEME`), to judge the look in each theme.
struct GalleryView: View {
    @State private var segment = "One"
    @State private var on = true

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Gallery", icon: .theme, leading: .close)
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    BrandLockup(size: 28)
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 7), spacing: 10) {
                        ForEach(PCIcon.allCases, id: \.self) { Icon($0, size: 40) }
                        ForEach(PCGlyph.allCases, id: \.self) { Glyph($0, size: 20).foregroundStyle(PC.ink) }
                    }
                    Button("Primary") {}.buttonStyle(.pcPrimary)
                    Button("Primary, off") {}.buttonStyle(.pcPrimary).disabled(true)
                    HStack {
                        Button("Second") {}.buttonStyle(.pcSecondary)
                        Button("Danger") {}.buttonStyle(.pc(.danger))
                        Button("Small") {}.buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    }
                    PCSegmented(options: ["One", "Two", "Three"], selection: $segment) { $0 }
                    Toggle("A switch", isOn: $on).toggleStyle(.pc)
                    CoachCard { Text("White to move. Find the best move.").font(PCFont.headingMD) }
                    CoachCard(tone: .correct) { Text("Correct").font(PCFont.headingMD).foregroundStyle(PC.correctText) }
                    CoachCard(tone: .wrong) { Text("That's a blunder").font(PCFont.headingMD).foregroundStyle(PC.incorrectText) }
                    StepProgress(done: 3, total: 5, results: [true, false, true])
                    ScanTiles(tally: .init())
                    HStack { Pill(text: "Middlegame"); LockBadge(); MasteryDots(filled: 2); PCLoader(size: 24) }
                    PCProgressBar(value: 0.6)
                    Button {} label: { Text("A card you can tap").font(PCFont.headingMD).foregroundStyle(PC.ink) }
                        .buttonStyle(.pcCard())
                    PCErrorCard(title: "Couldn't load", error: URLError(.notConnectedToInternet)) {}
                }
                .padding(16)
            }
            .defaultScrollAnchor(DebugLaunch.env["PC_GALLERY_END"] == nil ? .top : .bottom)
        }
        .id(LookModel.shared.key)
        .pcScreen()
        .preferredColorScheme(DebugLaunch.env["PC_GALLERY_DARK"] == nil ? .light : .dark)
        .onAppear { LookModel.shared.apply(theme: DebugLaunch.theme, pieceSet: nil) }
    }
}
#endif
