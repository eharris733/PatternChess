import Foundation

/// Port of src/lib/importDefaults.ts (2026-12-03): new accounts import rated
/// blitz, rapid and classical games. A first import under those defaults that
/// finds fewer than `slimFirstImport` games takes bullet and casual games too,
/// and the profile keeps the wider filters so later syncs find games.
enum ImportDefaults {
    static let timeControls: [TimeControlCategory] = [.blitz, .rapid, .classical]
    static let slimFirstImport = 20

    /// The filters are still the defaults (never changed by hand).
    static func isDefault(ratedOnly: Bool?, timeControls raw: [String]?) -> Bool {
        let tcs = Set(TimeControlCategory.parseList(raw))
        return (ratedOnly ?? false) && tcs == Set(timeControls)
    }

    /// The profile after a slim first import widened it.
    static var widenedPatch: [ProfileField: RPCValue?] {
        [
            .preferredRatedOnly: .bool(false),
            .preferredTimeControls: .array(TimeControlCategory.allCases.map { .string($0.rawValue) }),
        ]
    }

    /// What a guest's profile starts with (GuestTrainingRoot).
    static var guestPatch: [ProfileField: RPCValue?] {
        [
            .preferredRatedOnly: .bool(true),
            .preferredTimeControls: .array(timeControls.map { .string($0.rawValue) }),
        ]
    }
}
