import SwiftUI

enum AppTab: String, CaseIterable, Identifiable {
    case today, train, play, insights, games
    var id: String { rawValue }

    var title: String {
        switch self {
        case .today: "Today"
        case .train: "Train"
        case .play: "Play"
        case .insights: "Insights"
        case .games: "Games"
        }
    }

    var icon: String {
        switch self {
        case .today: "calendar"
        case .train: "target"
        case .play: "crown.fill"
        case .insights: "chart.bar.xaxis"
        case .games: "square.stack.3d.up"
        }
    }
}

/// Four tabs with our own bar (Chessigma's boxed selected tab, in ink + gold),
/// each tab keeping its own navigation stack.
struct MainTabs: View {
    @Binding var selection: AppTab
    let content: (AppTab) -> AnyView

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
            TabBar(selection: $selection)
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
                    if selection != tab { Haptics.select() }
                    selection = tab
                } label: {
                    VStack(spacing: 3) {
                        Image(systemName: tab.icon)
                            .font(.system(size: 18, weight: active ? .semibold : .regular))
                            .foregroundStyle(active ? PC.accent : PC.ink)
                        Text(tab.title)
                            .font(PCFont.mono(10, active ? .semibold : .regular))
                            .foregroundStyle(PC.ink)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 7)
                    .background(active ? PC.surface : .clear)
                    .overlay(Rectangle().strokeBorder(active ? PC.ink : .clear, lineWidth: PC.border))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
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
