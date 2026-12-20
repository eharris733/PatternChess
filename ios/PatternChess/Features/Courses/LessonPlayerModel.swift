import Foundation
import Observation

/// The lesson player's state around the drill: which chapter, the lead-in
/// replay, a move line shown on the board (one quoted in a note, or a wrong
/// move's refutation), progress and the main button. Ports the state of
/// `LessonPlayer` (src/components/courses/LessonPlayer.tsx).
@MainActor
@Observable
final class LessonPlayerModel {
    /// A move line on the board.
    struct Preview: Equatable {
        var line: CommentLines.Line
        var ply: Int
        /// Steps on by itself (false: holds at `ply`).
        var auto: Bool
        /// A wrong move's refutation (closed by Try again, not "Back to the lesson").
        var refutation: Bool
    }

    /// The clip the quotes' timestamps point into.
    struct Video: Equatable {
        var id: String
        var start: Double?
        var end: Double?
    }

    enum Action: Equatable { case skip, retry, closePreview, next, afterDone }

    static let standardFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    static let leadInFirst: Duration = .milliseconds(700)
    static let leadInStep: Duration = .milliseconds(380)
    static let lineFirst: Duration = .milliseconds(400)
    static let lineStep: Duration = .milliseconds(650)

    let study: LearnStudy
    let drill: LessonDrill
    let video: Video?
    let videoController = YouTubeController()
    /// Label of the last chapter's button.
    var finishLabel: String
    /// Play a wrong move's refutation by itself (`profiles.autoplay_refutation`).
    var autoplay: Bool
    var onFinish: () -> Void = {}

    private(set) var index = 0
    /// Plies of the chapter's lead-in shown so far; nil once the drill runs.
    private(set) var leadPly: Int?
    private(set) var preview: Preview?
    let perChapter: [Int]

    private var leadTask: Task<Void, Never>?
    private var previewTask: Task<Void, Never>?
    private var lastNoteKey = ""
    private var lastRefutation: LessonDrill.Refutation?

    init(study: LearnStudy, video: Video?, finishLabel: String, autoplay: Bool,
         engine: (any LessonEngine)? = StockfishLessonEngine(), timing: LessonDrill.Timing = .live) {
        self.study = study
        self.video = video
        self.finishLabel = finishLabel
        self.autoplay = autoplay
        drill = LessonDrill(timing: timing, engine: engine)
        perChapter = study.chapterData.map { LessonDrill.countChapterMoments($0, withRuns: true) }
    }

    var chapters: [LearnChapter] { study.chapterData }
    var chapter: LearnChapter { chapters[index] }
    var leadIn: [LineMove] { chapter.leadIn ?? [] }
    var isLast: Bool { index + 1 >= chapters.count }
    var onChapter: Bool { drill.chapter?.id == chapter.id }
    var hasNextRun: Bool { onChapter && drill.hasNextRun }

    // MARK: Lifecycle

    func begin() {
        guard drill.chapter == nil, leadPly == nil else { return }
        startChapter()
    }

    func stop() {
        leadTask?.cancel()
        previewTask?.cancel()
        drill.reset()
        drill.engine = nil
        videoController.pause()
    }

    func startChapter() {
        setPreview(nil)
        leadTask?.cancel()
        if leadIn.isEmpty {
            leadPly = nil
            drill.start(chapter, runs: true, refute: true)
            return
        }
        drill.reset()
        leadPly = 0
        let count = leadIn.count
        leadTask = Task { [weak self] in
            try? await Task.sleep(for: Self.leadInFirst)
            while let self, !Task.isCancelled, let ply = self.leadPly {
                if ply >= count {
                    self.finishLeadIn()
                    return
                }
                self.leadPly = ply + 1
                try? await Task.sleep(for: Self.leadInStep)
            }
        }
    }

    func skipLeadIn() {
        guard leadPly != nil else { return }
        finishLeadIn()
    }

    private func finishLeadIn() {
        leadTask?.cancel()
        leadPly = nil
        drill.start(chapter, runs: true, refute: true)
    }

    func restart() { startChapter() }

    /// Done with a line: the chapter's next line (an opponent sideline), else the next chapter.
    func afterDone() {
        if hasNextRun {
            drill.nextRun()
        } else if isLast {
            onFinish()
        } else {
            index += 1
            startChapter()
        }
    }

    /// What the main button does now (Space/Enter on the web), and its label.
    var primary: (action: Action, title: String)? {
        if leadPly != nil { return (.skip, "Skip") }
        if drill.phase == .refute { return (.retry, "Try again") }
        if preview != nil { return (.closePreview, "Back to the lesson") }
        if drill.phase == .explain { return (.next, "Continue") }
        if drill.phase == .done { return (.afterDone, hasNextRun ? "Next line" : isLast ? finishLabel : "Next chapter") }
        return nil
    }

    /// "Replay" beside the main button: a line on the board that has finished playing.
    var canReplay: Bool {
        guard let preview, !preview.line.moves.isEmpty else { return false }
        if drill.phase == .refute { return !(drill.refutation?.pending ?? true) && !(drill.refutation?.moves.isEmpty ?? true) }
        return true
    }

    func perform(_ action: Action) {
        switch action {
        case .skip: skipLeadIn()
        case .retry: drill.retry()
        case .closePreview: setPreview(nil)
        case .next: drill.next()
        case .afterDone: afterDone()
        }
    }

    // MARK: Lines on the board

    func showLine(_ line: CommentLines.Line) {
        setPreview(Preview(line: line, ply: 0, auto: true, refutation: false))
    }

    func replay() {
        guard let p = preview else { return }
        setPreview(Preview(line: p.line, ply: 0, auto: true, refutation: p.refutation))
    }

    private func setPreview(_ p: Preview?) {
        previewTask?.cancel()
        preview = p
        guard let p, p.auto, p.ply < p.line.moves.count else { return }
        previewTask = Task { [weak self] in
            var first = p.ply == 0
            while !Task.isCancelled {
                try? await Task.sleep(for: first ? Self.lineFirst : Self.lineStep)
                first = false
                guard let self, !Task.isCancelled, var cur = self.preview, cur.ply < cur.line.moves.count else { return }
                cur.ply += 1
                self.preview = cur
                if cur.ply >= cur.line.moves.count { return }
            }
        }
    }

    /// Call when the drill changes: a new note or move ends any line shown; a
    /// wrong move plays its refutation (held on the wrong move with autoplay off).
    func sync() {
        let noteKey = "\(drill.message ?? "")|\(drill.path.map(\.id).joined(separator: ","))"
        if noteKey != lastNoteKey {
            lastNoteKey = noteKey
            if preview != nil { setPreview(nil) }
        }
        let r = drill.phase == .refute ? drill.refutation : nil
        guard r != lastRefutation else { return }
        lastRefutation = r
        if let r {
            setPreview(Preview(line: CommentLines.Line(fen: r.fromFen, moves: [r.wrong] + r.moves), ply: 1,
                               auto: !r.pending && autoplay && !r.moves.isEmpty, refutation: true))
        } else if preview?.refutation == true {
            setPreview(nil)
        }
    }

    /// Changes whenever `sync` has something to do.
    var syncKey: String {
        let r = drill.refutation
        return "\(drill.phase.rawValue)|\(drill.message ?? "")|\(drill.path.count)|\(drill.path.last?.id ?? "")|\(r?.serial ?? -1)|\(r?.pending ?? false)|\(r?.moves.count ?? 0)"
    }

    // MARK: Board

    var boardFen: String {
        if let ply = leadPly { return ply == 0 ? Self.standardFen : leadIn[min(ply, leadIn.count) - 1].fen }
        if let p = preview { return p.ply > 0 ? p.line.moves[p.ply - 1].fen : p.line.fen }
        return drill.chapter == nil ? chapter.startFen : drill.fen
    }

    var boardLastMove: UCIMove? {
        if let ply = leadPly { return ply == 0 ? nil : UCIMove(leadIn[min(ply, leadIn.count) - 1].uci) }
        if let p = preview { return p.ply > 0 ? UCIMove(p.line.moves[p.ply - 1].uci) : nil }
        return drill.path.last.flatMap { UCIMove($0.uci) }
    }

    var boardMovable: Bool { leadPly == nil && preview == nil && drill.phase == .yourMove }

    var shapes: [LearnShape] { leadPly != nil || preview != nil ? [] : drill.shapes }

    // MARK: Text

    /// "Moment N of M" across every chapter.
    var progress: (done: Int, total: Int) {
        let here = onChapter ? drill.momentsTotal : (perChapter[index])
        let total = perChapter.reduce(0, +) - perChapter[index] + here
        let before = perChapter[..<index].reduce(0, +)
        return (before + min(here, onChapter ? drill.momentsDone : 0), total)
    }

    var momentLabel: String {
        let p = progress
        return "Moment \(min(p.total, p.done + 1)) of \(p.total)"
    }

    var chapterLabel: String {
        var s = "Chapter \(index + 1) of \(chapters.count)"
        if onChapter, drill.runs.count > 1 { s += " · Line \(drill.runIndex + 1) of \(drill.runs.count)" }
        return s
    }

    /// "Instead: 4... Nd7" on a sideline run.
    var branchLabel: String? {
        guard onChapter, drill.runIndex > 0, leadPly == nil, let last = drill.runs[drill.runIndex].path.last else { return nil }
        let path = drill.runs[drill.runIndex].path
        let from = path.count >= 2 ? path[path.count - 2].fen : chapter.startFen
        return "Instead: " + ChessLogic.numbered([last.san], from: from)
    }

    enum StatusTone { case plain, correct, wrong }

    var status: (text: String, tone: StatusTone)? {
        if !leadIn.isEmpty, leadPly != nil { return ("Setting up the position", .plain) }
        switch drill.phase {
        case .replay: return ("Setting up the next line", .plain)
        case .done: return (hasNextRun ? "Line complete." : "Chapter complete.", .correct)
        case .opponent: return ("Opponent is replying…", .plain)
        case .refute: return (drill.refutation?.pending == true ? "Checking the move…" : "Not the move here.", .wrong)
        case .explain: return nil
        case .idle, .yourMove: return ("Your move as \(chapter.learnerSide.label).", .plain)
        }
    }

    /// The lead-in so far, numbered ("1. e4 e6 2. d4").
    var leadInText: String {
        let shown = leadIn.prefix(max(1, leadPly ?? 0)).map(\.san)
        return ChessLogic.numbered(Array(shown), from: Self.standardFen)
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

    /// The note, split into prose and tappable move lines.
    var messageSegments: [CommentLines.Segment] {
        guard let m = drill.message else { return [] }
        return CommentLines.split(m, candidates: lineStarts)
    }

    /// The wrong move and its reply line, numbered.
    var refutationText: String? {
        guard let r = drill.refutation, !r.moves.isEmpty else { return nil }
        return ChessLogic.numbered([r.wrong.san] + r.moves.map(\.san), from: r.fromFen)
    }

    var previewText: String? {
        guard let p = preview, !p.refutation else { return nil }
        return ChessLogic.numbered(p.line.moves.map(\.san), from: p.line.fen)
    }

    func seekVideo(_ seconds: Double) { videoController.seek(to: seconds) }
}
