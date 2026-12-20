import SwiftUI

/// The course to offer, and why: the lesson left halfway, else the followed
/// course's next one, else the best match for the player's games.
struct CoursePick: Equatable {
    var course: Course
    var day: Int
    /// Moves found in a half-done lesson.
    var place: CoursePlaceRow?
    var followed: Bool

    @MainActor
    static func current(_ app: AppModel, match: Course?) -> CoursePick? {
        let store = app.courses
        for p in store.progress?.places ?? [] where p.found > 0 {
            if let course = store.courses.first(where: { $0.slug == p.courseSlug }) {
                return CoursePick(course: course, day: p.day, place: p, followed: course.slug == store.focus?.slug)
            }
        }
        if let course = store.focus {
            guard let next = CoursePacing.nextDay(total: course.days.count, done: store.done(course.slug)), next.status == .open,
                  app.isSupporter || !store.isSupporterDay(next.day) else { return nil }
            return CoursePick(course: course, day: next.day, followed: true)
        }
        return match.map { CoursePick(course: $0, day: 1, followed: false) }
    }
}

/// "Explore" (Explore.tsx): the parts of the app a player may not have found
/// yet, as plain rows. Tournaments opens in place, with the place picker; the
/// rest are links.
struct Explore: View {
    let model: TodayModel
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var events = EventsModel()
    @State private var eventsOpen = false

    var body: some View {
        let pick = CoursePick.current(app, match: model.courseMatch)
        VStack(alignment: .leading, spacing: 10) {
            Text("Explore").font(PCFont.headingMD).foregroundStyle(PC.ink).accessibilityAddTraits(.isHeader)
            RowPanel {
                if !app.courses.courses.isEmpty {
                    LinkRow(id: "courses", icon: .lesson, title: "Courses", fact: pick.map { "\($0.course.title), lesson \($0.day)" }) {
                        router.openCourses(slug: pick?.course.slug, day: pick?.day)
                    }
                    RowDivider()
                }
                LinkRow(id: "endings", icon: .endgames, title: "Endings to know", fact: "Start with the Lucena position") { router.openEndgames(theme: .lucena) }
                RowDivider()
                LinkRow(id: "leaderboards", icon: .leaderboard, title: "Leaderboards") {
                    InsightsRequest.shared.chapter = .leaderboard
                    router.tab = .insights
                }
                if events.show(app) {
                    RowDivider()
                    OpenRow(id: "tournaments", icon: .calendar, title: "Tournaments near you", fact: events.fact(app), open: eventsOpen,
                            onToggle: { eventsOpen.toggle() }) {
                        EventsList(model: events, rating: model.otbRating)
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("explore")
        .task(id: "\(app.profile?.id ?? "")-\(app.profile?.eventsCountry ?? "")-\(app.profile?.eventsState ?? "")") { await events.load(app) }
        #if DEBUG
        .onAppear { if DebugLaunch.todayRow == "tournaments" { eventsOpen = true } }
        #endif
    }
}
