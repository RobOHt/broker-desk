import AuthenticationServices
import SwiftUI

struct SignInScreen: View {
    @Environment(Session.self) private var session
    @Environment(\.webAuthenticationSession) private var browser

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer()
            Image(systemName: "bubble.left.and.text.bubble.right.fill")
                .font(.system(size: 52))
                .foregroundStyle(.tint)
                .accessibilityHidden(true)
            Text("BrokerDesk")
                .font(.largeTitle.bold())
                .padding(.top, 20)
            Text("Quick answers from Ava, our AI assistant. A real broker when you need one.")
                .font(.title3)
                .foregroundStyle(.secondary)
                .padding(.top, 6)
            Spacer()
            if let problem = session.problem {
                Label(problem, systemImage: "exclamationmark.triangle.fill")
                    .font(.subheadline)
                    .foregroundStyle(.red)
                    .padding(.bottom, 14)
            }
            VStack(spacing: 12) {
                button("Continue with Google", role: .customer)
                    .buttonStyle(.glassProminent)
                    .tint(Color("ButtonFill"))
                button("Broker sign-in", role: .broker)
                    .buttonStyle(.glass)
            }
            .controlSize(.extraLarge)
            .disabled(session.isSigningIn)
            Text("We keep your name, not your email. Brokers can read your chat, and messages are sent to an AI service. This is an early version, so please don’t share private details.")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .padding(.top, 16)
        }
        .padding(.horizontal, 28)
        .padding(.bottom, 12)
        .frame(maxWidth: 520)
        .frame(maxWidth: .infinity)
    }

    private func button(_ title: String, role: Role) -> some View {
        Button {
            Task { await session.signIn(as: role, with: browser) }
        } label: {
            Text(title).fontWeight(.semibold).frame(maxWidth: .infinity)
        }
        .accessibilityHint("Opens Google sign-in as a \(role.rawValue)")
    }
}
