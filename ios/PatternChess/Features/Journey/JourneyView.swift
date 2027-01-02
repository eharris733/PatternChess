import SwiftUI

enum JourneyTab: String, CaseIterable { case map, armory, estates }

/// The knight's journey (the web's /journey): spend the gold training earns
/// to jump across the maps, a knight's move at a time. The server judges every
/// jump; the squares on offer come from the same rules as the site's
/// (JourneyEngine).
struct JourneyView: View {
    var onClose: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var tab: JourneyTab
    @State private var viewMap: String?
    @State private var selected: String?
    @State private var jumpTo: String?
    @State private var busy = false
    @State private var error: String?
    @State private var loadError: Error?
    @State private var reveal: Shown?
    @State private var crown: Shown?
    @State private var ask: JumpOption?
    @State private var face = false
    /// The first visit's tour, 1...6 (0: none). The jump (3) and opening the
    /// armory (4) wait for the player; where it stopped is kept per account.
    @State private var tour = 0

    private struct Shown: Equatable { var prize: JourneyPrize; var map: String }

    init(tab: JourneyTab = .map, onClose: @escaping () -> Void) {
        _tab = State(initialValue: tab)
        self.onClose = onClose
    }

    private var parts: AvatarParts { Avatar.resolve(app.profile?.avatar, seed: app.profile?.id ?? "player") }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Your knight", leading: .close, leadingID: "journey-close", onLeading: onClose) {
                HStack(spacing: 5) {
                    CoinIcon(size: 20)
                    Text(app.gold.balance.formatted()).font(PCFont.mono(16, .bold)).contentTransition(.numericText())
                        .accessibilityIdentifier("journey-gold")
                }
                .foregroundStyle(PC.ink)
                .fixedSize()
                .padding(.trailing, 8)
                .accessibilityElement(children: .combine)
                .accessibilityLabel("\(app.gold.balance) gold")
            }
            if let s = app.gold.journey {
                content(s)
            } else if let loadError {
                PCErrorCard(title: "Couldn't load your map", error: loadError) { Task { await load() } }.padding(16)
                Spacer()
            } else {
                PCLoadingFill()
            }
        }
        .pcScreen()
        .tutorialOverlay(tip, onNext: nextTip, onSkip: endTour)
        .overlay {
            if let reveal {
                PrizeReveal(prize: reveal.prize, map: reveal.map, wornInSlot: worn(in: reveal.prize)) { act($0, reveal) }
            } else if let crown {
                CrownDialog(prize: crown.prize, map: crown.map, parts: parts, onBecome: {
                    let what = JourneyCopy.title(crown.prize, map: crown.map)
                    self.crown = nil
                    router.paywall = .item(what)
                }, onClose: { self.crown = nil })
            } else if let ask, let map = JourneyEngine.shared.map(viewMap ?? app.gold.journey?.currentMap ?? "") {
                JumpConfirm(square: ask.sq, prize: JourneyCopy.title(ask.square.prize, map: map.id), cost: ask.cost) { dontAsk in
                    if dontAsk { JumpConfirm.turnOff(app.profile?.id) }
                    self.ask = nil
                    Task { await jump(ask, map: map.id) }
                } onCancel: { self.ask = nil }
            }
        }
        .animation(.snappy, value: reveal)
        .animation(.snappy, value: crown)
        .animation(.snappy, value: ask?.sq)
        .sheet(isPresented: $face) {
            AvatarBuilderView { face = false }.environment(app).environment(router)
        }
        .task { await load() }
    }

    private func load() async {
        loadError = nil
        if !app.gold.on { await app.gold.load() }
        loadError = await app.gold.loadJourney()
        guard let s = app.gold.journey else {
            if loadError == nil { loadError = URLError(.notConnectedToInternet) }
            return
        }
        if s.introAt == nil, tour == 0, tab == .map, let start = Self.tourStart(firstJump: s.firstJump, saved: tourKey.map { UserDefaults.standard.integer(forKey: $0) } ?? 0) {
            if start == 5 { tab = .armory }
            go(to: start)
        }
    }

    private var tourKey: String? { app.profile.map { "pc:journey-tour:\($0.id)" } }

    /// Where the tour picks up: before the first jump at most on the jump
    /// itself, after it at least on the way to the armory. Nil once it's over.
    static func tourStart(firstJump: Bool, saved: Int) -> Int? {
        let start = firstJump ? (1...3 ~= saved ? saved : 1) : max(4, saved)
        return start <= JourneyCopy.tour.count ? start : nil
    }

    private func go(to step: Int) {
        tour = step
        if let tourKey { UserDefaults.standard.set(step, forKey: tourKey) }
        Analytics.capture("journey_intro_step", ["step": step])
    }

    private func content(_ s: JourneyState) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    RankPanel()
                    PCSegmented(options: JourneyTab.allCases, selection: $tab, dot: app.gold.newGear.isEmpty ? nil : .armory) { t in
                        switch t {
                        case .map: "Map"
                        case .armory: "Armory"
                        case .estates: "Estates"
                        }
                    }
                    .id("tabs")
                    if tour == 4, tab != .armory {
                        CoachCard {
                            Text(JourneyCopy.tour[3]).font(PCFont.body)
                            Button("Open the armory") { tab = .armory }.buttonStyle(.pc(.primary, compact: true)).accessibilityIdentifier("journey-tour-open-armory")
                            Button("Skip the tour", action: endTour).buttonStyle(.pc(.plain, fullWidth: false, compact: true))
                        }
                        .accessibilityElement(children: .contain)
                        .accessibilityIdentifier("journey-tour-armory")
                    }
                    if let error {
                        Text(error).font(PCFont.bodyStrong).foregroundStyle(PC.incorrectText).accessibilityIdentifier("journey-error")
                    }
                    switch tab {
                    case .map: mapTab(s, proxy)
                    case .armory:
                        ArmoryView(state: s, parts: parts, busy: busy, spotlight: tour == 5,
                                   onEquip: { id in write("item_equipped", ["item": id, "from": "armory"]) { try await API.equip(id) } },
                                   onUnequip: { slot in write(nil) { try await API.unequip(slot: slot) } },
                                   onUpgrade: { id, hammer in write("item_upgraded", ["item": id, "hammer": hammer]) { try await API.upgrade(id, hammer: hammer) } },
                                   onHide: { slot, hide in write("item_hidden", ["slot": slot, "hidden": hide]) { try await API.setSlotHidden(slot, hide) } },
                                   onFace: { face = true })
                    case .estates:
                        EstatesView(state: s, today: today, trainedToday: app.profile?.lastDrillLocalDate == today,
                                    onMap: { tab = .map }, onTrain: train) {
                            let paid = await app.gold.collectRent(today: today)
                            await app.gold.loadJourney()
                            if let paid, paid > 0 { Haptics.success(); Sounds.play(.correct) }
                            return paid
                        }
                    }
                }
                .padding(16)
            }
            .onChange(of: tour) { _, step in
                guard step > 0 else { return }
                withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(step == 6 ? "train" : "tabs", anchor: step == 6 ? .bottom : .top) }
            }
            .onChange(of: tab, initial: true) { _, t in
                error = nil
                guard t == .armory else { return }
                app.gold.markGearSeen()
                if tour == 4 { go(to: 5) }
            }
        }
    }

    private var today: String { LocalDate.localDate(tz: app.tz) }

    // MARK: Map

    @ViewBuilder private func mapTab(_ s: JourneyState, _ proxy: ScrollViewProxy) -> some View {
        let id = viewMap ?? s.currentMap
        if let map = JourneyEngine.shared.map(id), let ms = s.maps.first(where: { $0.id == id }) {
            let options = JourneyEngine.shared.options(s, map: id).options
            let reach = options.filter { $0.kind != .travel }.count
            mapTabs(s, current: id)
            JourneyBoard(map: map, at: ms.at, claimed: Set(ms.claimed), options: options, loadout: app.gold.shown, levels: app.gold.levels, parts: parts,
                         selected: selected, jumpTo: jumpTo, showPaths: tour != 1, spotlightKnight: tour == 1,
                         pointAt: tour == 3 ? JourneyBoard.tourSquare(options) : nil,
                         onPick: { pick($0, map: id, proxy) },
                         onCrown: { sq in if let p = map.squares[sq]?.prize { showCrown(p, map: id, square: sq) } })
                .tutorialTarget(when: tour == 2)
                .disabled(busy)
            if tour == 3 {
                CoachCard {
                    Text(JourneyCopy.tour[2]).font(PCFont.body)
                    Button("Skip the tour", action: endTour).buttonStyle(.pc(.plain, fullWidth: false, compact: true))
                }
                .accessibilityIdentifier("journey-tour-jump")
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(reach > 0 ? "Your knight can reach \(JourneyCopy.plural(reach, "square", "squares"))" : "Every square in reach is yours")
                    .font(PCFont.headingMD)
                if let line = NextJumpBar.line(s, JourneyEngine.shared.options(s, map: id).cheapest) { Text(line).font(PCFont.body) }
                if !ms.open { Text("The \(map.name) opens when you claim the gate of the map before it.").font(PCFont.body) }
            }
            .foregroundStyle(PC.ink)
            VStack(spacing: 8) { ForEach(options) { o in row(o, map: map, gold: s.gold).id("row-\(o.sq)") } }
            trainStrip.tutorialTarget(when: tour == 6).id("train")
            legend
        }
    }

    private func mapTabs(_ s: JourneyState, current: String) -> some View {
        HStack(spacing: 0) {
            ForEach(s.maps) { m in
                let on = m.id == current
                Button {
                    viewMap = m.id
                    selected = nil
                    Haptics.select()
                } label: {
                    HStack(spacing: 3) {
                        if !m.open { Glyph(.lock, size: 12) }
                        Text(JourneyEngine.shared.map(m.id)?.name ?? m.id).font(PCFont.mono(13, .bold)).lineLimit(1).minimumScaleFactor(0.85)
                    }
                    .foregroundStyle(on ? PC.paper : PC.ink)
                    .frame(maxWidth: .infinity, minHeight: PC.tap)
                    .background(on ? PC.ink : PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                }
                .buttonStyle(PCRowButtonStyle())
                .disabled(busy)
                .accessibilityLabel("\(JourneyEngine.shared.map(m.id)?.name ?? m.id)\(m.open ? "" : ", locked")")
                .accessibilityAddTraits(on ? .isSelected : [])
                .accessibilityIdentifier("journey-map-\(m.id)")
            }
        }
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }

    private func row(_ o: JumpOption, map: JourneyMapDef, gold: Int) -> some View {
        let travel = o.kind == .travel
        let prize: JourneyPrize? = o.sq == map.start ? nil : o.square.prize
        return HStack(spacing: 12) {
            PrizeIcon(prize: prize, size: travel ? 24 : 34)
                .opacity(travel ? 0.6 : 1)
                .padding(4)
                .background(.white)
                .overlay(Rectangle().strokeBorder(JourneyPalette.frame(prize), lineWidth: travel ? 2 : 3))
            VStack(alignment: .leading, spacing: 2) {
                Text(travel ? "Back to \(o.sq)" : prize.map { JourneyCopy.title($0, map: map.id) } ?? "")
                    .font(travel ? PCFont.label : PCFont.bodyStrong)
                if !travel, let prize { Text(JourneyCopy.sub(prize, app: app)).font(PCFont.small) }
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            switch o.kind {
            case .go:
                Button { request(o, map: map.id) } label: {
                    if o.cost == 0 { Text("Free jump") } else { HStack(spacing: 5) { Text("Jump"); CoinIcon(size: 15); Text("\(o.cost)") } }
                }
                .buttonStyle(.pc(.primary, fullWidth: false, compact: true))
                .accessibilityIdentifier("jump-\(o.sq)")
            case .short:
                Text("\((o.cost - gold).formatted()) more").font(PCFont.mono(14, .bold))
            case .locked:
                Button("Baron") { showCrown(o.square.prize, map: map.id, square: o.sq) }
                    .buttonStyle(.pc(.ink, fullWidth: false, compact: true))
                    .accessibilityIdentifier("jump-\(o.sq)")
            case .closed:
                Glyph(.lock, size: 16)
            case .travel:
                Button("Travel") { Task { await jump(o, map: map.id) } }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("jump-\(o.sq)")
            }
        }
        .foregroundStyle(PC.ink)
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(selected == o.sq ? PC.action.opacity(0.35) : PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .disabled(busy)
    }

    private var trainStrip: some View {
        let rate = app.gold.multiplier?.positionRate ?? 1
        let estimate = max(5, Int((Double(app.plan.goals.positionsPerDay * JourneyEngine.shared.positionGold) * rate / 5).rounded()) * 5)
        return HStack(spacing: 12) {
            PixelFlame(width: 24)
            VStack(alignment: .leading, spacing: 2) {
                Text("Next session: \(JourneyEngine.shared.multiplier(rate)) on positions").font(PCFont.label)
                Text("About \(estimate.formatted()) gold").font(PCFont.small)
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            Button("Train", action: train)
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .accessibilityIdentifier("journey-train")
        }
        .foregroundStyle(PC.ink)
        .padding(12)
        .background(PC.action.opacity(0.18))
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }

    private var legend: some View {
        let entries: [(String, JourneyPrize?)] = [
            ("Gear", .item("kettle-hat")), ("Estate", .estate("mill")), ("Purse", .gold(0)), ("Freeze", .freeze),
            ("Hammer", .hammer), ("Gate", .gate), ("Baron square", nil),
        ]
        return LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 10, alignment: .leading)], alignment: .leading, spacing: 8) {
            ForEach(entries, id: \.0) { name, prize in
                HStack(spacing: 6) {
                    if let prize { PrizeIcon(prize: prize, size: 20) } else { CoinIcon(size: 18) }
                    Text(name).font(PCFont.pill).lineLimit(1).fixedSize()
                }
                .foregroundStyle(PC.ink)
            }
        }
        .accessibilityHidden(true)
    }

    // MARK: Moves

    /// The first paid jump asks; after that one tap jumps.
    private func request(_ o: JumpOption, map: String) {
        guard o.kind == .go, o.cost > 0, !JumpConfirm.off(app.profile?.id) else { Task { await jump(o, map: map) }; return }
        Haptics.select()
        ask = o
    }

    /// A tap on a square jumps there; one out of reach shows its row.
    private func pick(_ o: JumpOption, map: String, _ proxy: ScrollViewProxy) {
        switch o.kind {
        case .locked: showCrown(o.square.prize, map: map, square: o.sq)
        case .go: request(o, map: map)
        case .travel: Task { await jump(o, map: map) }
        default:
            selected = o.sq
            Haptics.select()
            withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo("row-\(o.sq)", anchor: .center) }
        }
    }

    private func showCrown(_ p: JourneyPrize, map: String, square: String) {
        Analytics.capture("crown_square_viewed", ["map": map, "square": square])
        // A Baron reads what it holds from the list once it's in reach.
        guard app.gold.journey?.baron != true else { return }
        crown = Shown(prize: p, map: map)
    }

    private func jump(_ o: JumpOption, map: String) async {
        guard !busy else { return }
        busy = true
        error = nil
        selected = nil
        defer { busy = false }
        do {
            let r = try await API.journeyJump(map: map, square: o.sq)
            if !reduceMotion {
                jumpTo = o.sq
                try? await Task.sleep(for: .seconds(JourneyBoard.jumpSeconds + 0.05))
            }
            viewMap = map
            withAnimation(.snappy) { app.gold.apply(r.state) }
            jumpTo = nil
            Haptics.success()
            Sounds.play(.move)
            if !r.travel, let prize = r.prize {
                Analytics.capture("square_claimed", ["map": map, "square": o.sq, "prize": prize.type, "cost": r.cost, "crown": o.square.crown])
                Sounds.play(.correct)
                reveal = Shown(prize: prize, map: map)
                if prize == .freeze { Task { await app.reloadProfile() } }
            }
        } catch {
            jumpTo = nil
            fail(error)
        }
    }

    private func worn(in prize: JourneyPrize) -> OwnedGear? {
        guard case .item(let id) = prize, let slot = JourneyEngine.shared.item(id)?.slot else { return nil }
        return app.gold.journey?.items.first { $0.equipped && $0.id != id && JourneyEngine.shared.item($0.id)?.slot == slot }
    }

    private func act(_ a: PrizeReveal.Action, _ shown: Shown) {
        reveal = nil
        if a == .equip, case .item(let id) = shown.prize {
            write("item_equipped", ["item": id, "from": "reveal"]) { try await API.equip(id) }
        }
        if a == .gate, let next = JourneyCopy.next(after: shown.map) { viewMap = next.id }
        if tour == 3 {
            // Gear goes on to the armory; a purse or an estate straight to Train.
            if case .item = shown.prize { go(to: 4) } else { go(to: 6) }
        }
    }

    private func write(_ event: String?, _ props: [String: Any] = [:], _ call: @escaping () async throws -> JourneyState) {
        guard !busy else { return }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                let s = try await call()
                withAnimation(.snappy) { app.gold.apply(s) }
                Haptics.success()
                if let event { Analytics.capture(event, props) }
            } catch { fail(error) }
        }
    }

    private func fail(_ e: Error) {
        error = (e as? APIError)?.code == "short" ? "Not enough gold yet" : "That didn't go through. Try again."
        Haptics.error()
        Task { await app.gold.loadJourney() }
    }

    private func train() {
        onClose()
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(450))
            if !router.openPlanStep(app.plan.nextStep ?? .train, app: app) { return }
        }
    }

    // MARK: Tour

    /// Steps 3 and 4 wait for the player, so they're cards on the page and not the overlay.
    private var tip: TutorialTip? {
        guard tour > 0, tour != 3, tour != 4, tab == (tour == 5 ? .armory : .map), reveal == nil, app.gold.journey != nil else { return nil }
        return TutorialTip(step: tour, steps: JourneyCopy.tour.count, text: JourneyCopy.tour[tour - 1], id: "journey-tour")
    }

    private func nextTip() {
        if tour >= JourneyCopy.tour.count { return endTour() }
        // From the armory back to the map, where Train is.
        if tour == 5 { tab = .map }
        go(to: tour + 1)
    }

    private func endTour() {
        tour = 0
        // Here too, so a failed write never reopens it.
        if let tourKey { UserDefaults.standard.set(JourneyCopy.tour.count + 1, forKey: tourKey) }
        Task { try? await API.journeyIntroDone() }
    }
}

/// The rank on the map: shield, name, progress, what's left to the next one.
struct RankPanel: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        if let r = JourneyEngine.shared.rank(app.totals ?? TrainingTotals()) {
            HStack(spacing: 12) {
                RankShield(rank: r.number, size: 46)
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(r.current.name).font(PCFont.headingMD)
                        Spacer(minLength: 6)
                        Text(r.renown > 0 ? "★\(r.renown)" : "\(r.number) / \(JourneyEngine.shared.ranks.count)").font(PCFont.mono(14, .bold))
                    }
                    PCProgressBar(value: r.fraction, height: 10)
                    Text(JourneyCopy.toNext(r)).font(PCFont.small)
                }
            }
            .foregroundStyle(PC.ink)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("knight-rank")
        }
    }
}
