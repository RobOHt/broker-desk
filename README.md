# BrokerDesk

A demo of one problem: **an AI and a human broker share the same customer chat. When the broker steps in, the AI has to stop, even halfway through a reply.**

Live: https://broker-desk.robinzhongsh2.workers.dev

- **Live desk:** sign in with Google as a customer or a broker. Customers ask Ava. Brokers see every chat as it happens and can take over.
- **iPhone app:** the live desk as a native app, in [`ios/`](ios). See below.
- **Examples:** 12 short stories that play by themselves. No sign-in.

![Sam takes over while Ava is typing](docs/screenshots/takeover.png)

## What is real and what is not

- **Real:** the rules about who may send, the timed replies, the database, the live updates, the history.
- **Real AI:** Ava in the live desk and the open chats. A LangGraph agent on Claude Haiku 5.5, called through OpenRouter.
- **Scripted:** Ava's lines in the 12 examples, so they play the same way every time.
- **Fixed rules:** Peter, the call checker, uses 13 text rules. No AI model there either.
- **Made up:** every policy and licence number, and every person in the examples. Nothing connects to a real carrier, phone line or broker system.

## Try it

Open the site, pick an example, press **Play all**. Each example sends real requests to the server, then shows what should be true at the end. You can also type your own messages. Dark mode follows your device setting. On a phone you see one thing at a time, and the back button works.

| Example | What it shows |
| --- | --- |
| Ava adds a driver | The normal path, start to finish |
| Sam gives the chat back to Ava | Ava may talk again only after a hand back |
| Sam takes over while Ava is typing | Her reply is blocked when it tries to send |
| Owen sends his YES code after Sam takes over | The code goes to Sam. Ava does not act on it |
| Two brokers grab the same chat | One wins, the other is told who has it |
| Owen asks for a real person | Ava stops and waits for a broker |
| Priya asks if a flood is covered | Ava may not answer. A licensed broker must |
| Owen texts STOP | Nobody can message him, AI or human |
| Owen texts STOP while Ava is typing | Her reply is blocked |
| Owen texts a licence number by SMS | The number is hidden before it is saved |
| Owen types the wrong code | Nothing is filed |
| Owen uses an old code | Nothing is filed, and he gets a new code |

The same 12 examples run as tests, from the same file: [`src/domain/scenarios.ts`](src/domain/scenarios.ts).

## How it works

A chat is always in exactly one state:

```ts
AvaHandling | NeedsBroker { reason } | BrokerHandling { brokerId } | OptedOut { at }
```

1. A customer message arrives. [`decide.ts`](src/domain/decide.ts) checks STOP first, then who is in charge, then everything else. If Ava is not in charge, nothing after that point can make her reply.
2. If Ava may reply, a draft is saved with the chat's current version. It is not sent yet.
3. 3.5 seconds later (7 to 9 in the open chats, so you have time to step in) a Durable Object alarm picks the draft up. It sends only if Ava is **still** in charge and the version is unchanged. If not, the draft is marked blocked, with the reason.

### Where the AI fits

In the live desk and the open chats, Ava is a [LangGraph deep agent](https://github.com/langchain-ai/deepagentsjs) running on Claude Haiku 5.5 ([`ava-agent.ts`](src/server/ava-agent.ts)). She has six tools:

| Tool | What it does |
| --- | --- |
| `look_up_customer` | Reads what is on file and where requests stand |
| `request_change` | Plans a change. The customer confirms it, a broker approves it |
| `add_driver` | Starts adding a driver |
| `request_documents` | Files a request for documents. Ava can't send files |
| `ping_broker` | Alerts the brokers' app while Ava keeps helping |
| `hand_to_broker` | Stops Ava. For coverage advice, or when someone asks for a person |

The files, shell and helpers that deep agents bring along are removed, and a test checks that only these six are offered.

1. Rules go first: STOP, who is in charge, asking for a person, coverage questions, private numbers, YES codes. For those the agent never runs.
2. **Tools that change something only make a plan.** The desk carries it out in one transaction when the agent is done, and only if Ava is still in charge. If a broker took over while she was thinking, nothing happens: no message, no request, no ping.
3. Code checks her words. If they promise coverage, give a price, claim something that didn't happen or repeat the last message, she gets one more try.
4. The reply still goes through the same check at send time.
5. **No canned backup.** If the AI is down, over its limit or takes more than 14 seconds, Ava says she can't answer and pings a broker. After a possible accident a fixed safety message goes out instead, with 911 first.

### Requests that really change something

"I moved" is not enough to change an address, so nothing is changed on a chat message alone:

1. Ava works out what the customer wants and asks for the missing detail, such as the new address. A detail from the AI is used only if every word of it was written by the customer, so it can't invent or complete an address.
2. The customer confirms with a YES code. The request is saved and shows up in every broker's inbox.
3. A broker approves it (and may correct it) or declines it. **Approving is the only thing that writes to the customer's profile**, in the same transaction. The customer sees the result in the chat and under "On file".

The profile lives in BrokerDesk. Nothing is sent to an insurance company.

### Chats

A signed-in customer can have up to 30 chats, saved to their account. Deleting one removes its messages, drafts and requests for everyone. The log keeps only that a chat was deleted. The profile stays.

### Signing in

Google sign-in is the only way in (OpenID Connect with PKCE). We ask for a name and an id, not an email.

- Who you are always comes from the session. A request that names another broker is still done under your own name.
- A customer can open only their own chat. Another chat's address gives the same answer as one that doesn't exist, and live updates follow the same rule.
- Customers never receive Ava's unsent or blocked words, a broker's draft, or the log.
- The session cookie is HttpOnly and lasts a week. The database keeps only its hash.
- If nobody writes for a week, the live desk deletes everything.

Because the site is public and I pay for each answer, there are limits: 60 answers per person and 200 per network each day, 2,000 for the whole site (about $0.80), and a hard limit on the key itself. After a limit, Ava pings a broker instead.

Each command is one SQLite transaction. A refused command changes nothing except the history, which records the refusal. Database triggers stop history rows from being edited or deleted.

Each visitor gets a private copy of the demo through a random HttpOnly cookie. There is no reset. A copy is deleted after 24 idle hours.

| File | Job |
| --- | --- |
| [`src/domain/decide.ts`](src/domain/decide.ts) | Every rule about who may do what. Pure functions |
| [`src/domain/desk.ts`](src/domain/desk.ts) | The commands, one transaction each |
| [`src/domain/peter/`](src/domain/peter) | Call checker: rules, scoring, sample calls |
| [`src/domain/office.ts`](src/domain/office.ts) | The live desk: who may see and do what |
| [`src/server/auth.ts`](src/server/auth.ts) | Google sign-in and sessions |
| [`src/domain/ava-ai.ts`](src/domain/ava-ai.ts) | What the AI is asked, and the check on its answer |
| [`src/server/ava-agent.ts`](src/server/ava-agent.ts) | The LangGraph agent and its tools. Every failure comes back as a value |
| [`src/server/ai-budget.ts`](src/server/ai-budget.ts) | Daily limits on AI answers |
| [`src/server/durable-object.ts`](src/server/durable-object.ts) | Storage, alarm, live updates |
| [`src/server.ts`](src/server.ts) | HTTP checks: method, origin, cookie, size |

Stack: TanStack Start, React 19, StyleX, Effect 4, Cloudflare Workers with a SQLite Durable Object.

## Tests

```bash
npm run check   # types, lint, tests, build
```

- **Scenarios:** all 12 examples, checked at the end of each.
- **Ownership:** 300 random sequences of messages, takeovers, hand backs and STOPs. Ava must never send while she is not in charge.
- **Takeover mid-reply:** Ava's reply is paused in flight, a broker takes over, then the reply resumes and must be blocked.
- **AI:** 200 random orders of messages, AI answers, AI failures and takeovers. Also late, repeated, badly formatted and rule-breaking answers. These use a fake AI, so they are free and always the same.
- **Sign-in:** ten ways a Google sign-in can go wrong, and who may read or do what on the live desk.
- **Failure:** a crash in the middle of a command leaves nothing half saved.

### How good is the AI?

`npm run eval` asks the real agent 29 messages, such as "we traded the Civic in for a RAV4". The last three runs got 27, 28 and 29 right, with a typical wait of 1.4 seconds. When Ava still made a single AI call, I compared five models on 22 messages and picked Claude Haiku 5.5: 21 to 22 right, against 19 for the cheapest one.

I wrote the messages and the right answers myself. The eval shows whether something got worse. It does not prove she understands every customer. The word check is a list of patterns, so a new way of saying "you're covered" could get past it.

### How good is the call checker?

Not very, and the test says so. There are 14 labelled calls in [`tests/blind-holdout-cases.json`](tests/blind-holdout-cases.json):

| Question | Right |
| --- | --- |
| Does this call have a problem at all? | 14 of 14 |
| Is it serious enough that it must be fixed? | 10 of 14 |
| Are the exact categories right? | 3 of 14 |

The rules were tuned after the first run (12 of 14 on the first question), so this is no longer a blind test. Part of the last row is that the labels and the rules define the six categories differently. That still needs fixing.

## Run it

```bash
npm install
npm run dev     # http://localhost:3000
```

Settings go in a file called `.env`. All are optional:

- `OPENROUTER_API_KEY` for the real AI. Without it, only the examples work as intended.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for signing in. In Google Cloud, allow the address `<your site>/auth/callback`. Without them, only the examples work.

There is a `Dockerfile` too. It has not been tested since the rewrite.

## The iPhone app

SwiftUI, iOS 26 and later, iPhone and iPad, no outside libraries. Open `ios/BrokerDesk.xcodeproj` and press Run. It talks to the live site.

- **Customers** get their own list of chats with Ava, and can see what is on file. **Brokers** get an inbox, with people who are waiting on top, and can take over from the list or the chat.
- **Same rules.** The app only shows and asks. The server decides, exactly as for the website.
- **Sign-in** uses Google's page in the system browser. It comes back with a code that works once, for two minutes, and only together with a secret the app made. The session is kept in the Keychain.
- **Bottom bar.** The customer search is the system's own field. The message box follows the same rule: its round ends are centered 52 pt from the sides and the bottom, so it follows the screen's corners. A test measures it.

The tap-through tests in `ios/BrokerDeskUITests` need a local server and two sessions, given as `TEST_RUNNER_BD_SERVER`, `TEST_RUNNER_BD_BROKER` and `TEST_RUNNER_BD_CUSTOMER`. Without them those tests are skipped.

When Ava pings, a banner drops down in the broker's app. There are no push notifications yet, so this works only while the app is open.

## Known gaps

- **Anyone can sign in as a broker** and read the customers' chats. That is on purpose, so people can try both sides, and the page says so. A real version needs an approved list of brokers and licence checks.
- In the examples, anyone can act as any broker inside their own copy.
- One shared office for everyone. There are no separate brokerages.
- One person can still create many copies by clearing cookies. Requests are limited to 600 a minute per network.
- Messages in the open chats go to OpenRouter and an AI provider. The request only allows providers that do not collect the data, but this is a demo, so don't type anything private.
- Approved changes are saved in BrokerDesk only. There is no connection to an insurer or a broker management system.
- No real text messages. The channels are labels.
- Only Ontario driver's licence and payment card formats are hidden.
- The page loads its data in the browser, not on the server.
- No CI yet. `npm run deploy` runs every check first.

![Call checker](docs/screenshots/call-checker.png)

<img src="docs/screenshots/phone.png" width="300" alt="The same example on a phone">
