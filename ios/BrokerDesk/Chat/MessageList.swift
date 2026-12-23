import SwiftUI

/// The conversation, newest at the bottom.
struct MessageList<Footer: View>: View {
    let view: ThreadView
    /// Whose side is on the right: the customer's own, or the brokerage's.
    let reader: Role
    @ViewBuilder let footer: Footer

    private enum Row: Identifiable {
        case message(Message), draft(Draft)
        var id: String { switch self { case .message(let m): m.id; case .draft(let d): d.id } }
        var at: String { switch self { case .message(let m): m.createdAt; case .draft(let d): d.settledAt ?? "9999" } }
    }

    /// Unsent replies are shown where they stopped. Sent ones are already messages.
    private var rows: [Row] {
        let all = view.messages.map(Row.message) + view.drafts.filter { $0.status != .sent }.map(Row.draft)
        return all.enumerated().sorted { ($0.element.at, $0.offset) < ($1.element.at, $1.offset) }.map(\.element)
    }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 12) {
                ForEach(rows) { row in
                    switch row {
                    case .message(let message): MessageRow(message: message, reader: reader)
                    case .draft(let draft): DraftRow(draft: draft, reader: reader, isCutOff: view.thread.state != .ava)
                    }
                }
                footer
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: 720)
            .frame(maxWidth: .infinity)
        }
        .softScrollEdges()
        .defaultScrollAnchor(.bottom)
        .scrollDismissesKeyboard(.interactively)
        .animation(.smooth(duration: 0.25), value: view.thread.version)
    }
}

/// One side of the conversation.
private struct Bubble<Content: View>: View {
    let isRight: Bool
    let label: String?
    let note: String?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: isRight ? .trailing : .leading, spacing: 3) {
            if let label { Text(label).font(.caption).foregroundStyle(.secondary).padding(.horizontal, 6) }
            content
            if let note { Text(note).font(.caption).foregroundStyle(.secondary).padding(.horizontal, 6) }
        }
        .frame(maxWidth: 480, alignment: isRight ? .trailing : .leading)
        .padding(isRight ? .leading : .trailing, 48)
        .frame(maxWidth: .infinity, alignment: isRight ? .trailing : .leading)
    }
}

private struct MessageRow: View {
    let message: Message
    let reader: Role

    var body: some View {
        if message.sender == .system {
            Text(message.body)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 24)
        } else {
            let isMine = (message.sender == .customer) == (reader == .customer)
            Bubble(isRight: isMine, label: label, note: message.note) {
                Text(message.body)
                    .foregroundStyle(style.text)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(style.fill, in: .rect(cornerRadius: 20))
                    .textSelection(.enabled)
            }
            .accessibilityElement(children: .combine)
        }
    }

    private var label: String? {
        switch message.sender {
        case .ava: "Ava, AI assistant"
        case .broker: "\(message.senderName), broker"
        case .customer: reader == .customer ? nil : message.senderName
        case .system: nil
        }
    }

    private var style: (fill: Color, text: Color) {
        switch message.sender {
        case .customer: reader == .customer ? (Color("ButtonFill"), .white) : (Color(.secondarySystemBackground), .primary)
        case .ava: (Color("AvaBubble"), .primary)
        case .broker: (Color("BrokerFill"), .white)
        case .system: (.clear, .secondary)
        }
    }
}

/// Ava thinking, typing, or stopped. Only the server decides whether it is sent.
private struct DraftRow: View {
    let draft: Draft
    let reader: Role
    let isCutOff: Bool
    @State private var typed = 0

    private var isBlocked: Bool { draft.status == .blocked }

    private var label: String {
        if isBlocked { return "Ava was stopped. Never sent." }
        if isCutOff { return "Ava was cut off" }
        return draft.status == .thinking || (typed == 0 && !draft.body.isEmpty) ? "Ava is thinking" : "Ava is typing"
    }

    var body: some View {
        Bubble(isRight: reader == .broker, label: label, note: draft.blockedReason) {
            content
                .foregroundStyle(.secondary)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .overlay {
                    RoundedRectangle(cornerRadius: 20)
                        .strokeBorder(isBlocked ? Color.red : Color.accentColor.opacity(0.5), style: StrokeStyle(lineWidth: 1.5, dash: isBlocked ? [] : [5, 4]))
                }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(isBlocked ? "\(label) \(draft.body)" : label)
        .task(id: "\(draft.status.rawValue) \(isCutOff)") { await type() }
    }

    @ViewBuilder private var content: some View {
        if isBlocked {
            Text(draft.body.isEmpty ? "Nothing written yet" : draft.body).strikethrough(!draft.body.isEmpty)
        } else if typed == 0 {
            Image(systemName: "ellipsis")
                .font(.title3.weight(.bold))
                .symbolEffect(.variableColor.iterative, isActive: !isCutOff)
                .frame(height: 22)
        } else {
            Text(draft.body.prefix(typed))
        }
    }

    /// Letter by letter, done a little before the reply goes out.
    private func type() async {
        guard draft.status == .typing, !isCutOff, !draft.body.isEmpty else { return }
        let step = draft.typingTime * 0.9 / Double(draft.body.count)
        while typed < draft.body.count {
            try? await Task.sleep(for: .seconds(step))
            if Task.isCancelled { return }
            typed += 1
        }
    }
}
