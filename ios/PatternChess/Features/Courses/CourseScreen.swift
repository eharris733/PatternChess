import SwiftUI

/// One course: its cover, the creator's credit, progress, following, and the
/// lessons (done / open / locked; supporter days marked). On the web this is
/// the day page's side column (src/routes/CourseDayRoute.tsx `DayList`).
struct CourseScreen: View {
    let slug: String
    @Environment(AppModel.self) private var app
    @Environment(CourseNavigator.self) private var nav
    @Environment(\.openURL) private var openURL
    @State private var following = false
    @State private var followFailed = false

    private var store: CourseStore { app.courses }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Course", icon: .lesson, leading: .back, onLeading: { nav.pop() })
            if let course = store.catalog?.course(slug) {
                content(course)
            } else if store.catalog == nil {
                PCLoadingFill()
            } else {
                PCEmptyState(title: "That course isn't available", icon: .lesson)
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    private func content(_ course: Course) -> some View {
        let done = store.done(course.slug)
        let statuses = store.statuses(course)
        let next = CoursePacing.nextDay(total: course.days.count, done: done)
        return ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                CourseThumbnail(course: course)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                VStack(alignment: .leading, spacing: 8) {
                    Pill(text: course.topicLabel)
                    Text(course.title).font(PCFont.headingXL)
                    CreatorCredit(course: course)
                    if let video = course.video {
                        Text("From the video ") + Text(video.title).font(PCFont.bodyStrong)
                            + Text(course.viewsLabel.map { " (\($0))." } ?? ".")
                    }
                    Text(course.summary).font(PCFont.body)
                }
                .font(PCFont.body)
                .foregroundStyle(PC.ink)

                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("Lessons").font(PCFont.headingMD)
                        Spacer()
                        Text("\(min(done.count, course.days.count))/\(course.days.count) done").font(PCFont.mono(13, .semibold))
                    }
                    PCProgressBar(value: Double(min(done.count, course.days.count)) / Double(max(1, course.days.count)), height: 10)
                    VStack(spacing: 0) {
                        ForEach(course.days, id: \.day) { d in
                            dayRow(course, d, status: statuses[d.day - 1])
                            if d.day < course.days.count { Rectangle().fill(PC.ink.opacity(0.12)).frame(height: 1.5) }
                        }
                    }
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    .background(PC.surface)
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("course-days")
                }
                .foregroundStyle(PC.ink)

                followCard(course)
            }
            .padding(16)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            PCBottomBar {
                Button(next.map { $0.day == 1 && done.isEmpty ? "Start day 1" : "Continue: day \($0.day)" } ?? "Review day 1") {
                    nav.open(.day(course.slug, next?.day ?? 1))
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("course-continue")
            }
        }
    }

    private func dayRow(_ course: Course, _ d: Course.Day, status: CourseDayStatus) -> some View {
        let gated = store.isSupporterDay(d.day) && !app.isSupporter
        return Button { nav.open(.day(course.slug, d.day)) } label: {
            HStack(spacing: 12) {
                ZStack {
                    switch status {
                    case .done:
                        Rectangle().fill(PC.correct.opacity(0.15))
                        Glyph(.check, size: 14).foregroundStyle(PC.correctText)
                    case .open:
                        Rectangle().fill(PC.action.opacity(0.25))
                        Text("\(d.day)").font(PCFont.mono(13, .bold))
                    case .locked:
                        Text("\(d.day)").font(PCFont.mono(13, .semibold))
                    }
                }
                .frame(width: 30, height: 30)
                .overlay(Rectangle().strokeBorder(status == .done ? PC.correct : status == .open ? PC.goldDark : PC.ink.opacity(0.3),
                                                  lineWidth: PC.border))
                Text(d.title)
                    .font(status == .open ? PCFont.bodyStrong : PCFont.body)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 4)
                if gated {
                    Icon(.supporter, size: 22).accessibilityLabel("For supporters")
                } else if status == .locked {
                    Glyph(.lock, size: 14)
                }
                Glyph(.forward, size: 12)
            }
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: PC.tap)
            .contentShape(Rectangle())
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityIdentifier("course-day-\(d.day)")
        .accessibilityValue(status.rawValue)
    }

    private func followCard(_ course: Course) -> some View {
        let isFocus = store.progress?.focus == course.slug
        return VStack(alignment: .leading, spacing: 10) {
            Text(isFocus
                 ? "You're following this course. Its next lesson is in today's plan."
                 : "Follow this course to put its next lesson in today's plan.")
                .font(PCFont.body)
                .fixedSize(horizontal: false, vertical: true)
            if followFailed {
                Text("Couldn't save that. Try again in a moment.").font(PCFont.small).foregroundStyle(PC.incorrectText)
            }
            Button(isFocus ? "Stop following" : "Follow this course") {
                following = true
                followFailed = false
                Task {
                    defer { following = false }
                    do { try await store.setFocus(isFocus ? nil : course.slug) } catch { followFailed = true }
                }
            }
            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
            .disabled(following)
            .accessibilityIdentifier(isFocus ? "course-unfocus" : "course-focus-button")
        }
        .foregroundStyle(PC.ink)
        .pcCard()
    }
}

/// "Lessons by Metal Eagle Chess on YouTube." with a link to the channel.
struct CreatorCredit: View {
    let course: Course
    @Environment(\.openURL) private var openURL

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 0) {
            (Text("Lessons by ") + Text(course.creator.name).font(PCFont.bodyStrong).underline()
                + Text(" on YouTube. Subscribe to their channel for the full videos."))
                .font(PCFont.body)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(PC.ink)
        .contentShape(Rectangle())
        .onTapGesture { if let url = URL(string: course.creator.channelUrl) { openURL(url) } }
        .accessibilityAddTraits(.isLink)
        .accessibilityIdentifier("course-credit")
    }
}
