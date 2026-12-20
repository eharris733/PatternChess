import Foundation
import Observation

/// Courses state for the app: the catalog (once per session), progress and the
/// followed course (refreshed with today's counts), each day's lesson, and the
/// player's own positions per course. The plan's "Today's lesson" step reads
/// `planLesson`. Ports useCourseProgress / useCourses (src/hooks/).
@MainActor
@Observable
final class CourseStore {
    private(set) var catalog: CourseCatalog?
    private(set) var progress: CourseProgress?
    /// The first load finished (or failed): the plan no longer waits on it.
    private(set) var loaded = false
    private(set) var failure: Error?

    private var dayCache: [String: CourseDayContent] = [:]
    private var drillCache: (blunders: [BlunderRow], games: [String: CourseDrill.GameMeta]?)?

    var courses: [Course] { catalog?.courses ?? [] }
    var freeDays: Int { catalog?.freeDays ?? CoursePacing.freeCourseDays }
    var focus: Course? { catalog?.course(progress?.focus) }

    func isSupporterDay(_ day: Int) -> Bool { day > freeDays }

    func done(_ slug: String) -> [CourseDayDone] { progress?.done(slug) ?? [] }

    func statuses(_ course: Course) -> [CourseDayStatus] {
        CoursePacing.dayStatuses(total: course.days.count, done: done(course.slug))
    }

    /// The followed course for `DailyPlanInput.lesson`.
    var planLesson: PlanLessonInput? {
        guard let course = focus else { return nil }
        return PlanLessonInput(courseSlug: course.slug, courseTitle: course.title,
                               dayTitles: course.days.map(\.title), done: done(course.slug),
                               place: progress?.places?.first { $0.courseSlug == course.slug }
                                   .map { PlanLessonPlace(day: $0.day, found: $0.found, total: $0.total) })
    }

    /// Catalog once (again after a failure), progress every time.
    func load() async {
        do {
            if catalog == nil { catalog = try await API.courseCatalog() }
            progress = try await API.courseProgress()
            failure = nil
        } catch {
            if progress == nil { failure = error }
        }
        loaded = true
    }

    /// Mark a lesson done on the player's local date; finishing one follows the course.
    func complete(_ course: Course, day: Int, localDate: String) async throws {
        let rows = try await API.completeCourseDay(slug: course.slug, day: day, localDate: localDate)
        var p = progress ?? CourseProgress(focus: nil, days: [])
        p.days = p.days.filter { $0.courseSlug != course.slug } + rows
        progress = p
        // Finishing a lesson means you're following the course: its next lesson joins the plan.
        if p.focus == nil { try? await setFocus(course.slug) }
    }

    func setFocus(_ slug: String?) async throws {
        let focus = try await API.setCourseFocus(slug)
        var p = progress ?? CourseProgress(focus: nil, days: [])
        p.focus = focus
        progress = p
    }

    func dayContent(_ course: Course, day: Int) async throws -> CourseDayContent {
        let key = "\(course.slug):\(day)"
        if let cached = dayCache[key] { return cached }
        let content = try await API.courseDayContent(slug: course.slug, day: day)
        dayCache[key] = content
        return content
    }

    /// Every live position on the course's idea (`total`) and the ones to drill
    /// now (`positions`). Endgame play-out items aren't drillable on iOS, so
    /// they are left out of both.
    func drill(_ course: Course, refresh: Bool = false) async throws -> (positions: [BlunderRow], total: Int) {
        var cache = refresh ? nil : drillCache
        if cache == nil {
            cache = (try await API.allLiveBlunders(), nil)
        }
        if course.topic.type == "opening", cache?.games == nil {
            var games: [String: CourseDrill.GameMeta] = [:]
            for g in try await API.allGameStatRows() {
                games[g.id] = CourseDrill.GameMeta(family: g.openingFamily, color: g.userColor)
            }
            cache?.games = games
        }
        drillCache = cache
        let blunders = (cache?.blunders ?? []).filter { $0.drillKind != .endgame }
        let games = cache?.games ?? [:]
        return (CourseDrill.positions(course, blunders: blunders, games: games),
                CourseDrill.match(course, blunders: blunders, games: games).count)
    }

    func reset() {
        catalog = nil
        progress = nil
        loaded = false
        dayCache = [:]
        drillCache = nil
    }
}
