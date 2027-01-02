import SwiftUI

/// The Lord of the Board (the web's StoryMapRoute) as one painted journey,
/// from the portal through ten scenes to home: James the Outsider duels ten
/// challengers across two chapters, each playing relative to the player's
/// own rating and giving story-only rewards. Strictly in order for
/// everyone; Chapter 2 is for supporters; Apollyon's rewards can also come
/// from his deal. A guest may duel the first challenger.
struct StoryMapView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var model: StoryModel?
    @State private var showPrologue: Bool?
    @State private var ratingOpen = false
    @State private var savingRating = false
    @State private var ratingError: String?
    /// Tapped a challenger before giving a rating: ask, then open the duel.
    @State private var askRatingFor: StoryBot?
    @State private var dealBusy = false
    @State private var dealError: String?
    @State private var goHere = 0
    /// Back from a first win: the next place lights up.
    @State private var won: String?
    /// What the next tactics stop would drill; nil until it's known.
    @State private var stopIds: [String]?

    private let story = Story.shared

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Play", leading: .back, onLeading: { dismiss() }) {
                if let model, !pending(model), model.next != nil, model.rating != nil {
                    Button("Where am I?") { goHere += 1 }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        .accessibilityIdentifier("story-where")
                }
            }
            if let model {
                content(model)
            } else {
                Spacer()
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .task {
            if model == nil { model = StoryModel(signedOut: app.isSignedOut) }
            await load()
        }
        .onAppear { Pathways.remember(.lordOfTheBoard) }
        .onChange(of: router.botGame == nil && router.drill == nil) { _, closed in if closed { Task { await load() } } }
        .sheet(item: $askRatingFor) { bot in ratingSheet(for: bot) }
    }

    private func load() async {
        async let stops: Void = loadStops()
        await model?.load()
        await stops
        if let id = router.justWon, router.botGame == nil, story.bot(id) != nil, model?.beaten.contains(id) == true {
            router.justWon = nil
            won = id
        }
    }

    private func loadStops() async {
        guard !guest else { return }
        async let due = try? API.dueBlunders()
        async let next = try? API.upcomingBlunders(kind: .tactic, limit: Campaign.stopPositions * 2)
        stopIds = Campaign.pick(due: await due ?? [], upcoming: await next ?? [])
    }

    private func stopStatus(_ bot: StoryBot, _ m: StoryModel) -> Campaign.StopStatus {
        let r = m.records[bot.id]
        return Campaign.status(
            signedIn: !guest, stopDone: Campaign.doneStops(app.profile?.id).contains(bot.id),
            played: m.beaten.contains(bot.id) || (r.map { $0.wins + $0.losses + $0.draws > 0 } ?? false),
            available: stopIds?.count ?? 0, limitReached: !app.quota.unlimited && app.quota.positions.locked)
    }

    private func startStop(_ bot: StoryBot) {
        guard let ids = stopIds, !ids.isEmpty else { return }
        Analytics.capture("campaign_stop_start", ["bot": bot.id])
        router.startDrill(.positions(ids), app: app, campaignStop: bot.id)
    }

    /// The tactics stop above its challenger, until they're beaten.
    @ViewBuilder private func tacticsStop(_ bot: StoryBot, _ m: StoryModel) -> some View {
        let status = stopStatus(bot, m)
        if rowLock(bot, m) == nil, !m.beaten.contains(bot.id), status != .skip {
            HStack(spacing: 12) {
                Icon(.train, size: 40)
                VStack(alignment: .leading, spacing: 3) {
                    Text("Tactics stop").font(PCFont.headingMD)
                    Text(status == .todo ? "\(stopIds?.count ?? 0) position\(stopIds?.count == 1 ? "" : "s") from your games, then \(bot.name)." : "Cleared. On to \(bot.name).")
                        .font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if status == .todo {
                    Button("Start tactics") { startStop(bot) }
                        .buttonStyle(.pc(.primary, fullWidth: false, compact: true))
                        .accessibilityIdentifier("campaign-stop-start")
                }
            }
            .foregroundStyle(Self.parchment)
            .padding(14)
            .background(Self.night)
            .overlay(Rectangle().strokeBorder(PC.goldDark, lineWidth: PC.border))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("campaign-stop-\(bot.id)")
        }
    }

    private var guest: Bool { app.isSignedOut }
    private var isSupporter: Bool { !guest && app.isSupporter }

    private func pending(_ m: StoryModel) -> Bool { !m.ready || (!guest && !app.supporterLoaded) }

    // MARK: Page

    private func content(_ m: StoryModel) -> some View {
        let pending = pending(m)
        return ScrollViewReader { proxy in
            ScrollView {
                VStack(spacing: 0) {
                    // One painting from the portal to home: no gaps between the scenes.
                    hero(m, pending: pending)
                    if let error = m.loadError, !m.ready {
                        PCErrorCard(title: "Couldn't load the story", error: error) { Task { await load() } }.padding(16)
                    } else if pending {
                        SkeletonCards(count: 3, height: 200).padding(16)
                    } else {
                        ratingSection(m)
                        ForEach(story.chapters) { chapter in
                            chapterCard(chapter)
                            ForEach(chapter.botIds, id: \.self) { id in
                                if let bot = story.bot(id) { VStack(spacing: 0) { tacticsStop(bot, m); stop(bot, m) }.id(id) }
                            }
                            if chapter.id == story.interlude.afterChapter { interlude(reached: m.beaten.contains(chapter.botIds.last ?? "")) }
                        }
                        home(finished: m.next == nil)
                        deal(m).padding(16)
                    }
                    Text("Every challenger adapts to your rating: Maia, a neural net trained on human games (CSSLab, GPL-3.0), with Stockfish checking its moves at the top end.")
                        .font(PCFont.small)
                        .foregroundStyle(PC.ink)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(16)
                }
            }
            .refreshable { await load() }
            // A new story opens on its prologue (and the rating question), never past it.
            .modifier(PathwayScroller(
                pathway: .lordOfTheBoard, ready: !pending && !m.beaten.isEmpty && m.rating != nil,
                won: won, here: m.next?.id, goHere: goHere, proxy: proxy))
        }
    }

    // MARK: Hero

    private func hero(_ m: StoryModel, pending: Bool) -> some View {
        let open = showPrologue ?? (!pending && m.beaten.isEmpty)
        return VStack(alignment: .leading, spacing: 12) {
            StoryPortraitImage(id: story.hero.id, expression: m.next == nil && m.ready ? "smug" : "neutral", size: 96)
            Text(story.title)
                .font(PCFont.serif(38, relativeTo: .largeTitle))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Text(story.byline).font(PCFont.body)
            VStack(alignment: .leading, spacing: 8) {
                if open {
                    StoryText(text: story.prologue.text, color: .white)
                        .transition(.opacity)
                        .accessibilityIdentifier("story-prologue-text")
                }
                Button {
                    withAnimation(reduceMotion ? nil : .spring(duration: 0.3)) { showPrologue = !open }
                } label: {
                    Text(open ? "Close the prologue" : "Read the prologue")
                        .font(PCFont.body)
                        .underline()
                        .frame(minHeight: PC.tap)
                        .contentShape(Rectangle())
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityIdentifier("story-prologue-toggle")
            }
            if guest {
                Button("Sign up to follow the story") {
                    router.askToSignIn("Sign up free to follow the story.", create: true)
                }
                .buttonStyle(.pc(.primary, fullWidth: false))
                .accessibilityIdentifier("story-guest-signup")
            }
        }
        .foregroundStyle(.white)
        .padding(20)
        .frame(maxWidth: .infinity, minHeight: 336, alignment: .bottomLeading)
        .background {
            ZStack {
                StorySceneArt(scene: story.prologue.scene, alive: true)
                LinearGradient(colors: [.black.opacity(0.8), .black.opacity(0.45), .black.opacity(0.1)], startPoint: .leading, endPoint: .trailing)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-hero")
    }

    @ViewBuilder
    private func ratingSection(_ m: StoryModel) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if m.rating == nil || ratingOpen {
                Text("How strong are you?").font(PCFont.label).foregroundStyle(PC.ink)
                Text("Every challenger plays relative to you, from far below your level to far above it.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
                SelfRatingPicker(value: m.selfRating, busy: savingRating) { r in pickRating(r, m) }
                if let ratingError { Text(ratingError).font(PCFont.small).foregroundStyle(PC.incorrectText) }
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(ratingLine(m) ?? "")
                        .font(PCFont.small)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    if m.ratingFromGames == nil {
                        Button("Change") { ratingOpen = true }
                            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                            .accessibilityIdentifier("story-rating-change")
                    }
                }
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(PC.surface)
        .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: PC.border) }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-rating")
    }

    private func ratingLine(_ m: StoryModel) -> String? {
        if let g = m.ratingFromGames {
            let chesscom = g.platform == "chess.com" || g.platform == "chesscom"
            return "They play relative to your \(g.rating) (from your recent \(chesscom ? "Chess.com" : "Lichess") games\(chesscom ? ", on the Lichess scale" : ""))."
        }
        return m.rating.map { "They play relative to your \($0)." }
    }

    private func pickRating(_ r: Int, _ m: StoryModel, then open: StoryBot? = nil) {
        savingRating = true
        ratingError = nil
        Task {
            defer { savingRating = false }
            do {
                try await m.setSelfRating(r)
                Analytics.capture("story_rating_set", ["rating": r])
                ratingOpen = false
                askRatingFor = nil
                if let open {
                    try? await Task.sleep(for: .milliseconds(350))
                    router.botGame = AppRouter.BotGameRequest(botId: open.id)
                }
            } catch {
                ratingError = "Couldn't save that. Try again."
            }
        }
    }

    private func ratingSheet(for bot: StoryBot) -> some View {
        VStack(spacing: 0) {
            PCTopBar(title: "How strong are you?", leading: .close) { askRatingFor = nil }
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Every challenger plays relative to you, from far below your level to far above it.")
                        .font(PCFont.body)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if let m = model {
                        SelfRatingPicker(value: m.selfRating, busy: savingRating) { r in pickRating(r, m, then: bot) }
                    }
                    if let ratingError { Text(ratingError).font(PCFont.small).foregroundStyle(PC.incorrectText) }
                }
                .padding(16)
            }
        }
        .pcScreen()
        .presentationDetents([.medium, .large])
    }

    // MARK: Chapters

    private static let night = Color(PC.rgb(27, 22, 32))
    private static let parchment = Color(PC.rgb(246, 236, 210))

    private func chapterCard(_ chapter: StoryChapter) -> some View {
        VStack(spacing: 5) {
            Text("Chapter \(chapter.number)").font(PCFont.small)
            Text(chapter.title).font(PCFont.serif(30)).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
            Text(chapter.place).font(PCFont.body).multilineTextAlignment(.center)
            if chapter.needsSupporter {
                HStack(spacing: 6) {
                    if !isSupporter { Glyph(.lock, size: 13) }
                    Text("Supporter chapter").font(PCFont.small)
                }
                .foregroundStyle(CityArt.gold)
                .padding(.top, 2)
            }
        }
        .foregroundStyle(Self.parchment)
        .padding(.horizontal, 16)
        .padding(.vertical, 24)
        .frame(maxWidth: .infinity)
        .background(Self.night)
        .overlay(alignment: .top) { Rectangle().fill(PC.goldLight).frame(height: PC.border) }
        .overlay(alignment: .bottom) { Rectangle().fill(PC.goldLight).frame(height: PC.border) }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("story-chapter-\(chapter.id)")
    }

    private enum RowLock { case previous, supporter, guest }

    private func rowLock(_ bot: StoryBot, _ m: StoryModel) -> RowLock? {
        if guest { return m.guestOpen(bot.id) ? nil : .guest }
        switch m.lock(bot.id, supporter: isSupporter) {
        case .previous: return .previous
        case .supporter: return .supporter
        case nil: return nil
        }
    }

    /// One place on the road: its scene, and the challenger's card. The whole scene is the button.
    private func stop(_ bot: StoryBot, _ m: StoryModel) -> some View {
        let lock = rowLock(bot, m)
        let isBeaten = m.beaten.contains(bot.id)
        // The next place when Chapter 2 is locked is still where you stand.
        let isNext = m.next?.id == bot.id
        let state: StopState = isBeaten ? .beaten : lock != nil ? .ahead : isNext ? .here : .open
        let i = story.index(bot.id) ?? 0
        let left = i % 2 == 1
        let place = PlayWorlds.storyPlaces[bot.id] ?? ""
        let plays = StoryCopy.playsLike(m.rating.map { StoryStrength.targetElo(rating: $0, offset: bot.offset) }, offset: bot.offset)
        let lockLine = lockText(lock, after: i > 0 ? story.bots[i - 1].name : nil)
        return Button { open(bot, lock: lock, m) } label: {
            VStack(alignment: .leading, spacing: 12) {
                Spacer(minLength: 100)
                Text(place)
                    .font(PCFont.serif(24))
                    .foregroundStyle(Self.parchment)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(Self.night)
                stopCard(bot, m, state: state, plays: plays, lockLine: lockLine)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 34)
            .frame(maxWidth: .infinity, minHeight: 448, alignment: .bottomLeading)
            .background {
                ZStack {
                    StorySceneArt(scene: bot.scene, alive: isNext)
                        .aheadArt(state == .ahead, brightness: 0.66, saturation: 0.75)
                    RouteLine(left: left, state: state)
                    if state == .ahead { fog }
                    VStack {
                        LinearGradient(colors: [Self.night, Self.night.opacity(0)], startPoint: .top, endPoint: .bottom).frame(height: 64)
                        Spacer(minLength: 0)
                        LinearGradient(colors: [Self.night, Self.night.opacity(0)], startPoint: .bottom, endPoint: .top).frame(height: 64)
                    }
                }
            }
            .overlay(alignment: .topLeading) {
                if isNext { YouAreHere(image: "story-portrait-james-neutral").padding(.leading, 46).padding(.top, 36) }
            }
            .clipped()
        }
        .buttonStyle(PCRowButtonStyle())
        .wakes(won != nil && isNext && lock == nil)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel([place, bot.name, bot.epithet, plays, lockLine ?? action(bot, m, beaten: isBeaten)].joined(separator: ". "))
        .accessibilityValue(isBeaten ? "beaten" : lock == nil ? "open" : "locked")
        .accessibilityAction(.default) { open(bot, lock: lock, m) }
        .accessibilityIdentifier("story-bot-\(bot.id)")
    }

    private func stopCard(_ bot: StoryBot, _ m: StoryModel, state: StopState, plays: String, lockLine: String?) -> some View {
        let record = m.records[bot.id]
        return HStack(alignment: .top, spacing: 16) {
            StoryPortraitImage(id: bot.id, expression: state == .beaten ? "shocked" : "smug", size: 80)
                .aheadArt(state == .ahead, brightness: 0.3, saturation: 0.6)
                .overlay(alignment: .topTrailing) { if state == .beaten { BeatenTick().offset(x: 9, y: -9) } }
            VStack(alignment: .leading, spacing: 4) {
                Text(bot.name).font(PCFont.headingMD).fixedSize(horizontal: false, vertical: true)
                Text(bot.epithet).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                Text(plays).font(PCFont.mono(12, relativeTo: .caption)).fixedSize(horizontal: false, vertical: true)
                if let r = record, r.wins + r.losses + r.draws > 0 {
                    Text(verbatim: "\(r.wins)W \(r.losses)L \(r.draws)D").font(PCFont.mono(12, relativeTo: .caption))
                }
                FlowRewards(rewards: StoryReward.forBot(bot.id)).padding(.top, 3)
                if let lockLine {
                    StopLock(text: lockLine).padding(.top, 3)
                } else {
                    CardAction(title: action(bot, m, beaten: state == .beaten), primary: state == .here).padding(.top, 4)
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

    private func lockText(_ lock: RowLock?, after previous: String?) -> String? {
        switch lock {
        case .previous: previous.map { "Beat \(StoryCopy.midSentence($0)) to continue" }
        case .supporter: "Chapter 2 is for supporters"
        case .guest: "Sign up to continue the story"
        case nil: nil
        }
    }

    /// Mist over the places ahead (`.world-fog`).
    private var fog: some View {
        ZStack {
            EllipticalGradient(colors: [Color(PC.rgb(200, 205, 225)).opacity(0.22), .clear], center: UnitPoint(x: 0.2, y: 0.3), endRadiusFraction: 0.45)
            EllipticalGradient(colors: [Color(PC.rgb(200, 205, 225)).opacity(0.18), .clear], center: UnitPoint(x: 0.8, y: 0.7), endRadiusFraction: 0.42)
        }
        .allowsHitTesting(false)
    }

    private func action(_ bot: StoryBot, _ m: StoryModel, beaten: Bool) -> String {
        beaten ? "Rematch" : stopStatus(bot, m) == .todo ? "Tactics stop first" : "Duel"
    }

    private func open(_ bot: StoryBot, lock: RowLock?, _ m: StoryModel) {
        switch lock {
        case nil:
            if stopStatus(bot, m) == .todo {
                startStop(bot)
            } else if m.rating == nil {
                askRatingFor = bot
            } else {
                router.botGame = AppRouter.BotGameRequest(botId: bot.id)
            }
        case .guest:
            router.askToSignIn("Sign up free to follow the story.", create: true)
        case .supporter:
            router.paywall = .item(StoryCopy.chapter2Item)
        case .previous:
            Haptics.error()
        }
    }

    private func interlude(reached: Bool) -> some View {
        VStack(spacing: 5) {
            Text(story.interlude.title).font(PCFont.serif(24)).multilineTextAlignment(.center)
            Text(story.interlude.status).font(PCFont.body)
        }
        .foregroundStyle(.white)
        .padding(16)
        .frame(maxWidth: .infinity, minHeight: 192)
        .background {
            StorySceneArt(scene: "sanctuary").aheadArt(!reached, brightness: 0.7, saturation: 0.8)
            Color.black.opacity(0.35)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("story-interlude")
    }

    /// The end of the road, with the epilogue once you get there.
    private func home(finished: Bool) -> some View {
        VStack(spacing: 10) {
            Text("Home").font(PCFont.serif(36, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
            if finished { StoryText(text: story.epilogue.home, color: .white) }
        }
        .foregroundStyle(.white)
        .padding(20)
        .frame(maxWidth: .infinity, minHeight: 256)
        .background {
            StorySceneArt(scene: "home", alive: finished).aheadArt(!finished, brightness: 0.8, saturation: 0.8)
            Color.black.opacity(finished ? 0.6 : 0.35)
        }
        .overlay(alignment: .bottom) { Rectangle().fill(PC.ink).frame(height: PC.border) }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(finished ? "story-epilogue" : "story-home")
    }

    // MARK: Deal

    @ViewBuilder
    private func deal(_ m: StoryModel) -> some View {
        let offered = story.dealOffered(beaten: m.beaten, supporter: isSupporter)
        let accepted = m.dealAcceptedAt != nil
        let done = story.dealComplete(acceptedAt: m.dealAcceptedAt, solved: m.solved)
        if !guest, m.beaten.contains(story.deal.offeredAfter), offered || accepted, !m.beaten.contains(story.deal.botId) {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    StoryPortraitImage(id: story.deal.botId, expression: "smug", size: 60)
                    Text("The deal").font(PCFont.headingLG).foregroundStyle(PC.ink)
                }
                StoryText(text: done ? story.epilogue.dealDone : story.epilogue.deal)
                if accepted {
                    VStack(alignment: .leading, spacing: 6) {
                        PCProgressBar(value: Double(m.solved) / Double(story.deal.positions))
                        Text(verbatim: "Positions solved \(min(m.solved, story.deal.positions).formatted()) / \(story.deal.positions.formatted())")
                            .font(PCFont.mono(14, .semibold))
                        if !done {
                            Text("You can still face him on the board. Beat him and the deal is off.").font(PCFont.small)
                        }
                    }
                    .foregroundStyle(PC.ink)
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("story-deal-progress")
                } else {
                    Text("Solve \(story.deal.positions.formatted()) positions in training and Apollyon’s rewards are yours, without beating him. Positions you’ve already solved count.")
                        .font(PCFont.small)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Button("Accept the deal") { acceptDeal(m) }
                        .buttonStyle(.pc(.secondary, fullWidth: false))
                        .disabled(dealBusy)
                        .accessibilityIdentifier("story-deal-accept")
                }
                if let dealError { Text(dealError).font(PCFont.small).foregroundStyle(PC.incorrectText) }
            }
            .pcCard()
            .overlay(Rectangle().strokeBorder(PC.incorrect, lineWidth: PC.border))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("story-deal")
        }
    }

    private func acceptDeal(_ m: StoryModel) {
        dealBusy = true
        dealError = nil
        Task {
            defer { dealBusy = false }
            do {
                try await m.acceptDeal()
                Analytics.capture("story_deal_accepted")
                Haptics.success()
            } catch {
                dealError = "Couldn't make the deal. Try again."
            }
        }
    }
}

/// A challenger's rewards, wrapped onto as many lines as they need.
struct FlowRewards: View {
    let rewards: [StoryReward]
    var names = true

    var body: some View {
        FlowLayout(spacing: 6) {
            ForEach(rewards) { StoryRewardTag(reward: $0, named: names) }
        }
    }
}

/// Left-to-right rows that wrap (reward chips).
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowH: CGFloat = 0, maxX: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if x > 0 && x + size.width > width {
                y += rowH + spacing
                x = 0
                rowH = 0
            }
            x += size.width + spacing
            maxX = max(maxX, x - spacing)
            rowH = max(rowH, size.height)
        }
        return CGSize(width: min(maxX, width), height: y + rowH)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowH: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
            if x > bounds.minX && x + size.width > bounds.maxX {
                y += rowH + spacing
                x = bounds.minX
                rowH = 0
            }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: min(size.width, bounds.width), height: size.height))
            x += size.width + spacing
            rowH = max(rowH, size.height)
        }
    }
}
