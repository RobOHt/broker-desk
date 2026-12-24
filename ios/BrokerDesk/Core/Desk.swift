import Foundation
import Observation

/// Everything a signed-in person can see and do. The server decides what is allowed.
@Observable
final class Desk {
    let server: Server
    private(set) var me: Person?
    private(set) var brokers: [Broker] = []
    private(set) var citations: [Citation] = []
    private(set) var threads: [String: ThreadSummary] = [:]
    private(set) var open: [String: ThreadView] = [:]
    /// The customer's own details and requests. Nil for brokers.
    private(set) var record: CustomerRecord?
    private(set) var isLive = false
    /// The newest thing a broker should look at. The inbox shows it as a banner.
    var alert: BrokerAlert?
    /// The chat on screen. It needs no banner.
    @ObservationIgnored var reading: String?
    /// Shown once, then cleared.
    var problem: String?

    @ObservationIgnored private let onSignedOut: () -> Void

    init(server: Server, onSignedOut: @escaping () -> Void) {
        self.server = server
        self.onSignedOut = onSignedOut
    }

    var newestFirst: [ThreadSummary] { threads.values.sorted { $0.updatedAt > $1.updatedAt } }

    // MARK: Loading

    /// Loads the desk and stays connected until the task is cancelled, which happens in the background.
    func run() async {
        var wait = 1.0
        while !Task.isCancelled {
            await reload()
            do {
                try await server.live { event in
                    wait = 1
                    switch event {
                    case .ready:
                        self.isLive = true
                        await self.reload()
                    case .changed(let id):
                        await self.load(id)
                    }
                }
            } catch {}
            isLive = false
            try? await Task.sleep(for: .seconds(wait))
            wait = min(wait * 2, 20)
        }
        isLive = false
    }

    func reload() async {
        guard let desk: DeskView = await attempt(quietly: me != nil, { () async throws(ServerError) in try await self.server.call("getDesk") }) else { return }
        take(desk)
        for id in open.keys { await load(id) }
    }

    private func take(_ desk: DeskView) {
        me = desk.me
        brokers = desk.brokers
        citations = desk.citations
        record = desk.record
        var next = Dictionary(uniqueKeysWithValues: desk.threads.map { ($0.id, $0) })
        for (id, known) in threads where (next[id]?.version ?? .max) < known.version { next[id] = known }
        threads = next
        for id in open.keys where threads[id] == nil { open[id] = nil }
    }

    func load(_ id: String) async {
        let view: ThreadView
        do throws(ServerError) { view = try await server.call("getThread", ["threadId": id]) } catch {
            // The customer deleted it, here or on another device.
            if error.tag == "NotFound" { forget(id) }
            if error.tag == "SignedOut" { fail(error) }
            return
        }
        show(view)
        // Someone who signed in later has no name here yet.
        if case .broker(let broker) = view.thread.state, !brokers.contains(where: { $0.id == broker }),
           let desk: DeskView = await attempt(quietly: true, { () async throws(ServerError) in try await self.server.call("getDesk") }) {
            brokers = desk.brokers
        }
    }

    private func show(_ view: ThreadView) {
        let id = view.thread.id
        if let known = open[id], known.thread.version > view.thread.version { return }
        let before = threads[id]
        open[id] = view
        threads[id] = view.summary
        noticeChange(from: before, to: view.summary)
        if me?.role == .customer { record = view.record }
    }

    /// Tells a broker once, when a chat starts to need them. Not for what was already waiting when they signed in.
    private func noticeChange(from old: ThreadSummary?, to new: ThreadSummary) {
        guard me?.role == .broker, reading != new.id else { return }
        let text: String
        if let ping = new.ping, ping != old?.ping {
            text = ping
        } else if new.state.needsBroker, old?.state.needsBroker != true {
            text = "Wants a broker"
        } else if let request = new.pendingRequest, request != old?.pendingRequest {
            text = "New request: \(request)"
        } else {
            return
        }
        alert = BrokerAlert(threadId: new.id, customer: new.customerName, text: text, isPing: new.ping != nil && new.ping != old?.ping)
    }

    func editProfile(_ field: String, to value: String, on id: String) async {
        guard let me else { return }
        await perform("editProfile", ["threadId": id, "brokerId": me.id, "field": field, "value": value], thread: id)
    }

    func seePing(_ id: String) async { await perform("seePing", ["threadId": id], thread: id) }

    private func forget(_ id: String) {
        open[id] = nil
        threads[id] = nil
    }

    /// Live updates can get lost. While Ava is busy, look again now and then.
    func watch(_ id: String) async {
        await load(id)
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(5))
            if Task.isCancelled { return }
            if open[id]?.isAvaBusy == true || !isLive { await load(id) }
        }
    }

    // MARK: Doing things

    func send(_ body: String, to thread: Thread) async -> Bool {
        if me?.role == .customer { return await act("customerMessage", on: thread, ["channel": "web", "body": body], versioned: false) }
        return await act("brokerReply", on: thread, ["body": body])
    }

    func takeOver(_ id: String) async {
        // From the list there may be no open chat yet, so use the version shown there.
        guard let version = open[id]?.thread.version ?? threads[id]?.version, let me else { return }
        await perform("takeOver", ["threadId": id, "expectedVersion": version, "brokerId": me.id], thread: id)
    }

    func handBack(_ thread: Thread) async { _ = await act("handBack", on: thread) }

    func resolve(_ approval: Approval, on thread: Thread, send: Bool, body: String) async {
        guard let me else { return }
        await perform(
            "resolveApproval",
            ["approvalId": approval.id, "expectedVersion": thread.version, "brokerId": me.id, "decision": send ? "approve" : "reject", "body": body],
            thread: thread.id)
    }

    /// The new chat's id, or nil when it could not be opened.
    func startNewChat() async -> String? {
        do throws(ServerError) {
            let view: ThreadView = try await server.call("startChat")
            show(view)
            return view.thread.id
        } catch {
            fail(error)
            return nil
        }
    }

    func deleteChat(_ id: String) async {
        do throws(ServerError) {
            let desk: DeskView = try await server.call("deleteChat", ["threadId": id])
            forget(id)
            take(desk)
        } catch {
            if error.tag == "NotFound" { forget(id) } else { fail(error) }
        }
    }

    func resolve(_ request: ServiceRequest, approve: Bool, detail: String) async {
        guard let me else { return }
        await perform(
            "resolveRequest",
            ["requestId": request.id, "brokerId": me.id, "decision": approve ? "approve" : "decline", "detail": detail],
            thread: request.threadId)
    }

    private func act(_ name: String, on thread: Thread, _ extra: [String: Any] = [:], versioned: Bool = true) async -> Bool {
        guard let me else { return false }
        var input: [String: Any] = ["threadId": thread.id]
        if versioned {
            input["expectedVersion"] = open[thread.id]?.thread.version ?? thread.version
            input["brokerId"] = me.id
        }
        return await perform(name, input.merging(extra) { $1 }, thread: thread.id)
    }

    @discardableResult
    private func perform(_ name: String, _ input: [String: Any], thread: String?) async -> Bool {
        do throws(ServerError) {
            show(try await server.call(name, input))
            return true
        } catch {
            fail(error)
            // Someone else was faster. Show what is true now.
            if let thread, error.tag != ServerError.offline.tag { await load(thread) }
            return false
        }
    }

    private func attempt<T>(quietly: Bool, _ work: () async throws(ServerError) -> T) async -> T? {
        do throws(ServerError) { return try await work() } catch {
            if !quietly || error.tag == "SignedOut" { fail(error) }
            return nil
        }
    }

    private func fail(_ error: ServerError) {
        if Task.isCancelled { return }
        if error.tag == "SignedOut" { return onSignedOut() }
        problem = error.message
    }

    // MARK: Names

    func brokerName(_ id: String) -> String { brokers.first { $0.id == id }?.name ?? "A broker" }

    func isMine(_ state: ChatState) -> Bool { if case .broker(let id) = state { id == me?.id } else { false } }
}

struct BrokerAlert: Identifiable, Equatable {
    let id = UUID()
    let threadId: String
    let customer: String
    let text: String
    let isPing: Bool
}
