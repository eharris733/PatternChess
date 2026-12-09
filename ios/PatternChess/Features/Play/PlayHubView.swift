import SwiftUI

/// The Play tab: two pathways (the web's PlayHubRoute). The Lord of the
/// Board, Kaleth's story whose challengers adapt to your rating, and
/// Checkham City, the comic-book ladder of fixed-strength villains. Each card
/// shows progress and who's next, and opens its map.
struct PlayHubView: View {
    enum Destination: Hashable { case story, city }

    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var progress: BotProgress?
    @State private var open: Destination?
    @State private var debugOpened = false

    private let roster = BotRoster.shared
    private let story = Story.shared

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                TopBar(title: "Play")
                Text("Two pathways of bots that play like people. Every game you finish joins your training.")
                    .font(PCFont.body)
                    .foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
                storyCard
                cityCard
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable { await load() }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .navigationDestination(item: $open) { destination in
            switch destination {
            case .story: StoryMapView()
            case .city: BotLadderView(pushed: true)
            }
        }
        .task { await load() }
        .onChange(of: router.botGame == nil) { _, closed in if closed { Task { await load() } } }
        .onChange(of: open) { _, now in if now == nil { Task { await load() } } }
        .onAppear(perform: openDebugScreen)
    }

    private var beaten: Set<String> { app.isSignedOut ? [] : Set(progress?.beaten ?? []) }
    private var pending: Bool { !app.isSignedOut && progress == nil }

    private func load() async {
        guard !app.isSignedOut else { return }
        if let p = try? await API.botProgress() { progress = p }
    }

    // MARK: Cards

    private var storyCard: some View {
        let next = story.next(beaten: beaten)
        let done = story.beatenCount(beaten)
        return Button { open = .story } label: {
            HStack(alignment: .bottom, spacing: 12) {
                    StoryPortraitImage(id: next?.id ?? story.hero.id, expression: "smug", size: 84)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("A story by Kaleth").font(PCFont.pill).textCase(.uppercase)
                        Text(story.title).font(PCFont.headingLG)
                        Text("You are \(story.hero.name), far from home. Ten challengers who play relative to your rating.")
                            .font(PCFont.small)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(pending ? "…" : next.map { "\(done) of \(story.bots.count) beaten · Next: \($0.name)" } ?? "Story complete")
                            .font(PCFont.mono(13, .semibold))
                            .accessibilityIdentifier("pathway-story-progress")
                    }
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
            }
            .padding(14)
            .frame(maxWidth: .infinity, minHeight: 260, alignment: .bottomLeading)
            .background {
                // The next challenger's scene (home once the story is done); fixed colours, so white text.
                Image("story-scene-\(next?.scene ?? "home")")
                    .resizable()
                    .scaledToFill()
                LinearGradient(colors: [.black.opacity(0.8), .black.opacity(0.25), .clear], startPoint: .bottom, endPoint: .top)
            }
            .clipped()
        }
        .buttonStyle(.pcCard(padding: 0))
        .accessibilityIdentifier("pathway-lord-of-the-board")
    }

    private var cityCard: some View {
        let next = roster.next(beaten: beaten)
        let done = roster.bots.filter { beaten.contains($0.id) }.count
        return Button { open = .city } label: {
            VStack(spacing: 0) {
                ZStack {
                    PC.goldLight
                    Halftone(color: PC.inkFixed.opacity(0.22))
                    Image("portrait-bishopman-smug")
                        .resizable()
                        .frame(width: 120, height: 120)
                        .overlay(Rectangle().strokeBorder(PC.inkFixed, lineWidth: PC.border))
                        .accessibilityLabel(roster.hero.name)
                }
                .frame(height: 160)
                .clipped()
                Rectangle().fill(PC.ink).frame(height: PC.border)
                HStack(alignment: .bottom, spacing: 12) {
                    if let next {
                        Image("portrait-\(next.id)-smug")
                            .resizable()
                            .frame(width: 64, height: 64)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                            .accessibilityLabel(next.name)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        Text(roster.city).font(PCFont.pill).textCase(.uppercase)
                        Text("You are \(roster.hero.name)").font(PCFont.headingLG)
                        Text("\(roster.bots.count) villains at fixed ratings, from \(roster.bots.first?.elo ?? 0) to \(roster.bots.last?.elo ?? 0).")
                            .font(PCFont.small)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(pending ? "…" : next.map { "\(done) of \(roster.bots.count) beaten · Next: \($0.name)" } ?? "City cleaned up")
                            .font(PCFont.mono(13, .semibold))
                            .accessibilityIdentifier("pathway-city-progress")
                    }
                    .foregroundStyle(PC.ink)
                    .multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                }
                .padding(14)
            }
        }
        .buttonStyle(.pcCard(padding: 0))
        .accessibilityIdentifier("pathway-checkham-city")
    }

    /// Debug builds: `PC_DEBUG_PLAY=story|city|<story bot id>` opens a pathway (or a duel) for screenshots.
    private func openDebugScreen() {
        #if DEBUG
        guard !debugOpened, let target = ProcessInfo.processInfo.environment["PC_DEBUG_PLAY"] else { return }
        debugOpened = true
        switch target {
        case "story": open = .story
        case "city": open = .city
        default:
            if story.bot(target) != nil {
                open = .story
                router.botGame = AppRouter.BotGameRequest(botId: target)
            }
        }
        #endif
    }
}
