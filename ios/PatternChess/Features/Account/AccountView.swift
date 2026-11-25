import SwiftUI

/// Appearance follows the system unless the player picks one (per device).
enum AppearanceSetting: String, CaseIterable {
    case system = "System", light = "Light", dark = "Dark"
    var scheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

/// The account sheet from the avatar (Chessigma's Account screen): who you
/// are, Supporter, daily plan, training settings, app settings, support and
/// legal, sign out.
struct AccountView: View {
    @Environment(AppModel.self) private var app
    @Environment(AuthStore.self) private var auth
    @Environment(AppRouter.self) private var router
    @Environment(SupporterStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @AppStorage("pc:appearance") private var appearance: AppearanceSetting = .system
    @AppStorage("pc:haptics") private var haptics = true
    @State private var confirmSignOut = false
    @State private var confirmDelete = false
    @State private var showDeleted = false
    @State private var appleStillActive = false
    @State private var deleteError: String?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 14) {
                        AccountGlyph(name: app.profile?.displayName, size: 48)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(app.profile?.displayName ?? "Player").font(PCFont.headingMD)
                            if let email = auth.user?.email { Text(email).font(PCFont.small) }
                            HStack(spacing: 6) {
                                if let l = app.profile?.lichessUsername, !l.isEmpty { AccountChip(logo: "logo-lichess", template: true, name: l) }
                                if let c = app.profile?.chesscomUsername, !c.isEmpty { AccountChip(logo: "logo-chesscom", template: false, name: c) }
                            }
                        }
                    }
                    .foregroundStyle(PC.ink)
                    .padding(.vertical, 4)
                }

                Section("Supporter") {
                    if app.isSupporter {
                        Label("You're a supporter. Thank you.", systemImage: "heart.fill")
                            .font(PCFont.body)
                            .foregroundStyle(PC.ink)
                    } else {
                        Button {
                            router.showAccount = false
                            router.paywall = .general
                        } label: {
                            Label("Become a supporter", systemImage: "heart")
                        }
                        .buttonStyle(.pcPrimary)
                        .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                    }
                    Button("Restore purchases") { Task { await store.restore() } }
                    if let msg = store.message { Text(msg).font(PCFont.small) }
                }

                Section("Daily plan") {
                    CommitmentPicker()
                }

                Section("Training") {
                    Toggle("Show the answer after a miss", isOn: binding(\.showAnswerOnMiss, .showAnswerOnMiss, default: false))
                    Toggle("Play sounds", isOn: binding(\.soundsEnabled, .soundsEnabled, default: true))
                    Toggle("Rated games only", isOn: binding(\.preferredRatedOnly, .preferredRatedOnly, default: true))
                }

                Section("App") {
                    Picker("Appearance", selection: $appearance) {
                        ForEach(AppearanceSetting.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                    }
                    Toggle("Haptics", isOn: $haptics)
                }

                Section("Support") {
                    Button("Send feedback") {
                        if let url = URL(string: "mailto:elliot@patternchess.com?subject=PatternChess%20iOS") { openURL(url) }
                    }
                    Button("Open PatternChess on the web") { openURL(APIConfig.siteURL) }
                }

                Section("Legal") {
                    Button("Privacy policy") { openURL(APIConfig.siteURL.appendingPathComponent("privacy")) }
                    Button("Terms of service") { openURL(APIConfig.siteURL.appendingPathComponent("terms")) }
                    NavigationLink("Open-source licences") { LicencesView() }
                }

                Section {
                    Button("Sign out", role: .destructive) { confirmSignOut = true }
                        .accessibilityIdentifier("sign-out")
                    Button("Delete account", role: .destructive) { confirmDelete = true }
                        .accessibilityIdentifier("delete-account")
                    if let deleteError { Text(deleteError).font(PCFont.small).foregroundStyle(PC.incorrect) }
                } footer: {
                    Text("PatternChess \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "") (\(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""))")
                        .font(PCFont.mono(11))
                }
            }
            .font(PCFont.body)
            .tint(PC.accent)
            .scrollContentBackground(.hidden)
            .background(PC.bg)
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() }.font(PCFont.mono(14, .semibold)) }
            }
            .confirmationDialog("Sign out of PatternChess?", isPresented: $confirmSignOut, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) {
                    dismiss()
                    Task { await auth.signOut() }
                }
            }
            .alert("Delete your account?", isPresented: $confirmDelete) {
                Button("Delete everything", role: .destructive) { Task { await deleteAccount() } }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("This deletes your games, positions, progress and settings for good. A web Supporter subscription is canceled. This can't be undone.")
            }
            .alert("Account deleted", isPresented: $showDeleted) {
                Button("OK") { auth.finishDeletion() }
            } message: {
                Text(appleStillActive
                     ? "Your App Store subscription keeps renewing until you cancel it in Settings → Apple ID → Subscriptions."
                     : "Thanks for training with PatternChess.")
            }
        }
        .preferredColorScheme(appearance.scheme)
    }

    private func deleteAccount() async {
        deleteError = nil
        do {
            let result = try await auth.deleteAccount()
            appleStillActive = result.appleSubscriptionActive
            showDeleted = true
        } catch {
            deleteError = (error as? APIError)?.message ?? "We couldn't delete your account. Try again."
        }
    }

    /// A toggle bound to one boolean profile column (optimistic: the local
    /// copy updates when the write returns).
    private func binding(_ key: KeyPath<ProfileRow, Bool?>, _ field: ProfileField, default def: Bool) -> Binding<Bool> {
        Binding(
            get: { app.profile?[keyPath: key] ?? def },
            set: { value in Task { await app.update([field: .bool(value)]) } }
        )
    }
}

/// Casual 5+1 / Regular 10+1 / Serious 20+2 / Obsessed 30+3 (Obsessed is a
/// supporter plan): COMMITMENT_PRESETS.
struct CommitmentPicker: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    var body: some View {
        let current = app.storedGoals.level
        ForEach(DailyGoal.commitmentPresetOrder, id: \.self) { level in
            let goals = DailyGoal.goalsFor(level)
            let locked = DailyGoal.needsSupporter(goals) && !app.isSupporter
            Button {
                if locked {
                    router.showAccount = false
                    router.paywall = .item("The \(level.label) plan")
                    return
                }
                Task {
                    await app.update([
                        .commitmentLevel: .string(level.rawValue),
                        .dailyPositionsGoal: .int(goals.positionsPerDay),
                        .dailyGamesGoal: .int(goals.gamesPerDay),
                    ])
                    await app.refreshCounts()
                }
            } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(level.label).font(PCFont.headingMD)
                        Text(DailyGoal.planSummary(goals)).font(PCFont.small).multilineTextAlignment(.leading)
                    }
                    Spacer()
                    if locked { LockBadge(text: "Supporter") }
                    if level == current { Image(systemName: "checkmark").foregroundStyle(PC.accent) }
                }
                .foregroundStyle(PC.ink)
            }
            .accessibilityIdentifier("commitment-\(level.rawValue)")
        }
    }
}

struct LicencesView: View {
    private let entries: [(String, String)] = [
        ("Stockfish", "Stockfish 17 by the Stockfish developers, GNU General Public License v3, with its NNUE networks. Source: github.com/official-stockfish/Stockfish. PatternChess's own source: github.com/eharris733/PatternChess."),
        ("ChessKitEngine", "chesskit-engine by the chesskit-app authors, MIT licence. Runs Stockfish on the device."),
        ("ChessKit", "chesskit-swift by the chesskit-app authors, MIT licence. Chess rules, FEN and SAN."),
        ("Chess pieces", "cburnett set by Colin M.L. Burnett, via chessground (GPLv2+ / CC BY-SA 3.0 / BSD)."),
        ("Inter", "Inter by Rasmus Andersson, SIL Open Font License 1.1."),
        ("JetBrains Mono", "JetBrains Mono by JetBrains, SIL Open Font License 1.1."),
        ("Lichess and Chess.com marks", "Simple Icons (CC0), used only to name each platform."),
    ]

    var body: some View {
        List(entries, id: \.0) { e in
            VStack(alignment: .leading, spacing: 4) {
                Text(e.0).font(PCFont.headingMD)
                Text(e.1).font(PCFont.small)
            }
            .foregroundStyle(PC.ink)
        }
        .scrollContentBackground(.hidden)
        .background(PC.bg)
        .navigationTitle("Open-source licences")
    }
}
