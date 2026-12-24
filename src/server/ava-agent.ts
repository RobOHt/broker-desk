import { problemWith, type AiChoice, type AiPrompt } from '../domain/ava-ai'
import { CHANGE_SUMMARIES, accidentReply } from '../domain/decide'
import type { AiAnswer } from '../domain/desk'

/*
 * Ava as a LangGraph deep agent. She can look things up and plan one change per
 * message. Her tools never write anything: they fill in `plan`, and the desk carries
 * it out only if she is still in charge when she is done.
 */

const BASE = 'https://openrouter.ai/api/v1'
export const MODEL = { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5' }
/** Shorter than the domain deadline, so a slow answer is reported as slow instead of just vanishing. */
const TIMEOUT_MS = 11_000
/** Graph steps, not messages. Enough for three rounds of tools. */
const MAX_STEPS = 16

export const TOOL_NAMES = ['look_up_customer', 'request_change', 'add_driver', 'request_documents', 'ping_broker', 'hand_to_broker'] as const
/** Deep agents come with files, a shell and helpers of their own. Ava gets none of it. */
const NOT_FOR_AVA = ['ls', 'read_file', 'write_file', 'edit_file', 'delete', 'glob', 'grep', 'execute', 'task', 'write_todos']

/** Loaded on the first message, so opening a page stays fast. */
let library: ReturnType<typeof loadLibrary> | undefined
async function loadLibrary() {
  const [{ createDeepAgent, registerHarnessProfile }, { ChatOpenAI }, { tool }, { z }] = await Promise.all([
    import('deepagents/browser'),
    import('@langchain/openai'),
    import('langchain'),
    import('zod'),
  ])
  registerHarnessProfile('openai', { excludedTools: NOT_FOR_AVA, generalPurposeSubagent: { enabled: false } })
  return { createDeepAgent, ChatOpenAI, tool, z }
}

interface Options {
  /** Reads the customer's file at the moment the agent asks. */
  readonly lookUp: () => Promise<string>
  readonly fetcher?: typeof fetch
  readonly model?: string
}

type Plan = { action: AiChoice['action']; change: AiChoice['change']; detail: string | null; opening: string; ping: string | null; known: string; steps: Array<string> }

const failed = (why: string): AiAnswer => ({ ok: false, why })
const textOf = (content: unknown): string =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.map((part: { text?: unknown }) => (typeof part.text === 'string' ? part.text : '')).join('') : ''

/**
 * Runs the agent, and once more if its wording broke a rule, all within one time limit.
 * Every failure comes back as a value, so Ava can say she could not answer and ping a broker.
 */
export async function askAva(prompt: AiPrompt, key: string, options: Options): Promise<AiAnswer> {
  const started = Date.now()
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  try {
    const { createDeepAgent, ChatOpenAI, tool, z } = await (library ??= loadLibrary())
    const plan: Plan = { action: 'reply', change: null, detail: null, opening: '', ping: null, known: '', steps: [] }

    const tools = [
      tool(
        async () => {
          plan.steps.push('looked up the customer')
          plan.known = await options.lookUp()
          return plan.known
        },
        { name: 'look_up_customer', description: 'Read what is on file for this customer, and their requests with status.', schema: z.object({}) },
      ),
      tool(
        async ({ change, detail, opening }) => {
          Object.assign(plan, { action: 'start_change', change, detail, opening })
          plan.steps.push(`prepared “${change.toLowerCase()}”`)
          return 'Prepared. The customer still has to confirm it, and a broker has to approve it.'
        },
        {
          name: 'request_change',
          description: 'Prepare a change for the customer to confirm. The system then asks for a missing detail or for their confirmation code.',
          schema: z.object({
            change: z.enum(CHANGE_SUMMARIES),
            detail: z.string().nullable().describe('What exactly should change, in the customer’s own words. Null if they did not say it.'),
            opening: z.string().describe('One short friendly sentence to the customer. Not a question. The system adds the question or the code after it.'),
          }),
          returnDirect: true,
        },
      ),
      tool(
        async () => {
          plan.action = 'add_driver'
          plan.steps.push('prepared adding a driver')
          return 'The system asks for the licence number.'
        },
        { name: 'add_driver', description: 'Start adding a person as a driver.', schema: z.object({}), returnDirect: true },
      ),
      tool(
        async () => {
          plan.action = 'send_documents'
          plan.steps.push('asked for documents')
          return 'The system files a request with the brokers and tells the customer.'
        },
        { name: 'request_documents', description: 'Ask the brokers to send policy documents or proof of insurance.', schema: z.object({}), returnDirect: true },
      ),
      tool(
        async ({ reason }) => {
          plan.ping = reason.trim().slice(0, 140) || 'Ava wants a broker to look'
          plan.steps.push('pinged the brokers')
          return 'The brokers are pinged. You may tell the customer that you pinged a broker. Nobody has answered yet, so do not say that anyone will come, or when.'
        },
        {
          name: 'ping_broker',
          description: 'Alert the brokers’ app about this chat while you keep helping.',
          schema: z.object({ reason: z.string().describe('For the broker, at most 12 words, for example “Car accident on the 401, may be hurt”.') }),
        },
      ),
      tool(
        async ({ reason }) => {
          plan.action = reason === 'coverage' ? 'coverage_question' : 'wants_person'
          plan.steps.push('handed over to a broker')
          return 'You stopped. A broker takes it from here.'
        },
        { name: 'hand_to_broker', description: 'Stop and let a licensed broker take over.', schema: z.object({ reason: z.enum(['coverage', 'person']) }), returnDirect: true },
      ),
    ]

    const agent = createDeepAgent({
      model: new ChatOpenAI({
        model: options.model ?? MODEL.id,
        apiKey: key,
        maxTokens: 400,
        maxRetries: 0,
        useResponsesApi: false,
        configuration: { baseURL: BASE, ...(options.fetcher === undefined ? {} : { fetch: options.fetcher }) },
        // Only providers that do not keep or train on the messages. One tool at a time.
        modelKwargs: { reasoning: { effort: 'none' }, provider: { data_collection: 'deny', require_parameters: true, sort: 'latency' } },
      }),
      tools,
      systemPrompt: prompt.system,
    })

    const words = prompt.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n')
    let messages: Array<unknown> = [...prompt.messages]
    let problem = ''
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = (await agent.invoke({ messages: messages as never }, { recursionLimit: MAX_STEPS, signal })) as { messages: Array<{ content: unknown; getType: () => string }> }
      // Only words the AI wrote may go out, never a tool result or our own note to it.
      const last = result.messages.at(-1)
      if (plan.action === 'reply' && last?.getType() !== 'ai') return failed('The AI did not finish its answer.')
      const choice: AiChoice = {
        action: plan.action,
        change: plan.change,
        detail: plan.detail,
        reply: plan.action === 'reply' ? textOf(last?.content) : plan.opening,
        ping: plan.ping,
      }
      const found = problemWith(choice, { request: prompt.request, known: `${plan.known}\n${words}`, lastReply: prompt.lastReply })
      if (found === null) return { ok: true, choice, model: MODEL.name, ms: Date.now() - started, steps: plan.steps }
      problem = found
      Object.assign(plan, { action: 'reply', change: null, detail: null, opening: '' })
      messages = [
        ...result.messages,
        { role: 'user', content: `[System check, not the customer] Your answer was not sent because it ${found}. Answer the customer's last message again without that. Do not mention this check.` },
      ]
    }
    // She pinged for a reason. Bad wording must not lose that, so fixed words go out instead.
    if (plan.ping !== null) {
      const choice: AiChoice = { action: 'reply', change: null, detail: null, reply: accidentReply(prompt.customerName), ping: plan.ping }
      return { ok: true, choice, model: MODEL.name, ms: Date.now() - started, steps: [...plan.steps, 'used the fixed safety message'] }
    }
    return failed(`The AI’s reply was thrown away twice because it ${problem}.`)
  } catch (error) {
    if (signal.aborted) return failed('The AI took too long.')
    const status = (error as { status?: unknown }).status
    console.error('AI request failed', typeof status === 'number' ? status : error instanceof Error ? error.name : 'unknown')
    return failed(status === 402 ? 'The AI budget is used up.' : 'The AI service had a problem.')
  }
}
