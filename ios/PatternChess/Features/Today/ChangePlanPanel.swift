import SwiftUI

/// "Change my plan", offered on Today once the plan is done (the web's
/// ChangePlanPanel): minutes a day, time controls and the target rating.
/// Changes start tomorrow: today's plan stays done (`PlanDoneLatch`).
struct ChangePlanPanel: View {
    let goalLine: GoalLine?
    let onClose: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var level: CommitmentLevel = .regular
    @State private var tcs: [TimeControlCategory] = []
    @State private var target: Int?
    @State private var saving = false
    @State private var failed = false
    @State private var started = false

    private static let levels: [CommitmentLevel] = [.casual, .regular, .serious, .obsessed]

    var body: some View {
        let range = currentRating.map(GoalLine.targetRange)
        VStack(alignment: .leading, spacing: 16) {
            Text(ChangePlanCopy.title).font(PCFont.headingMD).accessibilityAddTraits(.isHeader)

            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline) {
                    Text(ChangePlanCopy.minutes).font(PCFont.label)
                    Spacer()
                    Text("\(DailyGoal.commitmentMinutes[level] ?? 10) min a day · \(level.label)")
                        .font(PCFont.mono(14, .semibold))
                        .accessibilityIdentifier("change-plan-level")
                }
                Slider(
                    value: Binding(
                        get: { Double(Self.levels.firstIndex(of: level) ?? 1) },
                        set: { level = Self.levels[Int($0.rounded())] }
                    ),
                    in: 0...Double(Self.levels.count - 1), step: 1
                )
                .tint(PC.action)
                .accessibilityLabel(ChangePlanCopy.minutes)
                .accessibilityValue("\(DailyGoal.commitmentMinutes[level] ?? 10) minutes, \(level.label)")
                .accessibilityIdentifier("change-plan-minutes")
                Text(DailyGoal.planSummary(DailyGoal.goalsFor(level))).font(PCFont.small)
            }

            VStack(alignment: .leading, spacing: 8) {
                Text(ChangePlanCopy.timeControls).font(PCFont.label)
                HStack(spacing: 8) {
                    ForEach(TimeControlCategory.allCases, id: \.self) { tc in
                        let on = tcs.contains(tc)
                        Button {
                            toggle(tc)
                        } label: {
                            Text(tc.label)
                                .font(PCFont.mono(13, .semibold))
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                                .frame(maxWidth: .infinity, minHeight: PC.tap)
                                .background(on ? PC.action.opacity(0.25) : PC.surface)
                                .overlay(Rectangle().strokeBorder(on ? PC.goldDark : PC.ink, lineWidth: on ? 3 : PC.border))
                        }
                        .buttonStyle(PCRowButtonStyle())
                        .accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
            }

            if let range, let tc = targetTc, let value = target {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(ChangePlanCopy.target(tc)).font(PCFont.label)
                        Spacer()
                        Text(verbatim: String(value)).font(PCFont.mono(15, .semibold)).monospacedDigit()
                            .accessibilityIdentifier("change-plan-target")
                    }
                    Slider(
                        value: Binding(get: { Double(value) }, set: { target = Int($0.rounded()) }),
                        in: Double(range.min)...Double(range.max), step: 10
                    )
                    .tint(PC.action)
                    .accessibilityLabel(ChangePlanCopy.target(tc))
                }
            }

            Text(ChangePlanCopy.fromTomorrow).font(PCFont.small)
            if failed {
                Text(ChangePlanCopy.error).font(PCFont.small).foregroundStyle(PC.incorrectText)
            }
            HStack(spacing: 10) {
                Button(ChangePlanCopy.save) { Task { await save() } }
                    .buttonStyle(.pc(.primary, fullWidth: false, compact: true))
                    .disabled(saving)
                    .accessibilityIdentifier("change-plan-save")
                Button(ChangePlanCopy.cancel, action: onClose)
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("change-plan")
        .onAppear(perform: start)
    }

    private var answersTarget: RatingTarget? { app.profile?.ratingTarget }
    private var targetTc: TimeControlCategory? { answersTarget?.tc ?? goalLine?.tc }
    /// The rating the slider starts from: the goal line's in the target's time control, else the one saved with it.
    private var currentRating: Int? {
        if let line = goalLine, line.tc == targetTc { return line.current }
        return answersTarget?.from
    }

    private func start() {
        guard !started else { return }
        started = true
        let stored = app.storedGoals.level
        level = stored == .custom ? .regular : stored
        tcs = TimeControlCategory.parseList(app.profile?.preferredTimeControls)
        target = answersTarget?.rating ?? currentRating.map { GoalLine.targetRange(current: $0).start }
    }

    /// Keeps at least one time control.
    private func toggle(_ tc: TimeControlCategory) {
        if let i = tcs.firstIndex(of: tc) {
            if tcs.count > 1 { tcs.remove(at: i) }
        } else {
            tcs.append(tc)
        }
    }

    private func save() async {
        let goals = DailyGoal.goalsFor(level)
        if DailyGoal.needsSupporter(goals) && !app.isSupporter {
            router.paywall = .item("The \(level.label) plan")
            return
        }
        saving = true
        failed = false
        defer { saving = false }
        var patch: [ProfileField: RPCValue?] = [:]
        if level != app.storedGoals.level {
            patch[.commitmentLevel] = .string(level.rawValue)
            patch[.dailyPositionsGoal] = .int(goals.positionsPerDay)
            patch[.dailyGamesGoal] = .int(goals.gamesPerDay)
        }
        let saved = TimeControlCategory.parseList(app.profile?.preferredTimeControls)
        if Set(saved) != Set(tcs) { patch[.preferredTimeControls] = .strings(tcs.map(\.rawValue)) }
        if let tc = targetTc, let target, target != answersTarget?.rating {
            var answers = app.profile?.onboardingAnswers ?? [:]
            answers["v"] = .number(1)
            var t: [String: JSONValue] = ["tc": .string(tc.rawValue), "rating": .number(Double(target))]
            if let from = currentRating { t["from"] = .number(Double(from)) }
            answers["target"] = .object(t)
            patch[.onboardingAnswers] = .of(answers)
        }
        guard !patch.isEmpty else { return onClose() }
        await app.update(patch)
        if app.updateFailed {
            failed = true
            return
        }
        Analytics.capture("plan_changed", ["level": level.rawValue, "time_controls": tcs.map(\.rawValue), "target": target as Any])
        await app.refreshCounts()
        onClose()
    }
}

/// `changePlan.*` (src/i18n/en.json).
enum ChangePlanCopy {
    static let open = "Change my plan"
    static let title = "Change my plan"
    static let minutes = "Minutes a day"
    static let timeControls = "Time controls"
    static func target(_ tc: TimeControlCategory) -> String { "Target \(tc.label.lowercased()) rating" }
    static let fromTomorrow = "Changes start tomorrow."
    static let error = "Couldn't save your plan. Try again."
    static let save = "Save"
    static let cancel = "Cancel"
}
