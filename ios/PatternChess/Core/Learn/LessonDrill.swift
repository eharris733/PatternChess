import Foundation
import Observation

/// The engine a lesson asks about wrong moves: score (side to move, mate =
/// ±(10000 − n)) and PV. Ports `LessonEngine` (src/state/learnDrillStore.ts).
protocol LessonEngine: Sendable {
    func analyse(fen: String) async throws -> LessonEval
}

struct LessonEval: Equatable, Sendable {
    var cp: Int
    var pv: [String]
}

/// The lesson drill's engine: the app's one Stockfish (`StockfishEngine.shared`),
/// a short timed search per position (`stockfishLessonEngine`, src/learn/lessonEngine.ts).
struct StockfishLessonEngine: LessonEngine {
    /// Time per search (the position and the move are two searches).
    static let movetimeMs = 900

    func analyse(fen: String) async throws -> LessonEval {
        let ev = try await StockfishEngine.shared.evaluate(fen: fen, depth: 40, movetimeMs: Self.movetimeMs, timeout: 8)
        return LessonEval(cp: ev.scoreCp, pv: Array(ev.pv.prefix(6)))
    }
}

/// "Drill the line" for a lesson chapter: the learner plays the chapter's
/// side, the opponent replies with the main line. Ports `useLearnDrillStore`
/// (src/state/learnDrillStore.ts) — change both sides together.
///
/// Accepted: the main move, or any sideline the author didn't mark ?/??/?!
/// (then the main move is noted). A sound sideline with no continuation is a
/// "good move, find the main one" nudge, not a miss.
///
/// Notes are beats: the chapter intro, a note on an opponent move, or a note
/// on the learner's move pause in `explain` until `next()`.
///
/// With `runs` (course lessons) a chapter is drilled as runs (LessonRuns):
/// the main line, then every opponent sideline — replayed to that move
/// (`replay`), its note shown, then the answer drilled. `nextRun()` moves on.
///
/// With `refute` a wrong move is answered on the board (`refute`): it stays,
/// its note shows, and the refutation plays — the author's line under a
/// ?-move, else the engine's. A move off the tree the engine rates within 5%
/// of best is "good move too", not a miss. `retry()` goes back. `message` is
/// only ever the author's note; app text goes in `aside`.
@MainActor
@Observable
final class LessonDrill {
    enum Phase: String, Sendable { case idle, replay, explain, yourMove, opponent, refute, done }

    /// A wrong move answered on the board.
    struct Refutation: Equatable, Sendable {
        /// Changes with every new wrong move (the web compares objects).
        var serial: Int
        /// Position the learner moved from.
        var fromFen: String
        var wrong: LineMove
        /// The reply line (empty while the engine looks).
        var moves: [LineMove]
        /// The line is the engine's, not the author's.
        var fromEngine: Bool
        /// One plain sentence from the line ("Black wins the queen.").
        var engineText: String?
        var pending: Bool
    }

    /// Delays between automatic moves; nil = at once (tests).
    struct Timing: Sendable {
        var opponentDelay: Duration?
        var replayStep: Duration?
        static let live = Timing(opponentDelay: .milliseconds(450), replayStep: .milliseconds(380))
        static let instant = Timing(opponentDelay: nil, replayStep: nil)
    }

    static let learnerAcceptLoss: Double = 5
    /// Longest authored refutation shown; the engine's stops sooner, near the point.
    static let refutationPlies = 6
    static let engineRefutationPlies = 4

    static let goodSidelineAside = "Good move. Now find the main move."
    static let goodTooAside = "Good move too, but not the one from the video. Find that one."

    private(set) var chapter: LearnChapter?
    /// Moves played so far along the tree.
    private(set) var path: [LearnNode] = []
    private(set) var phase: Phase = .idle
    private(set) var missesHere = 0
    private(set) var totalMisses = 0
    private(set) var shapes: [LearnShape] = []
    /// The author's note (a creator quote when `messageTs` is set).
    private(set) var message: String?
    /// App text shown apart from the note ("Also good…", "Try Rd1.").
    private(set) var aside: String?
    private(set) var refutation: Refutation?
    /// Video timestamp (seconds) of the moment `message` explains.
    private(set) var messageTs: Double?
    /// Position `message` is about, for move lines quoted in it.
    private(set) var messageFen: String?
    private(set) var momentsDone = 0
    private(set) var momentsTotal = 0
    private(set) var runs: [LessonRun] = [.main]
    private(set) var runIndex = 0
    private(set) var refuteMode = false

    /// The engine for wrong moves; setting it clears the cache.
    var engine: (any LessonEngine)? {
        didSet { evalCache = [:] }
    }

    let timing: Timing
    private var timer: Task<Void, Never>?
    private var engineTask: Task<Void, Never>?
    private var evalCache: [String: Task<LessonEval, Error>] = [:]
    private var serial = 0

    init(timing: Timing = .live, engine: (any LessonEngine)? = nil) {
        self.timing = timing
        self.engine = engine
    }

    // MARK: Derived

    /// `drillFen`: the board position.
    var fen: String { path.last?.fen ?? chapter?.startFen ?? "" }
    private var childrenAt: [LearnNode] { path.last?.children ?? chapter?.moves ?? [] }
    var hasNextRun: Bool { runIndex + 1 < runs.count }
    /// The main move here (the hint after two misses).
    var mainMove: LearnNode? { childrenAt.first }

    // MARK: Moments

    /// `countMoments`: the intro, every learner move and every commented opponent move along the main line.
    static func countMoments(_ chapter: LearnChapter) -> Int {
        (chapter.intro != nil ? 1 : 0) + momentsFrom(chapter, chapter.startFen, chapter.moves)
    }

    static func momentsFrom(_ chapter: LearnChapter, _ start: String, _ nodes: [LearnNode]) -> Int {
        var n = 0, fen = start, nodes = nodes
        while let main = nodes.first {
            if ChessLogic.sideToMove(fen) == chapter.learnerSide || main.comment != nil { n += 1 }
            fen = main.fen
            nodes = main.children
        }
        return n
    }

    /// `countRunMoments`: the main line like `countMoments`; a sideline run adds its note.
    static func countRunMoments(_ chapter: LearnChapter, _ run: LessonRun) -> Int {
        guard let branch = run.path.last else { return countMoments(chapter) }
        let (fen, nodes) = LessonRuns.runStart(chapter, run)
        return (branch.comment != nil ? 1 : 0) + momentsFrom(chapter, fen, nodes)
    }

    /// `countChapterMoments`.
    static func countChapterMoments(_ chapter: LearnChapter, withRuns: Bool = false) -> Int {
        guard withRuns else { return countMoments(chapter) }
        return LessonRuns.chapterRuns(chapter).reduce(0) { $0 + countRunMoments(chapter, $1) }
    }

    // MARK: Actions

    func start(_ chapter: LearnChapter, runs withRuns: Bool = false, refute: Bool = false) {
        cancelTimers()
        self.chapter = chapter
        path = []
        phase = .idle
        missesHere = 0
        totalMisses = 0
        shapes = []
        clearNote()
        momentsDone = 0
        momentsTotal = Self.countChapterMoments(chapter, withRuns: withRuns)
        runs = withRuns ? LessonRuns.chapterRuns(chapter) : [.main]
        runIndex = 0
        refuteMode = refute
        if let intro = chapter.intro {
            phase = .explain
            message = intro
            messageTs = chapter.introTs
            messageFen = chapter.startFen
            shapes = chapter.introShapes ?? []
            return
        }
        advance()
    }

    /// Start the next run of this chapter; false when there is none.
    @discardableResult
    func nextRun() -> Bool {
        guard chapter != nil, hasNextRun else { return false }
        cancelTimers()
        runIndex += 1
        let index = runIndex
        let run = runs[index]
        path = []
        phase = .replay
        missesHere = 0
        shapes = []
        clearNote()
        // Replay up to the move before the sideline, then step in the rest.
        func step() {
            schedule(timing.replayStep) { [weak self] in
                guard let self, self.phase == .replay, self.runIndex == index, self.path.count < run.path.count else { return }
                let node = run.path[self.path.count]
                if self.path.count + 1 < run.path.count {
                    self.path.append(node)
                    step()
                    return
                }
                // The sideline itself: read its note, then drill the answer.
                self.path.append(node)
                if let note = node.comment {
                    self.shapes = node.shapes ?? []
                    self.message = note
                    self.messageTs = node.ts
                    self.messageFen = node.fen
                    self.phase = .explain
                    return
                }
                self.advance()
            }
        }
        step()
        return true
    }

    func reset() {
        cancelTimers()
        chapter = nil
        path = []
        phase = .idle
        shapes = []
        clearNote()
        momentsDone = 0
        momentsTotal = 0
        runs = [.main]
        runIndex = 0
    }

    /// Leave an `explain` beat.
    func next() {
        guard phase == .explain, let chapter else { return }
        // Intro and opponent beats are moments of their own; the note after the
        // learner's move was counted with the move.
        let learnerNote = !path.isEmpty && ChessLogic.sideToMove(fen) != chapter.learnerSide
        if !learnerNote { momentsDone += 1 }
        advance()
    }

    /// Leave a `refute`: back to the position, to try again.
    func retry() {
        guard phase == .refute, let r = refutation else { return }
        phase = .yourMove
        refutation = nil
        var s = [Self.arrow(r.wrong.uci, "red")]
        if missesHere >= 2, let main = mainMove { s.append(Self.arrow(main.uci, "green")) }
        shapes = s
    }

    func play(_ uci: String) {
        guard phase == .yourMove else { return }
        let options = childrenAt
        let main = options.first
        let hit = options.first { $0.uci == uci }
        let acceptable = hit.map { $0.id == main?.id || !LearnNAG.isBad($0) } ?? false

        if let hit, acceptable, hit.id != main?.id, hit.children.isEmpty {
            // Sound, but the author only commented on it: find the main move.
            shapes = []
            message = hit.comment
            aside = Self.goodSidelineAside
            messageTs = hit.ts
            messageFen = hit.fen
            return
        }

        if (hit == nil || !acceptable) && !refuteMode {
            missesHere += 1
            totalMisses += 1
            var s = [Self.arrow(uci, "red")]
            if missesHere >= 2, let main { s.append(Self.arrow(main.uci, "green")) }
            shapes = s
            message = hit?.comment
            if missesHere >= 2, let main {
                aside = "Try \(main.san)."
            } else {
                aside = hit?.comment != nil ? nil : "Not the move the study recommends. Try again."
            }
            messageTs = hit?.ts
            messageFen = hit?.fen
            return
        }

        guard let hit, acceptable else {
            refute(uci, hit: hit, main: main)
            return
        }

        let adjust: Int
        if let chapter, let main, hit.id != main.id {
            adjust = Self.momentsFrom(chapter, hit.fen, hit.children) - Self.momentsFrom(chapter, main.fen, main.children)
        } else {
            adjust = 0
        }
        path.append(hit)
        shapes = hit.shapes ?? []
        message = hit.comment
        aside = hit.id == main?.id ? nil : main.map { "Also good. The study's main move is \($0.san)." }
        refutation = nil
        messageTs = hit.ts
        messageFen = hit.fen
        momentsDone += 1
        momentsTotal += adjust
        // A note on the learner's move is read before the reply comes in.
        if hit.comment != nil {
            phase = .explain
            return
        }
        advance()
    }

    /// Waits for the engine work behind the current refutation (tests).
    func settle() async {
        while let task = engineTask {
            await task.value
            if engineTask == task { engineTask = nil }
        }
    }

    // MARK: Internals

    private func refute(_ uci: String, hit: LearnNode?, main: LearnNode?) {
        let fromFen = fen
        guard let wrong = hit?.line ?? DescribeRefutation.lineFromUci(fromFen, [uci]).first else { return }
        // A move the author marked is a miss at once; a move off the tree only
        // once the engine says it's bad (it may be a good move nobody wrote down).
        let offTree = hit == nil
        let authored = hit.map { Self.authoredLine($0.children) } ?? []
        let before = authored.isEmpty ? analyse(fromFen) : nil
        let after = authored.isEmpty ? analyse(wrong.fen) : nil
        let ask = before != nil && after != nil
        serial += 1
        let r = Refutation(
            serial: serial, fromFen: fromFen, wrong: wrong, moves: authored, fromEngine: false,
            engineText: authored.isEmpty ? nil : DescribeRefutation.describe(.init(fenBefore: fromFen, wrong: wrong, line: authored)),
            pending: ask
        )
        phase = .refute
        shapes = []
        message = hit?.comment
        messageTs = hit?.ts
        messageFen = hit?.fen
        aside = nil
        refutation = r
        if !(offTree && ask) { countMiss() }
        guard ask, let before, let after else { return }
        engineTask = Task { [weak self] in
            do {
                let b = try await before.value
                let a = try await after.value
                guard let self, self.refutation?.serial == r.serial else { return }
                let lost = WinningChances.winningChancesLost(evalBefore: Double(b.cp), evalAfter: Double(a.cp))
                if offTree && lost <= Self.learnerAcceptLoss {
                    self.phase = .yourMove
                    self.refutation = nil
                    self.shapes = []
                    self.aside = Self.goodTooAside
                    return
                }
                let line = DescribeRefutation.lineFromUci(wrong.fen, Array(a.pv.prefix(Self.engineRefutationPlies)))
                var done = r
                done.moves = line
                done.fromEngine = true
                done.pending = false
                done.engineText = DescribeRefutation.describe(.init(
                    fenBefore: fromFen, wrong: wrong, line: line, evalBefore: b.cp, evalAfter: a.cp))
                self.refutation = done
                if offTree { self.countMiss() }
            } catch {
                guard let self else { return }
                self.evalCache[fromFen] = nil
                self.evalCache[wrong.fen] = nil
                guard self.refutation?.serial == r.serial else { return }
                self.refutation?.pending = false
                if offTree { self.countMiss() }
            }
        }
    }

    private func countMiss() {
        missesHere += 1
        totalMisses += 1
        aside = missesHere >= 2 ? mainMove.map { "Try \($0.san)." } : nil
    }

    /// After a move lands: finish, wait for the learner, or schedule the reply.
    private func advance() {
        guard let chapter else { return }
        if childrenAt.isEmpty {
            phase = .done
            shapes = []
            return
        }
        if ChessLogic.sideToMove(fen) == chapter.learnerSide {
            phase = .yourMove
            missesHere = 0
            // Warm the engine on the position, so a wrong move is answered quickly.
            if refuteMode { _ = analyse(fen) }
            return
        }
        phase = .opponent
        schedule(timing.opponentDelay) { [weak self] in self?.opponentReply() }
    }

    private func opponentReply() {
        guard phase == .opponent, let reply = childrenAt.first else { return }
        path.append(reply)
        clearNote()
        if let note = reply.comment {
            // A beat: the author's note on the opponent's move, then wait.
            shapes = reply.shapes ?? []
            message = note
            messageTs = reply.ts
            messageFen = reply.fen
            phase = .explain
            return
        }
        shapes = []
        advance()
    }

    private func schedule(_ delay: Duration?, _ action: @escaping @MainActor () -> Void) {
        timer?.cancel()
        guard let delay else {
            timer = nil
            action()
            return
        }
        timer = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            self?.timer = nil
            action()
        }
    }

    private func cancelTimers() {
        timer?.cancel()
        timer = nil
    }

    private func clearNote() {
        message = nil
        aside = nil
        refutation = nil
        messageTs = nil
        messageFen = nil
    }

    /// Engine view of `fen`, cached; terminal positions are scored without a search.
    private func analyse(_ fen: String) -> Task<LessonEval, Error>? {
        switch ChessLogic.status(fen) {
        case .checkmate: return Task { LessonEval(cp: -WinningChances.mateScore, pv: []) }
        case .stalemate: return Task { LessonEval(cp: 0, pv: []) }
        default: break
        }
        guard let engine else { return nil }
        if let cached = evalCache[fen] { return cached }
        let task = Task { try await engine.analyse(fen: fen) }
        evalCache[fen] = task
        return task
    }

    /// The author's line under a node: its main continuation.
    private static func authoredLine(_ nodes: [LearnNode], max: Int = refutationPlies) -> [LineMove] {
        var out: [LineMove] = []
        var nodes = nodes
        while let n = nodes.first, out.count < max {
            out.append(n.line)
            nodes = n.children
        }
        return out
    }

    private static func arrow(_ uci: String, _ brush: String) -> LearnShape {
        LearnShape(orig: String(uci.prefix(2)), dest: String(uci.dropFirst(2).prefix(2)), brush: brush)
    }
}
