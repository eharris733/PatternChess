import StoreKit
import StoreKitTest
import XCTest
@testable import PatternChess

/// End to end against a local backend with APPLE_IAP_ALLOW_XCODE=1:
/// StoreKitTest buys the yearly plan (no dialogs), SupporterStore sends the
/// Xcode-signed transaction to /api/iap/apple/verify, and supporters.mine then
/// reports perks. Skipped without TEST_RUNNER_PC_DEV_EMAIL/PASSWORD.
@MainActor
final class SupporterPurchaseTests: XCTestCase {
    func testYearlyPurchaseTurnsOnPerks() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let email = env["PC_DEV_EMAIL"], let password = env["PC_DEV_PASSWORD"] else {
            throw XCTSkip("needs a local backend (PC_DEV_EMAIL / PC_DEV_PASSWORD)")
        }
        if let base = env["PC_API_BASE_URL"], let url = URL(string: base) { APIConfig.baseURL = url }

        let session = try SKTestSession(configurationFileNamed: "Supporter")
        session.disableDialogs = true
        session.clearTransactions()
        session.resetToDefaultState()

        let auth = AuthStore()
        await auth.signInWithEmail(email: email, password: password, createAccount: false)
        let userId = try XCTUnwrap(auth.user?.id, auth.errorMessage ?? "sign-in failed")

        let store = SupporterStore()
        var verified = false
        store.onVerified = { verified = true }
        await store.loadProducts()
        if store.products.isEmpty {
            // storekitd only serves a StoreKit configuration to development-signed
            // builds ("not installed for development" for unsigned/ad-hoc ones).
            throw XCTSkip("StoreKit testing needs a development-signed build (set DEVELOPMENT_TEAM)")
        }
        XCTAssertEqual(Set(store.products.map(\.id)), Set(SupporterStore.productIds))
        let annual = try XCTUnwrap(store.products.first { $0.id == SupporterStore.annualId })
        XCTAssertEqual(store.offers.first?.displayPrice, annual.displayPrice)

        await store.purchase(annual, userId: userId)
        XCTAssertTrue(verified, store.message ?? "server did not verify the purchase")

        let status = try await API.mySupporterStatus()
        XCTAssertTrue(status?.isActive() ?? false, "perks should be on after an App Store purchase")
        XCTAssertTrue(status?.appleActive() ?? false)
    }

    func testAnnualSaving() {
        func offer(_ id: String, _ price: Decimal) -> SupporterStore.Offer {
            .init(id: id, price: price, displayPrice: "", perMonth: "")
        }
        let year = SupporterStore.annualId, month = SupporterStore.monthlyId
        XCTAssertEqual(SupporterStore.annualSaving([offer(year, 59.99), offer(month, 11.99)]), 58)
        XCTAssertNil(SupporterStore.annualSaving([offer(year, 120), offer(month, 10)]), "no saving, no badge")
        XCTAssertNil(SupporterStore.annualSaving([offer(year, 59.99)]))
    }
}
