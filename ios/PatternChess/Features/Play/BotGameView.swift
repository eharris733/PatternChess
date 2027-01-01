import ChessKit
import SwiftUI

/// A game against one villain (full screen): their corner of the city with
/// the comic intro and colour pick, then the board with the villain reacting in a speech bubble (the
/// bubble, board and controls fit one screen, no scrolling), then the result
/// as a popup over the board: the defeat panel, the unlock, review, rematch.
struct BotGameView: View {
    @State private var bot: Bot
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @State private var session: BotGameSession?
    @State private var pick: ColorPick = .white
    @State private var confetti = 0
    @State private var showResult = false
    @State private var reviewGameId: String?
    @State private var confirmResign = false
    @State private var confirmLeave = false
    @State private var beatenBefore = false

    enum ColorPick: String, CaseIterable { case white = "White", black = "Black", random = "Random" }

    private let roster = BotRoster.shared

    init(bot: Bot) {
        _bot = State(initialValue: bot)
    }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: session == nil ? roster.city : bot.name, leading: .close) {
                // A game under way isn't saved until it ends.
                if let s = session, s.phase != .over, !s.moves.isEmpty { confirmLeave = true } else { dismiss() }
            }
            if let session {
                game(session)
            } else {
                intro
            }
        }
        .pcScreen()
        .overlay {
            if showResult, let session, session.phase == .over, let result = session.result {
                resultPopup(session, result)
                    .transition(.opacity.combined(with: .scale(scale: 0.96)))
            }
        }
        .animation(.spring(duration: 0.3), value: showResult)
        .overlay { ConfettiView(trigger: confetti) }
        .pcConfirm(isPresented: $confirmResign, title: "Resign this game?", confirm: "Resign", cancel: "Keep playing") {
            session?.resign()
        }
        .pcConfirm(
            isPresented: $confirmLeave, title: "Leave this game?", message: "It won't be saved.",
            confirm: "Leave", cancel: "Keep playing"
        ) { dismiss() }
        .task(id: bot.id) {
            guard !app.isSignedOut, let p = try? await API.botProgress() else { return }
            beatenBefore = p.beaten.contains(bot.id)
        }
        .fullScreenCover(item: Binding(get: { reviewGameId.map(ReviewTarget.init) }, set: { reviewGameId = $0?.id })) { target in
            GameQuizView(gameId: target.id)
                .environment(app)
                .environment(router)
        }
    }

    // MARK: Intro

    private var intro: some View {
        let i = roster.index(bot.id) ?? 0
        // One screen: on a small phone the greeting gives way (the game opens with one anyway).
        return ViewThatFits(in: .vertical) {
            introContent(i, greeting: true, landmark: 130)
            introContent(i, greeting: false, landmark: 130)
            introContent(i, greeting: false, landmark: 96)
            ScrollView { introContent(i, greeting: false, landmark: 96) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background {
            ZStack {
                Skyline(i: i, lit: beatenBefore)
                CityRain()
                LinearGradient(colors: [.black.opacity(0.7), .black.opacity(0.3), .clear], startPoint: .leading, endPoint: .trailing)
            }
            .ignoresSafeArea(edges: .bottom)
        }
    }

    private func introContent(_ i: Int, greeting: Bool, landmark: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .bottom, spacing: 8) {
                Text(bot.name)
                    .font(PCFont.inter(32, .bold, relativeTo: .largeTitle))
                    .foregroundStyle(.white)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                Image("city-landmark-\(i)").resizable()
                    .frame(width: landmark, height: landmark * 360 / 380)
                    .accessibilityHidden(true)
            }
            Text(bot.intro)
                .font(PCFont.body)
                .foregroundStyle(CityArt.ink)
                .fixedSize(horizontal: false, vertical: true)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(CityArt.caption)
                .overlay(Rectangle().strokeBorder(CityArt.ink, lineWidth: PC.border))
                .accessibilityIdentifier("bot-intro-text")
            if greeting {
                HStack(spacing: 4) {
                    portrait(bot.id, "smug", size: 84)
                    SpeechBubble { Text(bot.quotes[QuoteKind.greet.rawValue]?.first ?? "").fixedSize(horizontal: false, vertical: true) }
                    Spacer(minLength: 0)
                }
            }
            Spacer(minLength: 0)
            VStack(alignment: .leading, spacing: 12) {
                (Text("Plays like ").font(PCFont.body) + Text(verbatim: "\(bot.elo)").font(PCFont.mono(16, .bold)))
                    .foregroundStyle(PC.ink)
                PCSegmented(options: ColorPick.allCases, selection: $pick) { $0.rawValue }
                Button(beatenBefore ? "Rematch" : "Start the game") { start() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("bot-start")
            }
            .pcCard(padding: 14)
        }
        .padding(16)
    }

    private func start() {
        let color: BoardSide = pick == .random ? (Bool.random() ? .white : .black) : (pick == .white ? .white : .black)
        let s = BotGameSession(bot: bot, userColor: color)
        s.attach(app: app)
        showResult = false
        session = s
        s.begin()
    }

    // MARK: Game

    private func game(_ s: BotGameSession) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
                portrait(bot.id, s.speech.expression.rawValue, size: 68)
                    .overlay(alignment: .bottomTrailing) {
                        // Their line stays readable while they think.
                        if s.phase == .thinking {
                            PCLoader(size: 18).padding(4).background(PC.surface)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                                .offset(x: 4, y: 4)
                        }
                    }
                SpeechBubble {
                    Text(s.speech.text)
                        .lineLimit(3)
                        .minimumScaleFactor(0.85)
                        // The same height for a short and a long line: the board stays put.
                        .frame(maxWidth: .infinity, minHeight: 50, alignment: .leading)
                }
                .id(s.speech.id)
                .transition(.scale(scale: 0.9, anchor: .leading).combined(with: .opacity))
                .accessibilityIdentifier("bot-quote")
            }
            .animation(.spring(duration: 0.25), value: s.speech.id)

            // The board takes what the bubble and controls leave (never more than the width).
            ChessBoardView(
                fen: s.fen,
                orientation: s.userColor,
                lastMove: s.lastMove,
                movable: s.acceptsInput ? s.userColor : nil,
                onMove: { s.play($0) },
                premove: s.premove,
                onPremove: { s.queuePremove($0) }
            )
            .frame(maxWidth: .infinity)
            .layoutPriority(-1)
            .accessibilityIdentifier("bot-board")

            GameStatusLine(session: s, over: "Game over")
            // The latest moves (older ones scroll off the front).
            Text(s.sans.isEmpty ? " " : ChessLogic.numbered(s.sans, from: Position.standard.fen))
                .font(PCFont.mono(13))
                .foregroundStyle(PC.ink)
                .lineLimit(1, reservesSpace: true)
                .truncationMode(.head)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("bot-moves")
            // The board gets its space first; what's left goes here, so the
            // buttons stay under the thumb.
            Spacer(minLength: 0).layoutPriority(-2)
            if s.phase == .over {
                HStack(spacing: 10) {
                    Button("Result") { showResult = true }
                        .buttonStyle(.pc(.primary))
                        .accessibilityIdentifier("bot-show-result")
                    Button("Rematch") { start() }
                        .buttonStyle(.pc(.secondary))
                    Button("The city") { dismiss() }
                        .buttonStyle(.pc(.secondary))
                }
            } else if s.phase == .stalled {
                Button("Try again") { s.retryBot() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("bot-retry")
            } else {
                HStack(spacing: 10) {
                    Button("Take back") { s.takeBack() }
                        .buttonStyle(.pc(.secondary))
                        .disabled(!s.userTurn || s.moves.count < 2)
                        .accessibilityIdentifier("bot-takeback")
                    Button("Draw?") { Task { await s.offerDraw() } }
                        .buttonStyle(.pc(.secondary))
                        .disabled(!s.userTurn || s.drawPending)
                        .accessibilityIdentifier("bot-draw")
                    Button("Resign") { confirmResign = true }
                        .buttonStyle(.pc(.secondary))
                        .accessibilityIdentifier("bot-resign")
                }
            }
        }
        .padding(12)
        .frame(maxHeight: .infinity, alignment: .top)
        .onChange(of: s.result) { _, r in
            guard r != nil else { return }
            showResult = true
            if r == .win { confetti += 1 }
        }
        .onChange(of: s.recorded?.gameId) { _, _ in
            guard s.recorded?.firstWin == true else { return }
            // The city stamps the case closed when you get back.
            router.justWon = bot.id
            beatenBefore = true
        }
    }

    /// On to the villain you just unlocked, in this same screen.
    private func face(_ next: Bot) {
        showResult = false
        session = nil
        bot = next
        beatenBefore = false
    }

    /// The result over the board: dimmed backdrop, one card. "See the board"
    /// closes it (the final position stays; "Result" brings it back).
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
        .accessibilityIdentifier("bot-result-popup")
    }

    private func resultCard(_ s: BotGameSession, _ result: BotGameSession.Result) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                portrait("bishopman", result == .win ? "smug" : result == .loss ? "shocked" : "neutral", size: 76)
                VStack(alignment: .leading, spacing: 2) {
                    Text(result == .win ? "You win" : result == .loss ? "\(bot.name) wins" : "Draw")
                        .font(PCFont.headingXL)
                        .accessibilityIdentifier("bot-result")
                    Text("\(roster.hero.name): “\(roster.hero.quote(result.rawValue))”").font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                }
            }
            .foregroundStyle(PC.ink)
            if s.recorded?.firstWin == true {
                SpeechBubble(tailAtTop: true) { Text(bot.defeat) }
            }
            if let id = s.recorded?.unlocked, let next = roster.bot(id) {
                HStack(spacing: 10) {
                    portrait(next.id, "smug", size: 52)
                    Text("Unlocked: \(next.name)").font(PCFont.headingMD).foregroundStyle(PC.ink)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(PC.action.opacity(0.3))
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .onAppear { Haptics.unlock() }
            }
            if let rec = s.recorded, app.gold.on { BotGoldLine(recorded: rec) }
            if let err = s.recordError {
                HStack(spacing: 10) {
                    Text(err).font(PCFont.small).foregroundStyle(PC.incorrectText)
                    Spacer(minLength: 0)
                    Button("Save again") { s.retryRecord() }.buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                }
            }
            if s.isSignedOut { GuestSaveNudge() }
            let unlocked = s.recorded?.unlocked.flatMap { roster.bot($0) }
            if let unlocked {
                Button("Face \(unlocked.name)") { face(unlocked) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("bot-face-next")
            }
            if let gameId = s.recorded?.gameId {
                Button("Review this game") { reviewGameId = gameId }
                    .buttonStyle(unlocked == nil ? .pcPrimary : .pcSecondary)
                    .accessibilityIdentifier("bot-review")
            }
            // The bar under the board has a rematch too: here the next villain takes its place.
            if unlocked == nil {
                Button("Rematch") { start() }
                    .buttonStyle(.pcSecondary)
                    .accessibilityIdentifier("bot-rematch")
            }
            HStack(spacing: 10) {
                Button("See the board") { showResult = false }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("bot-see-board")
                Button("Back to the city") { dismiss() }
                    .buttonStyle(.pc(.secondary))
            }
        }
        .pcCard(shadow: true)
    }

    private func portrait(_ id: String, _ expr: String, size: CGFloat) -> some View {
        Image("portrait-\(id)-\(expr)")
            .resizable()
            .frame(width: size, height: size)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .accessibilityLabel(id == "bishopman" ? roster.hero.name : roster.bot(id)?.name ?? bot.name)
    }
}

/// Whose move it is, under the board.
struct GameStatusLine: View {
    let session: BotGameSession
    let over: String

    var body: some View {
        Text(text)
            .font(PCFont.label)
            .foregroundStyle(PC.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .accessibilityIdentifier("game-status")
    }

    private var text: String {
        switch session.phase {
        case .over: over
        case .playing: "Your move"
        case .thinking, .stalled: "\(session.opponent.name) is thinking…"
        }
    }
}

private struct ReviewTarget: Identifiable {
    let id: String
}

/// Guest mode, after a game: sign up to keep it (closes the game, opens sign-in).
private struct GuestSaveNudge: View {
    @Environment(AppRouter.self) private var router

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Sign up to save this game, find its blunders and unlock the next villain.")
                .font(PCFont.small)
                .foregroundStyle(PC.ink)
                .fixedSize(horizontal: false, vertical: true)
            Button("Sign up free") {
                router.botGame = nil
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(450))
                    router.askToSignIn("Sign up free to save your games against the villains.", create: true)
                }
            }
            .buttonStyle(.pcPrimary)
            .accessibilityIdentifier("bot-guest-sign-up")
        }
    }
}
