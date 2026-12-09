import SwiftUI

/// Accounts: your chess sites (games come from these), how you sign in, and
/// which games sync (the web's /profile Accounts group).
struct AccountsSection: View {
    @Environment(AppModel.self) private var app
    @Environment(SyncCoordinator.self) private var sync
    @State private var editing: ChessPlatform?

    var body: some View {
        AccountSection(title: "Accounts") {
            ForEach(ChessPlatform.allCases) { p in
                ChessAccountRow(platform: p, username: username(p)) { editing = p }
            }
            Divider().overlay(PC.ink.opacity(0.3))
            SignInMethodsView()
            Divider().overlay(PC.ink.opacity(0.3))
            SyncPreferencesView()
        }
        .sheet(item: $editing) { p in
            VStack(spacing: 0) {
                PCTopBar(title: p.label, leading: .close) { editing = nil }
                UsernameStep(
                    title: username(p) == nil ? "Add your \(p.label) account" : "Change your \(p.label) account",
                    subtitle: username(p) == nil ? "We only read your public games." : "Games you already have stay here.",
                    cta: "Save", only: p,
                    initial: username(p).map { .init(platform: p, name: $0) },
                    onSubmit: { platform, player in
                        if let message = await ChessAccounts.save(platform, player, app: app) { return message }
                        editing = nil
                        // Fetch the new account's games now; it shows on Today.
                        sync.start(app: app, analyzeLimit: 20)
                        return nil
                    }
                )
            }
            .pcScreen()
        }
    }

    private func username(_ p: ChessPlatform) -> String? {
        let name = p == .chesscom ? app.profile?.chesscomUsername : app.profile?.lichessUsername
        return name?.isEmpty == false ? name : nil
    }
}

/// One linked (or missing) chess account.
private struct ChessAccountRow: View {
    var platform: ChessPlatform
    var username: String?
    var action: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(platform.logo)
                .renderingMode(platform.templateLogo ? .template : .original)
                .resizable()
                .scaledToFit()
                .frame(width: 26, height: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(platform.label).font(PCFont.label)
                Text(username ?? "Not connected").font(PCFont.body).lineLimit(1).minimumScaleFactor(0.8)
            }
            Spacer(minLength: 4)
            Button(username == nil ? "Add" : "Change", action: action)
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .accessibilityIdentifier("chess-account-\(platform.rawValue)")
        }
        .foregroundStyle(PC.ink)
    }
}

/// `SignInMethods`: which buttons open this account. Linking needs the web
/// (OAuth into an existing session), so the change happens there.
private struct SignInMethodsView: View {
    @Environment(AuthStore.self) private var auth
    @Environment(\.openURL) private var openURL
    @State private var providers: [String]?
    @State private var failed = false

    private static let manageURL = URL(string: "https://patternchess.com/profile#settings")!

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Sign-in methods").font(PCFont.label)
            Text("Connect both to open this same account with either button.").font(PCFont.small)
                .fixedSize(horizontal: false, vertical: true)
            if let providers {
                ForEach(rows(providers), id: \.id) { row in
                    HStack(spacing: 10) {
                        logo(row.id)
                        Text(row.label).font(PCFont.body)
                        Spacer(minLength: 4)
                        Text(row.linked ? "Connected" : "Not connected")
                            .font(PCFont.mono(12, row.linked ? .bold : .regular))
                            .foregroundStyle(row.linked ? PC.correctText : PC.ink)
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("sign-in-\(row.id)")
                }
            } else if failed {
                Text("Couldn't load your sign-in methods.").font(PCFont.small)
            } else {
                Skeleton(height: 18)
                Skeleton(height: 18)
            }
            PCLinkRow(title: "Manage on patternchess.com", glyph: .globe) { openURL(Self.manageURL) }
        }
        .foregroundStyle(PC.ink)
        .task {
            do { providers = try await auth.linkedProviders() } catch { failed = true }
        }
    }

    private struct Row { var id: String; var label: String; var linked: Bool }

    /// Google and Lichess always (the two web buttons); Apple and email only when used.
    private func rows(_ linked: [String]) -> [Row] {
        var out = [
            Row(id: "google", label: "Google", linked: linked.contains("google")),
            Row(id: "lichess", label: "Lichess", linked: linked.contains("lichess")),
        ]
        if linked.contains("apple") { out.append(Row(id: "apple", label: "Apple", linked: true)) }
        if linked.contains("credential") { out.append(Row(id: "credential", label: "Email and password", linked: true)) }
        return out
    }

    @ViewBuilder private func logo(_ id: String) -> some View {
        switch id {
        case "google": Image("logo-google").resizable().scaledToFit().frame(width: 20, height: 20)
        case "lichess": Image("logo-lichess").renderingMode(.template).resizable().scaledToFit().frame(width: 20, height: 20)
        case "apple": Glyph(.user, size: 18).frame(width: 20, height: 20)
        default: Glyph(.mail, size: 18).frame(width: 20, height: 20)
        }
    }
}

/// `GameTypePreferences`: rated only (on for new accounts) and time controls.
private struct SyncPreferencesView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        let selected = Set(TimeControlCategory.parseList(app.profile?.preferredTimeControls))
        VStack(alignment: .leading, spacing: 10) {
            Text("Sync preferences").font(PCFont.label)
            PCToggleRow(title: "Rated games only", isOn: app.binding(\.preferredRatedOnly, .preferredRatedOnly, default: true))
                .accessibilityIdentifier("rated-only")
            Text("Time controls").font(PCFont.label).padding(.top, 2)
            HStack(spacing: 8) {
                ForEach(TimeControlCategory.allCases, id: \.self) { tc in
                    let on = selected.contains(tc)
                    Button {
                        var next = selected
                        if on { next.remove(tc) } else { next.insert(tc) }
                        let ordered = TimeControlCategory.allCases.filter(next.contains).map(\.rawValue)
                        Task { await app.update([.preferredTimeControls: .strings(ordered)]) }
                        Haptics.select()
                    } label: {
                        HStack(spacing: 4) {
                            if on { Glyph(.check, size: 11) }
                            Text(tc.label)
                        }
                        .font(PCFont.mono(13, .bold))
                        .foregroundStyle(on ? PC.onAction : PC.ink)
                        .frame(maxWidth: .infinity, minHeight: 38)
                        .background(on ? PC.action : PC.surface)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: on ? PC.border : PC.hairline))
                    }
                    .buttonStyle(PCRowButtonStyle())
                    .accessibilityAddTraits(on ? .isSelected : [])
                    .accessibilityIdentifier("time-control-\(tc.rawValue)")
                }
            }
            Text("Leave all unchecked to include every time control.").font(PCFont.small)
        }
        .foregroundStyle(PC.ink)
    }
}

extension TimeControlCategory {
    var label: String {
        switch self {
        case .bullet: "Bullet"
        case .blitz: "Blitz"
        case .rapid: "Rapid"
        case .classical: "Classical"
        }
    }
}
