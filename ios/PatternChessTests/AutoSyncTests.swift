import XCTest
@testable import PatternChess

/// The app syncs on each return to the foreground, at most every 5 minutes
/// (the web's AUTO_SYNC_WINDOW_MS).
@MainActor
final class AutoSyncTests: XCTestCase {
    func testNoRunYetIsStale() {
        XCTAssertTrue(SyncCoordinator.isStale(lastStart: nil, now: Date(), interval: 300))
    }

    func testRecentRunIsNotStale() {
        let now = Date()
        XCTAssertFalse(SyncCoordinator.isStale(lastStart: now.addingTimeInterval(-299), now: now, interval: 300))
    }

    func testOldRunIsStale() {
        let now = Date()
        XCTAssertTrue(SyncCoordinator.isStale(lastStart: now.addingTimeInterval(-300), now: now, interval: 300))
        XCTAssertTrue(SyncCoordinator.isStale(lastStart: now.addingTimeInterval(-3600), now: now, interval: 300))
    }

    func testDefaultIsFiveMinutes() {
        XCTAssertEqual(SyncCoordinator.autoSyncInterval, 300)
    }
}
