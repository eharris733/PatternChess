import SwiftUI

/// The Play tab: the doors to its two pathways (the web's PlayHubRoute). Each
/// is a painting of where you are in that world, with whoever waits there
/// saying a line of their own: The Lord of the Board, Kaleth's story whose
/// challengers adapt to your rating, and Checkham City, the comic-book ladder.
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
                cityDoor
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
            id: "pathway-lord-of-the-board", kicker: "A story by Kaleth", title: story.title, titleFont: PCFont.serif(34, relativeTo: .largeTitle),
            you: "You are \(story.hero.name), far from home.",
            faceName: challenger.name,
            says: challenger.quotes[next == nil ? QuoteKind.loss.rawValue : QuoteKind.greet.rawValue]?.first ?? "",
            done: beatenCount, of: story.bots.count, pending: pending
        ) {
            StorySceneArt(scene: next == nil ? "home" : beatenCount == 0 ? story.prologue.scene : challenger.scene, alive: true)
        } face: {
            StoryPortraitImage(id: challenger.id, expression: "smug", size: 88)
        } enter: { open = .story }
    }

    private var cityDoor: some View {
        let beatenCount = roster.bots.filter { beaten.contains($0.id) }.count
        let next = roster.next(beaten: beaten)
        let villain = next ?? roster.bots[roster.bots.count - 1]
        let lines = villain.quotes[next == nil ? QuoteKind.loss.rawValue : QuoteKind.greet.rawValue] ?? []
        return PlayDoor(
            id: "pathway-checkham-city", kicker: "A comic-book city", title: roster.city, titleFont: PCFont.inter(34, .bold, relativeTo: .largeTitle),
            you: "You are \(roster.hero.name).\(next == nil ? "" : " The signal is lit.")",
            faceName: villain.name,
            says: (next == nil ? lines.dropFirst().first : nil) ?? lines.first ?? "",
            done: beatenCount, of: roster.bots.count, pending: pending
        ) {
            ZStack {
                Skyline(i: roster.index(villain.id) ?? 0, lit: next == nil)
                CitySignal(box: CGRect(x: 715, y: -150, width: 420, height: 600))
                CityRain()
            }
        } face: {
            Image("portrait-\(villain.id)-smug").resizable().frame(width: 88, height: 88)
                .overlay(Rectangle().strokeBorder(PC.inkFixed, lineWidth: PC.border))
        } enter: { open = .city }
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
                Button("Enter", action: enter).buttonStyle(.pcPrimary).allowsHitTesting(false)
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
        .accessibilityLabel("\(title). \(you) \(pending ? "" : "\(done) of \(of) beaten. ")Enter")
        .accessibilityAction(.default, enter)
        .accessibilityIdentifier(id)
    }
}
