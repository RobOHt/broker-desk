import AuthenticationServices
import CryptoKit
import Foundation
import Observation
import Security
import SwiftUI

/// Signed in or not. The session is kept in the Keychain.
@Observable
final class Session {
    private(set) var desk: Desk?
    var problem: String?
    private(set) var isSigningIn = false

    init() {
        #if DEBUG
        if let token = ProcessInfo.processInfo.environment["BD_TOKEN"] {
            open(token)
            return
        }
        if ProcessInfo.processInfo.environment["BD_SIGNED_OUT"] != nil { return }
        #endif
        if let token = Keychain.token { open(token) }
    }

    private func open(_ token: String) {
        desk = Desk(server: Server(base: Server.address, token: token)) { [weak self] in
            Keychain.token = nil
            self?.desk = nil
            self?.problem = "You were signed out. Please sign in again."
        }
    }

    /// Google's own page, in the system's secure browser. The app never sees a password.
    func signIn(as role: Role, with browser: WebAuthenticationSession) async {
        guard !isSigningIn else { return }
        isSigningIn = true
        problem = nil
        defer { isSigningIn = false }

        // Only this app knows the secret, so a one-time code caught by another app is useless.
        let secret = Self.randomSecret()
        let challenge = Data(SHA256.hash(data: Data(secret.utf8))).base64URL
        let start = Server.address.appending(path: "auth/google").appending(queryItems: [
            URLQueryItem(name: "as", value: role.rawValue), URLQueryItem(name: "app", value: challenge),
        ])
        do {
            let back = try await browser.authenticate(using: start, callback: .customScheme("brokerdesk"), additionalHeaderFields: [:])
            let items = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
            guard let code = items.first(where: { $0.name == "code" })?.value else {
                if items.first(where: { $0.name == "problem" })?.value != "cancelled" { problem = "Google sign-in didn’t work. Please try again." }
                return
            }
            struct Token: Decodable, Sendable { let token: String }
            let session: Token = try await Server.post("auth/app", ["code": code, "secret": secret])
            Keychain.token = session.token
            open(session.token)
        } catch let error as ServerError {
            problem = error.message
        } catch ASWebAuthenticationSessionError.canceledLogin {
            // They closed the page. Nothing to explain.
        } catch {
            problem = "Google sign-in didn’t work. Please try again."
        }
    }

    func signOut() {
        guard let desk else { return }
        Keychain.token = nil
        self.desk = nil
        Task { await desk.server.signOut() }
    }

    private static func randomSecret() -> String {
        var generator = SystemRandomNumberGenerator()
        return Data((0..<32).map { _ in UInt8.random(in: .min ... .max, using: &generator) }).base64URL
    }
}

extension Data {
    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}

enum Keychain {
    private static let query: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword, kSecAttrService: "com.robinzhong.BrokerDesk", kSecAttrAccount: "session",
    ]

    static var token: String? {
        get {
            var found: CFTypeRef?
            let status = SecItemCopyMatching(query.merging([kSecReturnData: true]) { $1 } as CFDictionary, &found)
            return status == errSecSuccess ? (found as? Data).flatMap { String(data: $0, encoding: .utf8) } : nil
        }
        set {
            SecItemDelete(query as CFDictionary)
            guard let newValue else { return }
            // Stays on this phone and out of backups.
            let item = query.merging([
                kSecValueData: Data(newValue.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            ]) { $1 }
            SecItemAdd(item as CFDictionary, nil)
        }
    }
}
