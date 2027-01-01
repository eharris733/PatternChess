import SwiftUI

/// The session's gold line by line (GoldTally.tsx): what was earned at base,
/// what gear, the streak and the combo added, a Baron's double, the total,
/// and how far the next jump is.
struct GoldTally: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    struct Line: Identifiable, Equatable {
        var id: String
        var label: String
        var amount: Int
    }

    private static let order = ["rank", "bot_win", "bot_repeat", "endgame_mastery", "mastery", "course", "daily_plan", "endgame",
                                "redemption", "position", "opening", "practice"]

    static func lines(_ session: [GoldPayout]) -> [Line] {
        let groups = Dictionary(grouping: session, by: \.reason)
        let reasons = order.filter { groups[$0] != nil } + groups.keys.filter { !order.contains($0) }.sorted()
        var out = reasons.compactMap { r -> Line? in
            let g = groups[r] ?? []
            let base = g.map(\.breakdown.base).reduce(0, +)
            return base > 0 ? Line(id: r, label: JourneyCopy.tallyLine(r, count: g.count), amount: base) : nil
        }
        func extra(_ id: String, _ label: String, _ part: KeyPath<GoldBreakdown, Int>) {
            let n = session.map { $0.breakdown[keyPath: part] }.reduce(0, +)
            if n > 0 { out.append(Line(id: id, label: label, amount: n)) }
        }
        extra("gear", "Gear bonus", \.gear)
        extra("streak", "Streak bonus", \.streak)
        extra("combo", "Combo on solves", \.combo)
        extra("baron", "Baron double", \.baron)
        return out
    }

    var body: some View {
        let gold = app.gold
        let total = gold.sessionTotal
        if gold.on, total > 0 {
            VStack(alignment: .leading, spacing: 8) {
                Text("Gold this session").font(PCFont.headingMD)
                ForEach(Self.lines(gold.session)) { l in
                    HStack {
                        Text(l.label).font(PCFont.body)
                        Spacer(minLength: 8)
                        Text(l.amount.formatted()).font(PCFont.mono(15, .bold))
                    }
                }
                Rectangle().fill(PC.ink).frame(height: PC.border)
                HStack(spacing: 6) {
                    Text("You earned").font(PCFont.bodyStrong)
                    Spacer(minLength: 8)
                    CoinIcon(size: 22)
                    Text(total.formatted()).font(PCFont.mono(20, .bold)).accessibilityIdentifier("gold-tally-total")
                }
                if !app.isSupporter {
                    Button { router.paywall = .item("Double gold on every coin") } label: {
                        HStack(spacing: 8) {
                            CoinIcon(size: 18)
                            Text("Barons earn double: \((total * 2).formatted())").font(PCFont.label)
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, 12)
                        .frame(minHeight: PC.tap)
                        .background(PC.action.opacity(0.2))
                        .overlay(Rectangle().strokeBorder(PC.goldDark, lineWidth: PC.border))
                    }
                    .buttonStyle(PCRowButtonStyle())
                    .accessibilityIdentifier("gold-tally-pitch")
                }
                NextJumpBar()
            }
            .foregroundStyle(PC.ink)
            .pcCard()
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("gold-tally")
        }
    }
}

/// "N gold to your next jump" and how far along the purse is. Nothing once the map in hand is done.
struct NextJumpBar: View {
    @Environment(AppModel.self) private var app

    static func line(_ s: JourneyState, _ next: JumpOption?) -> String? {
        if s.firstJump { return "Make your first jump: it's free" }
        guard let next else { return nil }
        return next.cost > s.gold ? "\((next.cost - s.gold).formatted()) gold to your next jump" : "You can jump now"
    }

    var body: some View {
        if let s = app.gold.journey {
            let next = JourneyEngine.shared.options(s, map: s.currentMap).cheapest
            if let line = Self.line(s, next) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(line).font(PCFont.label)
                    if !s.firstJump, let next, next.cost > 0 {
                        PCProgressBar(value: Double(s.gold) / Double(next.cost), height: 12)
                    }
                }
                .foregroundStyle(PC.ink)
                .accessibilityElement(children: .combine)
            }
        }
    }
}

/// Today's card: the knight, the rank and the next jump. Opens the map.
struct JourneyCard: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    var body: some View {
        if app.gold.on, app.gold.journey != nil, !app.isGuestAccount {
            Button { router.openJourney() } label: {
                HStack(spacing: 14) {
                    MyAvatar(size: 64, bordered: true)
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Your knight's journey").font(PCFont.headingMD)
                        NextJumpBar()
                    }
                    Spacer(minLength: 0)
                    Glyph(.forward, size: 16)
                }
                .foregroundStyle(PC.ink)
                .pcCard()
            }
            .buttonStyle(PCRowButtonStyle())
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityIdentifier("journey-card")
        }
    }
}

/// What a bot game paid, and the gear a story win gave.
struct BotGoldLine: View {
    var recorded: RecordedBotGame

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let gold = recorded.gold, gold > 0 {
                HStack(spacing: 6) {
                    CoinIcon(size: 20)
                    Text("+\(gold) gold").font(PCFont.mono(16, .bold))
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("bot-gold")
            } else if recorded.repeatPaid == false {
                Text("Rematches have paid all they can today.").font(PCFont.small)
            }
            ForEach(recorded.gear ?? [], id: \.self) { id in
                if let item = JourneyEngine.shared.item(id) {
                    HStack(spacing: 8) {
                        GearIcon(id: id, size: 32).background(.white).overlay(Rectangle().strokeBorder(Color(hex: item.color), lineWidth: 2))
                        Text("\(item.name) is in your armory").font(PCFont.bodyStrong)
                    }
                }
            }
        }
        .foregroundStyle(PC.ink)
    }
}
