import SwiftUI

/// One course day: the lesson, then "Next lesson". Ports
/// src/routes/CourseDayRoute.tsx.
///
/// The lesson fills the screen: the creator's positions on the board, their
/// words, and the clip a tap away. It counts at its last move, opens where it
/// was left, and then steps aside for the "done" card. Lessons open in order
/// with no waiting. Days past the free ones are for supporters.
struct CourseDayScreen: View {
    let slug: String
    let day: Int
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(CourseNavigator.self) private var nav
    @Environment(\.scenePhase) private var scenePhase

    @State private var content: CourseDayContent?
    @State private var contentError: Error?
    @State private var player: LessonPlayerModel?
    @State private var watchOnly = YouTubeController()
    /// The lesson was finished on this visit: its card shows instead of the board.
    @State private var justFinished = false
    @State private var saving = false
    @State private var completeError: String?
    /// "Add this course to your daily plan?", answered here.
    @State private var planAnswer: PlanAnswer?
    @State private var addingToPlan = false
    @State private var planFailed = false

    private enum PlanAnswer { case added, declined }

    private var store: CourseStore { app.courses }
    private var course: Course? { store.catalog?.course(slug) }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: course.map { "Day \(day) of \($0.days.count)" } ?? "Lesson", icon: .lesson,
                     leading: .back, onLeading: { nav.pop() })
            if let course, store.progress != nil, day >= 1, day <= course.days.count {
                page(course)
            } else if let failure = store.failure {
                PCErrorState(title: "Couldn't load the lesson", error: failure) { Task { await store.load() } }
            } else if store.catalog == nil || store.progress == nil {
                PCLoadingFill()
            } else {
                PCEmptyState(title: "That lesson isn't available", icon: .lesson)
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .onDisappear {
            player?.stop()
            store.flushPlace()
        }
        .onChange(of: scenePhase) { _, phase in if phase != .active { store.flushPlace() } }
    }

    // MARK: State

    private func status(_ course: Course) -> CourseDayStatus { store.statuses(course)[day - 1] }
    private var supporterDay: Bool { store.isSupporterDay(day) }
    private var gated: Bool { supporterDay && app.supporterLoaded && !app.isSupporter }
    private func watchable(_ course: Course) -> Bool {
        status(course) != .locked && !gated && (!supporterDay || app.supporterLoaded)
    }

    @ViewBuilder private func page(_ course: Course) -> some View {
        let status = status(course)
        Group {
            if let player, !justFinished, status != .locked, !gated {
                // The board, what was said and the button all fit: no scrolling.
                VStack(alignment: .leading, spacing: 8) {
                    LessonPlayerView(model: player, videoTitle: course.days[day - 1].title)
                    if let completeError {
                        HStack(spacing: 10) {
                            Text(completeError).font(PCFont.small).foregroundStyle(PC.incorrectText)
                            Button("Try again") { saveDone(course) }
                                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        }
                    }
                }
                .padding(.horizontal, 12)
                .padding(.top, 10)
                .frame(maxHeight: .infinity, alignment: .top)
                .safeAreaInset(edge: .bottom, spacing: 0) { LessonActionBar(model: player) }
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("course-lesson-drill")
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) { step(course, status: status) }
                        .foregroundStyle(PC.ink)
                        .padding(16)
                }
                .safeAreaInset(edge: .bottom, spacing: 0) { bottomBar(course, status: status) }
            }
        }
        .task(id: "\(watchable(course))|\(app.isSupporter)") { await loadContent(course) }
    }

    private func loadContent(_ course: Course) async {
        guard watchable(course), content == nil else { return }
        contentError = nil
        do {
            let c = try await store.dayContent(course, day: day)
            content = c
            player = makePlayer(course, c, replay: false)
        } catch {
            contentError = error
        }
    }

    private func makePlayer(_ course: Course, _ c: CourseDayContent, replay: Bool) -> LessonPlayerModel? {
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
        // Half done: go on from the last move found.
        let open = !replay && status(course) == .open
        let saved = open ? store.progress?.place(course.slug) : nil
        let place = saved.flatMap {
            $0.day == day ? LessonPlayerModel.Place(chapter: $0.chapter, moves: $0.moves, found: $0.found, total: $0.total, videoAt: $0.videoAt) : nil
        }
        let model = LessonPlayerModel(
            study: study, video: video, finishLabel: "Finish the lesson",
            autoplay: app.profile?.autoplayRefutation ?? true, initialPlace: place,
            subscribe: course.subscribeURL.map { .init(name: course.creator.name, url: $0) }
        )
        model.onLastMove = { saveDone(course) }
        model.onFinish = { finish(course) }
        model.onSubscribe = { Analytics.capture("course_subscribe_clicked", ["course_slug": course.slug, "course_day": day]) }
        if open {
            model.onPlace = { p in
                // The lesson may have counted since.
                guard status(course) == .open, !saving else { return }
                store.savePlace(CoursePlaceRow(courseSlug: course.slug, day: day, chapter: p.chapter, moves: p.moves,
                                               found: p.found, total: p.total, videoAt: p.videoAt))
            }
        }
        return model
    }

    /// The lesson counts at its last move: leaving before the button loses nothing.
    private func saveDone(_ course: Course) {
        guard status(course) != .done, !saving else { return }
        saving = true
        completeError = nil
        Task {
            defer { saving = false }
            do {
                let localDate = LocalDate.localDate(tz: app.tz)
                try await store.complete(course, day: day, localDate: localDate)
                Task { await app.gold.recheck(as: "course") }
                Sounds.play(.achievement)
                Haptics.unlock()
                Analytics.capture("course_day_completed", [
                    "course_slug": course.slug, "course_day": day, "is_supporter_day": supporterDay,
                ])
                // The plan's lesson step (and what it unlocks) counts it now.
                await app.refreshCounts()
            } catch let error as APIError where error.code == "not_open" {
                completeError = "Finish the lesson before this one first."
            } catch {
                completeError = "Couldn't save that. Try again in a moment."
            }
        }
    }

    private func finish(_ course: Course) {
        player?.stop()
        justFinished = true
        saveDone(course)
    }

    private func replay(_ course: Course) {
        guard let content else { return }
        player = makePlayer(course, content, replay: true)
        justFinished = false
    }

    // MARK: Sections

    @ViewBuilder private func step(_ course: Course, status: CourseDayStatus) -> some View {
        if status == .locked {
            dayTitle(course)
            Text("Finish day \(day - 1) first. Lessons open in order, and each one is ready as soon as the last is done.")
                .font(PCFont.body)
                .fixedSize(horizontal: false, vertical: true)
                .pcCard()
                .accessibilityIdentifier("course-day-locked")
        } else if gated {
            dayTitle(course)
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Icon(.supporter, size: 28)
                    Text("Day \(day) onward is for Barons.").font(PCFont.headingMD)
                }
                Text("Barons get every lesson in every course and train without a daily limit.")
                    .font(PCFont.body)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .pcCard(shadow: true)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("course-supporter-gate")
        } else if let contentError {
            dayTitle(course)
            if let api = contentError as? APIError, api.code == "not_open" {
                Text("Finish the lesson before this one first.").font(PCFont.body).pcCard()
            } else {
                PCErrorCard(title: "This lesson isn't loading right now", error: contentError) {
                    self.contentError = nil
                    Task { await loadContent(course) }
                }
            }
        } else if let content {
            if content.lessonStudy == nil {
                CourseVideoCard(title: course.days[day - 1].title, videoId: content.youtubeId, start: content.start,
                                end: content.end, controller: watchOnly)
            }
            if status == .done || (justFinished && completeError == nil) {
                doneCard(course, content)
            } else if let completeError {
                Text(completeError).font(PCFont.body).foregroundStyle(PC.incorrectText).pcCard()
                    .accessibilityIdentifier("course-save-failed")
            } else if let takeaway = content.takeaway, !takeaway.isEmpty {
                takeawayText(takeaway).pcCard()
            }
        } else {
            VStack(spacing: 12) {
                Skeleton(height: 48)
                Rectangle().fill(PC.ink.opacity(0.08)).aspectRatio(1, contentMode: .fit)
                Skeleton(height: 18)
            }
            .accessibilityLabel("Loading the lesson")
        }
    }

    private func dayTitle(_ course: Course) -> some View {
        Text(course.days[day - 1].title).font(PCFont.headingLG).fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("course-day-title")
    }

    private func takeawayText(_ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("The takeaway").font(PCFont.label)
            Text(text).font(PCFont.body).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("course-takeaway")
    }

    /// One card, one left edge: what you finished, the takeaway, the plan
    /// question and what's next. Its buttons are in the bottom bar.
    private func doneCard(_ course: Course, _ content: CourseDayContent) -> some View {
        let hasNext = day < course.days.count
        return VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Glyph(.check, size: 15).foregroundStyle(PC.correctText)
                    Text("Day \(day) of \(course.days.count) done").font(PCFont.bodyStrong)
                }
                dayTitle(course)
            }
            if let takeaway = content.takeaway, !takeaway.isEmpty { takeawayText(takeaway) }
            if planAnswer == .added {
                Text("Added to your daily plan.").font(PCFont.body).accessibilityIdentifier("course-plan-added")
            } else if hasNext, planAnswer == nil, store.progress?.focus == nil,
                      !CoursePlanAsk.asked(uid: app.profile?.id, slug: course.slug) {
                planAsk(course)
            }
            Text(hasNext ? "Next, day \(day + 1): \(course.days[day].title)"
                 : store.done(course.slug).count >= course.days.count ? "Course finished. Well played." : "That was the last lesson.")
                .font(PCFont.bodyStrong)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(hasNext ? "course-next-lesson" : "course-finished")
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .pcCard(shadow: true)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("course-day-done")
    }

    private func planAsk(_ course: Course) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Add this course to your daily plan? One lesson a day.")
                .font(PCFont.bodyStrong)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 10) {
                Button("Add it") { answerPlan(course, add: true) }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("course-plan-add")
                Button { answerPlan(course, add: false) } label: {
                    Text("Not now").font(PCFont.bodyStrong).padding(.horizontal, 10).frame(minHeight: PC.tap)
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityIdentifier("course-plan-skip")
            }
            .disabled(addingToPlan)
            if planFailed {
                Text("Couldn't save that. Try again in a moment.").font(PCFont.small).foregroundStyle(PC.incorrectText)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.25), lineWidth: PC.border))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("course-plan-ask")
    }

    private func answerPlan(_ course: Course, add: Bool) {
        guard add else {
            CoursePlanAsk.markAsked(uid: app.profile?.id, slug: course.slug)
            planAnswer = .declined
            return
        }
        addingToPlan = true
        planFailed = false
        Task {
            defer { addingToPlan = false }
            do {
                try await store.setFocus(course.slug)
                CoursePlanAsk.markAsked(uid: app.profile?.id, slug: course.slug)
                planAnswer = .added
            } catch {
                planFailed = true
            }
        }
    }

    // MARK: Bottom bar

    @ViewBuilder private func bottomBar(_ course: Course, status: CourseDayStatus) -> some View {
        if saving && status != .done {
            PCBottomBar { PCLoader(size: 28, label: "Saving…") }
        } else if status == .locked {
            if let next = CoursePacing.nextDay(total: course.days.count, done: store.done(course.slug)) {
                PCBottomBar {
                    Button("Go to day \(next.day)") { nav.openDay(course.slug, next.day) }
                        .buttonStyle(.pcPrimary)
                }
            }
        } else if gated {
            PCBottomBar {
                Button("Become a Baron") { router.paywall = .item("Every course lesson") }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("course-become-supporter")
            }
        } else if status == .done {
            PCBottomBar {
                if content?.lessonStudy != nil {
                    Button("Replay the lesson") { replay(course) }
                        .buttonStyle(.pc(.secondary))
                        .accessibilityIdentifier("course-replay")
                }
                if day < course.days.count {
                    Button("Next lesson") { nav.openDay(course.slug, day + 1) }
                        .buttonStyle(.pcPrimary)
                        .accessibilityIdentifier("course-next-day")
                } else {
                    Button("All courses") { nav.path = [] }
                        .buttonStyle(.pcPrimary)
                        .accessibilityIdentifier("course-all")
                }
            }
        } else if justFinished {
            PCBottomBar { Button("Try again") { saveDone(course) }.buttonStyle(.pcPrimary) }
        } else if content != nil, content?.lessonStudy == nil {
            PCBottomBar {
                Button("Done watching") { saveDone(course) }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("course-complete")
            }
        }
    }
}
