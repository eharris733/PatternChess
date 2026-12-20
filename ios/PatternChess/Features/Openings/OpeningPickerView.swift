import SwiftUI

/// The side the player had: a small filled square (`SideSwatch`).
struct SideSwatch: View {
    var side: BoardSide

    var body: some View {
        Rectangle()
            .fill(side == .white ? Color.white : Color(white: 26 / 255))
            .frame(width: 16, height: 16)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .accessibilityLabel(side.label)
    }
}

/// "Which opening?" after an openings session (OpeningPicker.tsx): every
/// opening with positions to drill, most played first.
struct OpeningPickerView: View {
    let picks: [OpeningPicks.Pick]
    let justPlayed: String?
    let onPick: (OpeningPicks.Pick) -> Void
    let onBack: () -> Void

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 10) {
                Text(DrillCopy.whichOpening)
                    .font(PCFont.headingXL)
                    .accessibilityIdentifier("complete-title")
                ForEach(picks) { p in
                    Button { onPick(p) } label: { row(p) }
                        .buttonStyle(.pcCard(padding: 12))
                        .accessibilityIdentifier("opening-pick")
                }
            }
            .foregroundStyle(PC.ink)
            .padding(16)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            PCBottomBar {
                Button("Back", action: onBack).buttonStyle(.pcSecondary).accessibilityIdentifier("opening-picker-back")
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("opening-picker")
    }

    private func row(_ p: OpeningPicks.Pick) -> some View {
        HStack(spacing: 12) {
            SideSwatch(side: p.side)
            VStack(alignment: .leading, spacing: 3) {
                Text(p.family).font(PCFont.bodyStrong).multilineTextAlignment(.leading)
                Text(Self.meta(p)).font(PCFont.small).multilineTextAlignment(.leading)
                if p.key == justPlayed {
                    Text(DrillCopy.justPlayed).font(PCFont.mono(12, .bold))
                }
            }
            Spacer(minLength: 0)
            Glyph(.forward, size: 14)
        }
        .foregroundStyle(PC.ink)
        .contentShape(Rectangle())
    }

    /// "White · 22 games · 45% won · 7 positions".
    static func meta(_ p: OpeningPicks.Pick) -> String {
        [p.side.label, p.games > 0 ? (p.games == 1 ? "1 game" : "\(p.games) games") : nil, p.wonPct.map { "\($0)% won" },
         p.drills == 1 ? "1 position" : "\(p.drills) positions"].compactMap { $0 }.joined(separator: " · ")
    }
}
