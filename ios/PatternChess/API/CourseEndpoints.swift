import Foundation

/// The courses RPCs (functions/_shared/rpc/courses.ts). Every day's content,
/// free days included, comes from `courses.dayContent`: the web bundles the
/// free lessons, the app reads them from the server.
extension API {
    /// `courses.catalog`: the courses this environment shows (free days in full, later days by title).
    static func courseCatalog() async throws -> CourseCatalog {
        try await RPCClient.shared.call("courses.catalog", as: CourseCatalog.self)
    }

    /// `courses.progress`: every finished lesson, the course in the plan, the place inside each lesson.
    static func courseProgress() async throws -> CourseProgress {
        try await RPCClient.shared.call("courses.progress", as: CourseProgress.self)
    }

    /// `courses.dayContent`: a day's clip and lesson. 403 `supporters_only` past the
    /// free days without perks, 403 `not_open` before the previous day is done.
    static func courseDayContent(slug: String, day: Int) async throws -> CourseDayContent {
        try await RPCClient.shared.call("courses.dayContent", ["slug": .string(slug), "day": .int(day)],
                                        as: CourseDayContent.self)
    }

    /// `courses.completeDay` on the player's local date; returns that course's rows.
    static func completeCourseDay(slug: String, day: Int, localDate: String) async throws -> [CourseProgressRow] {
        try await RPCClient.shared.call("courses.completeDay", [
            "slug": .string(slug), "day": .int(day), "localDate": .string(localDate),
        ], as: [CourseProgressRow].self)
    }

    /// `courses.setFocus`: put a course in the daily plan, or nil to take it out.
    @discardableResult
    static func setCourseFocus(_ slug: String?) async throws -> String? {
        struct Focus: Decodable { var focus: String? }
        let result = try await RPCClient.shared.call("courses.setFocus", ["slug": slug.map(RPCValue.string)], as: Focus.self)
        return result.focus
    }

    /// `courses.savePlace`: where a lesson stands, so it opens there next time, on any device.
    static func saveLessonPlace(_ p: CoursePlaceRow) async throws {
        struct Saved: Decodable {}
        _ = try await RPCClient.shared.call("courses.savePlace", [
            "slug": .string(p.courseSlug), "day": .int(p.day), "chapter": .int(p.chapter), "moves": .int(p.moves),
            "found": .int(p.found), "total": .int(p.total), "videoAt": p.videoAt.map(RPCValue.double),
        ], as: Saved?.self)
    }
}
