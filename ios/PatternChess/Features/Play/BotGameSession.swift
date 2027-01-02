import ChessKit
import Foundation
import Observation

/// Who sits across the board: a Checkham City villain (`init(bot:)`) or a
/// story challenger (`init(story:)`, StoryEngine). The session's loop is the
/// same for both (the web's shared useBotGame); this says how the bot moves,
/// what it says and what's recorded.
struct BotOpponent {
    let id: String
    let name: String
    /// Story challengers: the rating it plays at, sent as `botElo` (fixed for the game).
    var elo: Int? = nil
    var allowTakeBack = true
    /// No words (the Graegan): its literal lines become chittering.
    var silent = false
    /// A line for the moment; nil: nothing left to say.
    let quote: (QuoteKind) -> String?
    /// Whether a free line (a refused draw) is new this game.
    var once: (String) -> Bool = { _ in true }
    /// The bot's move (UCI) after `history` (FENs from the start) and `sans`
    /// (the game's moves so far); nil leaves it thinking.
    let chooseMove: (_ history: [String], _ sans: [String]) async throws -> String?

    /// A villain: its Maia net and style (wild sharpness on a coin flip, slips).
    init(bot: Bot) {
        id = bot.id
        name = bot.name
        quote = { bot.quote($0) }
        chooseMove = { history, _ in
            guard let fenNow = history.last else { return nil }
            let odds = try await MaiaEngine.shared.policy(net: bot.net, history: history)
            let legal = odds.keys.compactMap { BotGameSession.describe($0, in: fenNow) }
            let wild = bot.style.wildSharpness != nil && Bool.random()
            let slip = MaiaPolicy.rollSlip(bot.style, rand: Double.random(in: 0..<1))
            let dist = MaiaPolicy.distribution(odds, moves: legal, style: bot.style, wild: wild, slip: slip)
            return MaiaPolicy.sample(dist, rand: Double.random(in: 0..<1))
        }
    }

    init(id: String, name: String, elo: Int?, allowTakeBack: Bool, silent: Bool,
         quote: @escaping (QuoteKind) -> String?, once: @escaping (String) -> Bool = { _ in true },
         chooseMove: @escaping ([String], [String]) async throws -> String?) {
        self.id = id
        self.name = name
        self.elo = elo
        self.allowTakeBack = allowTakeBack
        self.silent = silent
        self.quote = quote
        self.once = once
        self.chooseMove = chooseMove
    }
}

/// One game against a bot (the web's BotGameRoute / StoryGame on useBotGame):
/// Maia replies on the phone, the bot reacts in a speech bubble, the finished
/// game is recorded (`bots.recordGame`), then analysed for blunders like any
/// synced game.
@MainActor
@Observable
final class BotGameSession {
    /// `stalled`: the villain's engine failed and it's their move ("Try again").
    enum Phase: Equatable { case playing, thinking, stalled, over }
    enum Result: String { case win, loss, draw }
    enum Expression: String { case neutral, smug, shocked }

    struct Speech: Equatable {
        var text: String
        var expression: Expression
        /// Plies played when it was said.
        var ply = 0
        var id = UUID()
    }

    let opponent: BotOpponent
    let userColor: BoardSide
    private(set) var fen = Position.standard.fen
    private(set) var moves: [String] = []
    private(set) var sans: [String] = []
    private(set) var fens: [String] = [Position.standard.fen]
    private(set) var lastMove: UCIMove?
    private(set) var phase: Phase = .playing
    private(set) var result: Result?
    private(set) var speech: Speech
    private(set) var recorded: RecordedBotGame?
    private(set) var recordError: String?
    private(set) var drawPending = false
    /// A move queued while the bot thinks (premove), played as soon as it's your turn.
    private(set) var premove: UCIMove?
    private var turnToken = 0
    /// This game, for what's bought in it.
    let gameKey = UUID().uuidString.lowercased()
    /// Moves ever made, take-backs included.
    private(set) var plies = 0
    /// The engine's move for this position, once paid for.
    private(set) var hint: UCIMove?
    /// A hint or take-back is on its way.
    private(set) var assisting: GoldStore.Assist?
    /// A line in the status bar for a few seconds.
    private(set) var notice: String?
    private var noticeToken = 0
    /// The bubble clears once the game has moved on.
    var speaking: Bool { !speech.text.isEmpty && (phase == .over || moves.count - speech.ply < 4) }

    /// Draw offers before this many plies are declined (DRAW_MIN_PLIES).
    static let drawMinPlies = 30
    /// The bot takes a draw when Stockfish calls it level within this (DRAW_LEVEL_CP).
    static let drawLevelCp = 60
    private static let value: [Character: Int] = ["p": 1, "n": 3, "b": 3, "r": 5, "q": 9, "k": 0]

    convenience init(bot: Bot, userColor: BoardSide) {
        self.init(opponent: BotOpponent(bot: bot), userColor: userColor)
    }

    init(opponent: BotOpponent, userColor: BoardSide) {
        self.opponent = opponent
        self.userColor = userColor
        speech = Speech(text: opponent.quote(.greet) ?? "", expression: .smug)
    }

    var userTurn: Bool { phase == .playing && ChessLogic.sideToMove(fen) == userColor }
    /// The board takes input: a move on your turn, a premove while the bot thinks.
    var acceptsInput: Bool { userTurn || phase == .thinking }

    /// Queue (or with nil, cancel) a premove while the bot thinks.
    func queuePremove(_ move: UCIMove?) {
        guard phase == .thinking || move == nil else { return }
        premove = move
        if move != nil { Haptics.select() }
    }

    func begin() {
        if ChessLogic.sideToMove(fen) != userColor { botTurn() }
    }

    // MARK: Moves

    func play(_ move: UCIMove) {
        guard userTurn, let applied = ChessLogic.apply(move, to: fen) else { return }
        commit(applied, byBot: false)
        if phase == .playing { botTurn() }
    }

    private func commit(_ applied: ChessLogic.Applied, byBot: Bool) {
        let captured = capturedPiece(applied.move, in: fen)
        fen = applied.fen
        fens.append(applied.fen)
        moves.append(applied.move.uci)
        sans.append(applied.san)
        lastMove = applied.move
        plies += 1
        hint = nil
        if let end = gameOver() {
            finish(end)
            return
        }
        let big = (captured.flatMap { Self.value[$0] } ?? 0) >= 3
        if byBot && applied.isCheck { say(.check, .smug) }
        else if byBot && big { say(.botCapture, .smug) }
        else if !byBot && big { say(.yourCapture, .shocked) }
    }

    private func botTurn() {
        turnToken += 1
        let token = turnToken
        phase = .thinking
        let think = Double.random(in: 0.55...1.5)
        let history = fens
        let played = sans
        var choose = opponent.chooseMove
        #if DEBUG
        // `PC_DEBUG_BOT_GIFT=1`: White walks into fool's mate, for the first-win screens.
        if ProcessInfo.processInfo.environment["PC_DEBUG_BOT_GIFT"] != nil, userColor == .black, played.count < 4 {
            choose = { _, played in played.isEmpty ? "f2f3" : "g2g4" }
        }
        #endif
        Task {
            async let pause: Void = Task.sleep(nanoseconds: UInt64(think * 1_000_000_000))
            do {
                let pick = try await choose(history, played)
                try? await pause
                guard token == turnToken, let pick,
                      let move = UCIMove(pick), let applied = ChessLogic.apply(move, to: fen) else { return }
                phase = .playing
                commit(applied, byBot: true)
                playPremove()
            } catch {
                guard token == turnToken else { return }
                phase = .stalled
                say(text: "Hold on, I lost my train of thought.", .neutral)
            }
        }
    }

    /// Play a queued premove once it's your turn; one the reply made illegal is dropped.
    private func playPremove() {
        guard let move = premove else { return }
        premove = nil
        guard userTurn, ChessLogic.apply(move, to: fen) != nil else { return }
        let token = turnToken
        Task {
            try? await Task.sleep(nanoseconds: 120_000_000)
            guard token == turnToken else { return }
            play(move)
        }
    }

    /// "Try again" after the engine failed.
    func retryBot() {
        guard phase == .stalled else { return }
        botTurn()
    }

    /// A legal move's piece / capture / check, for the style weights.
    nonisolated static func describe(_ uci: String, in fen: String) -> MaiaPolicy.LegalMove? {
        guard let move = UCIMove(uci), let applied = ChessLogic.apply(move, to: fen) else { return nil }
        let piece = pieceChar(at: move.from, in: fen).map { String($0).lowercased() } ?? "p"
        return MaiaPolicy.LegalMove(uci: uci, piece: piece, capture: applied.isCapture, check: applied.isCheck)
    }

    nonisolated private static func pieceChar(at square: String, in fen: String) -> Character? {
        let board = fen.split(separator: " ").first.map(String.init) ?? ""
        let rows = board.split(separator: "/")
        let chars = Array(square)
        guard rows.count == 8, chars.count == 2, let file = "abcdefgh".firstIndex(of: chars[0]),
              let rank = Int(String(chars[1])) else { return nil }
        let f = "abcdefgh".distance(from: "abcdefgh".startIndex, to: file)
        var col = 0
        for ch in rows[8 - rank] {
            if let n = ch.wholeNumberValue { col += n; continue }
            if col == f { return ch }
            col += 1
        }
        return nil
    }

    private func capturedPiece(_ move: UCIMove, in fen: String) -> Character? {
        Self.pieceChar(at: move.to, in: fen).map { Character($0.lowercased()) }
    }

    // MARK: Game over

    /// Mate, stalemate, the 50-move rule, threefold repetition, bare kings.
    private func gameOver() -> Result? {
        switch ChessLogic.status(fen) {
        case .checkmate:
            // The side to move is mated.
            return ChessLogic.sideToMove(fen) == userColor ? .loss : .win
        case .stalemate:
            return .draw
        default:
            break
        }
        let parts = fen.split(separator: " ")
        if parts.count >= 5, let half = Int(parts[4]), half >= 100 { return .draw }
        let key = ChessLogic.epd(fen)
        if fens.filter({ ChessLogic.epd($0) == key }).count >= 3 { return .draw }
        let pieces = (parts.first ?? "").filter { $0.isLetter && "kK".contains($0) == false }
        if pieces.isEmpty || (pieces.count == 1 && "nNbB".contains(pieces)) { return .draw }
        return nil
    }

    // MARK: Actions

    func takeBack() {
        guard opponent.allowTakeBack else { return }
        rewind()
    }

    private func rewind() {
        guard userTurn, moves.count >= 2 else { return }
        turnToken += 1
        hint = nil
        premove = nil
        moves.removeLast(2)
        sans.removeLast(2)
        fens.removeLast(2)
        fen = fens.last ?? Position.standard.fen
        lastMove = moves.last.flatMap(UCIMove.init)
    }

    // MARK: Paid help (duels)

    /// The engine's move, drawn on the board. It's found before it's paid for.
    func buyHint(_ gold: GoldStore) async {
        guard userTurn, assisting == nil, hint == nil else { return }
        assisting = .hint
        defer { assisting = nil }
        let at = fen, token = turnToken
        guard let best = try? await StockfishEngine.shared.evaluate(fen: at, depth: 14).bestMove, let move = UCIMove(best) else {
            return show("Couldn't do that. Try again.")
        }
        guard fen == at, token == turnToken, userTurn else { return }
        guard await bought(.hint, gold) else { return }
        if fen == at, userTurn { hint = move }
    }

    func buyTakeBack(_ gold: GoldStore) async {
        guard userTurn, assisting == nil, moves.count >= 2 else { return }
        assisting = .takeBack
        defer { assisting = nil }
        let at = fen
        guard await bought(.takeBack, gold), fen == at else { return }
        rewind()
    }

    private func bought(_ kind: GoldStore.Assist, _ gold: GoldStore) async -> Bool {
        switch await gold.buyAssist(kind, botId: opponent.id, gameKey: gameKey, ply: plies) {
        case .bought: Haptics.success(); return true
        case .short: show("Not enough gold for that.")
        default: show("Couldn't do that. Try again.")
        }
        Haptics.error()
        return false
    }

    /// Shows a line in the status bar for 3 seconds.
    private func show(_ text: String) {
        noticeToken += 1
        let token = noticeToken
        notice = text
        Task {
            try? await Task.sleep(for: .seconds(3))
            if token == noticeToken { notice = nil }
        }
    }

    /// A draw refused: said once a game, after that only in the status bar.
    private func refuse(_ text: String) {
        if opponent.once(text) { say(text: text, .smug) } else { show(opponent.silent ? "No draw." : text) }
    }

    func resign() {
        guard phase != .over else { return }
        premove = nil
        finish(.loss)
    }

    func offerDraw() async {
        guard userTurn, !drawPending else { return }
        if moves.count < Self.drawMinPlies {
            refuse("A draw? We've barely started.")
            return
        }
        drawPending = true
        defer { drawPending = false }
        if let ev = try? await StockfishEngine.shared.evaluate(fen: fen, depth: 10), abs(ev.scoreCp) <= Self.drawLevelCp {
            finish(.draw)
        } else {
            refuse("No deal. I like my chances.")
        }
    }

    // MARK: Finish

    private var app: AppModel?

    func attach(app: AppModel) { self.app = app }

    /// Guest mode: the game is played but never saved.
    var isSignedOut: Bool { app?.isSignedOut ?? true }

    private func finish(_ r: Result) {
        turnToken += 1
        result = r
        phase = .over
        switch r {
        case .win:
            say(.loss, .shocked)
            Haptics.unlock()
            Sounds.play(.achievement)
        case .loss:
            say(.win, .smug)
            Haptics.error()
            Sounds.play(.incorrect)
        case .draw:
            say(.draw, .neutral)
            Haptics.warning()
        }
        // Guests: nothing is recorded (bots.recordGame needs an account).
        if app?.isSignedOut ?? true { return }
        record(r)
    }

    /// The finished game didn't reach the server: "Save again" on the result.
    private(set) var pendingRecord = false

    func retryRecord() {
        guard pendingRecord, let result else { return }
        pendingRecord = false
        recordError = nil
        record(result)
    }

    private func record(_ r: Result) {
        let movetext = ChessLogic.numbered(sans, from: Position.standard.fen)
        let name = app?.profile?.lichessUsername ?? app?.profile?.chesscomUsername ?? app?.profile?.displayName
        Task {
            do {
                let rec = try await API.recordBotGame(botId: opponent.id, userColor: userColor, result: r.rawValue, moves: movetext,
                                                      playerName: name, botElo: opponent.elo)
                recorded = rec
                if let gold = rec.gold, gold > 0 { app?.gold.pay(rec.repeatPaid == nil ? "bot_win" : "bot_repeat", .flat(gold)) }
                if rec.gear?.isEmpty == false { await app?.gold.loadJourney() }
                await app?.refreshCounts()
                // Its blunders join the training queue, like any synced game.
                _ = try? await GameAnalyzer.analyzeAndSave(gameIds: [rec.gameId]) { _ in }
                await app?.refreshCounts()
            } catch {
                recordError = "We couldn't save this game. Check your connection."
                pendingRecord = true
            }
        }
    }

    private func say(_ kind: QuoteKind, _ expression: Expression) {
        // Out of lines: the face reacts and the bubble stays shut.
        speech = Speech(text: opponent.quote(kind) ?? "", expression: expression, ply: moves.count)
    }

    /// The loop's own lines; a silent bot only chitters (the web's onLine).
    private func say(text: String, _ expression: Expression) {
        speech = Speech(text: opponent.silent ? "…kkh…" : text, expression: expression, ply: moves.count)
    }

    /// A fresh line from the bot (the story's greeting on a new duel).
    func say(kind: QuoteKind, _ expression: Expression) { say(kind, expression) }
}
