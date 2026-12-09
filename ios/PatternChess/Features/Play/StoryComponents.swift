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

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(Self.paragraphs(text).enumerated()), id: \.offset) { _, para in
                Self.styled(para)
                    .font(font)
                    .foregroundStyle(PC.ink)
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

/// One story reward: its icon and the title `rewardTitle` gives it.
struct StoryRewardChip: View {
    let reward: StoryReward
    var compact = true

    var body: some View {
        HStack(spacing: 6) {
            Icon(reward.icon, size: compact ? 20 : 28)
            Text(reward.title)
                .font(compact ? PCFont.inter(12, .regular, relativeTo: .caption) : PCFont.small)
                .foregroundStyle(PC.ink)
                .fixedSize(horizontal: false, vertical: true)
                .multilineTextAlignment(.leading)
        }
        .padding(.horizontal, compact ? 6 : 0)
        .padding(.vertical, compact ? 4 : 0)
        .background(compact ? PC.surface : .clear)
        .overlay {
            if compact { Rectangle().strokeBorder(PC.ink.opacity(0.3), lineWidth: 1) }
        }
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
