import SwiftUI

/// Look (the web's /profile#look): your avatar, theme, piece set, board and light or
/// dark. Rewards unlock on the path, with achievements or in the story;
/// supporters have every path and achievement reward. A lock leads to
/// checkout, except story rewards, which say who to beat.
struct LookSection: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @AppStorage("pc:appearance") private var appearance: AppearanceSetting = .system
    @State private var look = LookModel.shared
    @State private var achievements = AchievementsModel.shared
    @State private var storyHint: String?
    /// A locked look gold can buy was tapped (the account sheet shows the dialog).
    var onBuy: (LookForSale) -> Void
    var openAvatar: () -> Void

    var body: some View {
        let state = achievements.rewardState(app)
        let positions = app.totals?.positions ?? 0
        AccountSection(title: "Look") {
            HStack(spacing: 12) {
                MyAvatar(size: 48, bordered: true)
                Text("Your avatar").font(PCFont.label)
                Spacer(minLength: 4)
                Button("Edit", action: openAvatar)
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("edit-avatar")
            }
            Text("Theme").font(PCFont.label)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 2), spacing: 10) {
                ForEach(PCTheme.allCases) { t in
                    let open = Appearance.unlocked(t, rewards: state, current: app.profile?.theme)
                    ThemeSwatch(theme: t, selected: Appearance.theme == t, locked: !open, earnAt: t.unlockRung, price: price(.theme(t.rawValue))) {
                        if open { Task { await setTheme(t) } } else { locked(.theme(t.rawValue), name: "\(t.label) theme") }
                    }
                }
            }
            Text("Pieces").font(PCFont.label)
            ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 10) {
                    ForEach(PCPieceSet.allCases) { set in
                        let open = Appearance.unlocked(set, rewards: state, current: app.profile?.pieceSet)
                        PieceSetSwatch(set: set, selected: Appearance.pieceSet == set, locked: !open, earnAt: set.unlockRung, price: price(.pieceSet(set.rawValue))) {
                            if open {
                                storyHint = nil
                                Task { await app.update([.pieceSet: set == .cburnett ? nil : .string(set.rawValue)]) }
                            } else {
                                locked(.pieceSet(set.rawValue), name: "\(set.label) pieces")
                            }
                        }
                        .id(set.rawValue)
                    }
                }
                .padding(.bottom, 4)
            }
            // The set you wear is in view, even a story set at the end of the row.
            .onAppear { proxy.scrollTo(Appearance.pieceSet.rawValue, anchor: .center) }
            }
            Text("Board").font(PCFont.label)
            ScrollViewReader { proxy in
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 10) {
                        BoardSkinSwatch(skin: nil, selected: Appearance.boardSkin == nil, locked: false) { setBoard(nil) }
                            .id("theme")
                        ForEach(PCBoardSkin.allCases) { skin in
                            let open = Appearance.unlocked(skin, rewards: state, current: app.profile?.boardSkin)
                            BoardSkinSwatch(skin: skin, selected: Appearance.boardSkin == skin, locked: !open) {
                                if open { setBoard(skin) } else { locked(.board(skin.rawValue), name: "\(skin.label) board") }
                            }
                            .id(skin.rawValue)
                        }
                    }
                    .padding(.bottom, 4)
                }
                .onAppear { proxy.scrollTo(Appearance.boardSkin?.rawValue ?? "theme", anchor: .center) }
            }
            if let storyHint {
                Text(storyHint).font(PCFont.bodyStrong).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("look-story-hint")
            }
            if !app.isSupporter, !app.gold.shopOn {
                Text("The number beside a lock is how many positions earn it. You've trained \(positions).")
                    .font(PCFont.small)
                    .fixedSize(horizontal: false, vertical: true)
            }
            VStack(alignment: .leading, spacing: 8) {
                Text("Appearance").font(PCFont.label)
                PCSegmented(options: AppearanceSetting.allCases, selection: $appearance) { $0.rawValue }
                if look.forcedScheme != nil {
                    Text("Your theme sets light or dark.").font(PCFont.small)
                }
            }
        }
        .foregroundStyle(PC.ink)
    }

    private func setTheme(_ t: PCTheme) async {
        storyHint = nil
        // `board_theme` keeps its 5-value CHECK, so only the originals go there too.
        var patch: [ProfileField: RPCValue?] = [.theme: .string(t.rawValue)]
        if t.isFree { patch[.boardTheme] = .string(t.rawValue) }
        await app.update(patch)
        Haptics.select()
    }

    private func setBoard(_ skin: PCBoardSkin?) {
        storyHint = nil
        Haptics.select()
        Task { await app.update([.boardSkin: skin.map { .string($0.rawValue) }]) }
    }

    /// What gold buys it for; nil when it isn't for sale (or the server has no shop yet).
    private func price(_ item: RewardItem) -> Int? {
        app.gold.on && app.gold.shopOn ? JourneyEngine.shared.price(item) : nil
    }

    /// Every lock leads to the gold price or checkout (CLAUDE.md "Supporter tier"), except a
    /// story reward: only the story earns it.
    private func locked(_ item: RewardItem, name: String) {
        if Rewards.isStoryItem(item) {
            storyHint = "\(name): \(Rewards.unlockHint(item) ?? "Earned in The Lord of the Board")."
        } else if let price = price(item) {
            storyHint = nil
            onBuy(LookForSale(item: item, name: name, price: price))
        } else {
            storyHint = nil
            router.paywall = .item(name)
        }
    }
}

/// A price in gold.
private struct PriceTag: View {
    var price: Int
    var body: some View {
        HStack(spacing: 3) {
            CoinIcon(size: 13)
            Text(price.formatted()).font(PCFont.mono(13, .bold))
        }
        .fixedSize()
    }
}

/// One theme, like the web's ThemePicker tile: on the theme's surface, a
/// 4x4 mini board in its squares beside strips of its page, accent and ink,
/// and the name in its own ink. Default is paper, or ink while
/// it is the one following a dark phone.
private struct ThemeSwatch: View {
    let theme: PCTheme
    let selected: Bool
    let locked: Bool
    /// Positions trained that unlock it.
    var earnAt: Int? = nil
    /// Its price in gold, shown instead once the shop is open.
    var price: Int? = nil
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = theme == .default && scheme == .dark && Appearance.forcedScheme == nil ? PCTheme.inverse.palette : theme.palette
        let ink = Color(p.ink.ui)
        return Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    VStack(spacing: 0) {
                        ForEach(0..<4, id: \.self) { row in
                            HStack(spacing: 0) {
                                ForEach(0..<4, id: \.self) { col in
                                    Rectangle().fill(Color(((row + col) % 2 == 0 ? p.boardLight : p.boardDark).ui))
                                }
                            }
                        }
                    }
                    .aspectRatio(1, contentMode: .fit)
                    .overlay(Rectangle().strokeBorder(ink, lineWidth: 1))
                    VStack(alignment: .leading, spacing: 4) {
                        Rectangle().fill(Color(p.bg.ui)).frame(height: 7)
                            .overlay(Rectangle().strokeBorder(ink.opacity(0.25), lineWidth: 1))
                        Rectangle().fill(Color(p.accentLight.ui)).frame(height: 7).frame(maxWidth: .infinity, alignment: .leading)
                            .scaleEffect(x: 0.75, anchor: .leading)
                        Rectangle().fill(ink).frame(height: 7)
                            .scaleEffect(x: 0.5, anchor: .leading)
                    }
                    .frame(maxWidth: .infinity)
                }
                .frame(height: 48)
                .opacity(locked ? 0.5 : 1)
                HStack(spacing: 3) {
                    if locked { Glyph(.lock, size: 12) }
                    Text(locked && price == nil ? earnAt.map { "\(theme.label) · \($0)" } ?? theme.label : theme.label)
                        .font(PCFont.mono(13, .semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    if locked, let price { Spacer(minLength: 2); PriceTag(price: price) }
                }
                .foregroundStyle(ink)
            }
            .padding(7)
            .background(Color(p.surface.ui))
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 3 : PC.hairline))
            .overlay(alignment: .topTrailing) {
                if selected {
                    Glyph(.check, size: 14)
                        .foregroundStyle(PC.onAction)
                        .frame(width: 24, height: 24)
                        .background(PC.action)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                }
            }
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityLabel("\(theme.label) theme\(locked ? ", locked" + (price.map { ", \($0) gold" } ?? "") : "")\(selected ? ", selected" : "")")
        .accessibilityIdentifier("theme-\(theme.rawValue)")
    }
}

/// One board: the corner of its art, or the theme's own squares ("Match theme").
private struct BoardSkinSwatch: View {
    let skin: PCBoardSkin?
    let selected: Bool
    let locked: Bool
    let action: () -> Void

    var body: some View {
        let label = skin?.label ?? "Match theme"
        Button(action: action) {
            VStack(spacing: 4) {
                Group {
                    if let skin {
                        Image(skin.imageName).resizable().frame(width: 208, height: 208)
                    } else {
                        let p = Appearance.theme.palette
                        VStack(spacing: 0) {
                            ForEach(0..<2, id: \.self) { row in
                                HStack(spacing: 0) {
                                    ForEach(0..<4, id: \.self) { col in
                                        Rectangle().fill(Color(((row + col) % 2 == 0 ? p.boardLight : p.boardDark).ui))
                                            .frame(width: 26, height: 26)
                                    }
                                }
                            }
                        }
                    }
                }
                .frame(width: 104, height: 52, alignment: .topLeading)
                .clipped()
                .opacity(locked ? 0.55 : 1)
                .overlay(alignment: .topTrailing) {
                    if locked {
                        Glyph(.lock, size: 13).foregroundStyle(PC.inkFixed)
                            .frame(width: 22, height: 22)
                            .background(Color(PC.rgb(244, 244, 240)))
                    }
                }
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 4 : PC.hairline))
                Text(label)
                    .font(PCFont.mono(12, .semibold)).foregroundStyle(PC.ink)
                    .lineLimit(1)
            }
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityLabel("\(label)\(skin == nil ? "" : " board")\(locked ? ", locked" : "")\(selected ? ", selected" : "")")
        .accessibilityIdentifier("board-\(skin?.rawValue ?? "theme")")
    }
}

/// One piece set: its knight and king on a light square.
private struct PieceSetSwatch: View {
    let set: PCPieceSet
    let selected: Bool
    let locked: Bool
    /// Positions trained that unlock it.
    var earnAt: Int? = nil
    /// Its price in gold, shown instead once the shop is open.
    var price: Int? = nil
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 4) {
                HStack(spacing: 0) {
                    Image(set.imageName("wN")).resizable().scaledToFit()
                    Image(set.imageName("bK")).resizable().scaledToFit()
                }
                .padding(4)
                .frame(width: 96, height: 52)
                .background(PC.boardLight)
                .opacity(locked ? 0.55 : 1)
                .overlay(alignment: .topTrailing) {
                    if locked {
                        Glyph(.lock, size: 13).foregroundStyle(PC.inkFixed).padding(4)
                    }
                }
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 4 : PC.hairline))
                Text(locked && price == nil ? earnAt.map { "\(set.label) · \($0)" } ?? set.label : set.label)
                    .font(PCFont.mono(12, .semibold)).foregroundStyle(PC.ink)
                    .lineLimit(1)
                if locked, let price { PriceTag(price: price).foregroundStyle(PC.ink) }
            }
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityLabel("\(set.label) pieces\(locked ? ", locked" + (price.map { ", \($0) gold" } ?? "") : "")\(selected ? ", selected" : "")")
        .accessibilityIdentifier("pieces-\(set.rawValue)")
    }
}
