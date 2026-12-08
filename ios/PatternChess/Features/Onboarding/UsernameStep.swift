import SwiftUI

/// "What's your username?": pick the site, type the name, see it's you. Used
/// by guests, by new accounts and by Account → Chess accounts.
struct UsernameStep: View {
    var title = "What's your username?"
    var subtitle: String? = "Public games only. No password."
    var cta: String
    /// Fixed site (changing one account); nil lets the player pick.
    var only: ChessPlatform? = nil
    var initial: TypedUsername? = nil
    /// Saves the choice; returns a message when it didn't work.
    var onSubmit: (ChessPlatform, PlayerLookup) async -> String?
    /// Every edit, so a sign-in from here can carry the name along.
    var onTyped: (TypedUsername) -> Void = { _ in }

    struct TypedUsername: Equatable {
        var platform: ChessPlatform
        var name: String
    }

    private enum LookupState: Equatable {
        case idle, looking, found(PlayerLookup), notFound(other: ChessPlatform?), unavailable
    }

    @State private var platform: ChessPlatform = .chesscom
    @State private var username = ""
    @State private var state: LookupState = .idle
    @State private var lookupTask: Task<Void, Never>?
    @State private var saving = false
    @State private var error: String?
    @FocusState private var focused: Bool

    var body: some View {
        ScrollViewReader { scroller in
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(PCFont.headingXL).lineLimit(2).minimumScaleFactor(0.8).fixedSize(horizontal: false, vertical: true)
                    if let subtitle { Text(subtitle).font(PCFont.body).fixedSize(horizontal: false, vertical: true) }
                }
                if only == nil { sitePicker }
                field
                result.id("result")
                if let error {
                    Text(error)
                        .font(PCFont.label)
                        .foregroundStyle(PC.incorrectText)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("username-error")
                }
            }
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
        }
        // The answer sits at the end: keep it above the keyboard.
        .onChange(of: state) { _, new in
            guard new != .idle else { return }
            withAnimation(.easeOut(duration: 0.25)) { scroller.scrollTo("result", anchor: .bottom) }
        }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            PCBottomBar(rule: false) {
                Button {
                    Task { await submit() }
                } label: {
                    if saving { PCLoader(size: 22) } else { Text(cta) }
                }
                .buttonStyle(.pcPrimary)
                .disabled(!canSubmit)
                .accessibilityIdentifier("username-continue")
            }
        }
        .pcScreen()
        .onAppear {
            if let only { platform = only }
            if let initial, username.isEmpty {
                if only == nil { platform = initial.platform }
                username = initial.name
            }
            if username.isEmpty { focused = true }
        }
        .onDisappear { lookupTask?.cancel() }
    }

    private var sitePicker: some View {
        HStack(spacing: 10) {
            ForEach(ChessPlatform.allCases) { p in
                let on = platform == p
                Button {
                    guard platform != p else { return }
                    platform = p
                    scheduleLookup()
                } label: {
                    HStack(spacing: 8) {
                        Image(p.logo)
                            .renderingMode(p.templateLogo ? .template : .original)
                            .resizable()
                            .scaledToFit()
                            .frame(width: 22, height: 22)
                        Text(p.label).font(PCFont.bodyStrong).lineLimit(1).minimumScaleFactor(0.8)
                    }
                    .foregroundStyle(PC.ink)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    // Selected like the plan picker: the sites' own logo colours need a plain tile.
                    .background(on ? PC.surface3 : PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: on ? 4 : PC.hairline))
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityAddTraits(on ? .isSelected : [])
                .accessibilityIdentifier("platform-\(p.rawValue)")
            }
        }
    }

    private var field: some View {
        HStack(spacing: 8) {
            TextField("\(platform.label) username", text: $username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.asciiCapable)
                .submitLabel(.go)
                .focused($focused)
                .font(PCFont.mono(20, .semibold, relativeTo: .title3))
                .onChange(of: username) { _, _ in scheduleLookup() }
                .onSubmit { Task { await submit() } }
                .accessibilityIdentifier("username-field")
            if !username.isEmpty {
                Button { username = ""; focused = true } label: {
                    Glyph(.close, size: 14).frame(width: PC.tap, height: PC.tap).contentShape(Rectangle())
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityLabel("Clear")
            }
        }
        .foregroundStyle(PC.ink)
        .padding(.leading, 14)
        .frame(minHeight: 58)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: focused ? 3 : PC.border))
    }

    @ViewBuilder private var result: some View {
        switch state {
        case .idle:
            EmptyView()
        case .looking:
            PlayerCard(player: nil, platform: platform)
        case .found(let player):
            PlayerCard(player: player, platform: platform)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("lookup-found")
        case .notFound(let other):
            CoachCard {
                Text("No \(platform.label) player called \(username).").font(PCFont.bodyStrong)
                if let other {
                    Button("Use \(username) on \(other.label)") {
                        platform = other
                        scheduleLookup()
                    }
                    .buttonStyle(.pc(.secondary, compact: true))
                    .accessibilityIdentifier("username-switch-site")
                } else {
                    Text("Check the spelling.").font(PCFont.body)
                }
            }
            .accessibilityIdentifier("lookup-missing")
        case .unavailable:
            CoachCard {
                Text("We couldn't reach \(platform.label).").font(PCFont.bodyStrong)
                Text("Check your connection, then try again.").font(PCFont.body)
                Button("Try again") { scheduleLookup() }
                    .buttonStyle(.pc(.secondary, compact: true))
            }
            .accessibilityIdentifier("lookup-unavailable")
        }
    }

    private var canSubmit: Bool {
        guard !saving, case .found(let p) = state else { return false }
        return (p.games ?? 1) > 0
    }

    private func scheduleLookup() {
        lookupTask?.cancel()
        error = nil
        let name = username.trimmingCharacters(in: .whitespacesAndNewlines), p = platform
        onTyped(.init(platform: p, name: name))
        guard name.count >= 2 else { state = .idle; return }
        state = .looking
        lookupTask = Task {
            try? await Task.sleep(for: .milliseconds(450))
            if Task.isCancelled { return }
            let outcome = await PlayerLookup.fetch(name, on: p)
            if Task.isCancelled { return }
            switch outcome {
            case .found(let player):
                state = .found(player)
                Haptics.select()
            case .unavailable:
                state = .unavailable
            case .notFound:
                var other: ChessPlatform?
                if only == nil, await PlayerLookup.fetch(name, on: p.other).player != nil { other = p.other }
                if Task.isCancelled { return }
                state = .notFound(other: other)
            }
        }
    }

    private func submit() async {
        guard canSubmit, case .found(let player) = state else { return }
        focused = false
        saving = true
        error = await onSubmit(platform, player)
        saving = false
    }
}

/// The player we found: picture, name, games and ratings. `nil` draws the same
/// card still filling in, so nothing jumps when it arrives.
struct PlayerCard: View {
    var player: PlayerLookup?
    var platform: ChessPlatform

    var body: some View {
        VStack(spacing: 14) {
            HStack(spacing: 12) {
                avatar
                VStack(alignment: .leading, spacing: 4) {
                    if let player {
                        Text(player.username).font(PCFont.headingLG).lineLimit(1).minimumScaleFactor(0.6)
                        Text(gamesLine(player)).font(PCFont.small)
                    } else {
                        Skeleton(width: 150, height: 22)
                        Skeleton(width: 90, height: 14)
                    }
                }
                Spacer(minLength: 0)
                if let player, (player.games ?? 1) > 0 { Icon(.correct, size: 34) }
            }
            if player == nil || player?.ratings.isEmpty == false {
                HStack(spacing: 8) {
                    if let player {
                        ForEach(player.ratings, id: \.label) { r in
                            // String(_:) so a rating never gets a thousands separator.
                            StatTile(icon: r.icon, value: String(r.rating), label: r.label)
                        }
                    } else {
                        ForEach(0..<3, id: \.self) { _ in
                            VStack(spacing: 8) {
                                Skeleton(width: 34, height: 34)
                                Skeleton(width: 50, height: 18)
                                Skeleton(width: 40, height: 10)
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.3), lineWidth: PC.border))
                        }
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 14, shadow: player != nil)
    }

    private var avatar: some View {
        Group {
            if let url = player?.avatar {
                AsyncImage(url: url) { $0.resizable().scaledToFill() } placeholder: { letter }
            } else if player != nil {
                letter
            } else {
                Skeleton(width: 56, height: 56)
            }
        }
        .frame(width: 56, height: 56)
        .clipped()
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }

    private var letter: some View { AccountGlyph(name: player?.username, size: 56) }

    private func gamesLine(_ p: PlayerLookup) -> String {
        guard let g = p.games else { return platform.label }
        if g == 0 { return "No games on \(platform.label) yet" }
        return "\(g.formatted()) game\(g == 1 ? "" : "s") on \(platform.label)"
    }
}
