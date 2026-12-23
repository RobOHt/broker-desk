import SwiftUI

/// Where Apple puts its own bottom search field: the centers of its round ends sit
/// 52 pt from the sides and the bottom edge, so its curve follows the screen's corners.
/// The same rule as in GO Stations, where the system's field does it by itself.
enum BottomBar {
    static let height: CGFloat = 48
    static let cornerCenter: CGFloat = 52
    static var radius: CGFloat { height / 2 }

    struct Insets: Equatable {
        let side: CGFloat
        /// Added below the bar, on top of the safe area. Negative moves it into the safe area.
        let bottom: CGFloat
    }

    /// - Parameter safeBottom: the screen's bottom safe area, which includes the keyboard while it is up.
    static func insets(safeBottom: CGFloat) -> Insets {
        // The keyboard adds a couple of hundred points. The home indicator is about 34.
        if safeBottom > 100 { return Insets(side: 12, bottom: 10) }
        // A phone with a home button has square corners, so there is no curve to follow.
        if safeBottom == 0 { return Insets(side: 16, bottom: 12) }
        let gap = cornerCenter - radius
        return Insets(side: gap, bottom: gap - safeBottom)
    }
}

extension View {
    /// Content fades out under the bars instead of being cut by a line. Goes on every scrolling screen.
    func softScrollEdges() -> some View { scrollEdgeEffectStyle(.soft, for: .all) }

    /// Pins a 48 pt bar to the bottom, lined up with the screen's corners. Content scrolls under it.
    func concentricBottomBar(@ViewBuilder _ bar: () -> some View) -> some View {
        modifier(ConcentricBottomBar(bar: bar()))
    }
}

private struct ConcentricBottomBar<Bar: View>: ViewModifier {
    let bar: Bar
    @State private var safeBottom: CGFloat = 34

    func body(content: Content) -> some View {
        let insets = BottomBar.insets(safeBottom: safeBottom)
        content
            .safeAreaBar(edge: .bottom, spacing: 0) {
                bar
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("bottomBar")
                    .frame(maxWidth: 640)
                    .padding(.horizontal, insets.side)
                    .padding(.top, 8)
                    .padding(.bottom, insets.bottom)
                    .frame(maxWidth: .infinity)
                    .animation(.smooth(duration: 0.25), value: insets)
            }
            // Measured out here, so it is the screen's own safe area and not the bar's.
            .background {
                Color.clear.onGeometryChange(for: CGFloat.self) { $0.safeAreaInsets.bottom } action: { safeBottom = $0 }
            }
    }
}

/// The message box. The send button is a 36 pt circle 6 pt in, so it shares the box's curve too.
struct Composer: View {
    let placeholder: String
    let send: (String) async -> Bool

    @State private var text = ""
    @State private var isSending = false
    @FocusState private var isFocused: Bool

    private var canSend: Bool { !isSending && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField(placeholder, text: $text, axis: .vertical)
                .lineLimit(1...5)
                .focused($isFocused)
                .padding(.vertical, 13)
                .padding(.leading, 18)
                .accessibilityIdentifier("composer")
            Button(action: submit) {
                Image(systemName: "arrow.up")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 36, height: 36)
                    .background(canSend ? Color("ButtonFill") : .gray.opacity(0.4), in: .circle)
            }
            .buttonStyle(.plain)
            .disabled(!canSend)
            .padding(6)
            .contentShape(.rect)
            .accessibilityLabel("Send")
        }
        .frame(minHeight: BottomBar.height)
        .contentShape(.rect(cornerRadius: BottomBar.radius))
        .onTapGesture { isFocused = true }
        .glassEffect(.regular.interactive(), in: .rect(cornerRadius: BottomBar.radius))
        .sensoryFeedback(.impact(weight: .light), trigger: isSending) { _, sending in sending }
    }

    private func submit() {
        guard canSend else { return }
        let message = text.trimmingCharacters(in: .whitespacesAndNewlines)
        text = ""
        isSending = true
        Task {
            // Put it back if it didn't go out, unless something new was typed meanwhile.
            if await !send(message), text.isEmpty { text = message }
            isSending = false
        }
    }
}

/// A button in the same place and shape as the message box.
struct BottomBarButton: View {
    let title: String
    let symbol: String
    let action: () async -> Void
    @State private var isBusy = false

    var body: some View {
        Button {
            isBusy = true
            Task {
                await action()
                isBusy = false
            }
        } label: {
            Label(title, systemImage: symbol)
                .font(.body.weight(.semibold))
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity, minHeight: BottomBar.height)
                .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.tint(Color("ButtonFill")).interactive(), in: .capsule)
        .disabled(isBusy)
    }
}
