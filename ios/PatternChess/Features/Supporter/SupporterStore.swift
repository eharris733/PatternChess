import Foundation
import Observation
import StoreKit

/// Supporter subscriptions through the App Store (StoreKit 2).
///
/// Products mirror the web's Stripe plans (SUPPORTER_PRICING): yearly
/// ("$5/month, billed annually") and monthly. Prices always come from
/// StoreKit, never from code. Each purchase carries `appAccountToken` = the
/// PatternChess user id, and the signed transaction goes to
/// `POST /api/iap/apple/verify`, which checks Apple's signature and turns on
/// perks server-side (functions/api/iap/apple/[action].ts). Perks are never
/// granted from the client.
@MainActor
@Observable
final class SupporterStore {
    static let annualId = "patternchess_supporter_annual"
    static let monthlyId = "patternchess_supporter_monthly_12"
    static let productIds = [annualId, monthlyId]

    private(set) var products: [Product] = []
    private(set) var loadingProducts = false
    private(set) var purchasing = false
    private(set) var restoring = false
    private(set) var message: String?
    func clearMessage() { message = nil }
    private var updatesTask: Task<Void, Never>?

    /// A plan as the paywall shows it: the App Store's own prices.
    struct Offer: Identifiable, Equatable {
        let id: String
        let price: Decimal
        let displayPrice: String
        /// The price over twelve months, for the yearly plan.
        let perMonth: String
    }

    var offers: [Offer] {
        #if DEBUG
        // The subscription review screenshot: the Simulator has no App Store
        // prices without a development team (ios/store/listing.md has these).
        if products.isEmpty, DebugLaunch.env["PC_DEBUG_PRICES"] != nil {
            return [
                Offer(id: Self.annualId, price: 59.99, displayPrice: "$59.99", perMonth: "$5.00"),
                Offer(id: Self.monthlyId, price: 11.99, displayPrice: "$11.99", perMonth: "$1.00"),
            ]
        }
        #endif
        return products.map {
            Offer(id: $0.id, price: $0.price, displayPrice: $0.displayPrice, perMonth: ($0.price / 12).formatted($0.priceFormatStyle))
        }
    }

    /// What a year costs less than twelve months, in percent.
    static func annualSaving(_ offers: [Offer]) -> Int? {
        guard let a = offers.first(where: { $0.id == annualId })?.price,
              let m = offers.first(where: { $0.id == monthlyId })?.price, m > 0 else { return nil }
        let pct = (1 - (NSDecimalNumber(decimal: a).doubleValue / (NSDecimalNumber(decimal: m).doubleValue * 12))) * 100
        return pct > 0 ? Int(pct.rounded()) : nil
    }

    /// Called after the server confirms a purchase (reload supporter status).
    var onVerified: (() async -> Void)?

    init() {
        updatesTask = Task { [weak self] in
            for await update in Transaction.updates {
                await self?.handle(update)
            }
        }
    }

    func loadProducts() async {
        guard products.isEmpty, !loadingProducts else { return }
        loadingProducts = true
        defer { loadingProducts = false }
        do {
            products = try await Product.products(for: Self.productIds)
                .sorted { $0.id == Self.annualId && $1.id != Self.annualId }
        } catch {
            // The sheet shows "Couldn't load the prices" with a retry.
        }
    }

    func purchase(_ product: Product, userId: String) async {
        purchasing = true
        message = nil
        defer { purchasing = false }
        var options: Set<Product.PurchaseOption> = []
        if let token = UUID(uuidString: userId) { options.insert(.appAccountToken(token)) }
        do {
            switch try await product.purchase(options: options) {
            case .success(let verification):
                await handle(verification)
            case .pending:
                message = "Your purchase is waiting for approval."
            case .userCancelled:
                break
            @unknown default:
                break
            }
        } catch {
            message = "The purchase didn't go through. You haven't been charged."
        }
    }

    /// "Restore purchases": re-send every current entitlement to the server.
    func restore() async {
        restoring = true
        message = nil
        defer { restoring = false }
        try? await AppStore.sync()
        var found = false
        for await entitlement in Transaction.currentEntitlements {
            found = true
            await handle(entitlement)
        }
        if found, message == nil { message = "Your subscription is restored." }
        if !found { message = "No App Store subscription found for this Apple ID." }
    }

    private func handle(_ result: VerificationResult<Transaction>) async {
        guard case .verified(let transaction) = result, Self.productIds.contains(transaction.productID) else { return }
        do {
            try await verifyOnServer(jws: result.jwsRepresentation)
            await transaction.finish()
            message = nil
            await onVerified?()
        } catch {
            // Leave the transaction unfinished: StoreKit re-delivers it on the
            // next launch through Transaction.updates and we try again.
            message = "Purchase received. We'll turn on your perks as soon as we can reach PatternChess."
        }
    }

    private func verifyOnServer(jws: String) async throws {
        struct Body: Encodable { let signedTransaction: String }
        var req = URLRequest(url: APIConfig.baseURL.appendingPathComponent("api/iap/apple/verify"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = RPCClient.shared.tokenProvider?() { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        req.httpBody = try JSONEncoder().encode(Body(signedTransaction: jws))
        let (data, response) = try await RPCClient.shared.perform(req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let msg = (try? JSONDecoder().decode([String: RPCClient.ErrorBody].self, from: data))?["error"]?.message
            throw APIError(status: status, code: "iap_\(status)", message: msg ?? "Verification failed")
        }
    }
}
