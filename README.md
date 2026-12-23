# BrokerDesk

A demo of one problem: **an AI and a human broker share the same customer chat. When the broker steps in, the AI has to stop, even halfway through a reply.**

Live: https://broker-desk.robinzhongsh2.workers.dev (no login)

![Sam takes over while Ava is typing](docs/screenshots/takeover.png)

## What is real and what is not

- **Real:** the rules about who may send, the timed replies, the database, the live updates, the history.
- **Scripted:** Ava's lines. There is no AI model in this repo. The demo is about what stops her, so what she says is fixed.
- **Fixed rules:** Peter, the call checker, uses 13 text rules. No AI model there either.
- **Made up:** every person, policy and licence number. Nothing connects to a real carrier, phone line or broker system.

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
3. 3.5 seconds later (9 in the open chats, so you have time to step in) a Durable Object alarm picks the draft up. It sends only if Ava is **still** in charge and the version is unchanged. If not, the draft is marked blocked, with the reason.

Each command is one SQLite transaction. A refused command changes nothing except the history, which records the refusal. Database triggers stop history rows from being edited or deleted.

Each visitor gets a private copy of the demo through a random HttpOnly cookie. There is no reset. A copy is deleted after 24 idle hours.

| File | Job |
| --- | --- |
| [`src/domain/decide.ts`](src/domain/decide.ts) | Every rule about who may do what. Pure functions |
| [`src/domain/desk.ts`](src/domain/desk.ts) | The commands, one transaction each |
| [`src/domain/peter/`](src/domain/peter) | Call checker: rules, scoring, sample calls |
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
- **Failure:** a crash in the middle of a command leaves nothing half saved.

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

There is a `Dockerfile` too. It has not been tested since the rewrite.

## Known gaps

- No login. Anyone can act as any broker inside their own copy. A real version needs accounts and licence checks.
- No limit on how many copies one person can create.
- Only Ontario driver's licence and payment card formats are hidden.
- The page loads its data in the browser, not on the server.
- No CI yet. `npm run deploy` runs every check first.

![Call checker](docs/screenshots/call-checker.png)

<img src="docs/screenshots/phone.png" width="300" alt="The same example on a phone">
