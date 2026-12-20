import SwiftUI

/// Checkham City as a comic-book page (the web's /play/checkham-city), one of
/// Play's two pathways (`PlayHubView`). You are Bishopman; each panel is a
/// villain's corner of the city. Beating one lights their district, stamps
/// the case closed, adds their clue to the evidence and opens the next (the
/// first two are open to everyone; supporters can face any).
struct BotLadderView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var progress: BotProgress?
    @State private var loadError: Error?
    @State private var goHere = 0
    /// Back from a first win: stamp it, show the clue, light up the next place.
    @State private var won: String?
    @State private var clueOpen = false

    private let roster = BotRoster.shared

    private var beaten: Set<String> { Set(progress?.beaten ?? []) }
    private var next: Bot? { progress == nil ? nil : roster.next(beaten: beaten) }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Play", leading: .back, onLeading: { dismiss() }) {
                if next != nil {
                    Button("Where am I?") { goHere += 1 }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        .accessibilityIdentifier("play-where")
                }
            }
            page
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .onAppear { Pathways.remember(.checkhamCity) }
        .overlay(alignment: .bottom) {
            if clueOpen, let won, let bot = roster.bot(won) {
                clueFound(bot).transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(reduceMotion ? nil : .spring(duration: 0.35), value: clueOpen)
    }

    private var page: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(spacing: 16) {
                    hero
                    evidence
                    if progress != nil {
                        panels
                    } else if let loadError {
                        PCErrorCard(title: "Couldn't load your villains", error: loadError) { Task { await load() } }
                    } else {
                        SkeletonCards(count: 3, height: 300)
                    }
                    Text("The villains play like real people at their rating: they run on Maia (CSSLab, GPL-3.0), a neural net trained on millions of human games.")
                        .font(PCFont.small)
                        .multilineTextAlignment(.center)
                        .foregroundStyle(PC.ink)
                }
                .padding(.horizontal, 12)
                .padding(.top, 12)
                .padding(.bottom, 24)
            }
            .refreshable { await load() }
            .modifier(PathwayScroller(pathway: .checkhamCity, ready: progress != nil, won: won, here: next?.id, goHere: goHere, proxy: proxy))
        }
        .task { await load() }
        .onChange(of: router.botGame == nil) { _, closed in if closed { Task { await load() } } }
    }

    private func load() async {
        // Guests: nothing saved, so the first two villains are open (FREE_BOTS).
        if app.isSignedOut {
            progress = BotProgress(progress: [], beaten: [])
            return
        }
        do {
            let p = try await API.botProgress()
            let justWon = router.justWon.flatMap { id in roster.bot(id) != nil && p.beaten.contains(id) ? id : nil }
            if justWon != nil, router.botGame == nil {
                router.justWon = nil
                won = justWon
                clueOpen = true
            }
            progress = p
            loadError = nil
        } catch {
            if progress == nil { loadError = error }
        }
    }

    // MARK: Cover and evidence

    private var hero: some View {
        VStack(alignment: .leading, spacing: 8) {
            Spacer(minLength: 0)
            Text(roster.city).font(PCFont.inter(36, .bold, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
            Text("You are \(roster.hero.name), \(StoryCopy.midSentence(roster.hero.tagline))")
                .font(PCFont.body)
                .fixedSize(horizontal: false, vertical: true)
            if app.isSignedOut {
                Button("Sign up to save the city") {
                    router.askToSignIn("Sign up free to save your wins and unlock the rest of \(roster.city).", create: true)
                }
                .buttonStyle(.pc(.primary, fullWidth: false))
                .padding(.top, 4)
                .accessibilityIdentifier("play-guest-sign-up")
            }
        }
        .foregroundStyle(.white)
        .padding(18)
        .frame(maxWidth: .infinity, minHeight: 272, alignment: .bottomLeading)
        .background {
            ZStack {
                Skyline(i: 0, lit: progress != nil && next == nil)
                CitySignal(box: CGRect(x: 640, y: 20, width: 420, height: 300))
                CityRain()
                LinearGradient(colors: [.black.opacity(0.75), .black.opacity(0.3), .clear], startPoint: .leading, endPoint: .trailing)
                // The words run the full width on a phone, over the lit windows.
                LinearGradient(colors: [.clear, .black.opacity(0.65)], startPoint: .center, endPoint: .bottom)
            }
        }
        .clipped()
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("play-hero")
    }

    private var evidence: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Evidence").font(PCFont.headingMD).accessibilityAddTraits(.isHeader)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8, alignment: .top), count: 4), spacing: 10) {
                // Keyed by place: the panels below own the villains' ids (scrollTo).
                ForEach(Array(roster.bots.enumerated()), id: \.offset) { i, bot in
                    let found = beaten.contains(bot.id)
                    VStack(spacing: 4) {
                        ZStack {
                            if found {
                                Color(PC.rgb(243, 231, 198))
                                Image("city-clue-\(i)").resizable().scaledToFit().padding(8)
                                Rectangle().strokeBorder(PC.ink, lineWidth: PC.border)
                            } else {
                                Rectangle().strokeBorder(PC.ink.opacity(0.4), style: StrokeStyle(lineWidth: PC.border, dash: [6, 4]))
                                Text("?").font(PCFont.mono(18))
                            }
                        }
                        .frame(width: 56, height: 56)
                        if found, let clue = PlayWorlds.cityPlaces[bot.id]?.clue {
                            Text(clue).font(PCFont.inter(12, .regular, relativeTo: .caption))
                                .multilineTextAlignment(.center)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .accessibilityElement()
                    .accessibilityLabel(found ? PlayWorlds.cityPlaces[bot.id]?.clue ?? "" : "Not found yet")
                    .accessibilityIdentifier("clue-\(bot.id)")
                }
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("play-evidence")
    }

    private func clueFound(_ bot: Bot) -> some View {
        HStack(spacing: 14) {
            Image("city-clue-\(roster.index(bot.id) ?? 0)").resizable().scaledToFit()
                .padding(6)
                .frame(width: 60, height: 60)
                .background(Color(PC.rgb(243, 231, 198)))
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("Found: \((PlayWorlds.cityPlaces[bot.id]?.clue ?? "").lowercased())").font(PCFont.bodyStrong)
                Text(PlayWorlds.clueLine(bot.defeat)).font(PCFont.small)
            }
            .foregroundStyle(PC.ink)
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Button("Got it") { clueOpen = false }
                .buttonStyle(.pc(.primary, fullWidth: false, compact: true))
                .accessibilityIdentifier("clue-got-it")
        }
        .pcCard(padding: 12, shadow: true)
        .padding(12)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("clue-found")
    }

    // MARK: The page

    private var panels: some View {
        let records = Dictionary((progress?.progress ?? []).map { ($0.botId, $0) }, uniquingKeysWith: { a, _ in a })
        return VStack(spacing: -ComicPanel.overlap) {
            ForEach(Array(roster.bots.enumerated()), id: \.element.id) { i, bot in
                let unlocked = roster.isUnlocked(bot.id, beaten: beaten, supporter: app.isSupporter)
                let state: StopState = beaten.contains(bot.id) ? .beaten : next?.id == bot.id ? .here : unlocked ? .open : .ahead
                ComicPanel(
                    bot: bot, i: i, count: roster.bots.count, state: state, record: records[bot.id],
                    lockText: app.isSignedOut ? "Sign up to unlock" : i > 0 ? "Beat \(StoryCopy.midSentence(roster.bots[i - 1].name)) to unlock" : "",
                    justWon: won == bot.id
                ) { open(bot, unlocked: unlocked) }
                .wakes(won != nil && state == .here)
                .id(bot.id)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("play-ladder")
    }

    private func open(_ bot: Bot, unlocked: Bool) {
        if unlocked {
            router.botGame = AppRouter.BotGameRequest(botId: bot.id)
        } else if app.isSignedOut {
            router.askToSignIn("Sign up free to save your wins and unlock the rest of \(roster.city).", create: true)
        } else {
            router.paywall = .villain(bot.name)
        }
    }
}

/// One comic panel: the villain's place, a caption from their intro, and the
/// card that opens the game. The whole panel is the button.
private struct ComicPanel: View {
    static let overlap: CGFloat = 14
    let bot: Bot
    let i: Int
    let count: Int
    let state: StopState
    let record: BotRecord?
    let lockText: String
    let justWon: Bool
    let action: () -> Void
    @State private var stamped = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let shape = Slant(i: i, count: count)
        let ahead = state == .ahead
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                Spacer(minLength: 264)
                Text(PlayWorlds.caption(bot.intro))
                    .font(PCFont.small)
                    .foregroundStyle(CityArt.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(CityArt.caption)
                    .overlay(Rectangle().strokeBorder(CityArt.ink, lineWidth: PC.border))
                card
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 38)
            .frame(maxWidth: .infinity, minHeight: 464, alignment: .bottomLeading)
            .background {
                ZStack(alignment: .top) {
                    Skyline(i: i, lit: state == .beaten)
                    RouteLine(left: i % 2 == 1, state: state)
                    Image("city-landmark-\(i)").resizable()
                        .frame(width: 245, height: 232)
                        .padding(.top, 36)
                    if state == .here { CityRain() }
                }
                .aheadArt(ahead, brightness: 0.62, saturation: 0.7)
            }
            .overlay(alignment: .topLeading) {
                if state == .here { YouAreHere(image: "portrait-bishopman-smug").padding(.leading, 44).padding(.top, 42) }
            }
            .overlay(alignment: .topTrailing) { if state == .beaten { stamp } }
            .clipShape(shape)
            .padding(3)
            .background(PC.ink)
            .clipShape(shape)
            .contentShape(shape)
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(label)
        .accessibilityValue(state == .beaten ? "beaten" : ahead ? "locked" : "open")
        .accessibilityAction(.default, action)
        .accessibilityIdentifier("bot-\(bot.id)")
        .onChange(of: justWon, initial: true) { _, now in
            guard now, !reduceMotion else { return }
            stamped = false
            withAnimation(.easeIn(duration: 0.35).delay(0.5)) { stamped = true }
            Task {
                try? await Task.sleep(for: .milliseconds(850))
                Haptics.success()
            }
        }
    }

    private var place: String { PlayWorlds.cityPlaces[bot.id]?.place ?? "" }
    private var label: String {
        [bot.name, "\(place), \(bot.elo)", state == .ahead ? lockText : state == .beaten ? "Rematch" : "Play"].joined(separator: ". ")
    }

    private var card: some View {
        HStack(spacing: 14) {
            Image("portrait-\(bot.id)-\(state == .beaten ? "shocked" : "smug")")
                .resizable()
                .frame(width: 80, height: 80)
                .aheadArt(state == .ahead, brightness: 0.3, saturation: 0.6)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .overlay(alignment: .topTrailing) { if state == .beaten { BeatenTick().offset(x: 9, y: -9) } }
            VStack(alignment: .leading, spacing: 4) {
                Text(bot.name).font(PCFont.headingMD).fixedSize(horizontal: false, vertical: true)
                (Text("\(place) · ").font(PCFont.small) + Text(verbatim: "\(bot.elo)").font(PCFont.mono(14)))
                if let r = record, r.wins + r.losses + r.draws > 0 {
                    Text(verbatim: "\(r.wins)W \(r.losses)L \(r.draws)D").font(PCFont.mono(12, relativeTo: .caption))
                }
                if state == .ahead {
                    StopLock(text: lockText)
                } else {
                    CardAction(title: state == .beaten ? "Rematch" : "Play", primary: state == .here).padding(.top, 2)
                }
            }
            .foregroundStyle(PC.ink)
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }

    private var stamp: some View {
        Text("Case closed")
            .font(PCFont.mono(14, .bold))
            .textCase(.uppercase)
            .foregroundStyle(CityArt.stamp)
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .background(Color(PC.rgb(244, 244, 240)))
            .overlay(Rectangle().strokeBorder(CityArt.stamp, lineWidth: 4))
            .rotationEffect(.degrees(stamped ? -7 : -16))
            .scaleEffect(stamped ? 1 : 2.6)
            .opacity(stamped ? 1 : 0)
            .padding(.trailing, 14)
            .padding(.top, 38)
    }
}

/// Comic gutters: each panel's edges slant against its neighbour's (`slant`).
struct Slant: Shape {
    let i: Int
    let count: Int

    /// Insets of the four corners: top left, top right, bottom right, bottom left.
    static func corners(_ i: Int, of count: Int) -> [CGFloat] {
        let top: [CGFloat] = i == 0 ? [0, 0] : i % 2 == 0 ? [26, 0] : [0, 26]
        let bottom: [CGFloat] = i == count - 1 ? [0, 0] : i % 2 == 0 ? [0, 26] : [26, 0]
        return top + bottom
    }

    func path(in r: CGRect) -> Path {
        let c = Self.corners(i, of: count)
        return Path { p in
            p.move(to: CGPoint(x: r.minX, y: r.minY + c[0]))
            p.addLine(to: CGPoint(x: r.maxX, y: r.minY + c[1]))
            p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - c[2]))
            p.addLine(to: CGPoint(x: r.minX, y: r.maxY - c[3]))
            p.closeSubpath()
        }
    }
}
