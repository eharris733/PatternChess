import SwiftUI

/// A locked theme or piece set that gold can buy.
struct LookForSale: Equatable {
    var item: RewardItem
    var name: String
    var price: Int
}

/// Buys a look with gold, or says how far off it is. Training and the Baron
/// tier still unlock it for free, so both are named here.
struct BuyLookDialog: View {
    @Environment(AppModel.self) private var app
    var look: LookForSale
    var onBought: () -> Void
    var onBaron: () -> Void
    var onClose: () -> Void
    @State private var buying = false
    @State private var message: String?

    var body: some View {
        let short = look.price - app.gold.balance
        JourneyDialog(id: "buy-look", onClose: { if !buying { onClose() } }) {
            preview
            Text(look.name).font(PCFont.headingLG)
            HStack(spacing: 8) {
                CoinIcon(size: 22)
                Text(look.price.formatted()).font(PCFont.mono(20, .bold))
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(look.price.formatted()) gold")
            Text(short > 0 ? "You have \(app.gold.balance.formatted()). \(short.formatted()) more to go." : "You have \(app.gold.balance.formatted()) gold.")
                .font(PCFont.body)
                .accessibilityIdentifier("buy-balance")
            if let hint = Rewards.unlockHint(look.item) { Text("\(hint.replacingOccurrences(of: "Unlocks ", with: "Free ")).").font(PCFont.small) }
            if let message {
                Text(message).font(PCFont.bodyStrong).foregroundStyle(PC.incorrectText).accessibilityIdentifier("buy-error")
            }
            VStack(spacing: 10) {
                if short <= 0 {
                    Button(buying ? "Buying…" : "Buy and use") { Task { await buy() } }
                        .buttonStyle(.pcPrimary).disabled(buying).accessibilityIdentifier("buy-confirm")
                    Button("Not now", action: onClose).buttonStyle(.pcSecondary).disabled(buying)
                } else {
                    Button("Become a Baron", action: onBaron).buttonStyle(.pcPrimary).accessibilityIdentifier("buy-baron")
                    Button("Keep training", action: onClose).buttonStyle(.pcSecondary)
                }
            }
            .padding(.top, 4)
        }
    }

    @ViewBuilder private var preview: some View {
        switch look.item {
        case .theme(let id):
            if let p = PCTheme(rawValue: id)?.palette {
                squares(light: Color(p.boardLight.ui), dark: Color(p.boardDark.ui), set: Appearance.pieceSet)
            }
        case .pieceSet(let id):
            if let set = PCPieceSet(rawValue: id) { squares(light: PC.boardLight, dark: PC.boardDark, set: set) }
        default: EmptyView()
        }
    }

    private func squares(light: Color, dark: Color, set: PCPieceSet) -> some View {
        let names = [["wK", "wQ", "wN"], ["bN", "bQ", "bK"]]
        return VStack(spacing: 0) {
            ForEach(0..<2, id: \.self) { r in
                HStack(spacing: 0) {
                    ForEach(0..<3, id: \.self) { c in
                        Image(set.imageName(names[r][c])).resizable().scaledToFit().padding(4)
                            .frame(width: 60, height: 60)
                            .background((r + c) % 2 == 0 ? light : dark)
                    }
                }
            }
        }
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .accessibilityHidden(true)
    }

    private func buy() async {
        buying = true
        message = nil
        let result = await app.gold.buy(look.item)
        buying = false
        switch result {
        case .bought:
            Sounds.play(.achievement)
            Haptics.success()
            Analytics.capture("cosmetic_bought", ["item": look.item.shopKey ?? "", "price": look.price])
            onBought()
        case .short: message = "You don't have enough gold for this."
        case .failed: message = "That didn't go through. Try again."
        }
    }
}
