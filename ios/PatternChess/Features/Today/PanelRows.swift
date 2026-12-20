import SwiftUI

/// One ink-framed panel of rows with thin dividers (`panel panel-rows`).
struct RowPanel<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        VStack(spacing: 0) { content }
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }
}

/// The line between two rows of a panel.
struct RowDivider: View {
    var body: some View { Rectangle().fill(PC.ink.opacity(0.15)).frame(height: 1.5) }
}

/// A row's face: icon, title, one short fact, chevron (`RowFace`).
private struct RowFace: View {
    var icon: PCIcon
    var title: String
    var fact: String?
    var open: Bool?

    var body: some View {
        HStack(spacing: 12) {
            Icon(icon, size: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(PCFont.bodyStrong)
                if let fact { Text(fact).font(PCFont.small).fixedSize(horizontal: false, vertical: true) }
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 4)
            Glyph(.forward, size: 14).rotationEffect(.degrees(open == true ? 90 : 0))
        }
        .foregroundStyle(PC.ink)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
        .contentShape(Rectangle())
    }
}

/// A row that opens in place (`OpenRow`).
struct OpenRow<Detail: View>: View {
    var id: String
    var icon: PCIcon
    var title: String
    var fact: String?
    var open: Bool
    var onToggle: () -> Void
    @ViewBuilder var detail: Detail

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.snappy(duration: 0.2)) { onToggle() }
            } label: {
                RowFace(icon: icon, title: title, fact: fact, open: open)
            }
            .buttonStyle(PCRowButtonStyle())
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(open ? [.isButton, .isSelected] : .isButton)
            .accessibilityIdentifier("row-\(id)")
            if open {
                VStack(alignment: .leading, spacing: 14) { detail }
                    .foregroundStyle(PC.ink)
                    .padding(.horizontal, 14)
                    .padding(.top, 4)
                    .padding(.bottom, 14)
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("row-\(id)-detail")
            }
        }
    }
}

/// A row that goes somewhere (`LinkRow`).
struct LinkRow: View {
    var id: String
    var icon: PCIcon
    var title: String
    var fact: String?
    var action: () -> Void

    var body: some View {
        Button(action: action) { RowFace(icon: icon, title: title, fact: fact, open: nil) }
            .buttonStyle(PCRowButtonStyle())
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityIdentifier("row-\(id)")
    }
}

/// The quiet link under an opened row's button (`RowLink`).
struct RowLink: View {
    var text: String
    var id: String?
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(text).font(PCFont.small).underline().foregroundStyle(PC.ink)
                .frame(minHeight: PC.tap, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityIdentifier(id ?? "row-link")
    }
}

/// A thin bar filled to `share`; `tick` marks where similar players stand (`ProgressLine`).
struct ProgressLine: View {
    var share: Double
    var tick: Double?

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Rectangle().fill(PC.ink.opacity(0.1))
                Rectangle().fill(PC.goldDark).frame(width: geo.size.width * min(1, max(0, share)))
                if let tick {
                    Rectangle().fill(PC.ink).frame(width: 3, height: 18)
                        .offset(x: (geo.size.width - 3) * min(1, max(0, tick)))
                }
            }
            .frame(height: 10)
            .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.2), lineWidth: 1))
            .frame(maxHeight: .infinity)
        }
        .frame(height: 12)
        .accessibilityHidden(true)
    }
}

/// One line of an opened row: a name, its number and a thin bar (`FactBar`).
struct FactBar: View {
    var label: String
    var value: String
    var share: Double
    var tick: Double?
    var id: String?
    var action: (() -> Void)?

    var body: some View {
        if let action {
            Button(action: action) { inner.frame(minHeight: PC.tap).contentShape(Rectangle()) }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isButton)
                .accessibilityIdentifier(id ?? "fact-bar")
        } else {
            inner.padding(.vertical, 4).accessibilityElement(children: .combine)
        }
    }

    private var inner: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(label).font(PCFont.body).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Text(value).font(PCFont.mono(14, .bold)).monospacedDigit().lineLimit(1).layoutPriority(1)
            }
            ProgressLine(share: share, tick: tick)
        }
        .foregroundStyle(PC.ink)
    }
}
