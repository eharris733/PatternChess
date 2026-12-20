import Foundation

/// A drawn shape on a study move: an arrow (`dest` set) or a circled square.
/// chessground's `DrawShape` as `npm run learn:sync` stores it (`%cal` / `%csl`).
struct LearnShape: Codable, Hashable, Sendable {
    var orig: String
    var dest: String?
    /// `green` | `red` | `blue` | `yellow`.
    var brush: String

    init(orig: String, dest: String? = nil, brush: String) {
        self.orig = orig
        self.dest = dest
        self.brush = brush
    }
}

/// One move in a lesson's variation tree; `children[0]` continues the main
/// line. Ports `LearnNode` (src/models/learn.ts).
struct LearnNode: Codable, Hashable, Sendable {
    /// Stable path id within the chapter ("n12").
    var id: String
    var san: String
    var uci: String
    /// Position after this move.
    var fen: String
    /// The note after the move (a creator quote when `ts` is set).
    var comment: String?
    var shapes: [LearnShape]?
    /// Numeric Annotation Glyphs ($2 = ?, $4 = ??, $6 = ?!).
    var nags: [Int]?
    /// Seconds into the source video this moment comes from (`[%ts m:ss]`).
    var ts: Double?
    var children: [LearnNode]

    init(id: String, san: String, uci: String, fen: String, comment: String? = nil,
         shapes: [LearnShape]? = nil, nags: [Int]? = nil, ts: Double? = nil, children: [LearnNode] = []) {
        self.id = id
        self.san = san
        self.uci = uci
        self.fen = fen
        self.comment = comment
        self.shapes = shapes
        self.nags = nags
        self.ts = ts
        self.children = children
    }

    var line: LineMove { LineMove(san: san, uci: uci, fen: fen) }
}

/// A move with the position after it (lead-ins, refutations, quoted lines).
struct LineMove: Codable, Hashable, Sendable {
    var san: String
    var uci: String
    var fen: String
}

/// One chapter of a lesson. Ports `LearnChapter` (src/models/learn.ts).
struct LearnChapter: Codable, Hashable, Sendable, Identifiable {
    var id: String
    var name: String
    /// `white` | `black`: the learner's side.
    var orientation: String
    var startFen: String
    /// The note on the start position, before any move.
    var intro: String?
    var introShapes: [LearnShape]?
    var introTs: Double?
    /// Moves from the initial position that reach `startFen`, autoplayed first.
    var leadIn: [LineMove]?
    /// First moves from the start position; `[0]` is the main line.
    var moves: [LearnNode]

    init(id: String, name: String, orientation: String, startFen: String, intro: String? = nil,
         introShapes: [LearnShape]? = nil, introTs: Double? = nil, leadIn: [LineMove]? = nil, moves: [LearnNode]) {
        self.id = id
        self.name = name
        self.orientation = orientation
        self.startFen = startFen
        self.intro = intro
        self.introShapes = introShapes
        self.introTs = introTs
        self.leadIn = leadIn
        self.moves = moves
    }

    var learnerSide: BoardSide { orientation == "black" ? .black : .white }
}

/// The YouTube video a lesson was built from (`LearnStudyMeta.source`).
struct LearnSource: Codable, Hashable, Sendable {
    var kind: String?
    var url: String
    var channel: String
    var channelUrl: String
    var title: String
    /// How the player attributes the creator's quotes ("Metal Eagle"); defaults to `channel`.
    var speaker: String?
}

/// A built lesson (`LearnStudy`): what `courses.dayContent` returns as
/// `lessonStudy`, and what src/generated/course-lessons/<slug>.json holds.
struct LearnStudy: Codable, Hashable, Sendable {
    var slug: String
    var title: String
    var author: String
    var source: LearnSource?
    var chapterData: [LearnChapter]

    /// Who the quotes are from: `source.speaker`, else the channel, else the author.
    var speaker: String { source?.speaker ?? source?.channel ?? author }
}

enum LearnNAG {
    /// `BAD_MOVE_NAGS`: ?, ??, ?! — a drill never accepts these as alternatives.
    static let badMove: Set<Int> = [2, 4, 6]

    static func isBad(_ node: LearnNode) -> Bool { (node.nags ?? []).contains { badMove.contains($0) } }
}

enum YouTube {
    /// The 11-character id from a watch / youtu.be URL (`youtubeIdFromUrl`).
    static func id(fromURL string: String) -> String? {
        guard let comps = URLComponents(string: string) else { return nil }
        if let v = comps.queryItems?.first(where: { $0.name == "v" })?.value { return v }
        if comps.host == "youtu.be" { return String(comps.path.dropFirst()) }
        return nil
    }

    /// The watch URL, starting at `start` seconds (`youtubeWatchUrl`).
    static func watchURL(_ id: String, start: Double? = nil) -> URL {
        var s = "https://www.youtube.com/watch?v=\(id)"
        if let start, start >= 1 { s += "&t=\(Int(start))s" }
        return URL(string: s)!
    }

    /// YouTube's still for a video (`sddefault`, `hqdefault`, `mqdefault`).
    static func thumbnailURL(_ id: String, quality: String) -> URL? {
        URL(string: "https://i.ytimg.com/vi/\(id)/\(quality).jpg")
    }

    /// "m:ss" for a moment in the video.
    static func clock(_ seconds: Double) -> String {
        let s = Int(seconds)
        return "\(s / 60):" + String(format: "%02d", s % 60)
    }
}
