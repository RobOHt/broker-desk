import Foundation

/* The same shapes the server sends. See src/domain/model.ts. */

enum Role: String, Codable, Sendable { case customer, broker }

struct Person: Codable, Equatable, Sendable {
    let id: String
    let name: String
    let role: Role

    var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }
}

struct Broker: Codable, Identifiable, Sendable {
    let id: String
    let name: String
}

/// Who may write to the customer. Always exactly one of these.
enum ChatState: Codable, Equatable, Sendable {
    case ava
    case needsBroker(reason: String)
    case broker(id: String)
    case optedOut

    private enum Keys: String, CodingKey { case tag = "_tag", reason, brokerId }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: Keys.self)
        switch try box.decode(String.self, forKey: .tag) {
        case "AvaHandling": self = .ava
        case "NeedsBroker": self = .needsBroker(reason: try box.decode(String.self, forKey: .reason))
        case "BrokerHandling": self = .broker(id: try box.decode(String.self, forKey: .brokerId))
        case "OptedOut": self = .optedOut
        case let other:
            throw DecodingError.dataCorruptedError(forKey: .tag, in: box, debugDescription: "Unknown state \(other)")
        }
    }

    func encode(to encoder: Encoder) throws {}

    var needsBroker: Bool { if case .needsBroker = self { true } else { false } }
}

struct ChangeRequest: Codable, Equatable, Sendable {
    let tag: String
    let summary: String?
    let code: String?
    let ticketId: String?

    private enum CodingKeys: String, CodingKey { case tag = "_tag", summary, code, ticketId }

    var text: String? {
        switch tag {
        case "NeedsDetail": "\(summary ?? ""): waiting for the details"
        case "NeedsLicence": "\(summary ?? ""): waiting for the licence number"
        case "AwaitingCode": "\(summary ?? ""): waiting for the customer to confirm"
        case "Filed": "\(summary ?? ""): sent, number \(ticketId ?? "")"
        default: nil
        }
    }
}

/// A request the customer confirmed. Nothing changes until a broker approves it.
struct ServiceRequest: Codable, Identifiable, Equatable, Sendable {
    enum Status: String, Codable, Sendable { case pending, approved, declined }
    let id: String
    let threadId: String
    let summary: String
    let detail: String
    let status: Status
    let resolvedBy: String?
}

/// What the brokerage has on file. Only approved requests change it.
struct CustomerRecord: Codable, Sendable {
    struct Field: Codable, Identifiable, Sendable {
        let field: String
        let label: String
        let value: String
        var id: String { field }
    }
    let profile: [Field]
    let requests: [ServiceRequest]
}

struct Coverage: Codable, Identifiable, Sendable {
    let name: String
    let limit: String
    let state: String
    let note: String
    var id: String { name }
}

struct Policy: Codable, Sendable {
    let carrier: String
    let number: String
    let covers: String
    let coverages: [Coverage]
}

struct Thread: Codable, Identifiable, Sendable {
    let id: String
    let customerName: String
    let version: Int
    let updatedAt: String
    let state: ChatState
    let request: ChangeRequest
    let policy: Policy
}

struct Message: Codable, Identifiable, Sendable {
    enum Sender: String, Codable, Sendable { case customer, ava, broker, system }
    let id: String
    let sender: Sender
    let senderName: String
    let body: String
    let note: String?
    let createdAt: String
}

/// A reply Ava has not sent yet.
struct Draft: Codable, Identifiable, Equatable, Sendable {
    enum Status: String, Codable, Sendable { case thinking, typing, sent, blocked }
    let id: String
    let body: String
    let status: Status
    let blockedReason: String?
    let dueAt: String
    let writingAt: String?
    let createdAt: String
    let settledAt: String?

    /// How long Ava takes to "type" it. Uses only server times, so a wrong phone clock can't break it.
    var typingTime: TimeInterval {
        guard let due = dueAt.date, let start = (writingAt ?? createdAt).date else { return 5 }
        return max(1, due.timeIntervalSince(start))
    }
}

struct Approval: Codable, Identifiable, Sendable {
    let id: String
    let body: String
    let reason: String
    let status: String
    let citationIds: [String]
}

struct AuditEvent: Codable, Identifiable, Sendable {
    let seq: Int
    let actor: String
    let event: String
    let detail: String
    let outcome: String
    let createdAt: String
    var id: Int { seq }
}

struct Citation: Codable, Identifiable, Sendable {
    let id: String
    let code: String
    let title: String
    let brokerTakeaway: String
    let officialUrl: String
}

struct ThreadSummary: Codable, Identifiable, Sendable {
    let id: String
    let customerName: String
    let covers: String
    let state: ChatState
    let version: Int
    let updatedAt: String
    let lastMessage: String?
    /// The first thing the customer asked.
    let title: String?
    /// A request a broker still has to decide on.
    let pendingRequest: String?
    /// Why Ava pinged the brokers. Nil once a broker has seen it.
    let ping: String?

    var needsAttention: Bool { ping != nil || state.needsBroker || pendingRequest != nil }
}

struct ThreadView: Codable, Sendable {
    let thread: Thread
    let messages: [Message]
    let drafts: [Draft]
    let approvals: [Approval]
    let events: [AuditEvent]
    let ping: String?
    let record: CustomerRecord

    var pendingRequests: [ServiceRequest] { record.requests.filter { $0.threadId == thread.id && $0.status == .pending } }

    var summary: ThreadSummary {
        ThreadSummary(
            id: thread.id, customerName: thread.customerName, covers: thread.policy.covers, state: thread.state,
            version: thread.version, updatedAt: thread.updatedAt,
            lastMessage: messages.last { $0.sender != .system }?.body,
            title: messages.first { $0.sender == .customer }?.body, pendingRequest: pendingRequests.first?.summary, ping: ping)
    }

    var isAvaBusy: Bool { drafts.contains { $0.status == .thinking || $0.status == .typing } }
}

struct DeskView: Codable, Sendable {
    let me: Person
    let brokers: [Broker]
    let threads: [ThreadSummary]
    let citations: [Citation]
    let record: CustomerRecord?
}

extension Date {
    /// "now", then "5 min ago" and so on.
    var ago: String { -timeIntervalSinceNow < 60 ? "now" : formatted(.relative(presentation: .numeric, unitsStyle: .narrow)) }
}

extension String {
    /// A server time such as 2026-12-23T15:00:00.000Z.
    var date: Date? { try? Date(self, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }
}
