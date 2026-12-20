import SwiftUI

/// The course list: your course first (the one in the plan, else the one
/// played last), "Recommended for you" from your own games, then every course
/// by type. Ports src/routes/CoursesRoute.tsx.
struct CoursesListView: View {
    var onClose: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(CourseNavigator.self) private var nav

    private static let types: [(String, String)] = [("opening", "Openings"), ("motif", "Tactics"), ("phase", "Game phases")]

    private var store: CourseStore { app.courses }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Courses", icon: .lesson, leading: .close, leadingID: "courses-close", onLeading: onClose)
            content
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .task {
            await store.load()
            await store.loadRecommendations()
        }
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
                    if let current = store.focus ?? store.lastPlayed { currentCard(current) }
                    recommended
                    ForEach(Self.types, id: \.0) { type, heading in
                        let courses = store.courses.filter { $0.topic.type == type }
                        if !courses.isEmpty {
                            VStack(alignment: .leading, spacing: 12) {
                                SectionLabel(text: heading)
                                ForEach(courses) { card($0) }
                            }
                        }
                    }
                    Text("Every video lesson plays on the creator's own YouTube channel, embedded with credit. Follow them on YouTube for the full videos.")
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
            Text("Each course turns a chess creator's YouTube videos into short lessons. The next lesson is ready as soon as you finish one.")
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

    @ViewBuilder private var recommended: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Recommended for you")
            if let recs = store.recommendations {
                if recs.isEmpty {
                    Text("Once a few of your games are analyzed, we'll match courses to the openings you play and the mistakes that cost you. Until then, any course below is a good start.")
                        .font(PCFont.body)
                        .foregroundStyle(PC.ink)
                } else {
                    ForEach(recs) { card($0.course, reason: $0.reason) }
                }
            } else {
                SkeletonCards(count: 1, height: 220)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("course-recommendations")
    }

    private func currentCard(_ course: Course) -> some View {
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
                // Straight to the lesson: it opens where it was left.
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

    private func card(_ course: Course, reason: String? = nil) -> some View {
        let done = store.done(course.slug).count
        let total = course.days.count
        let finished = done >= total
        let inPlan = store.focus?.slug == course.slug
        return Button { nav.open(.course(course.slug)) } label: {
            VStack(alignment: .leading, spacing: 0) {
                CourseThumbnail(course: course)
                    .overlay(alignment: .bottom) { Rectangle().fill(PC.ink).frame(height: PC.border) }
                VStack(alignment: .leading, spacing: 10) {
                    if inPlan { Text("In your plan").font(PCFont.label) }
                    if let reason { Text(reason).font(PCFont.bodyStrong).fixedSize(horizontal: false, vertical: true) }
                    Text(course.summary).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    HStack(spacing: 8) {
                        if finished { Glyph(.check, size: 13).foregroundStyle(PC.correctText) }
                        if done > 0 { Text("\(min(done, total))/\(total) done").font(PCFont.mono(13, .semibold)) }
                        Spacer()
                        Text(finished ? "Rewatch" : done > 0 ? "Continue" : "Start").font(PCFont.mono(14, .semibold))
                        Glyph(.forward, size: 12)
                    }
                }
                .multilineTextAlignment(.leading)
                .padding(14)
            }
            .foregroundStyle(PC.ink)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(inPlan ? PC.goldDark : PC.ink, lineWidth: PC.border))
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityIdentifier(reason == nil ? "course-card-\(course.slug)" : "course-rec-\(course.slug)")
    }
}
