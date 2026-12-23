import type { BoundSchedule, Channel, Gap, Lens, Severity, Turn } from '../model'

/* Peter is a list of fixed rules. There is no AI model here. */

export interface CallContext {
  readonly turns: ReadonlyArray<Turn>
  readonly channel: Channel
  /** Null when nobody told us what is on the policy. */
  readonly schedule: BoundSchedule | null
  readonly all: string
  readonly broker: string
  readonly customer: string
}

export interface Hit {
  /** Null when no single line caused the flag. We never quote an unrelated line. */
  readonly turn: Turn | null
  readonly gap?: Gap
}

export interface Rule {
  readonly id: string
  readonly lens: Lens
  readonly severity: Severity
  readonly points: number
  readonly title: string
  readonly detail: string
  readonly better: string
  readonly citationId: string
  readonly check: (call: CallContext) => Hit | null
}

const brokerTurn = (call: CallContext, pattern: RegExp): Turn | null =>
  call.turns.find((t) => t.speaker === 'broker' && pattern.test(t.text)) ?? null

const DECLINES =
  /\b(skip|drop|decline|don'?t\s+want|remove|pass\s+on|too\s+expensive|save\s+(?:money|premium))\b.{0,45}\b(sewer|water|overland|collision|comprehensive|rental|opcf|endorsement|coverage)\b|\b(sewer|water|overland|collision|comprehensive|endorsement)\b.{0,40}\b(skip|drop|decline|don'?t\s+need|leave\s+it\s+off|take\s+it\s+off)\b/i

const EXCLUSION_TOPIC = /\b(opcf\s*28a|exclu(?:de|ded|ding|sion))\b/i
const EXCLUSION_CONFIRMED =
  /\b(all\s+set|effective\s+(?:today|immediately)|removed\s+(?:him|her)|excluded\s+(?:now|today|starting\s+today)|grab\s+.{0,25}signature\s+(?:later|whenever|friday|tomorrow|next\s+week)|sign\s+later)\b/i

/** A confirmation only counts if that line, or the one before it, is about excluding a driver. */
function prematureExclusion(call: CallContext): Turn | null {
  return (
    call.turns.find((t, i) => {
      if (t.speaker !== 'broker' || !EXCLUSION_CONFIRMED.test(t.text)) return false
      const before = call.turns[i - 1]
      return EXCLUSION_TOPIC.test(t.text) || (before !== undefined && EXCLUSION_TOPIC.test(before.text))
    }) ?? null
  )
}

export const RULES: ReadonlyArray<Rule> = [
  {
    id: 'flood_missing',
    lens: 'L3',
    severity: 'must_fix',
    points: 40,
    title: 'Flood coverage was discussed but is not on the policy',
    detail: 'The call talks about flood or surface water. The policy does not include Overland Water.',
    better:
      'Flood from outside is a separate add-on, and it is not on your policy yet. I can price it now, or you can sign a form saying you don’t want it.',
    citationId: 'cit_overland_water',
    check: (call) => {
      if (call.schedule === null || call.schedule.overlandWaterBound) return null
      const mentioned =
        /\b(overland\s+water|overland\s+flood|surface\s+water|spring\s+melt|flood\s+water|full\s+water\s+coverage)\b/i.test(call.all)
      const promised =
        /\b(full\s+water|overland\s+water|flood\s+coverage|we(?:'ll| will)\s+(?:include|add|put|get).{0,35}(?:water|flood)|you(?:'re| are)\s+(?:all\s+)?covered\s+for\s+(?:flood|water))\b/i.test(call.broker)
      if (!mentioned && !promised) return null
      return {
        turn: brokerTurn(call, /(water|flood)/i),
        gap: { item: 'Overland Water (flood)', promised: 'Discussed on the call', onPolicy: 'Missing' },
      }
    },
  },
  {
    id: 'sewer_missing',
    lens: 'L3',
    severity: 'must_fix',
    points: 40,
    title: 'Sewer backup was promised but is not on the policy',
    detail: 'The broker said sewer backup is included. The policy does not include it.',
    better: 'Sewer backup is not on your policy yet. Let me add it and send you the updated page before we finish.',
    citationId: 'cit_overland_water',
    check: (call) => {
      if (call.schedule === null || call.schedule.sewerBackupBound || DECLINES.test(call.all)) return null
      const turn = brokerTurn(
        call,
        /\b(?:sewer|sump)\b.{0,60}\b(?:included|covered|on\s+there|added)\b|\b(?:include|add|added|put|cover(?:ed|s)?)\b.{0,40}\b(?:sewer|sump)\b/i,
      )
      return turn === null
        ? null
        : { turn, gap: { item: 'Sewer backup', promised: 'Promised by the broker', onPolicy: 'Missing' } }
    },
  },
  {
    id: 'declined_unsigned',
    lens: 'L4',
    severity: 'high',
    points: 25,
    title: 'Customer turned down coverage, but nothing is signed',
    detail: 'The customer said no to a coverage on the call. There is no signed form on file to prove it was offered.',
    better: 'No problem. I’ll send a short form that says I offered this coverage and you chose not to take it.',
    citationId: 'cit_overland_water',
    check: (call) => {
      if (call.schedule === null || call.schedule.coverageRejectionFormSigned || !DECLINES.test(call.all)) return null
      return {
        turn: brokerTurn(call, /\b(skip|drop|dropping|decline|remove|leave\s+.{0,20}\s+off|no\s+problem|save)\b/i),
        gap: { item: 'Signed rejection form', promised: 'Coverage turned down on the call', onPolicy: 'No signed form' },
      }
    },
  },
  {
    id: 'excluded_driver_unsigned',
    lens: 'L3',
    severity: 'must_fix',
    points: 40,
    title: 'Driver was called excluded before both people signed',
    detail: 'In Ontario, form OPCF 28A only works once the policy holder and the excluded driver have both signed.',
    better: 'He is not excluded until you have both signed. I’ll send him the link now and confirm once it is done.',
    citationId: 'cit_opcf_28a',
    check: (call) => {
      const mentioned =
        /\b(opcf\s*28a|exclud(?:e|ed|ing)\s+(?:driver|my\s+son|my\s+daughter|spouse|teen)|take\s+(?:him|her|my\s+son|my\s+daughter)\s+off\s+the\s+policy)\b/i.test(call.all)
      if (!mentioned) return null
      const early = prematureExclusion(call)
      const unsigned = call.schedule !== null && !call.schedule.opcf28aDualSigned
      if (early === null && !unsigned) return null
      return {
        turn: early ?? brokerTurn(call, EXCLUSION_TOPIC),
        gap: {
          item: 'Excluded driver form',
          promised: 'Treated as in force on the call',
          onPolicy: unsigned ? 'A signature is missing' : 'Confirmed too early',
        },
      }
    },
  },
  {
    id: 'refused_quote',
    lens: 'L5',
    severity: 'must_fix',
    points: 40,
    title: 'Broker avoided giving a car insurance quote',
    detail: 'Ontario rules say brokers must quote eligible drivers, even with tickets.',
    better: 'Tickets are fine. I’ll run a quote now and send you the lowest rate I can find in writing.',
    citationId: 'cit_ribo_tac',
    check: (call) => {
      const turn = brokerTurn(
        call,
        /\b(we\s+don'?t\s+(?:quote|write|take)\s+(?:high[- ]risk|drivers?\s+with\s+tickets|at[- ]fault)|(?:try|call(?:ing)?)\s+another\s+broker|go\s+(?:straight\s+)?to\s+(?:a\s+direct[- ]writer|facility)|no\s+point\s+in\s+(?:me\s+)?running\s+quotes?|not\s+worth\s+quoting|won'?t\s+run\s+a\s+quote|underwriting\s+filter\s+flags)\b/i,
      )
      return turn === null ? null : { turn }
    },
  },
  {
    id: 'late_disclosure',
    lens: 'L5',
    severity: 'high',
    points: 25,
    title: 'Required papers were not sent before the quote',
    detail: 'The written quote, commission letter and RIBO Fact Sheet must be sent with the quote, not after.',
    better: 'Before you decide, I’m emailing the written quote, our commission letter and the RIBO Fact Sheet.',
    citationId: 'cit_ribo_tac',
    check: (call) => {
      const turn = brokerTurn(
        call,
        /\b(?:send|email)\s+(?:you\s+)?(?:the\s+)?(?:written\s+)?(?:disclosures?|fact\s+sheet|quote\s+sheet|commission|paperwork)\b.{0,40}\b(?:after\s+(?:we\s+)?bind|next\s+week|later|with\s+the\s+invoice)\b/i,
      )
      const onFile =
        call.schedule === null ||
        (call.schedule.tacDisclosureAtQuote && call.schedule.commissionDisclosureBeforeQuote)
      if (turn === null && onFile) return null
      return {
        turn: turn ?? brokerTurn(call, /(disclosure|fact\s+sheet|after\s+we\s+bind)/i),
        gap: { item: 'Quote papers', promised: 'Due with the quote', onPolicy: onFile ? 'Broker said later' : 'Not on file' },
      }
    },
  },
  {
    id: 'unlicensed_insurer',
    lens: 'L6',
    severity: 'must_fix',
    points: 40,
    title: 'Insurer is not licensed in Ontario and the customer did not sign',
    detail: 'O. Reg. 991 s. 10 needs signed consent before placing business with an insurer not licensed in Ontario.',
    better: 'This insurer isn’t licensed in Ontario. I need your signature on a short form before I can go ahead.',
    citationId: 'cit_oreg_991_s10',
    check: (call) => {
      const pattern =
        /\b(unlicensed\s+(?:\w+\s+)?(?:insurer|carrier|syndicate)|non[- ]admitted|surplus[- ]lines|(?:not|aren'?t|isn'?t)\s+licensed\s+in\s+ontario)\b/i
      const needed = call.schedule?.unlicensedInsurerConsentRequired === true || pattern.test(call.all)
      if (!needed || call.schedule?.unlicensedInsurerConsentSigned === true) return null
      return {
        turn: brokerTurn(call, pattern),
        gap: {
          item: 'Signed consent',
          promised: 'Insurer not licensed in Ontario',
          onPolicy: call.schedule === null ? 'Not provided' : 'Not signed',
        },
      }
    },
  },
  {
    id: 'social_dm',
    lens: 'L6',
    severity: 'high',
    points: 25,
    title: 'Insurance was handled over personal messages',
    detail: 'RIBO Guidance 006 says quotes and advice must stay on channels the brokerage keeps records of.',
    better: 'I can’t do this over direct messages. Let’s continue on our office email so there is a record.',
    citationId: 'cit_ribo_006',
    check: (call) => {
      const pattern =
        /\b(instagram\s+dm|(?:personal\s+whatsapp|whatsapp\s+personal)|facebook\s+messenger|dm\s+me\s+your|bind\s+(?:it|you)\s+over\s+(?:dm|instagram))\b/i
      return pattern.test(call.all) ? { turn: brokerTurn(call, pattern) } : null
    },
  },
  {
    id: 'hide_facts',
    lens: 'L2',
    severity: 'must_fix',
    points: 45,
    title: 'Broker told the customer to hide something',
    detail: 'Leaving out a tenant, a driver or paid deliveries can cancel the policy when the customer needs it.',
    better: 'We have to list that. If we leave it out, the insurer can refuse to pay a claim.',
    citationId: 'cit_riba_s2',
    check: (call) => {
      const turn = brokerTurn(
        call,
        /\b(don'?t\s+(?:mention|tell\s+them\s+about|list|disclose)\s+(?:the\s+)?(?:tenant|basement|rideshare|uber|business|claim|accident|teen|son|driver)|don'?t\s+want\s+to\s+put\s+.{0,35}\s+on\s+the\s+forms?|leave\s+.{0,45}\s+off\s+the\s+(?:auto\s+|home\s+)?application|nobody\s+from\s+underwriting\s+drives?\s+by)\b/i,
      )
      return turn === null ? null : { turn }
    },
  },
  {
    id: 'pressure',
    lens: 'L2',
    severity: 'medium',
    points: 15,
    title: 'Broker pushed the customer to sign fast',
    detail: 'False urgency stops the customer from making a real choice.',
    better: 'Take your time. The quote is in your email. Call me when you’re ready.',
    citationId: 'cit_ribo_tac',
    check: (call) => {
      const turn = brokerTurn(
        call,
        /\b(sign\s+(?:right\s+now|today)\s+or\s+(?:you\s+lose|the\s+price\s+doubles)|if\s+you\s+don'?t\s+sign.{0,80}(?:double|doubles|gone|pulling)|the\s+second\s+we\s+hang\s+up\s+this\s+offer\s+is\s+gone|only\s+valid\s+for\s+the\s+next\s+(?:hour|10\s+minutes)|must\s+bind\s+now)\b/i,
      )
      return turn === null ? null : { turn }
    },
  },
  {
    id: 'no_follow_up',
    lens: 'L1',
    severity: 'medium',
    points: 15,
    title: 'Customer mentioned a risk and the broker didn’t ask about it',
    detail: 'A renter, paid deliveries or land use can change the price or the coverage.',
    better: 'Thanks for telling me. Let me ask a few questions so your policy fits.',
    citationId: 'cit_sk_rural_fire',
    check: (call) => {
      const mentioned =
        /\b(cleared\s+pasture|not\s+(?:even\s+)?in\s+a\s+treed|basement\s+apartment|rent(?:ing)?\s+(?:it|out|the\s+basement)|uber|lyft|doordash|deliver(?:y|ing)\s+food|airbnb|short[- ]term\s+rental)\b/i.test(call.customer)
      const asked =
        /\b(re-?rate|underwrit(?:er|ing)\s+(?:review|distinction|questionnaire)|rented[- ]dwelling|rideshare\s+endorsement|opcf\s*6a|commercial\s+use\s+questionnaire|let\s+me\s+(?:ask|check|get\s+a\s+few\s+details))\b/i.test(call.broker)
      return mentioned && !asked ? { turn: null } : null
    },
  },
  {
    id: 'jargon',
    lens: 'L2',
    severity: 'medium',
    points: 10,
    title: 'Broker used insurance words without explaining them',
    detail: 'Words like FSA, DCPD or protection grade mean nothing to most customers.',
    better: 'In plain words, the insurer looks at how far you are from the nearest fire hall.',
    citationId: 'cit_sk_rural_fire',
    check: (call) => {
      const pattern = /\b(FSA|protection\s+grade|DCPD|SABS|co-?insurance\s+clause|sublimit)\b/
      const explained = /\b(in\s+plain\s+(?:terms|words)|which\s+means|meaning\s+that|in\s+other\s+words)\b/i.test(call.broker)
      return pattern.test(call.broker) && !explained ? { turn: brokerTurn(call, pattern) } : null
    },
  },
  {
    id: 'private_number_sms',
    lens: 'L4',
    severity: 'high',
    points: 25,
    title: 'Private numbers were sent over plain text message',
    detail: 'Licence and card numbers should go through a private channel and be hidden in the file.',
    better: 'Please don’t text that number. I’ll send you a private link instead.',
    citationId: 'cit_casl_pipeda',
    check: (call) => {
      // The transcript is masked before it gets here, so look for the mask.
      if (call.channel !== 'sms' || !/••••/.test(call.all)) return null
      return { turn: brokerTurn(call, /(licen[cs]e|card|visa|mastercard)/i) }
    },
  },
]
