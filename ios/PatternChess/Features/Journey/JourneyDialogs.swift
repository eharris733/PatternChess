import SwiftUI

/// The popup the reveal, the crown square and the rank-up share.
struct JourneyDialog<Content: View>: View {
    var id: String
    var onClose: () -> Void
    @ViewBuilder var content: () -> Content

    var body: some View {
        ZStack {
            PC.inkFixed.opacity(0.5).ignoresSafeArea().onTapGesture(perform: onClose).accessibilityHidden(true)
            ScrollView {
                VStack(spacing: 12) { content() }
                    .multilineTextAlignment(.center)
                    .foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity)
                    .pcCard(padding: 20, shadow: true)
                    .frame(maxWidth: 420)
                    .padding(.horizontal, 24)
                    .padding(.vertical, 40)
                    .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .defaultScrollAnchor(.center)
        }
        .transition(.opacity)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isModal)
        .accessibilityIdentifier(id)
    }
}

private struct PrizeFrame: View {
    var prize: JourneyPrize
    var body: some View {
        PrizeIcon(prize: prize, size: 96)
            .padding(14)
            .background(.white)
            .overlay(Rectangle().strokeBorder(JourneyPalette.frame(prize), lineWidth: 3))
    }
}

@MainActor
enum JourneyPalette {
    static func frame(_ p: JourneyPrize?) -> Color {
        switch p {
        case .item(let id): Color(hex: JourneyEngine.shared.item(id)?.color ?? "#1C1612")
        case .estate: Color(hex: "#7A5A2E")
        default: Color(hex: "#1C1612")
        }
    }
}

struct RarityTag: View {
    var item: GearItem
    var body: some View {
        Text(item.rarity.capitalized)
            .font(PCFont.pill)
            .foregroundStyle(.white)
            .padding(.horizontal, 8).padding(.vertical, 4)
            .background(Color(hex: item.color).overlay(Color.black.opacity(0.22)))
    }
}

/// What a claimed square held (`PrizeReveal`).
struct PrizeReveal: View {
    enum Action { case equip, keep, collect, gate, stay }
    var prize: JourneyPrize
    var map: String
    /// The item it would take the place of.
    var wornInSlot: OwnedGear?
    var onAction: (Action) -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        let engine = JourneyEngine.shared
        JourneyDialog(id: "journey-reveal", onClose: { onAction(dismissal) }) {
            PrizeFrame(prize: prize)
            Text(JourneyCopy.title(prize, map: map)).font(PCFont.headingLG)
            if case .item(let id) = prize, let item = engine.item(id) { RarityTag(item: item) }
            Text(JourneyCopy.sub(prize, app: app)).font(PCFont.bodyStrong)
            if let wornInSlot, let worn = engine.item(wornInSlot.id) {
                Text("Replaces your \(worn.name) (\(JourneyCopy.perk(worn, level: wornInSlot.level))).").font(PCFont.small)
            }
            VStack(spacing: 10) {
                switch prize {
                case .item:
                    Button("Equip now") { onAction(.equip) }.buttonStyle(.pcPrimary).accessibilityIdentifier("reveal-equip")
                    Button("Keep in the armory") { onAction(.keep) }.buttonStyle(.pcSecondary).accessibilityIdentifier("reveal-keep")
                case .gate:
                    if let next = JourneyCopy.next(after: map) {
                        Button("Go to the \(next.name)") { onAction(.gate) }.buttonStyle(.pcPrimary).accessibilityIdentifier("reveal-gate")
                    }
                    Button("Stay here") { onAction(.stay) }.buttonStyle(.pcSecondary)
                default:
                    Button("Collect") { onAction(.collect) }.buttonStyle(.pcPrimary).accessibilityIdentifier("reveal-collect")
                }
            }
            .padding(.top, 4)
        }
    }

    private var dismissal: Action {
        switch prize {
        case .item: .keep
        case .gate: .stay
        default: .collect
        }
    }
}

/// A crown square, for a player who isn't a Baron (`CrownSheet`).
/// The first paid jump asks before it spends; "Don't ask again" comes on, so
/// it asks once. After that one tap jumps. Kept per account on this phone.
struct JumpConfirm: View {
    var square: String
    var prize: String
    var cost: Int
    var onJump: (_ dontAsk: Bool) -> Void
    var onCancel: () -> Void
    @State private var dontAsk = true

    static func off(_ userId: String?, defaults: UserDefaults = .standard) -> Bool {
        userId.map { defaults.bool(forKey: "pc:jump-confirm-off:\($0)") } ?? false
    }
    static func turnOff(_ userId: String?, defaults: UserDefaults = .standard) {
        if let userId { defaults.set(true, forKey: "pc:jump-confirm-off:\(userId)") }
    }

    var body: some View {
        JourneyDialog(id: "jump-confirm", onClose: onCancel) {
            Text("Jump to \(square)?").font(PCFont.headingLG)
            Text("You win \(prize) for").font(PCFont.body)
            HStack(spacing: 6) { CoinIcon(size: 20); Text(cost.formatted()).font(PCFont.mono(18, .bold)) }
                .accessibilityElement(children: .ignore).accessibilityLabel("\(cost) gold")
            Toggle("Don't ask again", isOn: $dontAsk)
                .font(PCFont.body).toggleStyle(PCSwitchStyle())
                .accessibilityIdentifier("jump-confirm-dontask")
            VStack(spacing: 10) {
                Button("Jump") { onJump(dontAsk) }.buttonStyle(.pcPrimary).accessibilityIdentifier("jump-confirm-go")
                Button("Cancel", action: onCancel).buttonStyle(.pcSecondary).accessibilityIdentifier("jump-confirm-cancel")
            }
            .padding(.top, 4)
        }
    }
}

struct CrownDialog: View {
    var prize: JourneyPrize
    var map: String
    var parts: AvatarParts
    var onBecome: () -> Void
    var onClose: () -> Void
    @Environment(AppModel.self) private var app

    /// The gear on the player's own knight, in place of what's in that slot.
    private var tryOn: [String]? {
        guard case .item(let id) = prize, let item = JourneyEngine.shared.item(id) else { return nil }
        return app.gold.shown.filter { JourneyEngine.shared.item($0)?.slot != item.slot } + [id]
    }

    private var what: String {
        if case .item(let id) = prize, let item = JourneyEngine.shared.item(id) {
            return "\(item.name) (\(item.rarity.capitalized), \(JourneyCopy.sub(prize, app: app)))"
        }
        return JourneyCopy.title(prize, map: map)
    }

    var body: some View {
        JourneyDialog(id: "journey-crown", onClose: onClose) {
            if let tryOn {
                HStack(alignment: .bottom, spacing: 12) {
                    PixelPictureView(picture: JourneyEngine.shared.knight(tryOn, parts, banner: true, levels: app.gold.levels), size: 140)
                        .background(Color(hex: "#EFE4C8"))
                        .overlay(Rectangle().strokeBorder(PC.goldDark, lineWidth: PC.border))
                        .accessibilityIdentifier("crown-try-on")
                    PrizeIcon(prize: prize, size: 56).padding(8).background(.white)
                        .overlay(Rectangle().strokeBorder(JourneyPalette.frame(prize), lineWidth: 3))
                }
            } else {
                PrizeFrame(prize: prize)
            }
            Text("A crown square").font(PCFont.headingLG)
            Text("Crown squares open for Barons. This one holds \(what).").font(PCFont.body)
            Text("Barons also earn double gold, so every jump comes twice as fast.").font(PCFont.body)
            VStack(spacing: 10) {
                Button("Become a Baron", action: onBecome).buttonStyle(.pcPrimary).accessibilityIdentifier("crown-become")
                Button("Not now", action: onClose).buttonStyle(.pcSecondary)
            }
            .padding(.top, 4)
        }
    }
}

// MARK: - Rank up and back pay

/// Shows a new rank (or Renown star) once, and back pay once, over the tabs:
/// never over a drill. The first look on a device only notes where you stand.
private struct RankUpModifier: ViewModifier {
    var active: Bool
    @Environment(AppModel.self) private var app
    @State private var rewards = RewardRevealModel.shared
    @State private var shown: Shown?

    private struct Shown: Equatable {
        var progress: KnightRankProgress
        var renownOnly: Bool
        var purse: Int
    }

    func body(content: Content) -> some View {
        content
            .overlay {
                if let shown { card(shown) } else if active, rewards.queue.isEmpty, let back = app.gold.backpay { backpay(back) }
            }
            .animation(.snappy, value: shown)
            .onChange(of: "\(app.totals?.positions ?? -1)-\(app.totals?.activeDays ?? -1)-\(active)-\(app.gold.on)-\(rewards.queue.isEmpty)-\(app.gold.backpay == nil)", initial: true) { check() }
    }

    private func check() {
        guard active, rewards.queue.isEmpty, app.gold.on, app.gold.backpay == nil, shown == nil, !app.isGuestAccount,
              let uid = app.profile?.id, let totals = app.totals, let r = JourneyEngine.shared.rank(totals) else { return }
        let key = "pc:rank-seen:\(uid)"
        let seen = UserDefaults.standard.integer(forKey: key)
        if seen < r.level { UserDefaults.standard.set(r.level, forKey: key) }
        guard seen > 0, r.level > seen else { return }
        let engine = JourneyEngine.shared
        let top = engine.ranks.count
        let renownOnly = r.number <= min(seen, top)
        shown = Shown(progress: r, renownOnly: renownOnly,
                      purse: renownOnly ? engine.renownPurse * (r.renown - (seen - top)) : engine.rankPurse(r.number))
        Haptics.unlock()
        Sounds.play(.achievement)
        Analytics.capture(renownOnly ? "renown_up" : "rank_up", ["rank": r.number, "renown": r.renown, "name": r.current.name])
        // Reading gold.state pays the purse.
        Task { await app.gold.load() }
    }

    private func card(_ s: Shown) -> some View {
        let r = s.progress
        return JourneyDialog(id: "rank-up", onClose: { shown = nil }) {
            RankShield(rank: r.number, size: 88)
            Text(s.renownOnly ? r.current.name : "Rank \(r.number) of \(JourneyEngine.shared.ranks.count)").font(PCFont.label)
            Text(s.renownOnly ? "Renown ★\(r.renown)" : "You are now \(r.current.name)").font(PCFont.headingXL)
                .accessibilityIdentifier("rank-up-name")
            HStack(spacing: 8) { CoinIcon(size: 24); Text("+\(s.purse.formatted())").font(PCFont.mono(20, .bold)) }
            Text(JourneyCopy.toNext(r)).font(PCFont.body)
            Button("Onward") { shown = nil }.buttonStyle(.pcPrimary).accessibilityIdentifier("rank-up-continue")
        }
    }

    private func backpay(_ n: Int) -> some View {
        JourneyDialog(id: "gold-backpay", onClose: { app.gold.backpay = nil }) {
            CoinIcon(size: 72)
            Text("Back pay").font(PCFont.headingXL)
            Text("\(n.formatted()) gold for the training you did before gold existed.").font(PCFont.body)
            Button("Got it") { app.gold.backpay = nil }.buttonStyle(.pcPrimary).accessibilityIdentifier("backpay-ok")
        }
    }
}

extension View {
    func rankUp(active: Bool) -> some View { modifier(RankUpModifier(active: active)) }
}
