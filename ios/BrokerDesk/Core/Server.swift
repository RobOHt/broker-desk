import Foundation

/// What went wrong, in words a person can read.
struct ServerError: Error, Equatable {
    let tag: String
    let message: String

    static let offline = ServerError(tag: "Offline", message: "Can’t reach BrokerDesk. Check your connection and try again.")
    static let unreadable = ServerError(tag: "BadReply", message: "BrokerDesk sent something this version doesn’t understand. Please update the app.")
}

/// Talks to BrokerDesk. The session goes in a header and is never part of an address.
struct Server: Sendable {
    let base: URL
    let token: String

    static let address: URL = {
        #if DEBUG
        if let local = ProcessInfo.processInfo.environment["BD_SERVER"], let url = URL(string: local) { return url }
        #endif
        return URL(string: "https://broker-desk.robinzhongsh2.workers.dev")!
    }()

    private static let session: URLSession = {
        let settings = URLSessionConfiguration.ephemeral
        settings.httpCookieStorage = nil
        settings.waitsForConnectivity = false
        return URLSession(configuration: settings)
    }()

    private struct Reply<T: Decodable>: Decodable {
        struct Problem: Decodable { let tag: String; let message: String }
        let ok: Bool
        let data: T?
        let error: Problem?
    }

    static func post<T: Decodable>(_ path: String, _ body: [String: Any], base: URL = address, token: String? = nil) async throws(ServerError) -> T {
        var request = URLRequest(url: base.appending(path: path), timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        let data: Data
        do { (data, _) = try await session.data(for: request) } catch { throw .offline }
        guard let reply = try? JSONDecoder().decode(Reply<T>.self, from: data) else { throw .unreadable }
        if let problem = reply.error { throw ServerError(tag: problem.tag, message: problem.message) }
        guard let value = reply.data else { throw .unreadable }
        return value
    }

    func call<T: Decodable>(_ name: String, _ input: [String: Any] = [:]) async throws(ServerError) -> T {
        try await Self.post("api/office/rpc/\(name)", input, base: base, token: token)
    }

    func signOut() async {
        var request = URLRequest(url: base.appending(path: "auth/sign-out"), timeoutInterval: 10)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        _ = try? await Self.session.data(for: request)
    }

    enum LiveEvent: Sendable { case ready, changed(threadId: String) }

    /// One connection's worth of live updates. It ends when the server or the network ends it.
    func live(_ receive: (LiveEvent) async -> Void) async throws {
        struct Change: Decodable { let threadId: String? }
        var request = URLRequest(url: base.appending(path: "api/office/events"), timeoutInterval: 45)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (bytes, response) = try await Self.session.bytes(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw ServerError.offline }
        var event = ""
        for try await line in bytes.lines {
            if line.hasPrefix("event: ") {
                event = String(line.dropFirst(7))
            } else if line.hasPrefix("data: ") {
                if event == "ready" {
                    await receive(.ready)
                } else if let change = try? JSONDecoder().decode(Change.self, from: Data(line.dropFirst(6).utf8)), let id = change.threadId {
                    await receive(.changed(threadId: id))
                }
            }
        }
    }
}
