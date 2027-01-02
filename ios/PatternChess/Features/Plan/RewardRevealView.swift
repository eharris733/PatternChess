import SwiftUI

/// Rewards waiting to be shown once (the web's RewardRevealHost): path-rung,
/// achievement and story cosmetics, plus streak freezes banked through the
/// server. One shared queue, so whichever screen shows it clears it for all.
@MainActor
@Observable
final class RewardRevealModel {
    static let shared = RewardRevealModel()

    var queue: [Reward] = []
    /// Freeze claims tried this launch (a `not_reached` answer waits for the next).
    private var claimTried: Set<String> = []
    /// Players whose seen-set was seeded this launch: their history is never revealed.
    private var seededThisLaunch: Set<String> = []

    func add(_ rewards: [Reward]) {
        for r in rewards where !queue.contains(where: { $0.id == r.id }) { queue.append(r) }
    }

    func clear() { queue = [] }

    /// `markRewardsSeen`: shown somewhere else (the duel's own result), so never revealed again.
    func markSeen(_ ids: [String], uid: String) {
        let key = RewardReveal.seenKey(uid)
        guard let data = UserDefaults.standard.data(forKey: key),
              var rec = try? JSONDecoder().decode(RewardSeenRecord.self, from: data) else { return }
        rec.ids += ids.filter { !rec.ids.contains($0) }
        if let out = try? JSONEncoder().encode(rec) { UserDefaults.standard.set(out, forKey: key) }
    }

    /// Diffs what the player has earned against the seen-set and queues the new ones.
    func evaluate(_ app: AppModel) {
        guard !app.isSignedOut, !app.isGuestAccount, let uid = app.profile?.id, let trained = app.totals?.positions else { return }
        let ach = AchievementsModel.shared
        let achievementsKnown = ach.ready && ach.userId == uid
        let storyKnown = achievementsKnown && ach.storyEarned != nil
        let state = RewardState(
            trained: trained, achievements: achievementsKnown ? ach.earnedIds : [], isSupporter: false,
            story: storyKnown ? ach.storyEarned : nil
        )
        let key = RewardReveal.seenKey(uid)
        let stored = UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(RewardSeenRecord.self, from: $0) }
        if stored == nil { seededThisLaunch.insert(uid) }
        let result = RewardReveal.evaluate(state, achievementsKnown: achievementsKnown, storyKnown: storyKnown, seen: stored)
        if result.record != stored, let data = try? JSONEncoder().encode(result.record) {
            UserDefaults.standard.set(data, forKey: key)
        }
        add(result.fresh)
        claimFreezes(app, uid: uid, trained: trained)
    }

    /// Streak-freeze rungs: banked through the server once reached, shown once it confirms.
    private func claimFreezes(_ app: AppModel, uid: String, trained: Int) {
        let claimed = Set(app.profile?.pathRewardsClaimed ?? [])
        let firstRun = seededThisLaunch.contains(uid)
        for rung in RewardReveal.freezeRungs {
            let tryKey = "\(uid):\(rung)"
            guard trained >= rung, !claimed.contains(rung), !claimTried.contains(tryKey) else { continue }
            claimTried.insert(tryKey)
            Task {
                guard let res = try? await API.claimPathReward(rung: rung), res.granted else { return }
                await app.reloadProfile()
                let reward = Rewards.all.first { r in
                    if r.item == .streakFreeze, case .rung(let at) = r.unlock { return at == rung }
                    return false
                }
                if let reward, !firstRun { add([reward]) }
            }
        }
    }
}

/// Shows the reward queue in a popup with only **Use it now** and **Later**
/// (a "Use it" per reward when several): it never sends the player anywhere
/// else, so it can't pull them out of a plan run. Never mid-drill: attach it
/// to screens between drills (Today, the plan hand-off) and pass `active:
/// false` while a drill covers the screen.
private struct RewardRevealModifier: ViewModifier {
    var active: Bool
    var refreshTotals: Bool
    @Environment(AppModel.self) private var app
    @State private var model = RewardRevealModel.shared
    @State private var achievements = AchievementsModel.shared

    func body(content: Content) -> some View {
        let showing = active && !model.queue.isEmpty
        content
            .overlay {
                if showing {
                    RewardRevealCard(rewards: model.queue) { model.clear() }
                        .transition(.opacity)
                }
            }
            .animation(.snappy, value: showing)
            .onChange(of: showing, initial: true) { _, on in
                guard on else { return }
                Sounds.play(.achievement)
                Haptics.unlock()
            }
            .task(id: "\(app.profile?.id ?? "")-\(app.totals?.positions ?? -1)-\(achievements.earnedCount)-\(achievements.ready)") {
                model.evaluate(app)
            }
            .task {
                // A session just ended: the path metric moved, so read it again.
                guard refreshTotals else { return }
                await app.refresh()
            }
    }
}

extension View {
    func rewardReveal(active: Bool = true, refreshTotals: Bool = false) -> some View {
        modifier(RewardRevealModifier(active: active, refreshTotals: refreshTotals))
    }
}

/// The popup itself (`RewardRevealModal`).
struct RewardRevealCard: View {
    let rewards: [Reward]
    let onClose: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        let cosmetics = rewards.filter { $0.item != .streakFreeze }
        let single = cosmetics.count == 1 ? cosmetics[0] : nil
        ZStack {
            PC.inkFixed.opacity(0.45)
                .ignoresSafeArea()
                .onTapGesture(perform: onClose)
                .accessibilityHidden(true)
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(rewards.count == 1 ? "Reward unlocked" : "\(rewards.count) rewards unlocked")
                            .font(PCFont.label)
                            .foregroundStyle(PC.ink)
                        Text(rewards.count == 1 ? RewardReveal.title(rewards[0].item) : "Nice work. These are yours now.")
                            .font(PCFont.headingLG)
                            .foregroundStyle(PC.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    VStack(spacing: 10) {
                        ForEach(rewards) { r in
                            HStack(spacing: 12) {
                                RewardPreview(item: r.item).frame(width: 88)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(RewardReveal.title(r.item)).font(PCFont.bodyStrong)
                                    Text("For \(RewardReveal.unlockedFor(r))").font(PCFont.small)
                                    if let home = home(r.item) { Text(home).font(PCFont.small).accessibilityIdentifier("reward-home-\(r.id)") }
                                }
                                .foregroundStyle(PC.ink)
                                .fixedSize(horizontal: false, vertical: true)
                                Spacer(minLength: 4)
                                if single == nil, r.item != .streakFreeze {
                                    Button("Use it") { use(r.item) }
                                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                                        .accessibilityIdentifier("reward-use-\(r.id)")
                                }
                            }
                            .padding(10)
                            .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.2), lineWidth: PC.hairline))
                            .accessibilityElement(children: .contain)
                            .accessibilityIdentifier("reward-\(r.id)")
                        }
                    }
                    VStack(spacing: 10) {
                        if let single {
                            Button("Use it now") { use(single.item) }
                                .buttonStyle(.pcPrimary)
                                .accessibilityIdentifier("reward-use")
                        }
                        // Use it or keep training: the popup never sends the player elsewhere.
                        Button("Later", action: onClose)
                            .buttonStyle(single == nil ? .pcPrimary : .pcSecondary)
                            .accessibilityIdentifier("reward-later")
                    }
                }
                .pcCard(padding: 18, shadow: true)
                .padding(.horizontal, 20)
                .padding(.vertical, 40)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity, minHeight: 0)
            }
            .scrollBounceBehavior(.basedOnSize)
            .defaultScrollAnchor(.center)
        }
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isModal)
        .accessibilityIdentifier("reward-reveal")
    }

    /// Where it's kept once it's used. A freeze spends itself.
    private func home(_ item: RewardItem) -> String? {
        switch item {
        case .avatar(_, let id) where app.gold.on && JourneyEngine.shared.item(id) != nil: "Saved in your armory."
        case .theme, .pieceSet, .board, .avatar: "Saved in your account, under Look. Switch back any time."
        case .flair: "Saved with your flair in your account."
        case .streakFreeze: nil
        }
    }

    /// `useCosmeticsApply`: wear it now, then close.
    private func use(_ item: RewardItem) {
        Analytics.capture("reward_used", ["item": RewardReveal.title(item)])
        Haptics.success()
        onClose()
        Task {
            switch item {
            case .theme(let id):
                var patch: [ProfileField: RPCValue?] = [.theme: .string(id)]
                if PCTheme(rawValue: id)?.isFree == true { patch[.boardTheme] = .string(id) }
                await app.update(patch)
            case .pieceSet(let id):
                await app.update([.pieceSet: .string(id)])
            case .board(let id):
                await app.update([.boardSkin: .string(id)])
            case .avatar(let part, let id):
                var parts = Avatar.resolve(app.profile?.avatar, seed: app.profile?.id ?? "player")
                parts[part] = id
                await app.update([.avatar: .of(parts)])
            case .flair(let id):
                await app.update([.flair: .string(id)])
            case .streakFreeze:
                break
            }
        }
    }
}

/// A small picture of the reward (`RewardPreview`).
struct RewardPreview: View {
    let item: RewardItem
    @Environment(AppModel.self) private var app

    var body: some View {
        Group {
            switch item {
            case .theme(let id):
                let p = (PCTheme(rawValue: id) ?? .default).palette
                VStack(spacing: 0) {
                    ForEach(0..<3, id: \.self) { row in
                        HStack(spacing: 0) {
                            ForEach(0..<3, id: \.self) { col in
                                Rectangle().fill(Color(((row + col) % 2 == 0 ? p.boardLight : p.boardDark).ui))
                            }
                        }
                    }
                }
                .frame(width: 48, height: 48)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
            case .pieceSet(let id):
                let set = PCPieceSet(rawValue: id) ?? .cburnett
                HStack(spacing: 0) {
                    Image(set.imageName("wN")).resizable().scaledToFit()
                    Image(set.imageName("bK")).resizable().scaledToFit()
                }
                .padding(3)
                .frame(width: 64, height: 40)
                .background(PC.boardLight)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
            case .board(let id):
                BoardSkinStrip(skin: PCBoardSkin(rawValue: id) ?? .roughWooden, width: 80)
            case .avatar(let part, let id):
                // With the armory, the old skins, wings and crowns are gear.
                if app.gold.on, JourneyEngine.shared.item(id) != nil {
                    GearIcon(id: id, size: 48).background(.white).overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                } else {
                    PixelAvatar(parts: preview(part, id), size: 48, bordered: true)
                }
            case .flair(let id):
                FlairBadge(flair: id)
            case .streakFreeze:
                Icon(.freeze, size: 44)
            }
        }
        .accessibilityHidden(true)
    }

    private func preview(_ part: AvatarPart, _ id: String) -> AvatarParts {
        var parts = Avatar.resolve(app.profile?.avatar, seed: app.profile?.id ?? "player")
        parts[part] = id
        return parts
    }
}
