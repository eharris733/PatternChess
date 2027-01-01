import Foundation

/// Sends drill results the way the web's trainingStore does:
/// - the SR patch from `SpacedRepetition.applyDrillResult` → `blunders.updateAfterDrill`
///   (the server's guardSrPatch re-checks it),
/// - a `training_sessions` row created on the first result and updated with the
///   goal counts (opening drills excluded, "Train N positions"),
/// - the streak once per session (`recordStreakActivity`).
@MainActor
final class LiveDrillRecorder: DrillRecorder {
    private let app: AppModel
    private var sessionId: String?
    private var creatingSession: Task<String?, Never>?
    private var streakApplied = false
    private(set) var failedWrites = 0

    init(app: AppModel) { self.app = app }

    func record(_ item: BlunderRow, success: Bool, isFirstAttempt: Bool) async -> DrillRecordNote? {
        var state = SrState(of: item)
        let result = SpacedRepetition.applyDrillResult(&state, success: success, isFirstAttempt: isFirstAttempt)
        let solved = success && isFirstAttempt, missed = !success && isFirstAttempt
        do {
            let gold: DrillGold?
            if result.outcome.practice {
                // Practice ahead: only last_drilled_at moves (the server keeps the rung).
                var patch = result.patch
                patch.nextDrillAt = item.nextDrillAt ?? patch.nextDrillAt
                gold = try await API.updateBlunderAfterDrill(id: item.id, patch: patch, solved: solved, missed: missed)
            } else {
                gold = try await API.updateBlunderAfterDrill(id: item.id, patch: result.patch, solved: solved, missed: missed)
            }
            app.gold.paid(gold)
        } catch {
            failedWrites += 1
            #if DEBUG
            print("[drill] updateAfterDrill failed", error)
            #endif
        }
        if !streakApplied {
            streakApplied = true
            await app.recordStreakActivity()
        }
        return result.outcome.practice ? DrillRecordNote(practiceDueAt: item.nextDrillDate) : nil
    }

    func progress(attempted: Int, correct: Int, goalAttempted: Int, goalCorrect: Int) async {
        guard let id = await ensureSession() else { return }
        do {
            try await API.updateSession(id: id, patch: SessionPatch(blundersAttempted: goalAttempted, blundersCorrect: goalCorrect))
        } catch {
            failedWrites += 1
        }
        await app.refreshCounts()
    }

    /// Stamp the session's end time when the screen closes.
    func finish() async {
        guard let id = sessionId else { return }
        try? await API.updateSession(id: id, patch: SessionPatch(endedAt: ISODate.format(Date())))
        await app.refresh()
    }

    private func ensureSession() async -> String? {
        if let sessionId { return sessionId }
        if let creatingSession { return await creatingSession.value }
        let tz = app.tz
        let task = Task<String?, Never> {
            (try? await API.createSession(localDate: LocalDate.localDate(tz: tz)))?.id
        }
        creatingSession = task
        sessionId = await task.value
        return sessionId
    }
}

extension SrState {
    init(of item: BlunderRow) {
        self.init(
            cycleNumber: item.cycle,
            timesCorrect: item.correctCount,
            timesAttempted: item.attemptCount,
            lastDrillFailed: item.failedLast,
            lastDrilledAt: item.lastDrilledDate,
            nextDrillAt: item.nextDrillDate
        )
    }
}
