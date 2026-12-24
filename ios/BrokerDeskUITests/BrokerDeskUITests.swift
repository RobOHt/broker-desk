import XCTest

/// Drives the real app against a local BrokerDesk server.
///
/// The server has no sign-in shortcut, so the sessions come from the outside:
/// TEST_RUNNER_BD_SERVER, TEST_RUNNER_BD_BROKER and TEST_RUNNER_BD_CUSTOMER.
final class BrokerDeskUITests: XCTestCase {
    private let settings = ProcessInfo.processInfo.environment

    override func setUp() { continueAfterFailure = false }

    @MainActor private func launch(_ token: String?) throws -> XCUIApplication {
        let app = XCUIApplication()
        if let token {
            guard let server = settings["BD_SERVER"], let session = settings[token] else { throw XCTSkip("Needs a local server") }
            app.launchEnvironment = ["BD_SERVER": server, "BD_TOKEN": session]
        } else {
            app.launchEnvironment = ["BD_SIGNED_OUT": "1"]
        }
        app.launch()
        return app
    }

    @MainActor private func shot(_ name: String) {
        let image = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: image)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let folder = settings["SHOTS"] { try? image.pngRepresentation.write(to: URL(filePath: "\(folder)/\(name).png")) }
    }

    /// The ends of the bar are centered 52 pt from the sides and the bottom, like the system's search field.
    @MainActor private func checkConcentric(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let bar = app.descendants(matching: .any)["bottomBar"].firstMatch.frame
        let screen = app.windows.firstMatch.frame
        XCTAssertEqual(bar.height, 48, accuracy: 1, file: file, line: line)
        XCTAssertEqual(bar.minX, 28, accuracy: 1, file: file, line: line)
        XCTAssertEqual(screen.maxX - bar.maxX, 28, accuracy: 1, file: file, line: line)
        XCTAssertEqual(screen.maxY - bar.maxY, 28, accuracy: 1, file: file, line: line)
    }

    /// Ana writes from somewhere else while the broker is watching.
    private func anaSays(_ body: String) async throws {
        func post(_ name: String, _ input: [String: String]) async throws -> [String: Any] {
            var request = URLRequest(url: URL(string: "\(settings["BD_SERVER"]!)/api/office/rpc/\(name)")!)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("Bearer \(settings["BD_CUSTOMER"]!)", forHTTPHeaderField: "Authorization")
            request.httpBody = try JSONSerialization.data(withJSONObject: input)
            let (data, _) = try await URLSession.shared.data(for: request)
            return try XCTUnwrap((JSONSerialization.jsonObject(with: data) as? [String: Any])?["data"] as? [String: Any])
        }
        let threads = try await post("getDesk", [:])["threads"] as? [[String: Any]]
        _ = try await post("customerMessage", ["threadId": XCTUnwrap(threads?.first?["id"] as? String), "channel": "web", "body": body])
    }

    @MainActor func testSignInOffersBothRoles() throws {
        let app = try launch(nil)
        XCTAssert(app.buttons["Continue with Google"].waitForExistence(timeout: 10))
        XCTAssert(app.buttons["Broker sign-in"].exists)
        shot("signin")
    }

    /// Uses the real site. It stops at Google's own page, because a password can't be part of a test.
    @MainActor func testGoogleSignInOpens() throws {
        let app = try launch(nil)
        app.buttons["Broker sign-in"].tap()
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Continue"]
        XCTAssert(allow.waitForExistence(timeout: 10))
        allow.tap()
        XCTAssert(app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] 'sign in'")).firstMatch.waitForExistence(timeout: 20))
        shot("google")
    }

    @MainActor func testCustomerAsksAndAvaAnswers() throws {
        let app = try launch("BD_CUSTOMER")
        let box = app.textViews["composer"].exists ? app.textViews["composer"] : app.descendants(matching: .any)["composer"].firstMatch
        XCTAssert(box.waitForExistence(timeout: 10))
        checkConcentric(app)
        shot("customer")
        box.tap()
        box.typeText("my dog ate my couch")
        shot("customer-typing")
        app.buttons["Send"].tap()
        XCTAssert(app.staticTexts["my dog ate my couch"].waitForExistence(timeout: 5) || app.otherElements["my dog ate my couch"].exists)
        // A new answer below the new question, not one from before.
        let busy = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Ava is t'")).firstMatch
        XCTAssert(busy.waitForExistence(timeout: 8))
        XCTAssert(busy.waitForNonExistence(timeout: 25))
        let answers = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Ava, AI assistant'")).allElementsBoundByIndex
        let question = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'my dog ate my couch'")).allElementsBoundByIndex.last
        XCTAssertGreaterThan(try XCTUnwrap(answers.last).frame.minY, try XCTUnwrap(question).frame.minY)
        shot("customer-answered")
    }

    private func containing(_ text: String) -> NSPredicate { NSPredicate(format: "label CONTAINS %@", text) }

    /// The whole story: a new chat, a request, a broker's approval, the saved address, then deleting the chat.
    @MainActor func testRequestIsApprovedSavedAndChatDeleted() throws {
        let street = "\(Int.random(in: 100...999)) Elm Ave Toronto"
        var app = try launch("BD_CUSTOMER")
        func any(_ text: String) -> XCUIElement { app.descendants(matching: .any).matching(containing(text)).firstMatch }

        if app.descendants(matching: .any)["composer"].firstMatch.waitForExistence(timeout: 10) { app.navigationBars.buttons.firstMatch.tap() }
        let newChat = app.buttons["New chat"]
        XCTAssert(newChat.waitForExistence(timeout: 10))
        shot("chats")
        checkConcentric(app)
        newChat.tap()
        let box = app.descendants(matching: .any)["composer"].firstMatch
        XCTAssert(box.waitForExistence(timeout: 10))
        box.tap()
        box.typeText("I moved to \(street)")
        app.buttons["Send"].tap()
        let yes = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'YES '")).firstMatch
        XCTAssert(yes.waitForExistence(timeout: 25))
        shot("request-confirm")
        yes.tap()
        XCTAssert(any("Your request is in").waitForExistence(timeout: 20))

        app = try launch("BD_BROKER")
        XCTAssert(any("Request: Change the address").waitForExistence(timeout: 10))
        shot("inbox-request")
        any("Request: Change the address").tap()
        let approve = app.buttons["Approve"]
        XCTAssert(approve.waitForExistence(timeout: 10))
        shot("request-card")
        approve.tap()
        XCTAssert(any("Address on file: \(street)").waitForExistence(timeout: 10))
        shot("request-approved")

        app = try launch("BD_CUSTOMER")
        XCTAssert(app.buttons["My details"].waitForExistence(timeout: 10))
        app.buttons["My details"].tap()
        XCTAssert(any(street).waitForExistence(timeout: 10))
        shot("my-details")
        app.buttons["Done"].tap()
        let row = app.cells.matching(containing(street)).firstMatch.exists ? app.cells.matching(containing(street)).firstMatch : any("I moved to \(street)")
        XCTAssert(row.waitForExistence(timeout: 5))
        row.swipeLeft()
        app.buttons["Delete"].tap()
        XCTAssert(app.buttons["Delete chat"].waitForExistence(timeout: 5))
        shot("delete")
        app.buttons["Delete chat"].tap()
        XCTAssert(any("I moved to \(street)").waitForNonExistence(timeout: 10))
        app.buttons["My details"].tap()
        XCTAssert(any(street).waitForExistence(timeout: 10))
    }

    /// Ava pings while the broker is on the list. The banner shows by itself and opens the chat.
    @MainActor func testPingShowsABanner() async throws {
        let app = try launch("BD_BROKER")
        XCTAssert(app.navigationBars["Customers"].waitForExistence(timeout: 10))
        try await Task.sleep(for: .seconds(2))
        try await anaSays("a truck just crashed into my car and my neck hurts badly")
        let banner = app.buttons["alertBanner"]
        XCTAssert(banner.waitForExistence(timeout: 20))
        shot("ping-banner")
        banner.tap()
        XCTAssert(app.buttons["Got it"].waitForExistence(timeout: 10))
        shot("ping-card")
        app.buttons["Got it"].tap()
        XCTAssert(app.buttons["Got it"].waitForNonExistence(timeout: 10))
    }

    /// Pictures of each screen with content under its bars.
    @MainActor func testScrolledScreens() throws {
        let app = try launch("BD_BROKER")
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Ana Lee'")).firstMatch
        XCTAssert(app.staticTexts["Waiting for a broker"].waitForExistence(timeout: 10))
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6))
        start.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.42)))
        shot("scrolled-inbox")
        app.swipeUp()
        row.tap()
        XCTAssert(app.buttons["Details"].waitForExistence(timeout: 10))
        start.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)))
        shot("scrolled-chat")
        app.buttons["Details"].tap()
        XCTAssert(app.buttons["Done"].waitForExistence(timeout: 5))
        app.swipeUp()
        app.swipeUp()
        shot("scrolled-details")
    }

    @MainActor func testBrokerCutsAvaOffAndReplies() async throws {
        let app = try launch("BD_BROKER")
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Ana Lee'")).firstMatch
        XCTAssert(row.waitForExistence(timeout: 10))
        shot("inbox")
        row.tap()
        let takeOver = app.buttons["Take over from Ava"]
        XCTAssert(takeOver.waitForExistence(timeout: 10))
        checkConcentric(app)
        try await anaSays("someone hit me on the 401")
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Ava is typing'")).firstMatch.waitForExistence(timeout: 10))
        shot("broker-typing")
        takeOver.tap()
        let box = app.descendants(matching: .any)["composer"].firstMatch
        XCTAssert(box.waitForExistence(timeout: 10))
        checkConcentric(app)
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Ava was stopped'")).firstMatch.waitForExistence(timeout: 15))
        box.tap()
        box.typeText("Hi Ana, are you safe?")
        app.buttons["Send"].tap()
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Hi Ana, are you safe?'")).firstMatch.waitForExistence(timeout: 8))
        shot("broker-replied")
        app.buttons["Details"].tap()
        XCTAssert(app.staticTexts["On file"].waitForExistence(timeout: 5))
        shot("details")
        let car = "\(Int.random(in: 2000...2026)) Golf"
        app.buttons["Edit address"].tap()
        let field = app.descendants(matching: .any)["profileField"].firstMatch
        XCTAssert(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText(car)
        shot("edit")
        app.buttons["Save"].tap()
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", car)).firstMatch.waitForExistence(timeout: 8))
        app.buttons["Done"].tap()
        app.buttons["Give back to Ava"].tap()
        XCTAssert(takeOver.waitForExistence(timeout: 8))
    }
}
