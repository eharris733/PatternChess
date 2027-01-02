import Foundation
import Observation

/// The lesson player's state around the drill: which chapter, the lead-in
/// replay, a move line shown on the board (one quoted in a note, or a wrong
/// move's refutation), a move picked from the list, the clip, and where you
/// are. Ports the state of `LessonPlayer` (src/components/courses/LessonPlayer.tsx).
///
/// Everything but `study` is optional: with no `video` there is no clip to
/// watch; `ownNotes` is for PatternChess's own lessons.
@MainActor
@Observable
final class LessonPlayerModel {
    /// A move line on the board.
    struct Preview: Equatable {
        var line: CommentLines.Line
        var ply: Int
        /// Steps on by itself (false: holds at `ply`).
        var auto: Bool
        /// A wrong move's refutation (the drill resets once it has played).
        var refutation: Bool
    }

    /// A move tapped in the list: the board shows it until "Back to the lesson".
    enum Pick: Equatable { case node(LearnNode), lead(Int) }

    /// The clip the quotes' timestamps point into.
    struct Video: Equatable {
        var id: String
        var start: Double?
        var end: Double?
    }

    /// Where a lesson left halfway goes on (`courses.savePlace`).
    struct Place: Equatable, Sendable {
        var chapter: Int
        /// Moves found in that chapter.
        var moves: Int
        /// Moves found in the lesson.
        var found: Int
        var total: Int
        var videoAt: Double?
    }

    /// "Subscribe to Metal Eagle": the creator's channel.
    struct Subscribe: Equatable {
        var name: String
        var url: URL
    }

    enum Action: Equatable { case skip, closePreview, next, nextRun, nextChapter, hint, backToBoard }

    static let standardFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    /// The player's own delays; `fast` is for tests.
    struct Pace: Sendable {
        var leadInFirst = Duration.milliseconds(700)
        var leadInStep = Duration.milliseconds(380)
        var lineFirst = Duration.milliseconds(400)
        var lineStep = Duration.milliseconds(650)
        /// A wrong move's refutation plays quickly.
        var refuteStep = Duration.milliseconds(420)
        /// How long a wrong move stays before the position resets by itself.
        var resetAfter = Duration.milliseconds(1100)
        /// Another good move: time to read which one the creator plays.
        var goodToo = Duration.milliseconds(1900)
        /// After a refutation line has played out.
        var resetAfterLine = Duration.milliseconds(1300)
        static let live = Pace()
        static let fast = Pace(leadInFirst: .zero, leadInStep: .zero, lineFirst: .zero, lineStep: .zero, refuteStep: .zero,
                               resetAfter: .zero, goodToo: .zero, resetAfterLine: .zero)
    }

    let study: LearnStudy
    let drill: LessonDrill
    let video: Video?
    let videoController = YouTubeController()
    /// Label of the last chapter's button.
    var finishLabel: String
    /// Play a wrong move's refutation by itself (`profiles.autoplay_refutation`).
    var autoplay: Bool
    /// The notes are PatternChess's own words (no quote marks, no name under them).
    let ownNotes: Bool
    let subscribe: Subscribe?
    /// The last chapter's button.
    var onFinish: () -> Void = {}
    /// The last chapter's last move is played (before any button).
    var onLastMove: () -> Void = {}
    /// A chapter was finished (its index), each time.
    var onChapterComplete: (Int) -> Void = { _ in }
    /// The place after every move found (never while replaying missed ones).
    var onPlace: (Place) -> Void = { _ in }
    var onSubscribe: () -> Void = {}

    private(set) var index: Int
    /// The furthest chapter opened: the ones up to it are open in the list.
    private(set) var reached: Int
    private(set) var finished: Set<Int>
    /// Plies of the chapter's lead-in shown so far; nil once the drill runs.
    private(set) var leadPly: Int?
    private(set) var preview: Preview?
    private(set) var pick: Pick?
    private(set) var videoOpen = false
    private(set) var movesOpen = false
    /// Moves to find per chapter.
    let decisions: [Int]
    /// Every timestamp in the lesson: the video timeline's markers.
    let marks: [Double]

    private let pace: Pace
    private var leadTask: Task<Void, Never>?
    private var previewTask: Task<Void, Never>?
    private var resetTask: Task<Void, Never>?
    private var videoTask: Task<Void, Never>?
    private var lastNoteKey = ""
    private var lastPathKey = ""
    private var lastRefutation: LessonDrill.Refutation?
    private var lastFound: Int?
    private var lastOver = false
    private var lastMoment: Double?
    /// The last moment the lesson was at (notes come and go; the clip stays there).
    private(set) var videoAt: Double?
    /// Where the clip was left.
    private(set) var videoLeftAt: Double?
    private var resumeMoves: Int
    private var place: (chapter: Int, moves: Int, found: Int)

    init(study: LearnStudy, video: Video?, finishLabel: String, autoplay: Bool,
         engine: (any LessonEngine)? = StockfishLessonEngine(), timing: LessonDrill.Timing = .live,
         pace: Pace = .live, ownNotes: Bool = false, initialPlace: Place? = nil, subscribe: Subscribe? = nil) {
        self.study = study
        self.video = video
        self.finishLabel = finishLabel
        self.autoplay = autoplay
        self.pace = pace
        self.ownNotes = ownNotes
        self.subscribe = subscribe
        drill = LessonDrill(timing: timing, engine: engine)
        decisions = study.chapterData.map(LessonRuns.chapterDecisions)
        marks = LessonCopy.marks(study.chapterData)
        let first = min(max(0, initialPlace?.chapter ?? 0), max(0, study.chapterData.count - 1))
        index = first
        reached = first
        finished = initialPlace == nil ? [] : Set(0..<first)
        resumeMoves = initialPlace?.moves ?? 0
        videoLeftAt = initialPlace?.videoAt
        place = (first, initialPlace?.moves ?? 0, initialPlace?.found ?? 0)
    }

    var chapters: [LearnChapter] { study.chapterData }
    var chapter: LearnChapter { chapters[index] }
    var leadIn: [LineMove] { chapter.leadIn ?? [] }
    var isLast: Bool { index + 1 >= chapters.count }
    var onChapter: Bool { drill.chapter?.id == chapter.id }
    var hasNextRun: Bool { onChapter && drill.review == nil && drill.hasNextRun }
    var chapterOver: Bool { onChapter && drill.phase == .done && !hasNextRun }
    /// Moves to find in the lesson.
    var total: Int { decisions.reduce(0, +) }
    /// A line or a picked move is on the board (not a wrong move's refutation).
    var previewing: Bool { pick != nil || (preview.map { !$0.refutation } ?? false) }
    var missedCount: Int { chapterOver ? drill.missedToReplay.count : 0 }

    // MARK: Lifecycle

    func begin() {
        guard drill.chapter == nil, leadPly == nil else { return }
        startChapter(found: resumeMoves)
        resumeMoves = 0
    }

    /// The screen is going away.
    func stop() {
        closeVideo()
        [leadTask, previewTask, resetTask].forEach { $0?.cancel() }
        drill.reset()
        drill.engine = nil
    }

    func startChapter(found: Int = 0) {
        setPreview(nil)
        pick = nil
        resetTask?.cancel()
        leadTask?.cancel()
        // Back where you left off: no setting up again.
        if leadIn.isEmpty || found > 0 {
            leadPly = nil
            drill.start(chapter, runs: true, refute: true, found: found)
            return
        }
        drill.reset()
        leadPly = 0
        let count = leadIn.count
        leadTask = Task { [weak self, pace] in
            try? await Task.sleep(for: pace.leadInFirst)
            while let self, !Task.isCancelled, let ply = self.leadPly {
                if ply >= count {
                    self.skipLeadIn()
                    return
                }
                self.leadPly = ply + 1
                try? await Task.sleep(for: pace.leadInStep)
            }
        }
    }

    func skipLeadIn() {
        guard leadPly != nil else { return }
        leadTask?.cancel()
        leadPly = nil
        drill.start(chapter, runs: true, refute: true)
    }

    func restart() { startChapter() }

    func goToChapter(_ i: Int) {
        guard chapters.indices.contains(i) else { return }
        index = i
        reached = max(reached, i)
        startChapter()
    }

    /// Done with a line: the chapter's next line (an opponent sideline), else the next chapter.
    func afterDone() {
        if hasNextRun {
            drill.nextRun()
        } else if isLast {
            onFinish()
        } else {
            goToChapter(index + 1)
        }
    }

    /// What the one button does now, and its label.
    var primary: (action: Action, title: String)? {
        if videoOpen { return (.backToBoard, LessonCopy.backToBoard) }
        if previewing { return (.closePreview, LessonCopy.backToLesson) }
        if leadPly != nil { return (.skip, LessonCopy.skip) }
        switch drill.phase {
        case .done:
            if hasNextRun { return (.nextRun, LessonCopy.nextLine) }
            return (.nextChapter, isLast ? finishLabel : LessonCopy.nextChapter)
        case .explain: return (.next, "Continue")
        case .answer: return nil
        default: return (.hint, LessonCopy.hint)
        }
    }

    var canHint: Bool { drill.phase == .yourMove && drill.hintLevel < 2 }

    func perform(_ action: Action) {
        switch action {
        case .skip: skipLeadIn()
        case .closePreview: backToLesson()
        case .next: drill.next()
        case .nextRun, .nextChapter: afterDone()
        case .hint: drill.hint()
        case .backToBoard: closeVideo()
        }
    }

    // MARK: Lines and moves on the board

    func showLine(_ line: CommentLines.Line) {
        pick = nil
        setPreview(Preview(line: line, ply: 0, auto: true, refutation: false))
    }

    func show(_ p: Pick) {
        if preview?.refutation != true { setPreview(nil) }
        pick = p
        if case .node(let n) = p, let ts = n.ts { moveVideo(ts) }
    }

    func toggleMoves() { if movesOpen { backToLesson() } else { movesOpen = true } }

    func backToLesson() {
        movesOpen = false
        pick = nil
        if preview?.refutation != true { setPreview(nil) }
    }

    private func setPreview(_ p: Preview?) {
        previewTask?.cancel()
        preview = p
        guard let p, p.auto, p.ply < p.line.moves.count else {
            if p?.refutation == true { resetSoon() }
            return
        }
        previewTask = Task { [weak self, pace] in
            while !Task.isCancelled {
                try? await Task.sleep(for: self?.preview?.ply == 0 ? pace.lineFirst : p.refutation ? pace.refuteStep : pace.lineStep)
                guard let self, !Task.isCancelled, var cur = self.preview, cur.ply < cur.line.moves.count else { return }
                cur.ply += 1
                self.preview = cur
                if cur.ply >= cur.line.moves.count {
                    if cur.refutation { self.resetSoon() }
                    return
                }
            }
        }
    }

    /// A wrong move was shown (and its line played): the position resets by itself.
    private func resetSoon() {
        resetTask?.cancel()
        guard let r = drill.refutation, !r.pending else { return }
        let wait = r.good ? pace.goodToo : !r.moves.isEmpty && autoplay ? pace.resetAfterLine : pace.resetAfter
        resetTask = Task { [weak self] in
            try? await Task.sleep(for: wait)
            guard let self, !Task.isCancelled, self.drill.refutation == r else { return }
            self.drill.retry()
            self.sync()
        }
    }

    /// Call when the drill changes: a new note or move ends any line shown, a
    /// wrong move plays its refutation, and the place is kept.
    func sync() {
        let pathKey = "\(drill.runIndex)|\(drill.review?.log.count ?? -1)|\(drill.path.map(\.id).joined(separator: ","))"
        let noteKey = "\(drill.message ?? "")|\(pathKey)"
        if noteKey != lastNoteKey {
            lastNoteKey = noteKey
            if preview != nil { setPreview(nil) }
        }
        if pathKey != lastPathKey {
            lastPathKey = pathKey
            pick = nil
            keptRefutation = nil
        }
        let r = drill.phase == .refute ? drill.refutation : nil
        if let text = r.flatMap({ $0.good ? nil : $0.engineText }) { keptRefutation = text }
        if r != lastRefutation {
            lastRefutation = r
            if let r {
                // The setting is read once per refutation, not re-applied when it changes.
                setPreview(Preview(line: CommentLines.Line(fen: r.fromFen, moves: [r.wrong] + r.moves), ply: 1,
                                   auto: !r.pending && autoplay && !r.moves.isEmpty, refutation: true))
            } else if preview?.refutation == true {
                setPreview(nil)
            }
        }
        if let ts = moment, ts != lastMoment { moveVideo(ts) }
        lastMoment = moment
        keepPlace()
        if chapterOver != lastOver {
            lastOver = chapterOver
            if chapterOver {
                finished.insert(index)
                onChapterComplete(index)
                if isLast { onLastMove() }
            }
        }
    }

    /// Changes whenever `sync` has something to do.
    var syncKey: String {
        let r = drill.refutation
        return "\(index)|\(drill.chapter?.id ?? "")|\(drill.phase.rawValue)|\(drill.message ?? "")|\(drill.path.count)|\(drill.path.last?.id ?? "")|\(drill.runIndex)|\(drill.decisionLog.count)|\(drill.review?.log.count ?? -1)|\(r?.serial ?? -1)|\(r?.pending ?? false)|\(r?.good ?? false)|\(r?.moves.count ?? 0)|\(moment ?? -1)"
    }

    private func keepPlace() {
        let found = onChapter && drill.review == nil ? drill.decisionLog.count : nil
        guard found != lastFound else { return }
        lastFound = found
        guard let found, found > 0 else { return }
        let before = decisions[..<index].reduce(0, +)
        let over = found >= decisions[index] && index + 1 < decisions.count
        place = (over ? index + 1 : index, over ? 0 : found, before + found)
        reportPlace()
    }

    private func reportPlace() {
        onPlace(Place(chapter: place.chapter, moves: place.moves, found: place.found, total: max(1, total), videoAt: videoLeftAt))
    }

    // MARK: The clip

    /// The moment of the video the drill is at.
    var moment: Double? { drill.messageTs ?? drill.notes.last { $0.ts != nil }?.ts }

    /// A new moment moves a paused clip to it; one that's playing is left alone.
    private func moveVideo(_ ts: Double) {
        videoAt = ts
        if videoOpen, videoController.started, !videoController.playing { videoController.seek(to: ts, play: false) }
    }

    /// Opens the clip and plays it: from a quote's moment, else where it was
    /// left, else the moment the board is at.
    func openVideo(at ts: Double? = nil) {
        guard let video else { return }
        videoOpen = true
        // The page loads with the panel: the seek waits until the player is ready.
        _ = videoController.view(videoId: video.id, start: video.start, end: video.end)
        videoController.seek(to: ts ?? videoLeftAt ?? videoAt ?? video.start ?? 0)
        videoTask?.cancel()
        videoTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                guard !Task.isCancelled else { return }
                self?.readVideo()
            }
        }
    }

    func closeVideo() {
        guard videoOpen else { return }
        videoTask?.cancel()
        readVideo()
        videoController.pause()
        videoOpen = false
    }

    /// Remembers where the clip is.
    private func readVideo() {
        guard videoController.started, let now = videoController.currentTime else { return }
        let at = now.rounded(.down)
        if let left = videoLeftAt, abs(at - left) < 1 { return }
        videoLeftAt = at
        reportPlace()
    }

    /// The public seek (a quote's timestamp).
    func seekVideo(_ seconds: Double) { openVideo(at: seconds) }

    // MARK: Board

    var boardFen: String {
        switch pick {
        case .lead(let i): return leadIn[i].fen
        case .node(let n): return n.fen
        case nil: break
        }
        if let ply = leadPly { return ply == 0 ? Self.standardFen : leadIn[min(ply, leadIn.count) - 1].fen }
        if let p = preview { return p.ply > 0 ? p.line.moves[p.ply - 1].fen : p.line.fen }
        return drill.chapter == nil ? chapter.startFen : drill.fen
    }

    var boardLastMove: UCIMove? {
        switch pick {
        case .lead(let i): return UCIMove(leadIn[i].uci)
        case .node(let n): return UCIMove(n.uci)
        case nil: break
        }
        if let ply = leadPly { return ply == 0 ? nil : UCIMove(leadIn[min(ply, leadIn.count) - 1].uci) }
        if let p = preview { return p.ply > 0 ? UCIMove(p.line.moves[p.ply - 1].uci) : nil }
        return drill.path.last.flatMap { UCIMove($0.uci) }
    }

    var boardMovable: Bool { pick == nil && leadPly == nil && preview == nil && drill.phase == .yourMove }

    var shapes: [LearnShape] {
        if case .node(let n) = pick { return n.shapes ?? [] }
        return pick != nil || leadPly != nil || preview != nil ? [] : drill.shapes
    }

    // MARK: What the panel says

    /// One segment per move to find; the one at hand turns red with its first miss.
    var segments: (results: [Bool], total: Int, current: Bool) {
        let log = onChapter ? (drill.review?.log ?? drill.decisionLog.map(\.result)) : []
        let toFind = (onChapter ? drill.review?.queue.count : nil) ?? max(decisions[index], log.count)
        let missedNow = onChapter && drill.currentMissed && log.count < toFind
        return (log.map { $0 == .ok } + (missedNow ? [false] : []), toFind, onChapter && !missedNow && drill.phase != .done)
    }

    /// "Line 2 of 3 · Instead: 4...Nd7".
    var lineLabel: String? {
        guard onChapter, drill.review == nil, drill.runs.count > 1, pick == nil else { return nil }
        var s = LessonCopy.lineOf(drill.runIndex + 1, drill.runs.count)
        if let last = drill.runs[drill.runIndex].path.last {
            s += " · " + LessonCopy.instead(LessonCopy.moveLabel(last.san, fenAfter: last.fen))
        }
        return s
    }

    /// What was said: the creator's (or an engine's) notes on what's on the board.
    var said: [LessonDrill.Note] {
        switch pick {
        case .lead(let i):
            // The last lead-in move is the chapter's start: its intro, when it has one.
            guard i == leadIn.count - 1, let intro = chapter.intro else { return [] }
            return [.init(text: intro, ts: chapter.introTs, fen: chapter.startFen)]
        case .node(let n):
            return n.comment.map { [.init(text: $0, ts: n.ts, fen: n.fen)] } ?? []
        case nil: break
        }
        guard leadPly == nil, drill.phase != .replay || drill.review != nil else { return [] }
        if drill.phase != .done, let message = drill.message {
            switch drill.feedback {
            case .covered, .good: return [.init(text: message, ts: drill.messageTs, fen: drill.messageFen ?? drill.fen)]
            default: break
            }
            if drill.phase == .explain { return [.init(text: message, ts: drill.messageTs, fen: drill.messageFen ?? drill.fen)] }
        }
        return drill.notes
    }

    /// The last wrong move's sentence, while the same move is being tried again.
    private var keptRefutation: String? = nil

    /// The refutation in one sentence ("Black wins the queen.").
    var refutationSentence: String? {
        guard pick == nil else { return nil }
        if drill.phase == .refute { return drill.refutation.flatMap { $0.good ? nil : $0.engineText } }
        // It stays up until the next move: it's what the retry needs.
        return drill.phase == .yourMove ? keptRefutation : nil
    }

    /// Where the drill stands: the panel's last row.
    var standing: (text: String, miss: Bool) {
        switch pick {
        case .lead(let i): return (LessonCopy.moveLabel(leadIn[i].san, fenAfter: leadIn[i].fen), false)
        case .node(let n): return (LessonCopy.moveLabel(n.san, fenAfter: n.fen), false)
        case nil: break
        }
        if leadPly != nil { return (LessonCopy.settingUp, false) }
        if drill.phase == .replay, drill.review == nil { return (LessonCopy.settingUpLine, false) }
        if drill.phase == .done {
            return (hasNextRun ? LessonCopy.lineDone : drill.review != nil ? LessonCopy.replayDone : LessonCopy.chapterDone(index + 1), false)
        }
        if drill.phase == .refute, drill.refutation?.pending == true { return (LessonCopy.checking, false) }
        if let f = drill.feedback {
            return (LessonCopy.feedback(f, name: study.source.map { $0.speaker ?? $0.channel }), LessonCopy.isMiss(f))
        }
        let side = chapter.learnerSide
        return (LessonCopy.toPlay(drill.phase == .opponent ? side.opposite : side), false)
    }

    /// Positions a quoted line may start from, most specific first.
    var lineStarts: [String] {
        var out: [String] = []
        if let f = drill.messageFen { out.append(f) }
        out.append(drill.chapter == nil ? chapter.startFen : drill.fen)
        out += drill.path.map(\.fen).reversed()
        out.append(chapter.startFen)
        out += leadIn.map(\.fen).reversed()
        out.append(Self.standardFen)
        return out
    }

    /// A note, split into prose and tappable move lines.
    func noteSegments(_ note: LessonDrill.Note) -> [CommentLines.Segment] {
        CommentLines.split(LessonCopy.plainNote(note.text), candidates: [note.fen] + lineStarts)
    }

    /// The move list: what has been played, with a hole for the move to find.
    var moveItems: [LessonMoveList.Item] {
        LessonMoveList.items(chapter.moves, startFen: chapter.startFen, revealed: onChapter ? drill.revealed : [], holeAt: holeAt)
    }

    private var holeAt: String? {
        guard onChapter, [.yourMove, .refute, .answer].contains(drill.phase) else { return nil }
        return drill.path.last?.id ?? "root"
    }

    /// The move the board is at: a node's id, or "lead-<i>".
    var selectedMove: String? {
        switch pick {
        case .node(let n): return n.id
        case .lead(let i): return "lead-\(i)"
        case nil: break
        }
        if let ply = leadPly { return ply > 0 ? "lead-\(ply - 1)" : nil }
        guard onChapter, holeAt == nil else { return nil }
        return drill.path.last?.id ?? (leadIn.isEmpty ? nil : "lead-\(leadIn.count - 1)")
    }
}
