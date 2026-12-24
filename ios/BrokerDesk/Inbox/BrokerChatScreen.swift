import SwiftUI

/// One customer's chat, as the brokerage sees it.
struct BrokerChatScreen: View {
    let id: String
    @Environment(Desk.self) private var desk
    @State private var showsDetails = false
    @State private var takeovers = 0

    var body: some View {
        Group {
            if let view = desk.open[id] {
                chat(view)
            } else {
                ProgressView().opacity(desk.threads[id] == nil ? 0 : 1).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .overlay {
            if desk.me != nil, desk.threads[id] == nil {
                ContentUnavailableView("Chat deleted", systemImage: "trash", description: Text("The customer deleted this chat."))
            }
        }
        .navigationTitle(desk.threads[id]?.customerName ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .task { await desk.watch(id) }
        .onAppear { desk.reading = id }
        .onDisappear { if desk.reading == id { desk.reading = nil } }
        .sensoryFeedback(.success, trigger: takeovers)
    }

    private func chat(_ view: ThreadView) -> some View {
        let thread = view.thread
        return MessageList(view: view, reader: .broker) {
            if let ping = view.ping { PingCard(reason: ping) { await desk.seePing(id) } }
            ForEach(view.pendingRequests) { RequestCard(request: $0) }
            if let approval = view.approvals.first(where: { $0.status == "pending" }) {
                ApprovalCard(approval: approval, thread: thread).id(approval.id)
            }
        }
        .concentricBottomBar {
            switch thread.state {
            case .optedOut:
                Text("This customer said STOP. No messages allowed.").font(.subheadline).foregroundStyle(.secondary).frame(minHeight: BottomBar.height)
            case _ where desk.isMine(thread.state):
                Composer(placeholder: "Message \(thread.customerName.split(separator: " ").first ?? "")") { await desk.send($0, to: thread) }
            default:
                BottomBarButton(title: takeOverTitle(thread.state), symbol: "hand.raised.fill") {
                    await desk.takeOver(id)
                    if desk.isMine(desk.open[id]?.thread.state ?? .ava) { takeovers += 1 }
                }
            }
        }
        .navigationSubtitle(subtitle(thread.state))
        .toolbar {
            if desk.isMine(thread.state) {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Give back to Ava", systemImage: "arrow.uturn.backward") { Task { await desk.handBack(thread) } }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("Details", systemImage: "info.circle") { showsDetails = true }
            }
        }
        .sheet(isPresented: $showsDetails) { DetailsSheet(view: desk.open[id] ?? view) }
    }

    private func takeOverTitle(_ state: ChatState) -> String {
        switch state {
        case .broker(let other): "Take over from \(desk.brokerName(other))"
        case .needsBroker: "Take this chat"
        default: "Take over from Ava"
        }
    }

    private func subtitle(_ state: ChatState) -> String {
        switch state {
        case .ava: "Ava is answering"
        case .needsBroker: "Waiting for a broker"
        case .broker(let other): desk.isMine(state) ? "You are answering" : "\(desk.brokerName(other)) is answering"
        case .optedOut: "Ended"
        }
    }
}

/// Ava keeps helping, but thinks a person should look.
private struct PingCard: View {
    let reason: String
    let seen: () async -> Void
    @State private var isBusy = false

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: "bell.badge.fill").foregroundStyle(.red).font(.title3)
            VStack(alignment: .leading, spacing: 2) {
                Text("Ava pinged you").font(.headline)
                Text(reason).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            Button("Got it") {
                isBusy = true
                Task {
                    await seen()
                    isBusy = false
                }
            }
            .buttonStyle(.bordered)
            .disabled(isBusy)
        }
        .padding(16)
        .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 20))
    }
}

/// The customer confirmed this with their code. Approving it writes it to their profile.
private struct RequestCard: View {
    let request: ServiceRequest
    @Environment(Desk.self) private var desk
    @State private var detail = ""
    @State private var isBusy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label(request.summary, systemImage: "tray.and.arrow.down.fill").font(.headline)
            Text(isDocuments ? "The customer asked for this. Send it first, then mark it done." : "Confirmed by the customer. Check it, then approve to save it to their profile.").font(.subheadline).foregroundStyle(.secondary)
            TextField("Details", text: $detail, axis: .vertical)
                .lineLimit(1...5)
                .padding(12)
                .background(Color(.tertiarySystemBackground), in: .rect(cornerRadius: 12))
                .accessibilityIdentifier("requestDetail")
            HStack {
                Button(isDocuments ? "Mark as done" : "Approve") { decide(true) }
                    .buttonStyle(.borderedProminent)
                    .tint(Color("ButtonFill"))
                    .disabled(detail.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                Button("Decline", role: .destructive) { decide(false) }.buttonStyle(.bordered)
            }
            .controlSize(.large)
            .disabled(isBusy)
            Text(request.id).font(.caption).foregroundStyle(.secondary)
        }
        .padding(16)
        .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 20))
        .onAppear { if detail.isEmpty { detail = request.detail } }
    }

    private var isDocuments: Bool { request.summary == "Send documents" }

    private func decide(_ approve: Bool) {
        isBusy = true
        Task {
            await desk.resolve(request, approve: approve, detail: detail)
            isBusy = false
        }
    }
}

/// Ava may not answer coverage questions. She drafts, a broker decides.
private struct ApprovalCard: View {
    let approval: Approval
    let thread: Thread
    @Environment(Desk.self) private var desk
    @Environment(\.openURL) private var openURL
    @State private var text = ""
    @State private var isBusy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("Ava drafted a reply for you", systemImage: "sparkles").font(.headline)
            Text(approval.reason).font(.subheadline).foregroundStyle(.secondary)
            TextField("Reply", text: $text, axis: .vertical)
                .lineLimit(3...12)
                .padding(12)
                .background(Color(.tertiarySystemBackground), in: .rect(cornerRadius: 12))
            HStack {
                Button("Send reply") { resolve(send: true) }
                    .buttonStyle(.borderedProminent)
                    .tint(Color("ButtonFill"))
                    .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                Button("Discard", role: .destructive) { resolve(send: false) }.buttonStyle(.bordered)
            }
            .controlSize(.large)
            .disabled(isBusy)
            ForEach(desk.citations.filter { approval.citationIds.contains($0.id) }) { rule in
                DisclosureGroup("Rule: \(rule.title)") {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(rule.brokerTakeaway).foregroundStyle(.secondary)
                        if let url = URL(string: rule.officialUrl) { Button(rule.code) { openURL(url) } }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 6)
                }
                .font(.subheadline)
            }
        }
        .padding(16)
        .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 20))
        .onAppear { if text.isEmpty { text = approval.body } }
    }

    private func resolve(send: Bool) {
        isBusy = true
        Task {
            await desk.resolve(approval, on: thread, send: send, body: text)
            isBusy = false
        }
    }
}

/// The policy, the open request and what happened, newest first.
private struct DetailsSheet: View {
    let view: ThreadView
    @Environment(\.dismiss) private var dismiss

    private static let words = ["on_policy": ("Included", Color.green), "not_on_policy": ("Not included", Color.red), "waiting": ("Waiting", Color.orange)]

    var body: some View {
        NavigationStack {
            List {
                RecordSections(record: view.record)
                Section("Sample policy \(view.thread.policy.number): \(view.thread.policy.covers)") {
                    ForEach(view.thread.policy.coverages) { coverage in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text(coverage.name)
                                Spacer()
                                Text(Self.words[coverage.state]?.0 ?? coverage.state)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(Self.words[coverage.state]?.1 ?? .secondary)
                            }
                            Text(coverage.limit).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                }
                Section("History") {
                    ForEach(view.events.reversed()) { event in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(event.detail).font(.subheadline)
                            Text("\(event.actor), \(event.createdAt.date?.formatted(date: .abbreviated, time: .standard) ?? "")")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .softScrollEdges()
            .navigationTitle(view.thread.customerName)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", systemImage: "checkmark") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }
}
