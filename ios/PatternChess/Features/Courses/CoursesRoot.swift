import SwiftUI

/// Where the Courses cover is: list → course → day.
enum CourseRoute: Hashable {
    case course(String)
    case day(String, Int)
}

/// Navigation inside the Courses cover, plus the drill it opens over itself
/// ("Now your games"): the app-wide drill cover can't open over this one.
@MainActor
@Observable
final class CourseNavigator {
    var path: [CourseRoute] = []
    var drill: AppRouter.DrillRequest?

    func open(_ route: CourseRoute) { path.append(route) }

    func pop() {
        if !path.isEmpty { path.removeLast() }
    }

    /// Replace the current day with another (Next lesson).
    func openDay(_ slug: String, _ day: Int) {
        if case .day = path.last { path.removeLast() }
        if path.last != .course(slug) { path.append(.course(slug)) }
        path.append(.day(slug, day))
    }
}

/// The Courses screens, full screen: the list, a course, a day.
struct CoursesRoot: View {
    let request: AppRouter.CoursesRequest
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SupporterStore.self) private var store
    @Environment(AuthStore.self) private var auth
    @Environment(SyncCoordinator.self) private var sync
    @Environment(\.dismiss) private var dismiss
    @State private var nav = CourseNavigator()

    var body: some View {
        NavigationStack(path: $nav.path) {
            CoursesListView(onClose: { dismiss() })
                .navigationDestination(for: CourseRoute.self) { route in
                    switch route {
                    case .course(let slug): CourseScreen(slug: slug)
                    case .day(let slug, let day): CourseDayScreen(slug: slug, day: day)
                    }
                }
        }
        .environment(nav)
        .paywallSheet(when: nav.drill == nil)
        .onAppear {
            guard nav.path.isEmpty, let slug = request.slug else { return }
            nav.path = [.course(slug)] + (request.day.map { [.day(slug, $0)] } ?? [])
        }
        .fullScreenCover(item: $nav.drill) { req in
            NavigationStack { DrillView(focus: req.focus) }
                .paywallSheet()
                .environment(sync)
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
                .onDisappear { Task { await app.refreshCounts() } }
        }
    }
}

/// A course's cover: the first lesson's YouTube still with the kind of
/// course, the lesson count, the title and the creator on it. Ports
/// `CourseThumbnail` (src/components/courses/CourseThumbnail.tsx).
struct CourseThumbnail: View {
    let course: Course
    var compact = false

    var body: some View {
        Color.black
            .aspectRatio(16 / 9, contentMode: .fit)
            .overlay {
                if let id = course.thumbnailVideo {
                    YouTubeStill(videoId: id, qualities: compact ? ["mqdefault", "hqdefault"] : ["sddefault", "hqdefault"])
                }
            }
            .overlay { if !compact { shade } }
            .overlay(alignment: .bottomLeading) {
                if compact {
                    Glyph(.play, size: 9)
                        .foregroundStyle(.white)
                        .frame(width: 18, height: 18)
                        .background(PC.goldDark)
                        .padding(4)
                } else {
                    label
                }
            }
            .clipped()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(course.title) with \(course.creator.name), \(course.lessonCountLabel)")
    }

    private var shade: some View {
        LinearGradient(stops: [
            .init(color: .black.opacity(0.95), location: 0.1),
            .init(color: .black.opacity(0.5), location: 0.45),
            .init(color: .black.opacity(0), location: 1),
        ], startPoint: .bottom, endPoint: .top)
    }

    private var label: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top) {
                chip(course.kindLabel, fill: PC.surface, fg: PC.ink)
                Spacer()
                chip(course.lessonCountLabel, fill: PC.ink, fg: PC.bg)
            }
            Spacer(minLength: 0)
            Text(course.title)
                .font(PCFont.inter(20, .bold, relativeTo: .title3))
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.6), radius: 2, y: 1)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
            HStack(spacing: 6) {
                Glyph(.play, size: 10)
                    .foregroundStyle(.white)
                    .frame(width: 20, height: 20)
                    .background(PC.goldDark)
                Text(course.creator.name.uppercased())
                    .font(PCFont.mono(12, .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
            }
            if let views = course.viewsLabel {
                Text(views.uppercased())
                    .font(PCFont.mono(12, .semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Color.black.opacity(0.7))
                    .overlay(Rectangle().strokeBorder(PC.goldDark, lineWidth: PC.border))
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func chip(_ text: String, fill: Color, fg: Color) -> some View {
        Text(text.uppercased())
            .font(PCFont.mono(12, .semibold))
            .foregroundStyle(fg)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(fill)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }
}

/// YouTube's still for a video, trying each quality in turn (a missing
/// `sddefault` falls back to `hqdefault`), cropped to fill.
struct YouTubeStill: View {
    let videoId: String
    var qualities: [String]
    @State private var step = 0

    var body: some View {
        if step < qualities.count, let url = YouTube.thumbnailURL(videoId, quality: qualities[step]) {
            AsyncImage(url: url) { phase in
                switch phase {
                case .success(let image):
                    image.resizable().scaledToFill()
                case .failure:
                    Color.black.onAppear { step += 1 }
                default:
                    Color.black
                }
            }
            .id(step)
        }
    }
}
