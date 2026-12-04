import ChessKit
import SwiftUI

/// A game against one villain (full screen): the comic intro and colour
/// pick, then the board with the villain reacting in a speech bubble (the
/// bubble, board and controls fit one screen, no scrolling), then the result
/// as a popup over the board: the defeat panel, the unlock, review, rematch.
struct BotGameView: View {
    let bot: Bot
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @State private var session: BotGameSession?
    @State private var pick: ColorPick = .white
    @State private var confetti = 0
    @State private var showResult = false
    @State private var reviewGameId: String?

    enum ColorPick: String, CaseIterable { case white = "White", black = "Black", random = "Random" }

    private let roster = BotRoster.shared

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: bot.name, leading: .close) { dismiss() }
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
        .fullScreenCover(item: Binding(get: { reviewGameId.map(ReviewTarget.init) }, set: { reviewGameId = $0?.id })) { target in
            GameQuizView(gameId: target.id)
                .environment(app)
                .environment(router)
        }
    }

    // MARK: Intro

    private var intro: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .top, spacing: 14) {
                    portrait(bot.id, "smug", size: 120)
                    VStack(alignment: .leading, spacing: 6) {
                        let i = (roster.index(bot.id) ?? 0) + 1
                        Text(verbatim: "VILLAIN \(i) OF \(roster.bots.count) · PLAYS LIKE \(bot.elo)")
                            .font(PCFont.mono(10, .semibold))
                            .foregroundStyle(PC.accent)
                        Text(bot.name).font(PCFont.headingXL).foregroundStyle(PC.ink)
                    }
                }
                SpeechBubble(tailAtTop: true) { Text(bot.intro) }
                    .accessibilityIdentifier("bot-intro-text")
                VStack(alignment: .leading, spacing: 8) {
                    Text("Play as").font(PCFont.label).foregroundStyle(PC.ink)
                    PCSegmented(options: ColorPick.allCases, selection: $pick) { $0.rawValue }
                }
                Button("Face \(bot.name)") { start() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("bot-start")
            }
            .padding(16)
        }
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
                portrait(bot.id, s.speech.expression.rawValue, size: 56)
                SpeechBubble {
                    Text(s.phase == .thinking ? "Thinking…" : s.speech.text)
                        .lineLimit(3)
                        .minimumScaleFactor(0.85)
                        .frame(maxWidth: .infinity, alignment: .leading)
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
                movable: s.userTurn ? s.userColor : nil,
                onMove: { s.play($0) }
            )
            .frame(maxWidth: .infinity)
            .layoutPriority(-1)
            .accessibilityIdentifier("bot-board")

            // The latest moves (older ones scroll off the front).
            Text(s.sans.isEmpty ? " " : ChessLogic.numbered(s.sans, from: Position.standard.fen))
                .font(PCFont.mono(12))
                .foregroundStyle(PC.ink)
                .lineLimit(2)
                .truncationMode(.head)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("bot-moves")
            if s.phase == .over {
                HStack(spacing: 10) {
                    Button("Result") { showResult = true }
                        .buttonStyle(.pc(.primary))
                        .accessibilityIdentifier("bot-show-result")
                    Button("Rematch") { start() }
                        .buttonStyle(.pc(.secondary))
                }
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
                    Button("Resign") { s.resign() }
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
                portrait("bishopman", result == .win ? "smug" : result == .loss ? "shocked" : "neutral", size: 56)
                VStack(alignment: .leading, spacing: 2) {
                    Text(result == .win ? "You win" : result == .loss ? "\(bot.name) wins" : "Draw")
                        .font(PCFont.headingLG)
                        .accessibilityIdentifier("bot-result")
                    Text("\(roster.hero.name): “\(roster.hero.quote(result.rawValue))”").font(PCFont.small)
                }
            }
            .foregroundStyle(PC.ink)
            if s.recorded?.firstWin == true {
                SpeechBubble(tailAtTop: true) { Text(bot.defeat) }
            }
            if let id = s.recorded?.unlocked, let next = roster.bot(id) {
                HStack(spacing: 10) {
                    portrait(next.id, "smug", size: 40)
                    Text("Unlocked: \(next.name)").font(PCFont.headingMD).foregroundStyle(PC.ink)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(PC.surface3)
                .overlay(Rectangle().strokeBorder(PC.accent, lineWidth: 2))
                .onAppear { Haptics.unlock() }
            }
            if let err = s.recordError { Text(err).font(PCFont.small).foregroundStyle(PC.incorrect) }
            if s.isSignedOut { GuestSaveNudge() }
            if let gameId = s.recorded?.gameId {
                Button("Review this game") { reviewGameId = gameId }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("bot-review")
            }
            Button("Rematch") { start() }
                .buttonStyle(.pcSecondary)
                .accessibilityIdentifier("bot-rematch")
            HStack(spacing: 10) {
                Button("See the board") { showResult = false }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("bot-see-board")
                Button("Back to the city") { dismiss() }
                    .buttonStyle(.pc(.secondary))
            }
        }
        .pcCard()
    }

    private func portrait(_ id: String, _ expr: String, size: CGFloat) -> some View {
        Image("portrait-\(id)-\(expr)")
            .resizable()
            .frame(width: size, height: size)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .background(Rectangle().fill(PC.ink).offset(x: 2, y: 2))
            .accessibilityLabel(id == "bishopman" ? roster.hero.name : bot.name)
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
            Text("Sign up free to save this game, find its blunders and unlock the next villain.")
                .font(PCFont.small)
                .foregroundStyle(PC.ink)
                .fixedSize(horizontal: false, vertical: true)
            Button("Sign up free") {
                router.botGame = nil
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(450))
                    router.askToSignIn("Sign up free to save your games against the villains.")
                }
            }
            .buttonStyle(.pcPrimary)
            .accessibilityIdentifier("bot-guest-sign-up")
        }
    }
}
