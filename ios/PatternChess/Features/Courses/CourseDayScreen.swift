import SwiftUI

/// One course day, in two steps. Ports src/routes/CourseDayRoute.tsx.
///
/// 1. The lesson: the creator's positions on the board, with their words and
///    the clip alongside. Finishing it marks the day done (on the player's
///    local date) and follows the course.
/// 2. Now your games: the mistakes from your own games on the same idea,
///    drilled over this screen, which you come back to.
///
/// Lessons open in order with no waiting: the next one is ready as soon as
/// this one is done. Days past the free ones are for supporters; step 2 stays free.
struct CourseDayScreen: View {
    let slug: String
    let day: Int
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(CourseNavigator.self) private var nav

    @State private var content: CourseDayContent?
    @State private var contentError: Error?
    @State private var player: LessonPlayerModel?
    /// The lesson was finished on this visit: the page steps aside for "Now your games".
    @State private var justFinished = false
    @State private var saving = false
    @State private var completeError: String?
    @State private var drill: (positions: [BlunderRow], total: Int)?
    @State private var drillFailed = false
    @State private var scrollTarget: String?

    private var store: CourseStore { app.courses }
    private var course: Course? { store.catalog?.course(slug) }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: course.map { "Day \(day) of \($0.days.count)" } ?? "Lesson", icon: .lesson,
                     leading: .back, onLeading: { nav.pop() })
            if let course, day >= 1, day <= course.days.count {
                page(course)
            } else if store.catalog == nil {
                PCLoadingFill()
            } else {
                PCEmptyState(title: "That lesson isn't available", icon: .lesson)
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .onDisappear { player?.stop() }
    }

    // MARK: State

    private func status(_ course: Course) -> CourseDayStatus { store.statuses(course)[day - 1] }
    private var supporterDay: Bool { store.isSupporterDay(day) }
    private var gated: Bool { supporterDay && app.supporterLoaded && !app.isSupporter }
    private func watchable(_ course: Course) -> Bool {
        status(course) != .locked && !gated && (!supporterDay || app.supporterLoaded)
    }
    /// The lesson is on the board (finished or not; only the moment you finish it does the page step aside).
    private var drilling: Bool { player != nil && !justFinished }

    private func page(_ course: Course) -> some View {
        let status = status(course)
        return ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    header(course, status: status).id("day-top")
                    lessonStep(course, status: status)
                    if !drilling, status != .locked, !gated, let takeaway = content?.takeaway, !takeaway.isEmpty,
                       status == .done || justFinished {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("The takeaway").font(PCFont.label)
                            Text(takeaway).font(PCFont.body).fixedSize(horizontal: false, vertical: true)
                        }
                        .foregroundStyle(PC.ink)
                        .pcCard()
                        .accessibilityIdentifier("course-takeaway")
                    }
                    yourGames(course, lessonDone: status == .done)
                    if status == .done && !drilling { nextLesson(course) }
                }
                .padding(16)
                .padding(.bottom, 8)
            }
            .onChange(of: scrollTarget) { _, target in
                guard let target else { return }
                withAnimation(.easeOut(duration: 0.3)) { proxy.scrollTo(target, anchor: .top) }
                scrollTarget = nil
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { bottomBar(course, status: status) }
        .task(id: "\(watchable(course))|\(app.isSupporter)") { await loadContent(course) }
        .task { await loadDrill(course) }
        // Back from drilling your positions: their schedule moved.
        .onChange(of: nav.drill == nil) { _, closed in
            if closed { Task { await loadDrill(course, refresh: true) } }
        }
    }

    private func loadContent(_ course: Course) async {
        guard watchable(course), content == nil else { return }
        contentError = nil
        do {
            let c = try await store.dayContent(course, day: day)
            content = c
            if c.lessonStudy != nil {
                player = makePlayer(course, c)
                // The title and credit stay a swipe away: the board and the coach fill the screen.
                try? await Task.sleep(for: .milliseconds(900))
                scrollTarget = "lesson-top"
            }
        } catch {
            contentError = error
        }
    }

    private func loadDrill(_ course: Course, refresh: Bool = false) async {
        do {
            drill = try await store.drill(course, refresh: refresh)
            drillFailed = false
        } catch {
            drillFailed = true
        }
    }

    private func makePlayer(_ course: Course, _ c: CourseDayContent) -> LessonPlayerModel? {
        guard let study = c.lessonStudy, !study.chapterData.isEmpty else { return nil }
        // The lesson's [%ts] moments point into its own source video: use the
        // day's clip when it is that video, else the source video from its first moment.
        let sourceId = study.source.flatMap { YouTube.id(fromURL: $0.url) }
        let video: LessonPlayerModel.Video
        if let sourceId, sourceId != c.youtubeId {
            video = .init(id: sourceId, start: study.chapterData.first?.introTs, end: nil)
        } else {
            video = .init(id: c.youtubeId, start: c.start, end: c.end)
        }
        let model = LessonPlayerModel(
            study: study, video: video,
            finishLabel: status(course) == .done ? "Done" : "Finish the lesson",
            autoplay: app.profile?.autoplayRefutation ?? true
        )
        model.onFinish = { markDone(course) }
        return model
    }

    private func markDone(_ course: Course) {
        player?.stop()
        if status(course) == .done {
            justFinished = true
            scrollTarget = "day-top"
            return
        }
        saving = true
        completeError = nil
        Task {
            defer { saving = false }
            do {
                let localDate = app.counts?.localDate ?? LocalDate.localDate(tz: app.tz)
                try await store.complete(course, day: day, localDate: localDate)
                justFinished = true
                scrollTarget = "day-top"
                Sounds.play(.achievement)
                Haptics.unlock()
                Analytics.capture("course_day_completed", [
                    "course_slug": course.slug, "course_day": day, "is_supporter_day": supporterDay,
                ])
            } catch let error as APIError where error.code == "not_open" {
                completeError = "Finish the lesson before this one first."
            } catch {
                completeError = "Couldn't save that. Try again in a moment."
            }
        }
    }

    private func replay(_ course: Course) {
        guard let content else { return }
        player?.stop()
        player = makePlayer(course, content)
        justFinished = false
        scrollTarget = "day-top"
    }

    // MARK: Sections

    private func header(_ course: Course, status: CourseDayStatus) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(course.title).font(PCFont.label)
            Text(course.days[day - 1].title).font(PCFont.headingLG).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("course-day-title")
            if status != .locked && !gated {
                DaySteps(lessonDone: status == .done || justFinished)
            }
            CreatorCredit(course: course)
        }
        .foregroundStyle(PC.ink)
    }

    @ViewBuilder private func lessonStep(_ course: Course, status: CourseDayStatus) -> some View {
        if status == .locked {
            Text("Finish day \(day - 1) first. Lessons open in order, and each one is ready as soon as the last is done.")
                .font(PCFont.body)
                .foregroundStyle(PC.ink)
                .fixedSize(horizontal: false, vertical: true)
                .pcCard()
                .accessibilityIdentifier("course-day-locked")
        } else if gated {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Icon(.supporter, size: 28)
                    Text("Day \(day) onward is for supporters.").font(PCFont.headingMD)
                }
                Text("Supporters keep PatternChess running and get every lesson in every course. Your games below stay free.")
                    .font(PCFont.body)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(PC.ink)
            .pcCard(shadow: true)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("course-supporter-gate")
        } else if let contentError {
            if let api = contentError as? APIError, api.code == "not_open" {
                Text("Finish the lesson before this one first.").font(PCFont.body).foregroundStyle(PC.ink).pcCard()
            } else {
                PCErrorCard(title: "This lesson isn't loading right now", error: contentError) {
                    self.contentError = nil
                    Task { await loadContent(course) }
                }
            }
        } else if let player, !justFinished {
            VStack(alignment: .leading, spacing: 10) {
                LessonPlayerView(model: player, videoTitle: "Watch along", onShowVideo: { scrollTarget = "lesson-video" })
                    .id("lesson-top")
                if let completeError {
                    Text(completeError).font(PCFont.small).foregroundStyle(PC.incorrectText)
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("course-lesson-drill")
        } else if let content {
            if justFinished || status == .done {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) {
                        Icon(.correct, size: 32)
                        Text(justFinished ? "Lesson done. Now your games." : "Lesson done.").font(PCFont.headingMD)
                    }
                    if player != nil || content.lessonStudy != nil {
                        Button("Replay the lesson") { replay(course) }
                            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                            .accessibilityIdentifier("course-replay")
                    }
                }
                .foregroundStyle(PC.ink)
                .pcCard()
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("course-day-done")
            } else {
                // A day without an interactive lesson: watch the clip.
                CourseVideoCard(title: "Watch the lesson", videoId: content.youtubeId, start: content.start,
                                end: content.end, controller: YouTubeController())
            }
        } else {
            VStack(spacing: 12) {
                Skeleton(height: 18)
                Rectangle().fill(PC.ink.opacity(0.08)).aspectRatio(1, contentMode: .fit)
            }
            .accessibilityLabel("Loading the lesson")
        }
    }

    private func yourGames(_ course: Course, lessonDone: Bool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Icon(.train, size: 28)
                Text("Now your games").font(PCFont.label)
            }
            if let drill {
                if drill.total > 0 && !drill.positions.isEmpty {
                    Text(CourseDrill.mistakesLabel(course, drill.total)).font(PCFont.headingMD)
                        .accessibilityIdentifier("course-mistakes")
                    Text(drill.total > drill.positions.count
                         ? "Here are the \(drill.positions.count) worth drilling first. Put the lesson to work while it's fresh."
                         : "Put the lesson to work on them while it's fresh.")
                        .font(PCFont.body)
                        .fixedSize(horizontal: false, vertical: true)
                    if drilling || !lessonDone {
                        Button(drillLabel(drill.positions.count)) { drillMine(course) }
                            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                            .accessibilityIdentifier("course-drill-start")
                    }
                } else {
                    Text(CourseDrill.emptyText(course)).font(PCFont.body).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("course-drill-empty")
                }
            } else if drillFailed {
                Text("Your positions didn't load.").font(PCFont.body)
                Button("Try again") { Task { await loadDrill(course) } }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
            } else {
                Skeleton(height: 18)
                Skeleton(width: 200, height: 14)
            }
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .pcCard(fill: PC.surface, shadow: lessonDone && !drilling)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("course-drill")
    }

    private func nextLesson(_ course: Course) -> some View {
        let finished = store.done(course.slug).count >= course.days.count
        return Group {
            if day < course.days.count {
                Text("Next: day \(day + 1), \(course.days[day].title)")
                    .font(PCFont.body)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                HStack(spacing: 8) {
                    Glyph(.check, size: 14).foregroundStyle(PC.correctText)
                    Text(finished ? "Course finished. Well played." : "That was the last lesson.").font(PCFont.bodyStrong)
                }
                .accessibilityIdentifier("course-finished")
            }
        }
        .foregroundStyle(PC.ink)
    }

    private func drillLabel(_ n: Int) -> String { n == 1 ? "Drill it" : "Drill \(n)" }

    private func drillMine(_ course: Course) {
        guard let ids = drill?.positions.map(\.id), !ids.isEmpty else { return }
        if app.quota.positions.locked {
            router.paywall = .dailyLimit(.positions)
            return
        }
        nav.drill = AppRouter.DrillRequest(focus: .positions(ids))
    }

    // MARK: Bottom bar

    @ViewBuilder private func bottomBar(_ course: Course, status: CourseDayStatus) -> some View {
        if saving {
            PCBottomBar { PCLoader(size: 28, label: "Saving…") }
        } else if let player, !justFinished, status != .locked, !gated {
            LessonActionBar(model: player)
        } else if status == .locked {
            if let next = CoursePacing.nextDay(total: course.days.count, done: store.done(course.slug)) {
                PCBottomBar {
                    Button("Go to day \(next.day)") { nav.openDay(course.slug, next.day) }
                        .buttonStyle(.pcPrimary)
                }
            }
        } else if gated {
            PCBottomBar {
                Button("Become a supporter") { router.paywall = .item("Every course lesson") }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("course-become-supporter")
            }
        } else if status == .done {
            let positions = drill?.positions ?? []
            let hasNext = day < course.days.count
            if !positions.isEmpty || hasNext {
                PCBottomBar {
                    HStack(spacing: 10) {
                        if hasNext {
                            Button("Next lesson") { nav.openDay(course.slug, day + 1) }
                                .buttonStyle(positions.isEmpty ? .pcPrimary : .pc(.secondary))
                                .accessibilityIdentifier("course-next-day")
                        }
                        if !positions.isEmpty {
                            Button(drillLabel(positions.count)) { drillMine(course) }
                                .buttonStyle(.pcPrimary)
                                .accessibilityIdentifier("course-drill-mine")
                        }
                    }
                }
            }
        }
    }
}

/// "1 Lesson · 2 Your games": where you are in today's two steps.
private struct DaySteps: View {
    var lessonDone: Bool

    var body: some View {
        HStack(spacing: 16) {
            step(1, "Lesson", done: lessonDone, current: !lessonDone)
            step(2, "Your games", done: false, current: lessonDone)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("course-day-steps")
    }

    private func step(_ n: Int, _ label: String, done: Bool, current: Bool) -> some View {
        HStack(spacing: 8) {
            ZStack {
                if done {
                    Rectangle().fill(PC.correct.opacity(0.15))
                    Glyph(.check, size: 12).foregroundStyle(PC.correctText)
                } else {
                    Rectangle().fill(current ? PC.action.opacity(0.25) : Color.clear)
                    Text("\(n)").font(PCFont.mono(12, .bold))
                }
            }
            .frame(width: 24, height: 24)
            .overlay(Rectangle().strokeBorder(done ? PC.correct : current ? PC.goldDark : PC.ink.opacity(0.3), lineWidth: PC.border))
            Text(label).font(current ? PCFont.bodyStrong : PCFont.body)
        }
        .foregroundStyle(PC.ink)
    }
}
