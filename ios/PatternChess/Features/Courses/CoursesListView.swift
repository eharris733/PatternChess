import SwiftUI

/// The course list: the course you follow first ("Continue"), then every
/// course by type, each on its video's still. Ports src/routes/CoursesRoute.tsx
/// (without "Recommended for you").
struct CoursesListView: View {
    var onClose: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(CourseNavigator.self) private var nav
    @State private var starting: String?
    @State private var startFailed = false

    private static let types: [(String, String)] = [("opening", "Openings"), ("motif", "Tactics"), ("phase", "Game phases")]

    private var store: CourseStore { app.courses }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Courses", icon: .lesson, leading: .close, leadingID: "courses-close", onLeading: onClose)
            content
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .task { await store.load() }
    }

    @ViewBuilder private var content: some View {
        if store.catalog == nil {
            if let failure = store.failure {
                PCErrorState(title: "Couldn't load the courses", error: failure) { Task { await store.load() } }
            } else {
                ScrollView { SkeletonCards(count: 3, height: 80).padding(16) }
            }
        } else if store.courses.isEmpty {
            PCEmptyState(title: "Courses are on their way", message: "Check back soon.", icon: .lesson)
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    header
                    if let focus = store.focus { focusCard(focus) }
                    if startFailed {
                        Text("Couldn't start that course. Try again in a moment.")
                            .font(PCFont.small).foregroundStyle(PC.incorrectText)
                    }
                    ForEach(Self.types, id: \.0) { type, heading in
                        let courses = store.courses.filter { $0.topic.type == type }
                        if !courses.isEmpty {
                            VStack(alignment: .leading, spacing: 12) {
                                SectionLabel(text: heading)
                                ForEach(courses) { card($0) }
                            }
                        }
                    }
                    Text("Every lesson plays on the creator's own YouTube channel, embedded with credit. Follow them on YouTube for the full videos.")
                        .font(PCFont.small)
                        .foregroundStyle(PC.ink)
                }
                .padding(16)
                .padding(.bottom, 16)
            }
            .refreshable { await store.load() }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Short lessons, matched to your games").font(PCFont.headingXL)
            Text("Each course turns a chess creator's YouTube videos into short lessons. Play through the lesson, then drill the mistakes from your own games on the same idea. The next lesson is ready as soon as you finish one.")
                .font(PCFont.body)
            if app.supporterLoaded && !app.isSupporter {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("The first \(store.freeDays) lessons of every course are free. Supporters get the rest.")
                        .font(PCFont.small)
                    Spacer(minLength: 0)
                }
                Button("Become a supporter") { router.paywall = .item("Every course lesson") }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("courses-supporter")
            }
        }
        .foregroundStyle(PC.ink)
    }

    private func focusCard(_ course: Course) -> some View {
        let done = store.done(course.slug)
        let next = CoursePacing.nextDay(total: course.days.count, done: done)
        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                CourseThumbnail(course: course, compact: true)
                    .frame(width: 112)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                VStack(alignment: .leading, spacing: 4) {
                    Text("Your course").font(PCFont.label)
                    Text(course.title).font(PCFont.headingMD).fixedSize(horizontal: false, vertical: true)
                    Text("\(min(done.count, course.days.count))/\(course.days.count) lessons")
                        .font(PCFont.mono(13, .semibold))
                }
            }
            Text(next.map { "Next: day \($0.day), \(course.days[$0.day - 1].title)." } ?? "You finished this course. Pick your next one below.")
                .font(PCFont.small)
                .fixedSize(horizontal: false, vertical: true)
            Button(next != nil ? "Continue" : "Open course") {
                if let next { nav.openDay(course.slug, next.day) } else { nav.open(.course(course.slug)) }
            }
            .buttonStyle(.pcPrimary)
            .accessibilityIdentifier("course-continue-focus")
        }
        .foregroundStyle(PC.ink)
        .pcCard(shadow: true)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("course-focus")
    }

    private func card(_ course: Course) -> some View {
        let done = store.done(course.slug).count
        let total = course.days.count
        let finished = done >= total
        let isFocus = store.focus?.slug == course.slug
        return VStack(alignment: .leading, spacing: 0) {
            Button { nav.open(.course(course.slug)) } label: {
                CourseThumbnail(course: course)
            }
            .buttonStyle(PCRowButtonStyle())
            .overlay(alignment: .bottom) { Rectangle().fill(PC.ink).frame(height: PC.border) }
            VStack(alignment: .leading, spacing: 10) {
                if isFocus { Text("Your course").font(PCFont.label) }
                Text(course.summary).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    if finished { Glyph(.check, size: 13).foregroundStyle(PC.correctText) }
                    if done > 0 { Text("\(min(done, total))/\(total) done").font(PCFont.mono(13, .semibold)) }
                    Spacer()
                    if !isFocus && !finished {
                        Button(starting == course.slug ? "Starting…" : done > 0 ? "Follow" : "Start") { start(course) }
                            .buttonStyle(.pc(.primary, fullWidth: false, compact: true))
                            .disabled(starting != nil)
                            .accessibilityIdentifier("course-start-\(course.slug)")
                    } else {
                        Button(finished ? "Rewatch" : "Continue") { nav.open(.course(course.slug)) }
                            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                            .accessibilityIdentifier("course-open-\(course.slug)")
                    }
                }
            }
            .padding(14)
        }
        .foregroundStyle(PC.ink)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(isFocus ? PC.goldDark : PC.ink, lineWidth: PC.border))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("course-card-\(course.slug)")
    }

    /// Start (or follow) a course: it joins today's plan, then its next lesson opens.
    private func start(_ course: Course) {
        starting = course.slug
        startFailed = false
        Task {
            defer { starting = nil }
            do {
                try await store.setFocus(course.slug)
                let next = CoursePacing.nextDay(total: course.days.count, done: store.done(course.slug))
                nav.openDay(course.slug, next?.day ?? 1)
            } catch {
                startFailed = true
            }
        }
    }
}
