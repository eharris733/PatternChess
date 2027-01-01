import SwiftUI

// Shared pieces of The Lord of the Board (src/components/story/): portraits,
// scene backdrops, Kaleth's prose, the self-rating picker and reward rows.
// The pictures are the web's SVGs, exported by scripts/bots/export-story-art.mjs.

/// A story portrait (James and the ten challengers) in one of three
/// expressions; a change of expression crossfades (cut under Reduce Motion).
struct StoryPortraitImage: View {
    let id: String
    var expression: String = "neutral"
    var size: CGFloat = 80
    var grayscale = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            Image("story-portrait-\(id)-\(expression)")
                .resizable()
                .scaledToFit()
                .id(expression)
                .transition(reduceMotion ? .identity : .opacity.combined(with: .scale(scale: 0.94)))
        }
        .frame(width: size, height: size)
        .saturation(grayscale ? 0 : 1)
        .animation(reduceMotion ? nil : .spring(duration: 0.35), value: expression)
        .accessibilityElement()
        .accessibilityLabel(Self.name(id))
        .accessibilityValue(expression)
    }

    static func name(_ id: String) -> String {
        id == Story.shared.hero.id ? Story.shared.hero.name : Story.shared.bot(id)?.name ?? id
    }
}

/// A scene from the story as a still picture behind a page, darkened by
/// `scrim` so cards on top read; a new scene fades in.
struct StorySceneBackdrop: View {
    let scene: String
    var scrim: Double = 0.3
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geo in
            ZStack {
                Image("story-scene-\(scene)")
                    .resizable()
                    .scaledToFill()
                    .frame(width: geo.size.width, height: geo.size.height)
                    .clipped()
                    .id(scene)
                    .transition(.opacity)
                Color.black.opacity(scrim)
            }
        }
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.8), value: scene)
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// Story prose with Kaleth's `*emphasis*` in italics; blank lines split paragraphs (`StoryText`).
struct StoryText: View {
    let text: String
    var font: Font = PCFont.body
    var color: Color = PC.ink

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(Self.paragraphs(text).enumerated()), id: \.offset) { _, para in
                Self.styled(para)
                    .font(font)
                    .foregroundStyle(color)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    static func paragraphs(_ text: String) -> [String] {
        text.components(separatedBy: "\n").split { $0.trimmingCharacters(in: .whitespaces).isEmpty }
            .map { $0.joined(separator: "\n") }
    }

    /// Runs of plain text and `*emphasis*`, in order.
    static func runs(_ para: String) -> [(text: String, emphasis: Bool)] {
        var out: [(String, Bool)] = []
        var rest = Substring(para)
        while let open = rest.firstIndex(of: "*") {
            let after = rest.index(after: open)
            guard let close = rest[after...].firstIndex(of: "*"), close > after else { break }
            if open > rest.startIndex { out.append((String(rest[..<open]), false)) }
            out.append((String(rest[after..<close]), true))
            rest = rest[rest.index(after: close)...]
        }
        if !rest.isEmpty { out.append((String(rest), false)) }
        return out
    }

    static func styled(_ para: String) -> Text {
        runs(para).reduce(Text(verbatim: "")) { acc, run in
            acc + (run.emphasis ? Text(verbatim: run.text).italic() : Text(verbatim: run.text))
        }
    }
}

/// "How strong are you?" for players with no rated games: four presets or an
/// exact Lichess rating (`SelfRatingPicker`).
struct SelfRatingPicker: View {
    var value: Int?
    var busy = false
    let onPick: (Int) -> Void
    @State private var custom = ""
    @FocusState private var customFocused: Bool

    private var customValue: Int? {
        guard let n = Int(custom), n >= PlayerStrength.selfRatingMin, n <= PlayerStrength.selfRatingMax else { return nil }
        return n
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                ForEach(PlayerStrength.selfRatings, id: \.rating) { option in
                    let on = value == option.rating
                    Button { onPick(option.rating) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(option.label).font(PCFont.label)
                            Text(verbatim: "about \(option.rating)").font(PCFont.mono(13))
                        }
                        .foregroundStyle(on ? PC.paper : PC.ink)
                        .padding(10)
                        .frame(maxWidth: .infinity, minHeight: PC.tap, alignment: .leading)
                        .background(on ? PC.ink : PC.surface)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    }
                    .buttonStyle(PCRowButtonStyle())
                    .disabled(busy)
                    .accessibilityAddTraits(on ? .isSelected : [])
                    .accessibilityIdentifier("story-rating-\(option.rating)")
                }
            }
            HStack(spacing: 8) {
                Text("Or your Lichess rating").font(PCFont.small).foregroundStyle(PC.ink)
                TextField("1500", text: $custom)
                    .keyboardType(.numberPad)
                    .focused($customFocused)
                    .font(PCFont.mono(15))
                    .foregroundStyle(PC.ink)
                    .padding(.horizontal, 8)
                    .frame(width: 80, height: PC.tap)
                    .background(PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    .onChange(of: custom) { _, v in
                        let digits = String(v.filter(\.isNumber).prefix(4))
                        if digits != v { custom = digits }
                    }
                    .accessibilityIdentifier("story-rating-custom")
                Button("Set") {
                    guard let n = customValue else { return }
                    customFocused = false
                    onPick(n)
                }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .disabled(customValue == nil || busy)
                .accessibilityIdentifier("story-rating-set")
            }
        }
        .onAppear {
            if let value, !PlayerStrength.selfRatings.contains(where: { $0.rating == value }) { custom = String(value) }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-rating-picker")
    }
}

/// "Plays like 1100 (you −400)", or just the offset before a rating is known.
enum StoryCopy {
    static func offsetLabel(_ offset: Int) -> String {
        offset == 0 ? "your level" : "you \(offset > 0 ? "+" : "−")\(abs(offset))"
    }

    static func playsLike(_ elo: Int?, offset: Int) -> String {
        elo.map { "Plays like \($0) (\(offsetLabel(offset)))" } ?? offsetLabel(offset)
    }

    /// A name mid-sentence: "The Graegan" reads "the Graegan".
    static func midSentence(_ name: String) -> String {
        name.hasPrefix("The ") ? "the " + name.dropFirst(4) : name
    }

    static let chapter2Item = "Chapter 2 of \(Story.shared.title)"
}

/// The picture of a scene filling its frame, with its drifting particles when
/// `alive` (only where you are: ten scenes of them is a lot of motion).
struct StorySceneArt: View {
    let scene: String
    var alive = false

    var body: some View {
        Color.clear
            .overlay { Image("story-scene-\(scene)").resizable().scaledToFill() }
            .overlay { if alive { SceneParticles(scene: scene) } }
            .clipped()
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// Dust, fireflies, embers and stars (`ParticleLayer` in StoryScene.tsx), from
/// fixed positions. Still under Reduce Motion.
struct SceneParticles: View {
    let scene: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private enum Kind { case stars, dust, motes, fireflies, sparks, embers }

    private static let kinds: [String: (Kind, String)] = [
        "portal": (.sparks, "#D8B8FF"), "village": (.motes, "#FFE3B0"), "forest": (.fireflies, "#F4F7A0"),
        "classroom": (.dust, "#FFF6E0"), "night-woods": (.fireflies, "#E8D44A"), "sanctuary": (.embers, "#FF9A4A"),
        "keep": (.motes, "#FFFFFF"), "citadel": (.embers, "#FF7A4A"), "radiance": (.motes, "#FFFFFF"),
        "starfield": (.stars, "#FFFFFF"), "chaos": (.sparks, "#C88CFF"), "ninth-gate": (.embers, "#FFC24A"),
        "home": (.motes, "#FFFFFF"),
    ]

    var body: some View {
        if let (kind, hex) = Self.kinds[scene] {
            let color = Color(hex: hex)
            TimelineView(.animation(minimumInterval: 1 / 24, paused: reduceMotion)) { time in
                Canvas { ctx, size in
                    let t = reduceMotion ? 2 : time.date.timeIntervalSinceReferenceDate
                    for i in 0..<(kind == .stars ? 70 : kind == .dust ? 40 : 28) {
                        let period = Double(7 + i % 6)
                        let k = (t / period + Double(i) * 0.73 / period).truncatingRemainder(dividingBy: 1)
                        let wave = sin(k * .pi) // out and back
                        var x = Double(i * 61 % 100) / 100 * size.width, y = Double((i * 37 + 11) % 100) / 100 * size.height
                        var d = Double(4 + i % 4), alpha = 0.55 * wave
                        switch kind {
                        case .stars: d = Double(1 + i % 3); alpha = 0.25 + 0.75 * wave
                        case .fireflies: x += 24 * wave; y -= 30 * wave; alpha = 0.9 * wave
                        case .embers, .sparks:
                            d = Double(3 + i % 3)
                            x -= 20 * k; y += 40 - 200 * k
                            alpha = k < 0.2 ? 4.5 * k : 0.9 * (1 - k) / 0.8
                        case .dust, .motes: x += 30 * wave; y += 16 * wave
                        }
                        let dot = Path(ellipseIn: CGRect(x: x - d / 2, y: y - d / 2, width: d, height: d))
                        if kind == .fireflies || kind == .sparks {
                            ctx.fill(Path(ellipseIn: CGRect(x: x - d, y: y - d, width: 2 * d, height: 2 * d)), with: .color(color.opacity(alpha * 0.25)))
                        }
                        ctx.fill(dot, with: .color(color.opacity(alpha)))
                    }
                }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }
}

/// What a challenger gives, with its picture (`RewardPreview size="sm"`).
struct StoryRewardTag: View {
    let reward: StoryReward
    /// False: the picture alone.
    var named = true

    var body: some View {
        if reward.kind == .flair {
            FlairBadge(flair: reward.item, compact: true)
                .accessibilityLabel(reward.title)
        } else if !named {
            StoryRewardPicture(reward: reward)
                .accessibilityElement()
                .accessibilityLabel(reward.title)
        } else {
            HStack(spacing: 6) {
                StoryRewardPicture(reward: reward)
                Text(reward.title)
                    .font(PCFont.inter(12, .regular, relativeTo: .caption))
                    .foregroundStyle(PC.ink)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
            .padding(.horizontal, 5)
            .padding(.vertical, 4)
            .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.3), lineWidth: 1))
        }
    }
}

/// The pieces, the board or your avatar wearing it, small enough for a row.
struct StoryRewardPicture: View {
    let reward: StoryReward
    @Environment(AppModel.self) private var app

    var body: some View {
        Group {
            switch reward.rewardItem {
            case .pieceSet(let id):
                let set = PCPieceSet(rawValue: id) ?? .cburnett
                HStack(spacing: 0) {
                    ForEach(["wB", "wN", "bQ", "bK"], id: \.self) { code in
                        Image(set.imageName(code)).resizable().scaledToFit()
                            .frame(width: 14, height: 18)
                    }
                }
                .background(Color((PCBoardSkin(rawValue: id)?.light ?? RGBA(240, 217, 181)).ui))
            case .board(let id):
                BoardSkinStrip(skin: PCBoardSkin(rawValue: id) ?? .roughWooden, width: 44)
            case .avatar(let part, let id):
                // With the armory, the old skins, wings and crowns are gear.
                if app.gold.on, JourneyEngine.shared.item(id) != nil {
                    GearIcon(id: id, size: 26).background(.white).overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                } else {
                    PixelAvatar(parts: wearing(part, id), size: 26, bordered: true)
                }
            case .flair(let id):
                FlairBadge(flair: id, compact: true)
            default:
                Icon(reward.icon, size: 26)
            }
        }
        .accessibilityHidden(true)
    }

    private func wearing(_ part: AvatarPart, _ id: String) -> AvatarParts {
        var parts = Avatar.resolve(app.profile?.avatar, seed: app.profile?.id ?? "player")
        parts[part] = id
        return parts
    }
}
