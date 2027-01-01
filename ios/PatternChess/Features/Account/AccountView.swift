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

/// A page inside the account sheet (pushed in place, so a lock's paywall
/// still opens over the sheet).
enum AccountPage: String, Identifiable {
    case achievements, avatar, flair
    var id: String { rawValue }
}

/// The account sheet from the avatar, grouped like the web's /profile:
/// the header (avatar, flair, rank, achievements), then Accounts, Daily plan,
/// Training, Look, Email, Supporter, Community, then app, support and legal,
/// sign out. All in the site look: cards, ink borders, mono labels; no stock
/// settings list.
struct AccountView: View {
    @Environment(AppModel.self) private var app
    @Environment(AuthStore.self) private var auth
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var achievements = AchievementsModel.shared
    @State private var confirmSignOut = false
    @State private var confirmDelete = false
    @State private var showDeleted = false
    @State private var appleStillActive = false
    @State private var deleteError: String?
    @State private var showLicences = false
    @State private var deleting = false
    @State private var page: AccountPage?
    @State private var buying: LookForSale?

    var body: some View {
        ZStack {
            main
                .opacity(page == nil ? 1 : 0)
                .accessibilityHidden(page != nil)
            if let page {
                subpage(page)
                    .transition(.move(edge: .trailing))
                    .zIndex(1)
            }
        }
        .pcScreen()
        .overlay {
            if let look = buying {
                BuyLookDialog(
                    look: look,
                    onBought: { buying = nil; Task { await wear(look.item) } },
                    onBaron: { buying = nil; router.paywall = .item(look.name) },
                    onClose: { withAnimation(.snappy) { buying = nil } }
                )
            }
        }
        .achievementCelebration()
        .task(id: app.profile?.id) { await achievements.load(app) }
        .onChange(of: app.profile) { _, p in if let p { achievements.refreshProfileMetrics(p) } }
        .sheet(isPresented: $showLicences) { LicencesView() }
        .pcConfirm(isPresented: $confirmSignOut, title: "Sign out of PatternChess?", confirm: "Sign out", cancel: "Stay") {
            dismiss()
            Task { await auth.signOut() }
        }
        .pcConfirm(
            isPresented: $confirmDelete, title: "Delete your account?",
            message: "This deletes your games, positions, progress and settings for good. A web Supporter subscription is canceled. This can't be undone.",
            confirm: "Delete everything", cancel: "Keep my account"
        ) { Task { await deleteAccount() } }
        .fullScreenCover(isPresented: $showDeleted) {
            PCEmptyState(
                title: "Account deleted",
                message: appleStillActive
                    ? "Your App Store subscription keeps renewing until you cancel it in Settings → Apple ID → Subscriptions."
                    : "Thanks for training with PatternChess.",
                icon: .correct, actionTitle: "Done", action: { auth.finishDeletion() }
            )
            .pcScreen()
        }
        .onAppear {
            #if DEBUG
            if let raw = ProcessInfo.processInfo.environment["PC_DEBUG_ACCOUNT_SUB"], let p = AccountPage(rawValue: raw) { page = p }
            #endif
        }
    }

    private func wear(_ item: RewardItem) async {
        switch item {
        case .theme(let id): await app.update([.theme: .string(id)])
        case .pieceSet(let id): await app.update([.pieceSet: .string(id)])
        default: break
        }
    }

    private func open(_ p: AccountPage?) {
        withAnimation(.snappy(duration: 0.28)) { page = p }
    }

    @ViewBuilder private func subpage(_ p: AccountPage) -> some View {
        VStack(spacing: 0) {
            switch p {
            case .achievements: AchievementsView { open(nil) }
            case .avatar: AvatarBuilderView { open(nil) }
            case .flair: FlairPickerView { open(nil) }
            }
        }
        .background(PC.bg)
    }

    private var main: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Account", leading: .close) { dismiss() }
            ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    AccountHeader(open: open)
                    if app.updateFailed {
                        Text("That change didn't save. Check your connection and try again.")
                            .font(PCFont.bodyStrong)
                            .foregroundStyle(PC.incorrectText)
                            .pcCard(padding: 12)
                            .accessibilityIdentifier("settings-error")
                    }
                    AccountsSection()
                    AccountSection(title: "Daily plan", card: false) { CommitmentPicker() }
                    TrainingSection()
                    LookSection(onBuy: { look in withAnimation(.snappy) { buying = look } }, openAvatar: { open(.avatar) })
                    EmailSection()
                    SupporterSection()
                    CommunitySection()
                    AccountSection(title: "Support") {
                        PCLinkRow(title: "Send feedback", glyph: .mail) {
                            if let url = URL(string: "mailto:elliot@patternchess.com?subject=PatternChess%20iOS") { openURL(url) }
                        }
                        PCLinkRow(title: "Open PatternChess on the web", glyph: .globe) { openURL(APIConfig.siteURL) }
                    }
                    AccountSection(title: "Legal") {
                        PCLinkRow(title: "Privacy policy", glyph: .shield) { openURL(APIConfig.siteURL.appendingPathComponent("privacy")) }
                        PCLinkRow(title: "Terms of service", glyph: .doc) { openURL(APIConfig.siteURL.appendingPathComponent("terms")) }
                        PCLinkRow(title: "Open-source licences", glyph: .code) { showLicences = true }
                    }
                    VStack(spacing: 10) {
                        Button("Sign out") { confirmSignOut = true }
                            .buttonStyle(.pcSecondary)
                            .accessibilityIdentifier("sign-out")
                        Button { confirmDelete = true } label: {
                            HStack(spacing: 8) {
                                if deleting { PCLoader(size: 18) }
                                Text(deleting ? "Deleting your account…" : "Delete account")
                            }
                            .font(PCFont.label)
                            .foregroundStyle(PC.incorrectText)
                            .frame(minHeight: PC.tap)
                        }
                        .buttonStyle(PCRowButtonStyle())
                        .disabled(deleting)
                        .accessibilityIdentifier("delete-account")
                        if let deleteError { Text(deleteError).font(PCFont.small).foregroundStyle(PC.incorrectText) }
                        Text(versionLine).font(PCFont.mono(12)).foregroundStyle(PC.ink)
                    }
                    .frame(maxWidth: .infinity)
                }
                .padding(16)
            }
            .accessibilityIdentifier("account-scroll")
            .task {
                #if DEBUG
                // Screenshots: PC_DEBUG_ACCOUNT_SCROLL=Email scrolls to that section.
                // "Email@bottom" puts it at the bottom edge instead.
                if let raw = ProcessInfo.processInfo.environment["PC_DEBUG_ACCOUNT_SCROLL"] {
                    let parts = raw.split(separator: "@").map(String.init)
                    try? await Task.sleep(for: .seconds(2))
                    proxy.scrollTo(parts[0], anchor: parts.count > 1 && parts[1] == "bottom" ? .bottom : .top)
                }
                #endif
            }
            }
        }
    }

    private var versionLine: String {
        let v = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        let b = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
        return "PatternChess \(v) (\(b))"
    }

    private func deleteAccount() async {
        deleteError = nil
        deleting = true
        defer { deleting = false }
        do {
            let result = try await auth.deleteAccount()
            appleStillActive = result.appleSubscriptionActive
            showDeleted = true
        } catch {
            deleteError = "We couldn't delete your account. \(PCErrorState.message(error))"
        }
    }
}

/// One titled group of settings: a heading over a card (or bare content).
struct AccountSection<Content: View>: View {
    var title: String
    var card = true
    var id: String? = nil
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionLabel(text: title)
            if card {
                VStack(alignment: .leading, spacing: 14) { content() }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .pcCard()
            } else {
                content()
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(id ?? "section-\(title.lowercased().replacingOccurrences(of: " ", with: "-"))")
        .id(title)
    }
}

extension AppModel {
    /// A toggle bound to one boolean profile column (optimistic: the local
    /// copy changes at once, the server's row follows).
    func binding(_ key: KeyPath<ProfileRow, Bool?>, _ field: ProfileField, default def: Bool) -> Binding<Bool> {
        Binding(
            get: { self.profile?[keyPath: key] ?? def },
            set: { value in Task { await self.update([field: .bool(value)]) } }
        )
    }
}

/// A setting row with the site's square switch.
struct PCToggleRow: View {
    var title: String
    var detail: String? = nil
    @Binding var isOn: Bool
    var body: some View {
        Toggle(isOn: $isOn) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                if let detail {
                    Text(detail).font(PCFont.small).foregroundStyle(PC.ink).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .toggleStyle(.pc)
    }
}

/// Consistent 5+1 / Improver 10+1 / Serious 15+1 / Prodigy 20+2, all free
/// (a custom goal past 20 is a supporter plan): COMMITMENT_PRESETS. Each preset is a bordered tile with
/// full-ink text (selected = accent box and a thicker border); a lock leads
/// to checkout, never a dimmed row.
struct CommitmentPicker: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    var body: some View {
        let current = app.storedGoals.level
        VStack(spacing: 8) {
            ForEach(DailyGoal.commitmentPresetOrder, id: \.self) { level in
                let goals = DailyGoal.goalsFor(level)
                let locked = DailyGoal.needsSupporter(goals) && !app.isSupporter
                let selected = level == current
                Button {
                    if locked {
                        router.paywall = .item("The \(level.label) plan")
                        return
                    }
                    Task {
                        await app.update([
                            .commitmentLevel: .string(level.rawValue),
                            .dailyPositionsGoal: .int(goals.positionsPerDay),
                            .dailyGamesGoal: .int(goals.gamesPerDay),
                            // A preset is the suggested plan again.
                            .dailyPlan: nil,
                        ])
                        await app.refreshCounts()
                    }
                } label: {
                    HStack(spacing: 12) {
                        Rectangle()
                            .fill(selected ? PC.action : PC.surface)
                            .frame(width: 28, height: 28)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                            .overlay { if selected { Glyph(.check, size: 16).foregroundStyle(PC.onAction) } }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(level.label)
                                .font(PCFont.headingMD)
                                .foregroundStyle(PC.ink)
                            Text(DailyGoal.planSummary(goals))
                                .font(PCFont.small)
                                .foregroundStyle(PC.ink)
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        Spacer(minLength: 0)
                        if locked { LockBadge(text: "Supporter") }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(selected ? PC.surface3 : PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 3 : PC.hairline))
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityIdentifier("commitment-\(level.rawValue)")
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
    }
}

struct LicencesView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var showGPL = false
    private let entries: [(String, String)] = [
        ("Stockfish", "Stockfish 17 by the Stockfish developers, GNU General Public License v3, with its NNUE networks. Source: github.com/official-stockfish/Stockfish."),
        ("ChessKitEngine", "chesskit-engine by the chesskit-app authors, MIT licence. Runs Stockfish on the device."),
        ("Maia", "The bots' Maia chess nets by the CSSLab (McIlroy-Young, Sen, Kleinberg and Anderson), GNU General Public License v3, converted to Core ML for this app. Source: github.com/CSSLab/maia-chess."),
        ("ChessKit", "chesskit-swift by the chesskit-app authors, MIT licence. Chess rules, FEN and SAN."),
        ("Chess pieces", "Classic: cburnett by Colin M.L. Burnett, via chessground (GPLv2+ / CC BY-SA 3.0 / BSD). Chessnut: Alexis Luengas, Apache 2.0. Vector: RhosGFX, CC0 1.0. Fantasy, Celtic and Spatial: Maurizio Monge, MIT. Sticker, Rough Wooden, Chivalric, Dallenhorn, Ascendant and Planes of Chaos: drawn for PatternChess, with their matching boards."),
        ("Inter", "Inter by Rasmus Andersson, SIL Open Font License 1.1."),
        ("JetBrains Mono", "JetBrains Mono by JetBrains, SIL Open Font License 1.1."),
        ("Lichess and Chess.com marks", "Simple Icons (CC0), used only to name each platform."),
        ("Story music", "Original music by Ari for PatternChess; not covered by the licences above."),
    ]

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Open-source licences", leading: .close) { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("PatternChess").font(PCFont.headingMD)
                        Text("Copyright 2026 EH Solutions LLC. This app is free software: you can share and change it under the GNU General Public License, version 3. It comes with no warranty.").font(PCFont.small)
                        Button("Read the licence") { showGPL = true }
                            .buttonStyle(.pcSecondary)
                            .accessibilityIdentifier("licence-text")
                        Button("Get the source code") {
                            if let url = URL(string: "https://github.com/eharris733/PatternChess") { openURL(url) }
                        }
                        .buttonStyle(.pcSecondary)
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard()
                    ForEach(entries, id: \.0) { e in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(e.0).font(PCFont.headingMD)
                            Text(e.1).font(PCFont.small)
                        }
                        .foregroundStyle(PC.ink)
                        .pcCard()
                    }
                }
                .padding(16)
            }
        }
        .pcScreen()
        .sheet(isPresented: $showGPL) { LicenceTextView() }
    }
}

/// The full GPL (public/LICENSE.txt), its fixed-width lines joined to fit the screen.
struct LicenceTextView: View {
    @Environment(\.dismiss) private var dismiss
    private let paragraphs = Self.load()

    static func load() -> [String] {
        guard let url = Bundle.main.url(forResource: "LICENSE", withExtension: "txt"),
              let text = try? String(contentsOf: url, encoding: .utf8) else { return [] }
        return text.components(separatedBy: "\n\n")
            .map { $0.split(whereSeparator: \.isWhitespace).joined(separator: " ") }
            .filter { !$0.isEmpty }
    }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "GNU GPL, version 3", leading: .close) { dismiss() }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(paragraphs.enumerated()), id: \.offset) { _, text in
                        Text(text).font(PCFont.small).textSelection(.enabled)
                    }
                }
                .foregroundStyle(PC.ink)
                .padding(16)
            }
        }
        .pcScreen()
    }
}
