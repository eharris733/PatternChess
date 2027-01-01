import SwiftUI

/// The pixel avatar builder (the web's AvatarBuilder): a live preview, one
/// row of choices per part (each previewed on your own face), save. Reward
/// items show a lock: path and achievement rewards lead to checkout, story
/// rewards say who to beat.
struct AvatarBuilderView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var achievements = AchievementsModel.shared
    @State private var draft: AvatarParts?
    @State private var part: AvatarPart = .hair
    @State private var saving = false
    @State private var storyHint: String?
    var onBack: () -> Void

    private var seed: String { app.profile?.id ?? "player" }
    private var saved: AvatarParts { Avatar.resolve(app.profile?.avatar, seed: seed) }
    private var custom: Bool { Avatar.sanitize(app.profile?.avatar) != nil }
    private var current: AvatarParts { draft ?? saved }
    private var dirty: Bool { current != saved }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Your avatar", leading: .back, onLeading: onBack)
            ScrollView {
                VStack(spacing: 18) {
                    preview
                    partTabs
                    options
                    if let storyHint {
                        Text(storyHint)
                            .font(PCFont.bodyStrong)
                            .foregroundStyle(PC.ink)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .pcCard(padding: 12)
                            .accessibilityIdentifier("avatar-story-hint")
                    }
                }
                .padding(16)
            }
        }
        .task(id: app.profile?.id) { await achievements.load(app) }
    }

    private var preview: some View {
        VStack(spacing: 12) {
            pic(current, size: 128)
                .accessibilityLabel("Your avatar")
            HStack(spacing: 10) {
                Button("Shuffle") { shuffle() }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("avatar-shuffle")
                if custom {
                    Button("Back to default") { Task { await save(nil) } }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        .disabled(saving)
                        .accessibilityIdentifier("avatar-default")
                }
            }
            Button(saving ? "Saving…" : dirty ? "Use this avatar" : "Avatar saved") {
                Task { await save(current) }
            }
            .buttonStyle(.pcPrimary)
            .disabled(!dirty || saving)
            .accessibilityIdentifier("avatar-save")
        }
        .frame(maxWidth: .infinity)
    }

    /// With gear, clothes, wings and crowns come from the armory: the builder makes the face.
    private var parts: [AvatarPart] {
        guard app.gold.on else { return Avatar.builderParts }
        let face = Avatar.builderParts.filter { ![.outfit, .outfitColor, .back].contains($0) }
        return app.gold.shopOn ? face.flatMap { $0 == .mouth ? [$0, .facialHair, .cheeks] : [$0] } : face
    }

    private var choices: [AvatarOption] { choices(part) }

    private func choices(_ part: AvatarPart) -> [AvatarOption] {
        let all = app.gold.on && app.gold.shopOn ? Avatar.allOptions(part) : Avatar.options(part)
        guard app.gold.on, part == .accessory else { return all }
        return all.filter { ["none", "glasses", "shades", "eyepatch"].contains($0.id) }
    }

    @ViewBuilder private func pic(_ p: AvatarParts, size: CGFloat) -> some View {
        if app.gold.on {
            KnightBust(parts: p, loadout: size > 60 ? app.gold.shown : [], baron: size > 60 && app.isSupporter, size: size)
        } else {
            PixelAvatar(parts: p, size: size, bordered: size > 60)
        }
    }

    private var partTabs: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 92), spacing: 6)], spacing: 6) {
            ForEach(parts, id: \.self) { p in
                Button {
                    part = p
                    storyHint = nil
                    Haptics.select()
                } label: {
                    Text(p.label)
                        .font(PCFont.mono(12, .bold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                        .foregroundStyle(part == p ? PC.bg : PC.ink)
                        .frame(maxWidth: .infinity, minHeight: 34)
                        .background(part == p ? PC.ink : PC.surface)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityAddTraits(part == p ? .isSelected : [])
                .accessibilityIdentifier("avatar-part-\(p.rawValue)")
            }
        }
    }

    private var options: some View {
        let state = achievements.rewardState(app)
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 4), spacing: 8) {
            ForEach(choices, id: \.id) { o in
                let item = RewardItem.avatar(part, o.id)
                let active = current[part] == o.id
                let locked = !active && !Rewards.available(item, state)
                Button {
                    tapped(o, item: item, locked: locked)
                } label: {
                    VStack(spacing: 4) {
                        Group {
                            if part.isColor, let color = o.color {
                                Rectangle().fill(Color(hex: color))
                                    .frame(width: 44, height: 44)
                                    .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.4), lineWidth: 1))
                            } else {
                                pic(previewParts(o.id), size: 44)
                            }
                        }
                        .opacity(locked ? 0.4 : 1)
                        HStack(spacing: 2) {
                            if locked { Glyph(.lock, size: 10) }
                            Text(o.label).lineLimit(2).multilineTextAlignment(.center).minimumScaleFactor(0.8)
                        }
                        .font(PCFont.inter(11, .medium))
                        .foregroundStyle(PC.ink)
                    }
                    .padding(6)
                    .frame(maxWidth: .infinity, minHeight: 84)
                    .background(active ? PC.surface3 : PC.surface)
                    .overlay(Rectangle().strokeBorder(active ? PC.ink : PC.ink.opacity(0.25), lineWidth: active ? 3 : PC.hairline))
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityLabel(locked ? "\(o.label), locked: \(Rewards.unlockHint(item) ?? "")" : o.label)
                .accessibilityAddTraits(active ? .isSelected : [])
                .accessibilityIdentifier("avatar-option-\(part.rawValue)-\(o.id)")
            }
        }
    }

    /// The draft wearing this option. Glasses, shades and the eyepatch cover
    /// the eyes, so face parts are previewed bare.
    private func previewParts(_ id: String) -> AvatarParts {
        var p = current
        p[part] = id
        if part == .eyes || part == .mouth { p.accessory = "none" }
        return p
    }

    private func tapped(_ o: AvatarOption, item: RewardItem, locked: Bool) {
        storyHint = nil
        guard locked else {
            var next = current
            next[part] = o.id
            draft = next
            Haptics.select()
            return
        }
        if Rewards.isStoryItem(item) {
            storyHint = "\(o.label): \(Rewards.unlockHint(item) ?? "Earned in The Lord of the Board")."
        } else {
            router.paywall = .item("\(o.label) (\(part.label))")
        }
    }

    /// Picks from what's open to you, like the web's Shuffle.
    private func shuffle() {
        let state = achievements.rewardState(app)
        var next = current
        for p in parts {
            let open = choices(p).filter { Rewards.available(.avatar(p, $0.id), state) }
            if let pick = open.randomElement() { next[p] = pick.id }
        }
        draft = next
        storyHint = nil
        Haptics.select()
    }

    private func save(_ parts: AvatarParts?) async {
        saving = true
        defer { saving = false }
        await app.update([.avatar: parts.map { RPCValue.of($0) }])
        if !app.updateFailed {
            draft = nil
            Haptics.success()
        }
    }
}
