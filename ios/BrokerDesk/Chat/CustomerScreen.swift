import SwiftUI

/// A customer has one chat. Ava answers, and a broker can join.
struct CustomerScreen: View {
    @Environment(Desk.self) private var desk

    var body: some View {
        NavigationStack {
            ZStack {
                if let id = desk.newestThread?.id {
                    ZStack {
                        if let view = desk.open[id] { chat(view) } else { ProgressView() }
                    }
                    .task(id: id) { await desk.watch(id) }
                } else {
                    ContentUnavailableView("No chat yet", systemImage: "bubble", description: Text("Sign out and in again to start one."))
                }
            }
            .toolbar { ToolbarItem(placement: .topBarTrailing) { AccountMenu() } }
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func chat(_ view: ThreadView) -> some View {
        MessageList(view: view, reader: .customer) {
            let ideas = suggestions(view)
            if !ideas.isEmpty { Suggestions(ideas: ideas) { idea in _ = await desk.send(idea, to: view.thread) } }
        }
        .concentricBottomBar {
            if view.thread.state == .optedOut {
                BottomBarButton(title: "Start a new chat", symbol: "plus.bubble") { await desk.startNewChat() }
            } else {
                Composer(placeholder: "Ask a question") { await desk.send($0, to: view.thread) }
            }
        }
        .navigationTitle(helper(view.thread.state).name)
        .navigationSubtitle(helper(view.thread.state).detail)
    }

    private func helper(_ state: ChatState) -> (name: String, detail: String) {
        switch state {
        case .ava: ("Ava", "AI assistant")
        case .needsBroker: ("Your brokerage", "A broker has been asked to join")
        case .broker(let id): (desk.brokerName(id), "Broker")
        case .optedOut: ("Chat ended", "You said STOP")
        }
    }

    /// One tap for the things people ask most, or to confirm a request Ava already sent.
    private func suggestions(_ view: ThreadView) -> [String] {
        guard view.thread.state == .ava, !view.isAvaBusy else { return [] }
        if view.thread.request.tag == "AwaitingCode", let code = view.thread.request.code, !code.isEmpty { return ["YES \(code)", "Never mind"] }
        if view.messages.contains(where: { $0.sender == .customer }) { return [] }
        return ["I moved to a new place", "I bought a new car", "I need proof of insurance", "Can I talk to a broker?"]
    }
}

private struct Suggestions: View {
    let ideas: [String]
    let send: (String) async -> Void
    @State private var isSending = false

    var body: some View {
        VStack(alignment: .trailing, spacing: 8) {
            ForEach(ideas, id: \.self) { idea in
                Button(idea) {
                    isSending = true
                    Task {
                        await send(idea)
                        isSending = false
                    }
                }
                .buttonStyle(.bordered)
                .buttonBorderShape(.capsule)
                .controlSize(.large)
            }
        }
        .disabled(isSending)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.top, 8)
    }
}
