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
/// (src/state/learnDrillStore.ts): change both sides together.
///
/// Accepted: the main move, or any sideline the author didn't mark ?/??/?!
/// (then the main move is noted).
///
/// With `runs` (course lessons) a chapter is drilled as runs (LessonRuns):
/// the main line, then every opponent sideline, replayed to that move
/// (`replay`), then the answer drilled. `nextRun()` moves on.
///
/// Lesson mode (`refute`, the lesson player):
/// - Notes never stop play: they collect in `notes` (everything said since
///   your last move) and stay beside the board while you find the next one.
/// - A wrong move stays on the board (`refute`) with the author's line under a
///   ?-move, else the engine's; `retry()` goes back. After the third miss at
///   one decision `retry()` gives the answer instead (`answer`: a green arrow,
///   then the move plays, logged as missed).
/// - Another good move (an unmarked sideline, or one the engine rates within 5%
///   of best) is accepted: shown, then the author's move plays.
/// - `hint()` marks the piece, then the move; either counts as missed.
/// - Every decision is logged; `replayMissed()` drills just the missed ones.
/// - `start(…, found:)` opens the chapter after that many moves.
/// - App copy is the structured `feedback` (the player words it).
///
/// Without `refute` (not used by a screen today; kept in step with the web's
/// /learn mode) notes are beats: they pause in `explain` until `next()`.
@MainActor
@Observable
final class LessonDrill {
    enum Phase: String, Sendable { case idle, replay, explain, yourMove, opponent, refute, answer, done }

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
        /// The move was good after all: nothing to refute.
        var good = false
    }

    /// Lesson-mode app copy, worded by the player (`LessonCopy`).
    enum Feedback: Equatable, Sendable {
        /// `last`: the third miss here, so the answer comes next (no "Try again").
        case wrong(last: Bool)
        case covered(san: String, last: Bool)
        /// Another good move: `main` is the author's, played next. `mateIn`:
        /// it mates as fast as the author's move, in this many.
        case good(san: String, main: String, mateIn: Int? = nil)
        case hint(level: Int)
        /// After the third miss: the move, shown and then played.
        case answer(san: String)
    }

    /// Something the author said, kept beside the board until your next move.
    struct Note: Equatable, Sendable {
        var text: String
        var ts: Double?
        /// The position it's about, for move lines quoted in it.
        var fen: String
    }

    enum DecisionResult: Equatable, Sendable { case ok, miss }

    /// One learner decision of a chapter, as first met.
    struct DecisionLogEntry: Equatable, Sendable {
        /// Moves from the chapter start to the decision's position.
        var path: [LearnNode]
        var result: DecisionResult
    }

    /// "Replay the N you missed": just those decisions, one after another.
    struct MissedReplay: Equatable, Sendable {
        var queue: [[LearnNode]]
        /// Results so far, in queue order.
        var log: [DecisionResult]
    }

    /// Delays between automatic moves; nil = at once (tests).
    struct Timing: Sendable {
        var opponentDelay: Duration?
        var replayStep: Duration?
        /// How long the answer's arrow shows before the move plays.
        var answerShow: Duration? = nil
        /// Pause on a found move before the next missed decision comes up.
        var reviewStep: Duration? = nil
        static let live = Timing(opponentDelay: .milliseconds(450), replayStep: .milliseconds(380),
                                 answerShow: .milliseconds(1200), reviewStep: .milliseconds(650))
        static let instant = Timing(opponentDelay: nil, replayStep: nil)
    }

    static let learnerAcceptLoss: Double = 5
    /// Misses at one decision before the drill gives the answer.
    static let missesBeforeAnswer = 3
    /// Longest authored refutation shown; the engine's stops sooner, near the point.
    static let refutationPlies = 6
    static let engineRefutationPlies = 4

    static let goodSidelineAside = "Good move. Now find the main move."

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
    /// What the author said since your last move.
    private(set) var notes: [Note] = []
    /// Notes that name the move to find, shown in full once it's played.
    private(set) var held: [Note] = []
    /// App copy for the decision at hand (nil: just the task).
    private(set) var feedback: Feedback?
    /// 0 none, 1 the piece is marked, 2 the move is marked.
    private(set) var hintLevel = 0
    /// The decision at hand already counts as missed (a wrong move or a hint).
    private(set) var currentMissed = false
    /// Learner decisions in the chapter (every run, main moves).
    private(set) var decisionsTotal = 0
    private(set) var decisionLog: [DecisionLogEntry] = []
    /// Set while (and after) replaying the missed decisions.
    private(set) var review: MissedReplay?
    /// Moves the list may show (the spoiler guard): a move once it was played,
    /// a learner move's alternatives once the move itself was found.
    private(set) var revealed: Set<String> = []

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

    /// `decisionCounts`: To do / Missed / Correct. The decision at hand counts
    /// as Missed as soon as it is (a wrong move or a hint).
    var decisionCounts: (todo: Int, missed: Int, correct: Int) {
        let results = review?.log ?? decisionLog.map(\.result)
        let total = review?.queue.count ?? max(decisionsTotal, results.count)
        let logged = results.filter { $0 == .miss }.count
        let now = currentMissed && results.count < total ? 1 : 0
        return (max(0, total - results.count - now), logged + now, results.count - logged)
    }

    /// `missedToReplay`: the misses of the last pass (the replay's own, once one ran).
    var missedToReplay: [[LearnNode]] {
        if let review { return review.queue.enumerated().filter { $0.offset < review.log.count && review.log[$0.offset] == .miss }.map(\.element) }
        return decisionLog.filter { $0.result == .miss }.map(\.path)
    }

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

    func start(_ chapter: LearnChapter, runs withRuns: Bool = false, refute: Bool = false, found: Int = 0) {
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
        notes = []
        held = []
        clearDecision()
        decisionsTotal = withRuns ? LessonRuns.chapterDecisions(chapter) : LessonRuns.runDecisions(chapter, .main)
        decisionLog = []
        review = nil
        revealed = []
        if refute {
            if found > 0, let at = Self.placeAfter(chapter, runs, found: found) {
                path = at.path
                runIndex = at.runIndex
                decisionLog = at.log
                notes = at.notes
                revealed = Set(at.path.map(\.id) + at.log.flatMap { $0.path.map(\.id) })
            } else if let intro = chapter.intro {
                notes = [Note(text: intro, ts: chapter.introTs, fen: chapter.startFen)]
                shapes = chapter.introShapes ?? []
                momentsDone = 1
            }
            advance()
            return
        }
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
        notes = []
        held = []
        clearDecision()
        // Replay up to the move before the sideline, then step in the rest.
        func step() {
            schedule(timing.replayStep) { [weak self] in
                guard let self, self.phase == .replay, self.runIndex == index, self.path.count < run.path.count else { return }
                let node = run.path[self.path.count]
                self.revealed.insert(node.id)
                if self.path.count + 1 < run.path.count {
                    self.path.append(node)
                    step()
                    return
                }
                // The sideline itself: read its note, then drill the answer.
                self.path.append(node)
                if self.refuteMode {
                    self.shapes = node.shapes ?? []
                    self.notes = Self.noteOf(node)
                    if node.comment != nil { self.momentsDone += 1 }
                    self.advance()
                    return
                }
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
        notes = []
        held = []
        clearDecision()
        decisionsTotal = 0
        decisionLog = []
        review = nil
        revealed = []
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

    /// Leave a `refute`: back to the position, to try again (lesson mode, after
    /// the third miss: the answer; after another good move: the author's plays).
    func retry() {
        guard phase == .refute, let r = refutation else { return }
        let main = mainMove
        if refuteMode, let main, r.good {
            phase = .yourMove
            refutation = nil
            feedback = nil
            play(main.uci)
            return
        }
        if refuteMode, let main, missesHere >= Self.missesBeforeAnswer {
            phase = .answer
            clearNote()
            feedback = .answer(san: main.san)
            shapes = [Self.arrow(main.uci, "green")]
            schedule(timing.answerShow) { [weak self] in
                guard let self, self.phase == .answer else { return }
                self.phase = .yourMove
                self.play(main.uci)
            }
            return
        }
        phase = .yourMove
        refutation = nil
        if refuteMode {
            // Never the answer by itself: only a hint marks it.
            shapes = main.map { Self.hintShapes($0.uci, hintLevel) } ?? []
            return
        }
        var s = [Self.arrow(r.wrong.uci, "red")]
        if missesHere >= 2, let main { s.append(Self.arrow(main.uci, "green")) }
        shapes = s
    }

    /// Marks the piece to move, then the move; the decision counts as missed.
    func hint() {
        guard phase == .yourMove, refuteMode, let main = mainMove else { return }
        hintLevel = min(2, hintLevel + 1)
        currentMissed = true
        feedback = .hint(level: hintLevel)
        shapes = Self.hintShapes(main.uci, hintLevel)
        clearNote()
    }

    /// Chapter done: drill just the missed decisions; false when there are none.
    @discardableResult
    func replayMissed() -> Bool {
        guard chapter != nil, phase == .done else { return false }
        let queue = missedToReplay
        guard let first = queue.first else { return false }
        cancelTimers()
        review = MissedReplay(queue: queue, log: [])
        notes = []
        held = []
        path = first
        phase = .yourMove
        missesHere = 0
        shapes = []
        clearNote()
        clearDecision()
        return true
    }

    func play(_ uci: String) {
        guard phase == .yourMove else { return }
        let options = childrenAt
        let main = options.first
        let written = options.first { $0.uci == uci }
        // Lesson mode: a mate the lesson didn't write down is the learner's own
        // move. It stays on the board and ends the line (2026-12-20).
        let ownMate = written == nil && refuteMode ? main.flatMap { Self.unwrittenMate(fen, uci, beside: $0.id) } : nil
        let hit = written ?? ownMate
        let isOwnMate = ownMate != nil
        let acceptable = hit.map { $0.id == main?.id || !LearnNAG.isBad($0) } ?? false

        if refuteMode, let hit, acceptable, let main, hit.id != main.id, !isOwnMate {
            // The author's other good move: show it, then play the main one.
            serial += 1
            phase = .refute
            shapes = []
            message = hit.comment
            messageTs = hit.ts
            messageFen = hit.fen
            aside = nil
            feedback = .good(san: hit.san, main: main.san)
            refutation = Refutation(serial: serial, fromFen: fen, wrong: hit.line, moves: [], fromEngine: false,
                                    engineText: nil, pending: false, good: true)
            return
        }

        if let hit, acceptable, hit.id != main?.id, !isOwnMate, hit.children.isEmpty {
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

        if refuteMode {
            let result: DecisionResult = currentMissed ? .miss : .ok
            // Found: the author's other lines here show from now on (sidelines
            // that are runs still to come stay hidden until their run).
            revealed.insert(hit.id)
            Self.subtreeIds(options.filter { $0.id != hit.id }, skip: futureRunBranches, into: &revealed)
            if var r = review {
                r.log.append(result)
                review = r
                path.append(hit)
                shapes = []
                phase = .replay
                clearNote()
                clearDecision()
                schedule(timing.reviewStep) { [weak self] in
                    guard let self, self.review == r, self.phase == .replay else { return }
                    guard r.log.count < r.queue.count else {
                        self.phase = .done
                        return
                    }
                    self.path = r.queue[r.log.count]
                    self.phase = .yourMove
                    self.missesHere = 0
                }
                return
            }
            decisionLog.append(DecisionLogEntry(path: path, result: result))
            clearDecision()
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
        aside = hit.id == main?.id || isOwnMate ? nil : main.map { "Also good. The study's main move is \($0.san)." }
        refutation = nil
        messageTs = hit.ts
        messageFen = hit.fen
        notes = held + Self.noteOf(hit)
        held = []
        revealed.insert(hit.id)
        momentsDone += 1
        momentsTotal += adjust
        // A note on the learner's move is read before the reply comes in.
        if hit.comment != nil && !refuteMode {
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
        // The lesson's move, to compare mates against (cached, usually warm).
        let mainAfter = offTree && before != nil ? main.flatMap { analyse($0.fen) } : nil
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
        feedback = nil
        refutation = r
        if !(offTree && ask) { countMiss(hit) }
        guard ask, let before, let after else { return }
        engineTask = Task { [weak self] in
            do {
                let b = try await before.value
                let a = try await after.value
                guard let self, self.refutation?.serial == r.serial else { return }
                let lost = WinningChances.winningChancesLost(evalBefore: Double(b.cp), evalAfter: Double(a.cp))
                if offTree && lost <= Self.learnerAcceptLoss {
                    // Good too: show it, then the author's move (the player calls `retry`).
                    // A mate as fast as the lesson's says so.
                    let m = try? await mainAfter?.value
                    guard self.refutation?.serial == r.serial else { return }
                    let mine = Self.mateInAfter(a.cp)
                    let theirs = m.flatMap { Self.mateInAfter($0.cp) }
                    let mateIn = mine.flatMap { mine in theirs.flatMap { mine <= $0 ? mine : nil } }
                    var good = r
                    good.pending = false
                    good.good = true
                    self.refutation = good
                    self.feedback = .good(san: wrong.san, main: main?.san ?? wrong.san, mateIn: mateIn)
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
                if offTree { self.countMiss(nil) }
            } catch {
                guard let self else { return }
                self.evalCache[fromFen] = nil
                self.evalCache[wrong.fen] = nil
                guard self.refutation?.serial == r.serial else { return }
                self.refutation?.pending = false
                if offTree { self.countMiss(nil) }
            }
        }
    }

    private func countMiss(_ hit: LearnNode?) {
        missesHere += 1
        totalMisses += 1
        currentMissed = true
        let last = missesHere >= Self.missesBeforeAnswer
        feedback = hit.map { .covered(san: $0.san, last: last) } ?? .wrong(last: last)
        aside = nil
    }

    /// After a move lands: finish, wait for the learner, or schedule the reply.
    private func advance() {
        guard let chapter else { return }
        if childrenAt.isEmpty {
            phase = .done
            shapes = []
            if refuteMode && !hasNextRun { Self.subtreeIds(chapter.moves, skip: [], into: &revealed) }
            return
        }
        if ChessLogic.sideToMove(fen) == chapter.learnerSide {
            phase = .yourMove
            missesHere = 0
            clearDecision()
            // A sentence that names the move waits until it's been found.
            if refuteMode, let main = mainMove {
                held = notes.filter { Self.namesMove($0.text, main.san) }
                notes = notes.compactMap { n in
                    let text = Self.withoutMove(n.text, main.san)
                    return text.isEmpty ? nil : Note(text: text, ts: n.ts, fen: n.fen)
                }
            }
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
        revealed.insert(reply.id)
        clearNote()
        if refuteMode {
            shapes = reply.shapes ?? []
            notes += Self.noteOf(reply)
            if reply.comment != nil { momentsDone += 1 }
            advance()
            return
        }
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

    private func clearDecision() {
        feedback = nil
        hintLevel = 0
        currentMissed = false
    }

    private static func noteOf(_ n: LearnNode) -> [Note] {
        n.comment.map { [Note(text: $0, ts: n.ts, fen: n.fen)] } ?? []
    }

    /// `placeAfter`: where a chapter stands after `found` learner decisions
    /// (main moves, run by run): the place a lesson left halfway opens at. Nil
    /// once nothing is left.
    static func placeAfter(_ chapter: LearnChapter, _ runs: [LessonRun], found: Int)
        -> (runIndex: Int, path: [LearnNode], log: [DecisionLogEntry], notes: [Note])? {
        var log: [DecisionLogEntry] = []
        var left = found
        for (i, run) in runs.enumerated() {
            var path = run.path
            var notes = path.last.map(noteOf) ?? []
            var (fen, nodes) = LessonRuns.runStart(chapter, run)
            while let main = nodes.first {
                if ChessLogic.sideToMove(fen) == chapter.learnerSide {
                    if left == 0 { return (i, path, log, notes) }
                    left -= 1
                    log.append(DecisionLogEntry(path: path, result: .ok))
                    notes = []
                }
                notes += noteOf(main)
                path.append(main)
                fen = main.fen
                nodes = main.children
            }
        }
        return nil
    }

    /// SAN without the marks people leave out when they write ("Nxe5+" and "Ne5").
    private static func bareSan(_ s: String) -> String { s.filter { !"+#x=[]".contains($0) } }

    /// True when `text` names the move `san`.
    static func namesMove(_ text: String, _ san: String) -> Bool {
        let move = NSRegularExpression.escapedPattern(for: bareSan(san))
        return bareSan(text).range(of: "(^|[^A-Za-z0-9])\(move)(?![A-Za-z0-9])", options: .regularExpression) != nil
    }

    /// `withoutMove`: `text` without the sentences that name `san` ("" when nothing is left).
    static func withoutMove(_ text: String, _ san: String) -> String {
        guard namesMove(text, san) else { return text }
        return text.replacingOccurrences(of: "(?<=[.!?…])\\s+", with: "\u{0}", options: .regularExpression)
            .split(separator: "\u{0}").map(String.init)
            .filter { !namesMove($0, san) }
            .joined(separator: " ")
    }

    /// Every node of a subtree, skipping (with their subtrees) the ids in `skip`.
    private static func subtreeIds(_ nodes: [LearnNode], skip: Set<String>, into out: inout Set<String>) {
        for n in nodes where !skip.contains(n.id) {
            out.insert(n.id)
            subtreeIds(n.children, skip: skip, into: &out)
        }
    }

    /// First moves of the runs not started yet: their lines stay hidden until then.
    private var futureRunBranches: Set<String> {
        Set(runs.dropFirst(runIndex + 1).compactMap { $0.path.last?.id })
    }

    /// Hint shapes for the decision at hand: the piece, then the move.
    private static func hintShapes(_ uci: String, _ level: Int) -> [LearnShape] {
        switch level {
        case 0: []
        case 1: [LearnShape(orig: String(uci.prefix(2)), brush: "yellow")]
        default: [arrow(uci, "yellow")]
        }
    }

    /// Moves to mate from the position before a move, given the engine score
    /// after it (side to move = the side getting mated): mate in N maps to
    /// ±(10000 − N), so a mated side to move at −(10000 − k) was mated in k + 1.
    /// Nil when it's no mate. `mateInAfter` in src/state/learnDrillStore.ts.
    static func mateInAfter(_ cpAfter: Int) -> Int? {
        cpAfter <= -9000 ? 10000 + cpAfter + 1 : nil
    }

    /// A legal move off the tree that mates at once, as a node of its own.
    static func unwrittenMate(_ fen: String, _ uci: String, beside id: String) -> LearnNode? {
        guard let move = UCIMove(uci), let applied = ChessLogic.apply(move, to: fen), applied.isMate else { return nil }
        return LearnNode(id: "\(id)~\(uci)", san: applied.san, uci: uci, fen: applied.fen)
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
