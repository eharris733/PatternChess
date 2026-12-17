import SwiftUI

enum AppTab: String, CaseIterable, Identifiable {
    case today, train, play, insights, games
    var id: String { rawValue }

    var title: String {
        switch self {
        case .today: "Today"
        case .train: "Blunders"
        case .play: "Play"
        case .insights: "Insights"
        case .games: "Games"
        }
    }

    var icon: PCIcon {
        switch self {
        case .today: .today
        case .train: .train
        case .play: .play
        case .insights: .insights
        case .games: .games
        }
    }
}

/// Five tabs with our own bar: full-colour icons, the selected one boxed,
/// each tab keeping its own navigation stack.
struct MainTabs: View {
    @Binding var selection: AppTab
    let content: (AppTab) -> AnyView
    @Environment(AppRouter.self) private var router
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                ForEach(AppTab.allCases) { tab in
                    content(tab)
                        .opacity(selection == tab ? 1 : 0)
                        .allowsHitTesting(selection == tab)
                        .accessibilityHidden(selection != tab)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            // A quick cross-fade between tabs (none with Reduce Motion).
            .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: selection)
            if !(selection == .games && router.gameOpen) {
                TabBar(selection: $selection)
                    .overlay {
                        // Dims with a tutorial over the tab's screen, and takes its taps.
                        if router.tutorialShowing {
                            TutorialOverlay.dim.ignoresSafeArea(edges: .bottom).contentShape(Rectangle()).onTapGesture {}
                        }
                    }
            }
        }
        .background(PC.bg.ignoresSafeArea())
    }
}

private struct TabBar: View {
    @Binding var selection: AppTab

    var body: some View {
        HStack(spacing: 6) {
            ForEach(AppTab.allCases) { tab in
                let active = tab == selection
                Button {
                    selection = tab
                } label: {
                    VStack(spacing: 3) {
                        Icon(tab.icon, size: 30)
                            .saturation(active ? 1 : 0.35)
                            .opacity(active ? 1 : 0.7)
                            .scaleEffect(active ? 1.08 : 1)
                        Text(tab.title)
                            .font(PCFont.inter(12, active ? .bold : .medium, relativeTo: .caption))
                            .foregroundStyle(PC.ink)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                    .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                    .background(active ? PC.surface : .clear)
                    .overlay(Rectangle().strokeBorder(active ? PC.ink : .clear, lineWidth: PC.border))
                    .animation(.spring(duration: 0.25), value: active)
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityLabel(tab.title)
                .accessibilityAddTraits(active ? .isSelected : [])
                .accessibilityIdentifier("tab-\(tab.rawValue)")
            }
        }
        .padding(.horizontal, 10)
        .padding(.top, 8)
        .padding(.bottom, 2)
        .background(PC.bg)
        .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: PC.border) }
    }
}
