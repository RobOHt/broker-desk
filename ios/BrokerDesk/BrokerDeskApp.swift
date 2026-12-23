import SwiftUI

@main
struct BrokerDeskApp: App {
    @State private var session = Session()

    var body: some Scene {
        WindowGroup {
            Group {
                if let desk = session.desk {
                    DeskScreen(desk: desk)
                        .id(ObjectIdentifier(desk))
                        .environment(desk)
                } else {
                    SignInScreen()
                }
            }
            .environment(session)
            .animation(.smooth, value: session.desk == nil)
        }
    }
}

/// The right home for whoever signed in.
private struct DeskScreen: View {
    @Bindable var desk: Desk
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Group {
            switch desk.me?.role {
            case .broker: InboxScreen()
            case .customer: CustomerScreen()
            case nil: LoadingScreen()
            }
        }
        // Connected only while the app is on screen.
        .task(id: phase == .background) {
            if phase != .background { await desk.run() }
        }
        .alert("That didn’t work", isPresented: Binding(get: { desk.problem != nil }, set: { if !$0 { desk.problem = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(desk.problem ?? "")
        }
    }
}

private struct LoadingScreen: View {
    @Environment(Session.self) private var session
    @State private var isSlow = false

    var body: some View {
        VStack(spacing: 16) {
            ProgressView().controlSize(.large)
            if isSlow {
                Text("Still connecting").foregroundStyle(.secondary)
                Button("Sign out") { session.signOut() }
            }
        }
        .task {
            try? await Task.sleep(for: .seconds(6))
            isSlow = true
        }
    }
}

/// Your name and sign out, behind your initials.
struct AccountMenu: View {
    @Environment(Desk.self) private var desk
    @Environment(Session.self) private var session

    var body: some View {
        Menu {
            if let me = desk.me {
                Section("\(me.name), \(me.role.rawValue)") {
                    Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) { session.signOut() }
                }
            }
        } label: {
            Label("Account", systemImage: "person.crop.circle")
        }
    }
}
