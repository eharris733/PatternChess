import SwiftUI

/// "Change my plan" (ChangePlanPanel.tsx): one row per goal. Drag a row to
/// move it, − and + set how many a day, and 0 leaves the goal out. Two tips
/// explain that once. The suggested plan stays one tap away. Time controls
/// live in Account → Training.
struct ChangePlanPanel: View {
    let onClose: () -> Void
    /// Which tip shows (0 = none): the screen draws it over everything.
    @Binding var tip: Int
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var order: [PlanStepId] = []
    @State private var counts: [PlanStepId: Int] = [:]
    @State private var dropCourse = false
    @State private var drag: Drag?
    @State private var saving = false
    @State private var failed = false

    private struct Drag: Equatable { var from: Int; var to: Int; var dy: CGFloat }
    private static let rowHeight: CGFloat = 56
    private static let gap: CGFloat = 8
    static let tipsKey = "pc:plan-editor-tips"

    private var stored: DailyGoals { app.storedGoals }
    private var prefs: PlanPrefs? { app.profile?.dailyPlan }
    private var focus: [String]? { app.profile?.onboardingFocus }
    private var base: CommitmentLevel { PlanEdit.base(stored, prefs: prefs) }
    private var course: Course? { app.courses.focus }
    private var rows: [PlanStepId] { order.filter { $0 != .lesson || !app.courses.courses.isEmpty } }

    private func count(_ id: PlanStepId) -> Int { id == .lesson ? (course != nil && !dropCourse ? 1 : 0) : counts[id] ?? 0 }
    private var lastGoal: Bool { rows.filter { $0 != .lesson && count($0) > 0 }.count == 1 }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(ChangePlanCopy.title).font(PCFont.headingMD).accessibilityAddTraits(.isHeader)

            VStack(spacing: Self.gap) {
                ForEach(Array(rows.enumerated()), id: \.element) { i, id in
                    goalRow(id, at: i)
                        .offset(y: offset(i))
                        .zIndex(drag?.from == i ? 1 : 0)
                        .animation(drag?.from == i ? nil : .easeOut(duration: 0.15), value: drag)
                }
            }
            .tutorialTargetIf(tip == 1)

            if failed {
                Text(ChangePlanCopy.error).font(PCFont.small).foregroundStyle(PC.incorrectText)
            }
            VStack(alignment: .leading, spacing: 6) {
                Button("Done") { Task { await save() } }
                    .buttonStyle(.pcPrimary)
                    .disabled(saving)
                    .accessibilityIdentifier("change-plan-save")
                HStack(spacing: 20) {
                    RowLink(text: "Cancel", id: "change-plan-cancel", action: onClose)
                    Spacer(minLength: 0)
                    RowLink(text: ChangePlanCopy.reset, id: "change-plan-reset", action: reset)
                }
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("change-plan")
        .onAppear {
            guard order.isEmpty else { return }
            order = PlanEdit.startOrder(prefs, focus: focus)
            counts = PlanEdit.startCounts(stored, prefs: prefs)
            if !UserDefaults.standard.bool(forKey: Self.tipsKey) { tip = 1 }
        }
    }

    private func goalRow(_ id: PlanStepId, at i: Int) -> some View {
        let name = PlanCopy.stepLabel(id), n = count(id)
        return HStack(spacing: 0) {
            HStack(spacing: 12) {
                Grip().frame(width: 20, height: 20)
                Text(name).font(PCFont.bodyStrong).lineLimit(1).minimumScaleFactor(0.8)
                Spacer(minLength: 0)
            }
            .padding(.leading, 12)
            .frame(height: Self.rowHeight)
            .contentShape(Rectangle())
            .gesture(dragGesture(i))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Move \(name)")
            .accessibilityAdjustableAction { place(i, i + ($0 == .increment ? 1 : -1)) }
            .accessibilityIdentifier("change-plan-\(id.rawValue)-grip")
            HStack(spacing: 0) {
                step("−", label: "Fewer: \(name)", id: "change-plan-\(id.rawValue)-fewer",
                     off: n == 0 || (id != .lesson && lastGoal && PlanEdit.stepCount(id, n, by: -1) == 0)) { resize(id, -1) }
                Text("\(n)").font(PCFont.mono(17, .bold)).monospacedDigit().frame(width: 34)
                    .accessibilityIdentifier("change-plan-\(id.rawValue)-count")
                step("+", label: "More: \(name)", id: "change-plan-\(id.rawValue)-more", off: n >= PlanEdit.range(id).max) { resize(id, 1) }
            }
            .tutorialTargetIf(tip == 2 && i == 0)
        }
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink.opacity(n > 0 ? 1 : 0.4), style: StrokeStyle(lineWidth: PC.border, dash: n > 0 ? [] : [5, 4])))
        .background {
            if drag?.from == i { Rectangle().fill(PC.ink).offset(x: PC.shadowOffset, y: PC.shadowOffset) }
        }
    }

    private func step(_ text: String, label: String, id: String, off: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(text).font(PCFont.mono(22, .bold)).frame(width: PC.tap, height: Self.rowHeight).contentShape(Rectangle())
        }
        .buttonStyle(PCRowButtonStyle())
        .disabled(off)
        .opacity(off ? 0.3 : 1)
        .accessibilityLabel(label)
        .accessibilityIdentifier(id)
    }

    // MARK: Order

    private func dragGesture(_ i: Int) -> some Gesture {
        let pitch = Self.rowHeight + Self.gap
        return DragGesture(minimumDistance: 2, coordinateSpace: .global)
            .onChanged { v in
                if drag == nil { Haptics.tap() }
                let dy = min(CGFloat(rows.count - 1 - i) * pitch, max(-CGFloat(i) * pitch, v.translation.height))
                drag = Drag(from: i, to: i + Int((dy / pitch).rounded()), dy: dy)
            }
            .onEnded { _ in
                if let d = drag { place(d.from, d.to) }
                drag = nil
            }
    }

    /// Where a row sits while one is dragged: under the finger, or a place aside.
    private func offset(_ i: Int) -> CGFloat {
        guard let d = drag else { return 0 }
        let pitch = Self.rowHeight + Self.gap
        if i == d.from { return d.dy }
        if i > d.from, i <= d.to { return -pitch }
        if i < d.from, i >= d.to { return pitch }
        return 0
    }

    private func place(_ from: Int, _ to: Int) {
        let shown = rows
        guard to >= 0, to < shown.count, to != from else { return }
        order = PlanEdit.move(shown, from: from, to: to) + order.filter { !shown.contains($0) }
    }

    // MARK: Counts

    private func resize(_ id: PlanStepId, _ by: Int) {
        if id == .lesson {
            if course != nil { dropCourse = by < 0 } else { router.openCourses() }
            return
        }
        let next = PlanEdit.stepCount(id, counts[id] ?? 0, by: by)
        if by > 0, next > PlanEdit.range(id).free, !app.isSupporter {
            if app.supporterLoaded { router.paywall = .biggerPlan }
            return
        }
        counts[id] = next
    }

    private func reset() {
        order = PlanPrefs.defaultPlanOrder(focus)
        counts = PlanEdit.counts(DailyGoal.goalsFor(base))
    }

    private func save() async {
        saving = true
        failed = false
        defer { saving = false }
        let kept = rows.filter { count($0) > 0 }
        let (goals, plan) = PlanEdit.save(order: order, counts: counts, stored: stored, focus: focus, base: base)
        let uid = app.profile?.id
        await app.update([
            .commitmentLevel: .string(goals.level.rawValue),
            .dailyPositionsGoal: .int(goals.positionsPerDay),
            .dailyGamesGoal: .int(goals.gamesPerDay),
            .dailyPlan: plan.map { .of($0) },
        ])
        if app.updateFailed {
            failed = true
            return
        }
        if course != nil, dropCourse {
            do { try await app.courses.setFocus(nil) } catch {
                failed = true
                return
            }
        }
        PlanDoneLatch.clear(uid: uid)
        Analytics.capture("plan_changed", [
            "level": goals.level.rawValue, "order": kept.map(\.rawValue),
            "train": counts[.train] ?? 0, "openings": counts[.openings] ?? 0,
            "endgames": counts[.endgames] ?? 0, "play": counts[.play] ?? 0,
        ])
        onClose()
        await app.refreshCounts()
    }
}

/// Six dots: the row can be dragged.
private struct Grip: View {
    var body: some View {
        VStack(spacing: 4) {
            ForEach(0..<3, id: \.self) { _ in
                HStack(spacing: 4) {
                    ForEach(0..<2, id: \.self) { _ in Rectangle().fill(PC.ink).frame(width: 3.5, height: 3.5) }
                }
            }
        }
    }
}

private extension View {
    @ViewBuilder func tutorialTargetIf(_ on: Bool) -> some View {
        if on { tutorialTarget() } else { self }
    }
}

/// `changePlan.*` (src/i18n/en.json).
enum ChangePlanCopy {
    static let title = "Change my plan"
    static let reset = "Use the suggested plan"
    static let error = "Couldn't save your plan. Try again."
    static let tips = [
        "Drag a goal up or down to change the order of your day.",
        "Set how many you do a day. At 0, the goal leaves your plan.",
    ]
}
