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

    /// The creator's channel, with YouTube's own "Subscribe?" question.
    var subscribeURL: URL? {
        let base = creator.channelUrl.hasSuffix("/") ? String(creator.channelUrl.dropLast()) : creator.channelUrl
        return URL(string: base + "?sub_confirmation=1")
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

/// Where a lesson was left (`course_places` row, `courses.savePlace`).
struct CoursePlaceRow: Codable, Hashable, Sendable {
    var courseSlug: String
    var day: Int
    var chapter: Int
    /// Moves found in that chapter.
    var moves: Int
    /// Moves found in the lesson, of `total`.
    var found: Int
    var total: Int
    var videoAt: Double?

    enum CodingKeys: String, CodingKey {
        case courseSlug = "course_slug"
        case day, chapter, moves, found, total
        case videoAt = "video_at"
    }
}

/// `courses.progress`: every finished lesson, the course in the plan and the
/// place inside each lesson left halfway.
struct CourseProgress: Codable, Hashable, Sendable {
    var focus: String?
    var days: [CourseProgressRow]
    @Lenient var places: [CoursePlaceRow]? = nil

    func done(_ slug: String) -> [CourseDayDone] { days.filter { $0.courseSlug == slug }.map(\.done) }

    func place(_ slug: String) -> CoursePlaceRow? { places?.first { $0.courseSlug == slug } }

    /// Replaces a course's place; nil removes it.
    mutating func setPlace(_ place: CoursePlaceRow?, for slug: String) {
        places = (places ?? []).filter { $0.courseSlug != slug } + (place.map { [$0] } ?? [])
    }

    /// `useSaveLessonPlace`: what to keep of a new place: nil when the same
    /// day is already further along (an earlier chapter, played again); the
    /// clip's position survives a save without one.
    func merged(_ new: CoursePlaceRow) -> CoursePlaceRow? {
        guard let now = place(new.courseSlug), now.day == new.day else { return new }
        if now.found > new.found { return nil }
        var kept = new
        kept.videoAt = new.videoAt ?? now.videoAt
        return kept
    }
}

/// "Add this course to your daily plan?" is asked once per course, after a
/// finished lesson. Ports src/lib/coursePlanAsk.ts (the answer lives on the
/// server; this only remembers, per device, that we asked).
enum CoursePlanAsk {
    private static func key(_ uid: String, _ slug: String) -> String { "pc:course-plan-asked:\(uid):\(slug)" }

    static func asked(uid: String?, slug: String, defaults: UserDefaults = .standard) -> Bool {
        guard let uid else { return true }
        return defaults.bool(forKey: key(uid, slug))
    }

    static func markAsked(uid: String?, slug: String, defaults: UserDefaults = .standard) {
        guard let uid else { return }
        defaults.set(true, forKey: key(uid, slug))
    }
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
