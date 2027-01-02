import SwiftUI

/// Who you play endings against (src/components/endgame/OpponentPicker.tsx):
/// a face, a name and a strength, and the sheet that changes them.
struct OpponentPicker: View {
    let opponent: EndgameOpponent
    let defaultOpponent: EndgameOpponent?
    let rating: Int
    var compact = false
    let onPick: (String) -> Void
    @State private var open = false

    var body: some View {
        Button { open = true } label: {
            HStack(spacing: 10) {
                EndgameRivalPortrait(rival: opponent.bot, size: compact ? 32 : 40)
                (Text(opponent.bot.name).font(PCFont.bodyStrong) + Text(opponent.isDefault ? "  about 200 above you" : "  \(opponent.strength)").font(PCFont.mono(14, .medium)))
                    .lineLimit(compact ? 1 : 2)
                    .minimumScaleFactor(0.75)
                    .multilineTextAlignment(.leading)
                Spacer(minLength: 4)
                Text("Change").font(PCFont.label).underline().fixedSize()
            }
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 8)
            .frame(maxWidth: .infinity, minHeight: compact ? 44 : 56)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Opponent: \(opponent.bot.name), \(opponent.strength)")
        .accessibilityHint("Change")
        .accessibilityIdentifier("endgame-opponent")
        .sheet(isPresented: $open) {
            OpponentSheet(opponent: opponent, defaultOpponent: defaultOpponent, rating: rating) { id in
                onPick(id)
                open = false
            } onClose: { open = false }
        }
    }
}

/// "Choose your opponent": Stockfish, the city's villains, the story's challengers.
private struct OpponentSheet: View {
    let opponent: EndgameOpponent
    let defaultOpponent: EndgameOpponent?
    let rating: Int
    let onPick: (String) -> Void
    let onClose: () -> Void

    var body: some View {
        let all = EndgameOpponent.rivals(rating: rating)
        VStack(spacing: 0) {
            PCTopBar(title: "Choose your opponent", leading: .close, leadingID: "opponent-close", onLeading: onClose)
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        section(nil, all.filter { $0.rival.from == .stockfish })
                        section(BotRoster.shared.city, all.filter { $0.rival.from == .city })
                        section(Story.shared.title, all.filter { $0.rival.from == .story })
                    }
                    .padding(16)
                }
                .onAppear { proxy.scrollTo(opponent.bot.id, anchor: .center) }
            }
        }
        .pcScreen()
        .presentationCornerRadius(0)
        .presentationDragIndicator(.hidden)
    }

    @ViewBuilder private func section(_ title: String?, _ list: [(rival: EndgameRival, elo: Int?)]) -> some View {
        if let title { SectionLabel(text: title).padding(.top, 8) }
        ForEach(list, id: \.rival.id) { row($0.rival, elo: $0.elo).id($0.rival.id) }
    }

    private func row(_ rival: EndgameRival, elo: Int?) -> some View {
        let suggested = rival.id == defaultOpponent?.bot.id
        let picked = rival.id == opponent.bot.id
        return Button { onPick(rival.id) } label: {
            HStack(spacing: 12) {
                EndgameRivalPortrait(rival: rival, size: 56)
                VStack(alignment: .leading, spacing: 3) {
                    Text(rival.name).font(PCFont.bodyStrong)
                    Text(EndgameOpponent.strength(suggested ? defaultOpponent?.elo : elo)).font(PCFont.mono(13, .medium))
                    Text(rival.about).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    if suggested { Text("Suggested for you").font(PCFont.label) }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                if picked { Glyph(.check, size: 20).foregroundStyle(PC.correctText) }
            }
            .foregroundStyle(PC.ink)
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: picked ? 4 : PC.border))
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(picked ? .isSelected : [])
        .accessibilityIdentifier("opponent-\(rival.id)")
    }
}

/// A rival's face: the Play portraits, or the dried fish for Stockfish.
struct EndgameRivalPortrait: View {
    let rival: EndgameRival
    let size: CGFloat

    var body: some View {
        Group {
            switch rival.from {
            case .stockfish: StockfishPortrait()
            case .city: Image("portrait-\(rival.id)-neutral").resizable().scaledToFill()
            case .story: Image("story-portrait-\(rival.id)-neutral").resizable().scaledToFill()
            }
        }
        .frame(width: size, height: size)
        .clipped()
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .accessibilityHidden(true)
    }
}

/// A stockfish is dried cod: one, plain, on ink (drawn on a 48-unit grid).
private struct StockfishPortrait: View {
    var body: some View {
        Canvas { ctx, size in
            ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(PC.inkFixed))
            ctx.scaleBy(x: size.width / 48, y: size.height / 48)
            let fish = Color(red: 0.96, green: 0.94, blue: 0.91)
            var body = Path()
            body.move(to: CGPoint(x: 6, y: 24))
            body.addCurve(to: CGPoint(x: 35, y: 24), control1: CGPoint(x: 13, y: 13), control2: CGPoint(x: 27, y: 12))
            body.addCurve(to: CGPoint(x: 6, y: 24), control1: CGPoint(x: 27, y: 36), control2: CGPoint(x: 13, y: 35))
            body.closeSubpath()
            body.move(to: CGPoint(x: 33, y: 24))
            body.addLine(to: CGPoint(x: 43, y: 15))
            body.addLine(to: CGPoint(x: 43, y: 33))
            body.closeSubpath()
            ctx.fill(body, with: .color(fish))
            var bones = Path()
            for x in [20.0, 25.0] {
                bones.move(to: CGPoint(x: x, y: 18))
                bones.addLine(to: CGPoint(x: x, y: 30))
            }
            ctx.stroke(bones, with: .color(PC.inkFixed), lineWidth: 2)
            ctx.fill(Path(ellipseIn: CGRect(x: 12, y: 20, width: 4, height: 4)), with: .color(PC.inkFixed))
        }
    }
}
