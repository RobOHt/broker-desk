import SwiftUI

/// Every customer who is asking something, those waiting for a person first.
struct InboxScreen: View {
    @Environment(Desk.self) private var desk
    @State private var query = ""
    @State private var selected: String?

    private var matches: [ThreadSummary] {
        let text = query.trimmingCharacters(in: .whitespaces)
        return desk.threads.values
            .filter { text.isEmpty || $0.customerName.localizedStandardContains(text) || ($0.lastMessage ?? "").localizedStandardContains(text) }
            .sorted { $0.updatedAt > $1.updatedAt }
    }

    var body: some View {
        NavigationSplitView {
            let all = matches
            List(selection: $selected) {
                section("Needs a broker", all.filter(\.needsAttention))
                section("My chats", all.filter { !$0.needsAttention && desk.isMine($0.state) })
                section("Active", all.filter { !$0.needsAttention && !desk.isMine($0.state) && $0.state != .optedOut })
                section("Ended", all.filter { !$0.needsAttention && $0.state == .optedOut })
            }
            .softScrollEdges()
            .overlay {
                if all.isEmpty {
                    if query.isEmpty {
                        ContentUnavailableView("No customers yet", systemImage: "tray", description: Text("New chats show up here by themselves."))
                    } else {
                        ContentUnavailableView.search(text: query)
                    }
                }
            }
            .refreshable { await desk.reload() }
            .navigationTitle("Customers")
            .navigationSubtitle(desk.isLive ? "" : "Reconnecting")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { AccountMenu() }
                // The system's own field at the bottom, as in GO Stations. iOS places it to match the screen's corners.
                DefaultToolbarItem(kind: .search, placement: .bottomBar)
            }
            .searchable(text: $query, prompt: "Search customers")
        } detail: {
            NavigationStack {
                if let selected {
                    BrokerChatScreen(id: selected).id(selected)
                } else {
                    ContentUnavailableView("Pick a customer", systemImage: "bubble.left.and.bubble.right")
                }
            }
        }
    }

    @ViewBuilder private func section(_ title: String, _ threads: [ThreadSummary]) -> some View {
        if !threads.isEmpty {
            Section(title) {
                ForEach(threads) { thread in
                    InboxRow(thread: thread)
                        .tag(thread.id)
                        .swipeActions(edge: .trailing) {
                            if thread.state != .optedOut, !desk.isMine(thread.state) {
                                Button("Take over", systemImage: "hand.raised.fill") { Task { await desk.takeOver(thread.id) } }
                                    .tint(Color("ButtonFill"))
                            }
                        }
                }
            }
        }
    }
}

private struct InboxRow: View {
    let thread: ThreadSummary
    @Environment(Desk.self) private var desk

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Text(thread.customerName.prefix(1).uppercased())
                .font(.headline)
                .foregroundStyle(.white)
                .frame(width: 40, height: 40)
                .background(thread.needsAttention ? Color("ButtonFill") : Color.gray, in: .circle)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) {
                    Text(thread.customerName).font(.headline).lineLimit(1)
                    Spacer()
                    if let date = thread.updatedAt.date {
                        TimelineView(.everyMinute) { _ in
                            Text(date.ago)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                Text(thread.lastMessage ?? "").font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                HStack(spacing: 5) {
                    Image(systemName: status.symbol)
                    Text(status.text)
                }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(status.color)
                    .padding(.top, 2)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private var status: (text: String, symbol: String, color: Color) {
        if let request = thread.pendingRequest { return ("Request: \(request)", "tray.and.arrow.down.fill", .accentColor) }
        return switch thread.state {
        case .ava: ("Ava is answering", "sparkles", .accentColor)
        case .needsBroker(let reason): (Self.reasons[reason] ?? "Needs a broker", "hand.raised.fill", .accentColor)
        case .broker(let id): (desk.isMine(thread.state) ? "You are answering" : "\(desk.brokerName(id)) is answering", "person.fill", Color("BrokerFill"))
        case .optedOut: ("Said STOP. No messages allowed.", "nosign", .secondary)
        }
    }

    private static let reasons = [
        "coverage_question": "Asked about coverage",
        "asked_for_person": "Asked for a person",
        "code_failed": "Failed the security code",
    ]
}
