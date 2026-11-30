import Foundation

/// `supporters.mine`: the caller's Stripe mirror row plus `grant_ends_at` (a
/// running supporter grant, e.g. the referral reward). The RPC returns null
/// when the player has neither. Perks = a PERK_STATUSES subscription OR a
/// grant that hasn't ended (src/services/db/supporters.ts `getMySupporterStatus`).
struct SupporterStatus: Codable, Hashable, Sendable {
    /// Stripe status: active | trialing | past_due | canceled | … | `none`.
    var status: String
    var currentPeriodEnd: String?
    var cancelAtPeriodEnd: Bool?
    var firstSupportedAt: String?
    var grantEndsAt: String?
    /// End of a running App Store subscription (bought in this app).
    var appleExpiresAt: String?

    enum CodingKeys: String, CodingKey {
        case status
        case currentPeriodEnd = "current_period_end"
        case cancelAtPeriodEnd = "cancel_at_period_end"
        case firstSupportedAt = "first_supported_at"
        case grantEndsAt = "grant_ends_at"
        case appleExpiresAt = "apple_expires_at"
    }

    static let perkStatuses: Set<String> = ["active", "trialing", "past_due"]

    /// Perks from the subscription itself.
    var subscribed: Bool { Self.perkStatuses.contains(status) }
    /// End of a running grant (nil when none or already over).
    func runningGrantEnd(now: Date = Date()) -> Date? {
        guard let end = grantEndsAt.flatMap(ISODate.parse), end > now else { return nil }
        return end
    }
    /// Supporter perks on now (`SupporterStatus.active` on the web; `useSupporter().isSupporter`).
    func isActive(now: Date = Date()) -> Bool { subscribed || runningGrantEnd(now: now) != nil || appleActive(now: now) }
    /// An App Store subscription is running (manage it in the App Store, not Stripe).
    func appleActive(now: Date = Date()) -> Bool { appleExpiresAt.flatMap(ISODate.parse).map { $0 > now } ?? false }
    /// Ever subscribed (keeps the Early Supporter flair).
    var early: Bool { firstSupportedAt != nil }
    var currentPeriodEndDate: Date? { currentPeriodEnd.flatMap(ISODate.parse) }
}
