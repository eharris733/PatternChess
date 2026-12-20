import Foundation
import Observation

/// Courses state for the app: the catalog (once per session), progress and the
/// course in the plan (refreshed with today's counts), each day's lesson, the
/// place inside a lesson, and "Recommended for you". The plan's "Today's
/// lesson" step reads `planLesson`. Ports useCourseProgress / useCourses (src/hooks/).
@MainActor
@Observable
final class CourseStore {
    private(set) var catalog: CourseCatalog?
    private(set) var progress: CourseProgress?
    /// The first load finished (or failed): the plan no longer waits on it.
    private(set) var loaded = false
    private(set) var failure: Error?

    private var dayCache: [String: CourseDayContent] = [:]
    /// "Recommended for you"; nil until the player's numbers are in.
    private(set) var recommendations: [CourseRecommendation]?
    private var waitingPlace: CoursePlaceRow?
    private var placeTask: Task<Void, Never>?
    private static let placeSaveDelay = Duration.milliseconds(1200)

    var courses: [Course] { catalog?.courses ?? [] }
    var freeDays: Int { catalog?.freeDays ?? CoursePacing.freeCourseDays }
    var focus: Course? { catalog?.course(progress?.focus) }

    func isSupporterDay(_ day: Int) -> Bool { day > freeDays }

    func done(_ slug: String) -> [CourseDayDone] { progress?.done(slug) ?? [] }

    func statuses(_ course: Course) -> [CourseDayStatus] {
        CoursePacing.dayStatuses(total: course.days.count, done: done(course.slug))
    }

    /// `lastPlayedCourse`: the unfinished course with the latest finished lesson.
    var lastPlayed: Course? {
        var best: (course: Course, at: String)?
        for course in courses {
            let days = done(course.slug)
            guard !days.isEmpty, days.count < course.days.count, let at = days.map(\.localDate).max() else { continue }
            if best == nil || at > best!.at { best = (course, at) }
        }
        return best?.course
    }

    /// The course in the plan, for `DailyPlanInput.lesson`.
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
            var fresh = try await API.courseProgress()
            // A place still on its way to the server is newer than the one read.
            if let waitingPlace, let kept = fresh.merged(waitingPlace) { fresh.setPlace(kept, for: kept.courseSlug) }
            progress = fresh
            failure = nil
        } catch {
            if progress == nil { failure = error }
        }
        loaded = true
    }

    /// Mark a lesson done on the player's local date (its place goes with it).
    /// Never puts the course in the plan: the player is asked.
    func complete(_ course: Course, day: Int, localDate: String) async throws {
        dropPlace()
        let rows = try await API.completeCourseDay(slug: course.slug, day: day, localDate: localDate)
        var p = progress ?? CourseProgress(focus: nil, days: [])
        p.days = p.days.filter { $0.courseSlug != course.slug } + rows
        p.setPlace(nil, for: course.slug)
        progress = p
    }

    // MARK: The place inside a lesson

    /// Keeps the place at once, and saves it to the account shortly after
    /// (`flushPlace` right away when the lesson is left).
    func savePlace(_ place: CoursePlaceRow) {
        guard var p = progress, let kept = p.merged(place) else { return }
        p.setPlace(kept, for: kept.courseSlug)
        progress = p
        waitingPlace = kept
        guard placeTask == nil else { return }
        placeTask = Task { [weak self] in
            try? await Task.sleep(for: Self.placeSaveDelay)
            guard !Task.isCancelled else { return }
            self?.flushPlace()
        }
    }

    func flushPlace() {
        placeTask?.cancel()
        placeTask = nil
        guard let place = waitingPlace else { return }
        waitingPlace = nil
        // The next move saves again, so a failed write costs at most a few moves.
        Task { try? await API.saveLessonPlace(place) }
    }

    private func dropPlace() {
        placeTask?.cancel()
        placeTask = nil
        waitingPlace = nil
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

    /// `useCourseRecommendations`: the top 3 courses for this player's games.
    func loadRecommendations() async {
        guard !courses.isEmpty else { return }
        do {
            async let gamesTask = API.allGameStatRows()
            async let blundersTask = API.allBlunderStatRows()
            async let motifsTask = API.motifCounts()
            async let deviationsTask = try? API.openingDeviations()
            async let scenariosTask = try? API.endgameScenarios()
            let (games, blunders, motifs) = try await (gamesTask, blundersTask, motifsTask)
            let finished = Set(courses.filter { done($0.slug).count >= $0.days.count }.map(\.slug))
            let input = CourseRecommend.input(games: games, blunders: blunders, motifs: motifs,
                                              deviations: await deviationsTask ?? [],
                                              scenarios: await scenariosTask ?? [], finished: finished)
            recommendations = CourseRecommend.recommend(courses, input)
        } catch {
            // Extra to the list: every course is below it anyway.
            if recommendations == nil { recommendations = [] }
        }
    }

    func reset() {
        catalog = nil
        progress = nil
        loaded = false
        dayCache = [:]
        recommendations = nil
        dropPlace()
    }
}
