import SwiftUI

/// The Play tab: the door to the campaign (the web's PlayHubRoute), The Lord of
/// the Board, Kaleth's story whose challengers adapt to your rating. It's a
/// painting of where you are, with whoever waits there saying a line of their
/// own. Checkham City is out of the menu; its games still open for reviews.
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
                storyDoor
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
            case .city: BotLadderView()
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

    // MARK: Doors

    private var storyDoor: some View {
        let beatenCount = story.beatenCount(beaten)
        let next = story.next(beaten: beaten)
        let challenger = next ?? story.bots[story.bots.count - 1]
        return PlayDoor(
            id: "pathway-lord-of-the-board", kicker: next == nil ? "Campaign complete" : "Up next: \(challenger.name)", title: story.title, titleFont: PCFont.serif(34, relativeTo: .largeTitle),
            you: "You are \(story.hero.name), far from home. Before each duel, a tactics stop: \(Campaign.stopPositions) positions from your own games.",
            go: next == nil ? "Replay campaign" : beatenCount == 0 ? "Enter campaign" : "Continue campaign",
            faceName: challenger.name,
            says: challenger.quotes[next == nil ? QuoteKind.loss.rawValue : QuoteKind.greet.rawValue]?.first ?? "",
            done: beatenCount, of: story.bots.count, pending: pending
        ) {
            StorySceneArt(scene: next == nil ? "home" : beatenCount == 0 ? story.prologue.scene : challenger.scene, alive: true)
        } face: {
            StoryPortraitImage(id: challenger.id, expression: "smug", size: 88)
        } enter: { open = .story }
    }

    /// Debug builds: `PC_DEBUG_PLAY=story|city|<bot id>` opens a pathway (or a duel) for screenshots.
    private func openDebugScreen() {
        #if DEBUG
        guard !debugOpened, let target = ProcessInfo.processInfo.environment["PC_DEBUG_PLAY"] else { return }
        debugOpened = true
        // `PC_DEBUG_WON=<bot id>`: the map as you come back from that first win.
        router.justWon = ProcessInfo.processInfo.environment["PC_DEBUG_WON"]
        switch target {
        case "story": open = .story
        case "city": open = .city
        default:
            if story.bot(target) != nil || roster.bot(target) != nil {
                open = story.bot(target) != nil ? .story : .city
                router.botGame = AppRouter.BotGameRequest(botId: target)
            }
        }
        #endif
    }
}

/// One door: the world behind it, who waits there and their line, how far you are.
private struct PlayDoor<Art: View, Face: View>: View {
    let id: String
    let kicker: String
    let title: String
    let titleFont: Font
    let you: String
    let go: String
    let faceName: String
    let says: String
    let done: Int
    let of: Int
    let pending: Bool
    @ViewBuilder let art: () -> Art
    @ViewBuilder let face: () -> Face
    let enter: () -> Void

    var body: some View {
        Button(action: enter) {
            VStack(alignment: .leading, spacing: 6) {
                Text(kicker).font(PCFont.small)
                Text(title).font(titleFont)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Text(you).font(PCFont.body).multilineTextAlignment(.leading)
                Spacer(minLength: 90)
                HStack(alignment: .center, spacing: 4) {
                    face()
                    SpeechBubble {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(faceName).font(PCFont.label)
                            Text(says).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                        }
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .opacity(pending ? 0 : 1)
                .padding(.bottom, 6)
                PathwayPips(done: done, of: of).padding(.bottom, 6)
                Button(go, action: enter).buttonStyle(.pcPrimary).allowsHitTesting(false)
            }
            .foregroundStyle(.white)
            .padding(16)
            .frame(maxWidth: .infinity, minHeight: 440, alignment: .topLeading)
            .background {
                ZStack {
                    art()
                    LinearGradient(stops: [
                        .init(color: .black.opacity(0.8), location: 0),
                        .init(color: .black.opacity(0.1), location: 0.45),
                        .init(color: .black.opacity(0.85), location: 1),
                    ], startPoint: .top, endPoint: .bottom)
                }
            }
            .clipped()
        }
        .buttonStyle(.pcCard(padding: 0))
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel("\(title). \(you) \(pending ? "" : "\(done) of \(of) beaten. ")\(go)")
        .accessibilityAction(.default, enter)
        .accessibilityIdentifier(id)
    }
}
