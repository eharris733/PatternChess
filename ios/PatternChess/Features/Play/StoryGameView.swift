import ChessKit
import SwiftUI

/// A duel in The Lord of the Board (the web's StoryGame), full screen over
/// the challenger's scene: Kaleth's intro and the rewards, then the shared
/// game loop (`BotGameSession`) at the player's rating plus the challenger's
/// offset, fixed for the game and stored with it. Hints and take-backs cost gold. A
/// first win shows the story beat and the rewards ("Use it now"); the next
/// challenger follows (Chapter 2 needs Supporter).
struct StoryGameView: View {
    @State private var bot: StoryBot
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var model: StoryModel?
    @State private var session: BotGameSession?
    @State private var pick: BotGameView.ColorPick = .white
    @State private var elo: Int?
    @State private var confetti = 0
    @State private var showResult = false
    @State private var reviewGameId: String?
    @State private var confirmResign = false
    @State private var confirmLeave = false
    @State private var applied: Set<String> = []
    @State private var savingRating = false
    @State private var deck: LineDeck
    @State private var music = StoryMusic.shared

    private let story = Story.shared

    init(bot: StoryBot) {
        _bot = State(initialValue: bot)
        _deck = State(initialValue: LineDeck(bot.quotes))
    }

    private var guest: Bool { app.isSignedOut }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: session == nil ? story.title : bot.name, leading: .close, onLeading: {
                // A duel under way isn't saved until it ends.
                if let s = session, s.phase != .over, !s.moves.isEmpty { confirmLeave = true } else { dismiss() }
            }) { MusicToggle(scene: bot.scene) }
            ZStack {
                if let session {
                    duel(session)
                        .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .bottom)))
                } else {
                    intro
                        .transition(.opacity)
                }
            }
            .animation(reduceMotion ? nil : .spring(duration: 0.4), value: session == nil)
        }
        .background { StorySceneBackdrop(scene: bot.scene, scrim: 0.35) }
        .overlay {
            if showResult, let session, session.phase == .over, let result = session.result {
                resultPopup(session, result)
                    .transition(reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 0.96)))
            }
        }
        .animation(reduceMotion ? nil : .spring(duration: 0.3), value: showResult)
        .overlay { ConfettiView(trigger: confetti) }
        .pcConfirm(isPresented: $confirmResign, title: "Resign this duel?", confirm: "Resign", cancel: "Keep playing") {
            session?.resign()
        }
        .pcConfirm(
            isPresented: $confirmLeave, title: "Leave this duel?", message: "It won't be saved.",
            confirm: "Leave", cancel: "Keep playing"
        ) { dismiss() }
        .fullScreenCover(item: Binding(get: { reviewGameId.map(StoryReviewTarget.init) }, set: { reviewGameId = $0?.id })) { target in
            GameQuizView(gameId: target.id)
                .environment(app)
                .environment(router)
        }
        .task {
            if model == nil { model = StoryModel(signedOut: guest) }
            await model?.load()
            refreshElo()
            if !guest { await app.gold.checkAssist() }
        }
        // The scene's music, from the intro on; not over the review.
        .onAppear { music.play(bot.scene) }
        .onDisappear { music.stop() }
        .onChange(of: bot.id) { _, _ in music.play(bot.scene) }
        .onChange(of: reviewGameId) { _, id in if id == nil { music.play(bot.scene) } else { music.stop() } }
    }

    /// The rating this duel plays at: the player's rating plus the offset (a
    /// rematch picks up a rating that changed since).
    private func refreshElo() {
        elo = model?.rating.map { StoryStrength.targetElo(rating: $0, offset: bot.offset) }
        if let elo { StoryEngine.preload(elo: elo) }
    }

    private var beatenBefore: Bool { model?.beaten.contains(bot.id) ?? false }

    // MARK: Intro

    private var intro: some View {
        // One screen: on a small phone the greeting gives way (the duel opens with one anyway).
        ViewThatFits(in: .vertical) {
            introContent(greeting: true, text: PCFont.body)
            introContent(greeting: false, text: PCFont.body)
            introContent(greeting: false, text: Self.smallText)
            introContent(greeting: false, text: Self.smallText, rewardNames: false)
            ScrollView { introContent(greeting: false, text: PCFont.small) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private static let smallText = PCFont.inter(13, .regular, relativeTo: .footnote)

    private func introContent(greeting: Bool, text: Font, rewardNames: Bool = true) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(bot.name).font(PCFont.serif(36, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
                Text(bot.epithet).font(PCFont.body)
            }
            .foregroundStyle(.white)
            .fixedSize(horizontal: false, vertical: true)
            StoryText(text: bot.intro, font: text, color: Self.night)
                .padding(12)
                .background(Color(PC.rgb(246, 236, 210)))
                .overlay(Rectangle().strokeBorder(Self.night, lineWidth: PC.border))
                .accessibilityIdentifier("story-intro-text")
            if greeting {
                HStack(spacing: 4) {
                    StoryPortraitImage(id: bot.id, expression: "smug", size: 88)
                    SpeechBubble {
                        Text(bot.quotes[QuoteKind.greet.rawValue]?.first ?? "")
                            .italic(bot.isSilent)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                }
            }
            Spacer(minLength: 0)
            VStack(alignment: .leading, spacing: 10) {
                FlowRewards(rewards: StoryReward.forBot(bot.id), names: rewardNames)
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("story-intro-rewards")
                if let model, model.ready, model.rating == nil {
                    // No rated games and no pick yet: ask before the first duel.
                    Text("How strong are you?").font(PCFont.headingMD)
                    SelfRatingPicker(value: model.selfRating, busy: savingRating) { r in
                        savingRating = true
                        Task {
                            try? await model.setSelfRating(r)
                            Analytics.capture("story_rating_set", ["rating": r])
                            refreshElo()
                            savingRating = false
                        }
                    }
                } else {
                    Text(StoryCopy.playsLike(elo, offset: bot.offset))
                        .font(PCFont.mono(14))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("story-intro-elo")
                    PCSegmented(options: BotGameView.ColorPick.allCases, selection: $pick) { $0.rawValue }
                    Button(beatenBefore ? "Rematch" : "Start the duel") { start() }
                        .buttonStyle(.pcPrimary)
                        .disabled(elo == nil)
                        .accessibilityIdentifier("story-start")
                }
            }
            .foregroundStyle(PC.ink)
            .pcCard(padding: 14)
        }
        .padding(16)
    }

    private static let night = Color(PC.rgb(27, 22, 32))

    private func start() {
        refreshElo()
        guard let elo else { return }
        let color: BoardSide = pick == .random ? (Bool.random() ? .white : .black) : (pick == .white ? .white : .black)
        let challenger = bot
        // The intro showed a greeting: the duel opens on another.
        let lines = deck
        lines.newGame()
        if session == nil, let first = challenger.quotes[QuoteKind.greet.rawValue]?.first { lines.mark(.greet, first) }
        let opponent = BotOpponent(
            id: challenger.id, name: challenger.name, elo: elo, allowTakeBack: false, silent: challenger.isSilent,
            quote: { lines.next($0) }, once: { lines.once($0) },
            chooseMove: { history, sans in
                try await StoryEngine.chooseMove(bot: challenger, elo: elo, history: history, sans: sans)
            }
        )
        let s = BotGameSession(opponent: opponent, userColor: color)
        s.attach(app: app)
        showResult = false
        applied = []
        session = s
        s.begin()
        Analytics.capture("story_game_start", ["bot": challenger.id, "elo": elo, "guest": guest])
    }

    // MARK: Duel

    private func duel(_ s: BotGameSession) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
                StoryPortraitImage(id: bot.id, expression: s.speech.expression.rawValue, size: 68)
                    .overlay(alignment: .bottomTrailing) {
                        if s.phase == .thinking {
                            PCLoader(size: 18).padding(4).background(PC.surface)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                                .offset(x: 4, y: 4)
                        }
                    }
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(bot.name).font(PCFont.label)
                        Text(verbatim: "· \(s.opponent.elo ?? 0)").font(PCFont.mono(13))
                    }
                    .foregroundStyle(.white)
                    .accessibilityElement(children: .combine)
                    SpeechBubble {
                        Text(s.speech.text)
                            .italic(bot.isSilent)
                            .lineLimit(3)
                            .minimumScaleFactor(0.85)
                            .frame(maxWidth: .infinity, minHeight: 50, alignment: .leading)
                    }
                    .opacity(s.speaking ? 1 : 0)
                    .accessibilityHidden(!s.speaking)
                    .id(s.speech.id)
                    .transition(reduceMotion ? .opacity : .scale(scale: 0.9, anchor: .leading).combined(with: .opacity))
                    .accessibilityIdentifier("story-quote")
                }
            }
            .animation(reduceMotion ? nil : .spring(duration: 0.25), value: s.speech.id)

            ChessBoardView(
                fen: s.fen,
                orientation: s.userColor,
                lastMove: s.lastMove,
                movable: s.acceptsInput ? s.userColor : nil,
                arrows: s.hint.map { [BoardArrow(from: $0.from, to: $0.to)] } ?? [],
                onMove: { s.play($0) },
                premove: s.premove,
                onPremove: { s.queuePremove($0) }
            )
            .frame(maxWidth: .infinity)
            .layoutPriority(-1)
            .accessibilityIdentifier("story-board")

            VStack(alignment: .leading, spacing: 3) {
                DuelStatusLine(session: s)
                Text(s.sans.isEmpty ? " " : ChessLogic.numbered(s.sans, from: Position.standard.fen))
                    .font(PCFont.mono(13))
                    .foregroundStyle(PC.ink)
                    .lineLimit(1, reservesSpace: true)
                    .truncationMode(.head)
                    .accessibilityIdentifier("story-moves")
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 8)
            .padding(.vertical, 5)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            Spacer(minLength: 0).layoutPriority(-2)
            if s.phase == .over {
                HStack(spacing: 10) {
                    Button("Result") { showResult = true }
                        .buttonStyle(.pc(.primary))
                        .accessibilityIdentifier("story-show-result")
                    Button("Rematch") { start() }
                        .buttonStyle(.pc(.secondary))
                    Button("The map") { dismiss() }
                        .buttonStyle(.pc(.secondary))
                }
            } else if s.phase == .stalled {
                Button("Try again") { s.retryBot() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("story-retry")
            } else {
                if app.gold.assistOn, !guest { help(s) }
                HStack(spacing: 10) {
                    Button("Draw?") { Task { await s.offerDraw() } }
                        .buttonStyle(.pc(.secondary))
                        .disabled(!s.userTurn || s.drawPending)
                        .accessibilityIdentifier("story-draw")
                    Button("Resign") { confirmResign = true }
                        .buttonStyle(.pc(.secondary))
                        .accessibilityIdentifier("story-resign")
                }
            }
        }
        .padding(12)
        .frame(maxHeight: .infinity, alignment: .top)
        .onChange(of: s.result) { _, r in
            guard let r else { return }
            showResult = true
            if r == .win { confetti += 1 }
            Analytics.capture("story_game_end", ["bot": bot.id, "result": r.rawValue, "elo": s.opponent.elo ?? 0, "guest": guest])
        }
        .onChange(of: s.recorded?.gameId) { _, id in
            guard id != nil else { return }
            if s.recorded?.firstWin == true {
                Analytics.capture("story_beaten", ["bot": bot.id, "elo": s.opponent.elo ?? 0])
                Haptics.unlock()
                // The map lights up the next place when you get back; these rewards are shown here.
                router.justWon = bot.id
                if let uid = app.profile?.id {
                    RewardRevealModel.shared.markSeen(StoryReward.forBot(bot.id).map(\.id), uid: uid)
                }
            }
            Task { await model?.load() }
        }
    }

    /// Hint and Take back, with what each costs.
    private func help(_ s: BotGameSession) -> some View {
        let gold = app.gold.balance
        let hint = GoldStore.Assist.hint.price, back = GoldStore.Assist.takeBack.price
        return VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                helpButton(s.assisting == .hint ? "Thinking…" : s.hint != nil ? "Hint shown" : "Hint", price: hint,
                           enabled: s.userTurn && s.assisting == nil && s.hint == nil && gold >= hint, id: "story-hint") { await s.buyHint(app.gold) }
                helpButton("Take back", price: back,
                           enabled: s.userTurn && s.assisting == nil && s.moves.count >= 2 && gold >= back, id: "story-takeback") { await s.buyTakeBack(app.gold) }
            }
            if gold < back {
                Text(gold < hint ? "Hints and take-backs cost gold. You have \(gold) gold." : "A take-back costs \(back) gold. You have \(gold) gold.")
                    .font(PCFont.small).foregroundStyle(.white)
                    .shadow(color: .black, radius: 2)
                    .accessibilityIdentifier("story-assist-note")
            }
        }
    }

    private func helpButton(_ title: String, price: Int, enabled: Bool, id: String, _ go: @escaping () async -> Void) -> some View {
        Button { Task { await go() } } label: {
            HStack(spacing: 6) {
                Text(title)
                CoinIcon(size: 16)
                Text("\(price)")
            }
        }
        .buttonStyle(.pc(.secondary, compact: true))
        .disabled(!enabled)
        .accessibilityLabel("\(title), \(price) gold")
        .accessibilityIdentifier(id)
    }

    // MARK: Result

    private func resultPopup(_ s: BotGameSession, _ result: BotGameSession.Result) -> some View {
        ZStack {
            Color.black.opacity(0.5)
                .ignoresSafeArea()
                .onTapGesture { showResult = false }
                .accessibilityHidden(true)
            ViewThatFits(in: .vertical) {
                resultCard(s, result)
                ScrollView { resultCard(s, result) }
                    .scrollBounceBehavior(.basedOnSize)
            }
            .padding(16)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-result-popup")
    }

    private func resultCard(_ s: BotGameSession, _ result: BotGameSession.Result) -> some View {
        let firstWin = s.recorded?.firstWin == true
        let earned = firstWin ? StoryReward.forBot(bot.id) : []
        let nextBot = s.recorded?.next.flatMap { story.bot($0) }
        return VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                StoryPortraitImage(id: story.hero.id, expression: result == .win ? "smug" : result == .loss ? "shocked" : "neutral", size: 72)
                VStack(alignment: .leading, spacing: 2) {
                    Text(result == .win ? "You win" : result == .loss ? "\(bot.name) wins" : "Draw")
                        .font(PCFont.headingXL)
                        .accessibilityIdentifier("story-result")
                    Text("James: “\(story.heroQuote(result))”").font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                }
            }
            .foregroundStyle(PC.ink)
            if firstWin {
                SpeechBubble(tailAtTop: true) { StoryText(text: bot.defeat, font: PCFont.small) }
                    .accessibilityIdentifier("story-defeat")
            }
            if !earned.isEmpty { rewardsEarned(earned) }
            if let nextBot { nextChallenger(nextBot, open: s.recorded?.unlocked != nil) }
            if let rec = s.recorded, app.gold.on { BotGoldLine(recorded: rec) }
            if let err = s.recordError {
                HStack(spacing: 10) {
                    Text(err).font(PCFont.small).foregroundStyle(PC.incorrectText)
                    Spacer(minLength: 0)
                    Button("Save again") { s.retryRecord() }.buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                }
            }
            if s.isSignedOut { guestNudge }
            if let gameId = s.recorded?.gameId {
                Button("Review this game") { reviewGameId = gameId }
                    // One gold button: the next duel's, when there is one.
                    .buttonStyle(nextBot == nil ? .pcPrimary : .pcSecondary)
                    .accessibilityIdentifier("story-review")
            }
            if !firstWin || nextBot == nil {
                Button("Rematch") { start() }
                    .buttonStyle(.pcSecondary)
                    .accessibilityIdentifier("story-rematch")
            }
            HStack(spacing: 10) {
                Button("See the board") { showResult = false }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("story-see-board")
                Button("The map") { dismiss() }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("story-to-map")
            }
        }
        .pcCard(shadow: true)
    }

    private func rewardsEarned(_ earned: [StoryReward]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(bot.rewardText).font(PCFont.label).foregroundStyle(PC.ink).fixedSize(horizontal: false, vertical: true)
            ForEach(earned) { reward in
                HStack(spacing: 10) {
                    StoryRewardPicture(reward: reward)
                    Text(reward.title).font(PCFont.small).foregroundStyle(PC.ink).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    if let field = reward.profileField {
                        let on = applied.contains(reward.id)
                        Button(on ? "On" : "Use it now") {
                            applied.insert(reward.id)
                            Haptics.success()
                            Analytics.capture("story_reward_used", ["reward": reward.id])
                            Task { await app.update([field: .string(reward.item)]) }
                        }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        .disabled(on)
                        .accessibilityIdentifier("story-use-\(reward.id)")
                    }
                }
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(PC.surface3)
        .overlay(Rectangle().strokeBorder(PC.action, lineWidth: PC.border))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-rewards-earned")
    }

    private func nextChallenger(_ next: StoryBot, open: Bool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                StoryPortraitImage(id: next.id, expression: "smug", size: 52)
                Text("Next: \(next.name)").font(PCFont.headingMD).foregroundStyle(PC.ink)
                Spacer(minLength: 0)
            }
            Group {
                if open {
                    Button("Duel \(next.name)") { faceNext(next) }
                        .accessibilityIdentifier("story-face-next")
                } else {
                    Button("Continue the story") { router.paywall = .item(StoryCopy.chapter2Item) }
                        .accessibilityIdentifier("story-next-supporter")
                }
            }
            .buttonStyle(.pcPrimary)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-next")
    }

    /// On to the next challenger's intro, in this same screen.
    private func faceNext(_ next: StoryBot) {
        showResult = false
        withAnimation(reduceMotion ? nil : .spring(duration: 0.4)) {
            session = nil
            bot = next
        }
        deck = LineDeck(next.quotes)
        refreshElo()
    }

    private var guestNudge: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Sign up to save this duel, keep your rewards and meet the next challenger.")
                .font(PCFont.small)
                .foregroundStyle(PC.ink)
                .fixedSize(horizontal: false, vertical: true)
            Button("Sign up") {
                router.botGame = nil
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(450))
                    router.askToSignIn("Sign up free to follow the story.", create: true)
                }
            }
            .buttonStyle(.pcPrimary)
            .accessibilityIdentifier("story-guest-signup")
        }
        .padding(12)
        .background(PC.surface3)
        .overlay(Rectangle().strokeBorder(PC.action, lineWidth: PC.border))
    }
}

/// Whose turn it is and the move number, or a short notice in its place.
private struct DuelStatusLine: View {
    let session: BotGameSession

    var body: some View {
        HStack(spacing: 8) {
            Text(text).font(PCFont.label)
                .padding(.horizontal, session.userTurn && session.notice == nil ? 8 : 0).padding(.vertical, 2)
                .background(session.userTurn && session.notice == nil ? PC.action : .clear)
                .foregroundStyle(session.userTurn && session.notice == nil ? PC.onAction : PC.ink)
                .accessibilityIdentifier("game-status")
            Spacer(minLength: 4)
            Text("Move \(session.moves.count / 2 + 1)").font(PCFont.mono(13)).foregroundStyle(PC.ink).fixedSize()
        }
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    }

    private var text: String {
        if let notice = session.notice { return notice }
        switch session.phase {
        case .over: return "Duel over"
        case .playing: return "Your turn · \(session.userColor == .white ? "White" : "Black")"
        case .thinking, .stalled: return "\(session.opponent.name) is thinking"
        }
    }
}

private struct StoryReviewTarget: Identifiable {
    let id: String
}
