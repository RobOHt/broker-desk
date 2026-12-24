import SwiftUI

/// A customer's chats, newest first. Each one is with Ava, and a broker can join.
struct CustomerScreen: View {
    @Environment(Desk.self) private var desk
    @State private var path: [String] = []
    @State private var hasLanded = false
    @State private var showsRecord = false
    @State private var deleting: ThreadSummary?

    var body: some View {
        NavigationStack(path: $path) {
            List {
                ForEach(desk.newestFirst) { thread in
                    NavigationLink(value: thread.id) { ChatRow(thread: thread) }
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            Button("Delete", systemImage: "trash") { deleting = thread }.tint(.red)
                        }
                }
            }
            .softScrollEdges()
            .overlay {
                if desk.threads.isEmpty {
                    ContentUnavailableView("No chats", systemImage: "bubble.left.and.bubble.right", description: Text("Start one and Ava answers right away."))
                }
            }
            .refreshable { await desk.reload() }
            .navigationTitle("Chats")
            .navigationDestination(for: String.self) { id in CustomerChatScreen(id: id) { deleting = desk.threads[id] } }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { Button("My details", systemImage: "person.text.rectangle") { showsRecord = true } }
                ToolbarItem(placement: .topBarTrailing) { AccountMenu() }
            }
            .concentricBottomBar {
                BottomBarButton(title: "New chat", symbol: "square.and.pencil") {
                    if let id = await desk.startNewChat() { path = [id] }
                }
            }
        }
        // Someone with one chat goes straight into it.
        .onAppear {
            guard !hasLanded else { return }
            hasLanded = true
            if desk.threads.count == 1, let only = desk.newestFirst.first { path = [only.id] }
        }
        // Deleted here or on another device.
        .onChange(of: desk.threads.keys.sorted()) { path.removeAll { desk.threads[$0] == nil } }
        .sheet(isPresented: $showsRecord) { RecordSheet() }
        .confirmationDialog(
            "Delete this chat?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible, presenting: deleting
        ) { thread in
            Button("Delete chat", role: .destructive) { Task { await desk.deleteChat(thread.id) } }
        } message: { _ in
            Text("Its messages are removed for you and the brokers, and requests still waiting are cancelled. Your saved details stay.")
        }
    }
}

private struct ChatRow: View {
    let thread: ThreadSummary
    @Environment(Desk.self) private var desk

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline) {
                Text(thread.title ?? "New chat").font(.headline).lineLimit(1)
                Spacer()
                if let date = thread.updatedAt.date { Text(date.ago).font(.subheadline).foregroundStyle(.secondary) }
            }
            Text(thread.lastMessage ?? "").font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
            if let status { Text(status).font(.caption.weight(.semibold)).foregroundStyle(.tint) }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private var status: String? {
        if thread.pendingRequest != nil { return "Request waiting for a broker" }
        return switch thread.state {
        case .ava: nil
        case .needsBroker: "Waiting for a broker"
        case .broker(let id): "With \(desk.brokerName(id))"
        case .optedOut: "Ended"
        }
    }
}

private struct CustomerChatScreen: View {
    let id: String
    let delete: () -> Void
    @Environment(Desk.self) private var desk

    var body: some View {
        ZStack {
            if let view = desk.open[id] { chat(view) } else { ProgressView() }
        }
        .task(id: id) { await desk.watch(id) }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("More", systemImage: "ellipsis") { Button("Delete chat", systemImage: "trash", role: .destructive, action: delete) }
            }
        }
    }

    private func chat(_ view: ThreadView) -> some View {
        MessageList(view: view, reader: .customer) {
            let ideas = suggestions(view)
            if !ideas.isEmpty { Suggestions(ideas: ideas) { idea in _ = await desk.send(idea, to: view.thread) } }
        }
        .concentricBottomBar {
            if view.thread.state == .optedOut {
                Text("This chat has ended. You can start a new one.").font(.subheadline).foregroundStyle(.secondary).frame(minHeight: BottomBar.height)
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

/// What the brokerage has on file, and what was asked to change.
private struct RecordSheet: View {
    @Environment(Desk.self) private var desk
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List { if let record = desk.record { RecordSections(record: record) } }
                .softScrollEdges()
                .navigationTitle("My details")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", systemImage: "checkmark") { dismiss() } } }
        }
        .task { await desk.reload() }
    }
}

struct RecordSections: View {
    let record: CustomerRecord
    /// Given to brokers only.
    var save: ((_ field: String, _ value: String) async -> Void)?

    var body: some View {
        if !record.requests.isEmpty {
            Section("Requests") {
                ForEach(record.requests) { request in
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(alignment: .firstTextBaseline) {
                            Text(request.summary).font(.headline)
                            Spacer()
                            Text(Self.words[request.status]?.0 ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Self.words[request.status]?.1 ?? .secondary)
                        }
                        if !request.detail.isEmpty { Text(request.detail) }
                        Text(request.resolvedBy.map { "\(request.id), \($0)" } ?? request.id).font(.caption).foregroundStyle(.secondary)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
        Section("On file") {
            ForEach(record.profile) { ProfileRow(field: $0, save: save) }
        }
    }

    private static let words: [ServiceRequest.Status: (String, Color)] = [.pending: ("Waiting", .orange), .approved: ("Approved", .green), .declined: ("Declined", .red)]
}

/// One line of the file. A broker can change it in place.
private struct ProfileRow: View {
    let field: CustomerRecord.Field
    let save: ((_ field: String, _ value: String) async -> Void)?
    @State private var text: String?
    @State private var isSaving = false

    var body: some View {
        if text != nil {
            VStack(alignment: .leading, spacing: 10) {
                Text(field.label).font(.subheadline).foregroundStyle(.secondary)
                TextField(field.label, text: Binding(get: { text ?? "" }, set: { text = $0 }), axis: .vertical)
                    .lineLimit(1...6)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("profileField")
                HStack {
                    Button("Save") {
                        isSaving = true
                        Task {
                            await save?(field.field, text ?? "")
                            isSaving = false
                            text = nil
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color("ButtonFill"))
                    Button("Cancel") { text = nil }.buttonStyle(.bordered)
                }
                .disabled(isSaving)
            }
        } else {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(field.label).font(.subheadline).foregroundStyle(.secondary)
                    Text(field.value.isEmpty ? "Nothing yet" : field.value)
                }
                .accessibilityElement(children: .combine)
                if save != nil {
                    Spacer()
                    Button("Edit") { text = field.value }
                        .buttonStyle(.bordered)
                        .accessibilityLabel("Edit \(field.label.lowercased())")
                }
            }
        }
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
