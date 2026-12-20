import Foundation

/// A course from `courses.catalog`: a creator's YouTube video cut into daily
/// lessons, matched to the player's games. Ports `Course` (src/lib/courseCatalog.ts).
struct Course: Codable, Hashable, Sendable, Identifiable {
    struct Topic: Codable, Hashable, Sendable {
        /// `opening` | `motif` | `phase`.
        var type: String
        /// Opening families / motif ids / phases; the first is the main one.
        var keys: [String]
        /// The side an opening course teaches (`white` | `black`); nil = both.
        var color: String?
        /// Narrows an endgame course to one material family.
        var endgameType: String?
    }

    struct Creator: Codable, Hashable, Sendable {
        var name: String
        var channelUrl: String
    }

    struct Video: Codable, Hashable, Sendable {
        var title: String
        var views: String?
    }

    /// One day: free days carry the clip and lesson slug; later days only the title (`locked`).
    struct Day: Codable, Hashable, Sendable {
        var day: Int
        var title: String
        var locked: Bool?
        var youtubeId: String?
        var start: Double?
        var end: Double?
        var takeaway: String?
        var lesson: String?
    }

    var slug: String
    var title: String
    var summary: String
    var topic: Topic
    var creator: Creator
    var video: Video?
    var days: [Day]

    var id: String { slug }

    /// `courseThumbnailVideo`: the first lesson's video (free days carry a youtubeId).
    var thumbnailVideo: String? { days.first { $0.youtubeId != nil }?.youtubeId }

    /// `courseTopicLabel`: "French Defense · Black", "Rook endgames", "Allowed fork".
    var topicLabel: String {
        let key = topic.keys.first ?? ""
        switch topic.type {
        case "opening":
            return topic.color.map { "\(key) · \($0 == "white" ? "White" : "Black")" } ?? key
        case "motif":
            return Labels.motif[key] ?? key
        default:
            if let t = topic.endgameType.flatMap(EndgameType.init(rawValue:)) { return t.label }
            return ["opening": "Opening phase", "middlegame": "Middlegame", "endgame": "Endgames"][key] ?? key
        }
    }

    /// `courseKindLabel`: the thumbnail chip ("Opening · Black", "Tactics", "Rook endgames").
    var kindLabel: String {
        switch topic.type {
        case "opening": return topic.color.map { "Opening · \($0 == "white" ? "White" : "Black")" } ?? "Opening"
        case "motif": return "Tactics"
        default: return topicLabel
        }
    }

    /// `courseViewsLabel`: "2.7 million views on YouTube".
    var viewsLabel: String? {
        guard let v = video?.views?.trimmingCharacters(in: .whitespaces), !v.isEmpty else { return nil }
        return "\(v) views on YouTube"
    }

    var lessonCountLabel: String { days.count == 1 ? "1 lesson" : "\(days.count) lessons" }
}

/// `courses.catalog`: the courses this environment shows.
struct CourseCatalog: Codable, Hashable, Sendable {
    var freeDays: Int
    var courses: [Course]

    func course(_ slug: String?) -> Course? { courses.first { $0.slug == slug } }
}

/// One finished lesson (`course_progress` row).
struct CourseProgressRow: Codable, Hashable, Sendable {
    var courseSlug: String
    var day: Int
    var localDate: String
    var completedAt: String?

    enum CodingKeys: String, CodingKey {
        case courseSlug = "course_slug"
        case day
        case localDate = "local_date"
        case completedAt = "completed_at"
    }

    var done: CourseDayDone { CourseDayDone(day: day, localDate: localDate) }
}

/// Where the player stopped inside a lesson (`course_place` row).
struct CoursePlaceRow: Codable, Hashable, Sendable {
    var courseSlug: String
    var day: Int
    var found: Int
    var total: Int

    enum CodingKeys: String, CodingKey {
        case courseSlug = "course_slug"
        case day, found, total
    }
}

/// `courses.progress`: every finished lesson plus the followed course.
struct CourseProgress: Codable, Hashable, Sendable {
    var focus: String?
    var days: [CourseProgressRow]
    /// The place kept inside a half-done lesson, one per course (older servers send none).
    @Lenient var places: [CoursePlaceRow]? = nil

    func done(_ slug: String) -> [CourseDayDone] { days.filter { $0.courseSlug == slug }.map(\.done) }
}

/// `courses.dayContent`: one lesson's clip, takeaway and built lesson.
struct CourseDayContent: Decodable, Sendable {
    var youtubeId: String
    var start: Double?
    var end: Double?
    var takeaway: String?
    var lesson: String?
    var lessonStudy: LearnStudy?
}

/// "Now your games": the player's own positions on a course's idea. Ports
/// src/lib/courseDrill.ts (`matchCourseBlunders`, `courseDrillPositions`,
/// `courseMistakesLabel`) — change both sides together.
enum CourseDrill {
    /// `COURSE_DRILL_SIZE`.
    static let size = 10
    /// An opening course widens to early middlegame positions from those games when the opening itself has too few.
    static let openingWidenBelow = 3
    static let openingWidenMaxMove = 20

    struct GameMeta: Hashable, Sendable {
        var family: String?
        /// `white` | `black` | nil.
        var color: String?
    }

    private static func inCourseGame(_ course: Course, _ b: BlunderRow, _ games: [String: GameMeta]) -> Bool {
        guard let id = b.gameId, let meta = games[id], let family = meta.family, course.topic.keys.contains(family) else { return false }
        return course.topic.color == nil || meta.color == course.topic.color
    }

    /// `matchCourseBlunders`: every live position on the course topic.
    static func match(_ course: Course, blunders: [BlunderRow], games: [String: GameMeta]) -> [BlunderRow] {
        let keys = course.topic.keys
        switch course.topic.type {
        case "opening":
            let fromGames = blunders.filter { inCourseGame(course, $0, games) }
            let core = fromGames.filter { $0.drillKind == .opening || ($0.drillKind == .tactic && $0.blunderPhase == .opening) }
            if core.count >= openingWidenBelow { return core }
            let early = fromGames.filter {
                $0.drillKind == .tactic && $0.blunderPhase != .opening && $0.moveNumber <= openingWidenMaxMove
            }
            return core + early
        case "motif":
            return blunders.filter { $0.drillKind == .tactic && ($0.motifs ?? []).contains { keys.contains($0) } }
        default:
            let phase = keys.first ?? ""
            let type = course.topic.endgameType.flatMap(EndgameType.init(rawValue:))
            return blunders.filter { b in
                let inPhase = phase == "endgame"
                    ? b.drillKind == .endgame || (b.drillKind == .tactic && b.blunderPhase == .endgame)
                    : b.drillKind == .tactic && b.blunderPhase.rawValue == phase
                guard inPhase else { return false }
                return type == nil || EndgameType.classify(fen: b.fen) == type
            }
        }
    }

    /// Due first, then the ones failed last time, then new ones, then the biggest swings.
    private static func rank(_ b: BlunderRow, now: Date) -> (Int, Int) {
        let due = b.nextDrillDate.map { $0 <= now } ?? true
        let tier = due ? (b.failedLast ? 0 : b.attemptCount == 0 ? 2 : 1) : 3
        return (tier, -abs(b.evalSwing ?? 0))
    }

    /// `courseDrillPositions`: up to `limit` matching positions, the most useful first.
    static func positions(_ course: Course, blunders: [BlunderRow], games: [String: GameMeta],
                          now: Date = Date(), limit: Int = size) -> [BlunderRow] {
        let ranked = match(course, blunders: blunders, games: games).enumerated().map { (i: $0.offset, b: $0.element, k: rank($0.element, now: now)) }
        return Array(ranked.sorted { x, y in
            x.k.0 != y.k.0 ? x.k.0 < y.k.0 : x.k.1 != y.k.1 ? x.k.1 < y.k.1 : x.i < y.i
        }.prefix(limit).map(\.b))
    }

    /// `courseMistakesLabel`: "12 mistakes in this opening".
    static func mistakesLabel(_ course: Course, _ n: Int) -> String {
        let count = "\(n.formatted()) \(n == 1 ? "mistake" : "mistakes")"
        switch course.topic.type {
        case "opening": return "\(count) in this opening"
        case "motif": return "\(count) with this pattern"
        default:
            if course.topic.endgameType != nil { return "\(count) in these endgames" }
            let place = ["opening": "the opening", "middlegame": "the middlegame", "endgame": "the endgame"]
            let key = course.topic.keys.first ?? ""
            return "\(count) in \(place[key] ?? key)"
        }
    }

    /// What "Now your games" says when nothing matches yet (`emptyDrillText`).
    static func emptyText(_ course: Course) -> String {
        let key = course.topic.keys.first ?? ""
        switch course.topic.type {
        case "opening":
            let side = course.topic.color.map { " as \($0 == "white" ? "White" : "Black")" } ?? ""
            return "None of your \(key) games\(side) has a mistake to drill yet. Play it a few times this week and the moments you miss will land here."
        case "motif":
            return "None of your analyzed blunders is tagged \"\(Labels.motif[key] ?? key)\" yet. When one turns up in your games, it lands here."
        default:
            let what = course.topic.endgameType.flatMap(EndgameType.init(rawValue:))?.label.lowercased()
                ?? (key == "endgame" ? "endgame" : key)
            return "No \(what) mistakes from your games yet. Longer games reach them more often, so play a few and check back."
        }
    }
}
