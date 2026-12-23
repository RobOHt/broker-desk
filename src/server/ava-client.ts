import { AI_CHOICE_JSON_SCHEMA, parseChoice, problemWith, type AiPrompt } from '../domain/ava-ai'
import type { AiAnswer } from '../domain/desk'

const URL = 'https://openrouter.ai/api/v1/chat/completions'
export const MODEL = { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5' }
/** Shorter than the domain deadline, so a slow call is reported as slow instead of just vanishing. */
const TIMEOUT_MS = 6500

interface Completion {
  readonly choices?: ReadonlyArray<{ readonly finish_reason?: string; readonly message?: { readonly content?: string | null } }>
}

const failed = (why: string): AiAnswer => ({ ok: false, why })

/**
 * Asks, and asks once more if the wording broke a rule, all within one time limit.
 * Every failure comes back as a value, so Ava can fall back to her script.
 */
export async function askAva(prompt: AiPrompt, key: string, options: { readonly fetcher?: typeof fetch; readonly model?: string } = {}): Promise<AiAnswer> {
  const started = Date.now()
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let messages = prompt.messages
  let problem = ''
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await (options.fetcher ?? fetch)(URL, {
        method: 'POST',
        signal,
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: options.model ?? MODEL.id,
          max_tokens: 400,
          reasoning: { effort: 'none' },
          // Only providers that do not keep or train on the messages.
          provider: { data_collection: 'deny', require_parameters: true, sort: 'latency' },
          response_format: { type: 'json_schema', json_schema: { name: 'ava', strict: true, schema: AI_CHOICE_JSON_SCHEMA } },
          messages: [{ role: 'system', content: prompt.system }, ...messages],
        }),
      })
      if (!response.ok) {
        await response.body?.cancel()
        console.error('AI request refused', response.status)
        return failed(response.status === 402 ? 'The AI budget is used up.' : 'The AI service had a problem.')
      }
      const first = ((await response.json()) as Completion).choices?.[0]
      if (first?.finish_reason !== 'stop') return failed('The AI did not finish its answer.')
      const text = first.message?.content ?? ''
      const choice = parseChoice(text)
      if (choice === null) return failed('The AI answered in the wrong format.')
      const found = problemWith(choice, prompt.request)
      if (found === null) return { ok: true, choice, model: MODEL.name, ms: Date.now() - started }
      problem = found
      messages = [
        ...prompt.messages,
        { role: 'assistant', content: text },
        { role: 'user', content: `[System check, not the customer] That answer was not sent because it ${found}. Answer the customer's last message again without that. Do not mention this check.` },
      ]
    }
    return failed(`The AI’s reply was thrown away twice because it ${problem}.`)
  } catch (error) {
    const slow = error instanceof Error && error.name === 'TimeoutError'
    if (!slow) console.error('AI request failed', error instanceof Error ? error.name : 'unknown')
    return failed(slow ? 'The AI took too long.' : 'The AI service had a problem.')
  }
}
