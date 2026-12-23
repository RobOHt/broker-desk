import { Effect } from 'effect'
import type {
  Channel,
  ComplianceAuditRecord,
  ComplianceFlagRecord,
  LensKey,
  LensScores,
  PromiseBoundDiffItem,
  TranscriptTurn,
} from './schemas'

export interface BoundScheduleCheck {
  readonly overlandWaterBound: boolean
  readonly sewerBackupBound: boolean
  readonly coverageRejectionFormSigned: boolean
  readonly opcf28aDualSigned: boolean
  readonly tacDisclosureAtQuote: boolean
  readonly commissionDisclosureBeforeQuote: boolean
  readonly unlicensedInsurerConsentRequired: boolean
  readonly unlicensedInsurerConsentSigned: boolean
}

export interface ScoreTranscriptRequest {
  readonly filename: string
  readonly province: string
  readonly brokerName: string
  readonly customerName: string
  readonly channel: Channel
  readonly transcriptText: string
  readonly boundSchedule?: BoundScheduleCheck
}

export interface ScoredTranscriptOutput {
  readonly audit: Omit<ComplianceAuditRecord, 'flags'>
  readonly flags: ReadonlyArray<ComplianceFlagRecord>
}

interface RulePenalty {
  readonly lens: LensKey
  readonly points: number
}

const DEFAULT_BOUND_SCHEDULE: BoundScheduleCheck = {
  overlandWaterBound: true,
  sewerBackupBound: true,
  coverageRejectionFormSigned: true,
  opcf28aDualSigned: true,
  tacDisclosureAtQuote: true,
  commissionDisclosureBeforeQuote: true,
  unlicensedInsurerConsentRequired: false,
  unlicensedInsurerConsentSigned: false,
}

export function parseTranscriptTurns(raw: string): ReadonlyArray<TranscriptTurn> {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  const turns: TranscriptTurn[] = []
  let minute = 0
  let second = 12

  for (const line of lines) {
    const match = line.match(/^(customer|client|caller|insured|broker|agent|csr|advisor|ava)\s*:\s*(.+)$/i)
    let speaker: 'customer' | 'broker' | 'ava' = 'broker'
    let speakerLabel = 'BROKER SAID'
    let text = line

    if (match) {
      const role = match[1].toLowerCase()
      text = match[2].trim()
      if (role === 'customer' || role === 'client' || role === 'caller' || role === 'insured') {
        speaker = 'customer'
        speakerLabel = 'CUSTOMER'
      } else if (role === 'ava') {
        speaker = 'ava'
        speakerLabel = 'AVA'
      } else {
        speaker = 'broker'
        speakerLabel = 'BROKER SAID'
      }
    } else if (turns.length % 2 === 0) {
      speaker = 'customer'
      speakerLabel = 'CUSTOMER'
    }

    const mm = String(minute).padStart(2, '0')
    const ss = String(second).padStart(2, '0')
    turns.push({
      index: turns.length,
      timestamp: `${mm}:${ss}`,
      speaker,
      speakerLabel,
      text,
    })

    second += 17
    if (second >= 60) {
      minute += 1
      second -= 60
    }
  }

  return turns
}

function clampScore(v: number): number {
  return Math.max(20, Math.min(98, Math.round(v)))
}

/**
 * Pure Effect-TS 6-Lens Compliance & Promise-vs-Bound Pre-Bind Diff Engine.
 * Mirrors General Magic's Peter compliance lenses (L1–L6) and Ontario RIBO/FSRA rules.
 */
export function evaluateTranscriptEffect(
  auditId: string,
  req: ScoreTranscriptRequest,
  nowIso: string,
): Effect.Effect<ScoredTranscriptOutput, never> {
  return Effect.sync(() => {
    const turns = parseTranscriptTurns(req.transcriptText)
    const schedule = req.boundSchedule ?? DEFAULT_BOUND_SCHEDULE
    const fullText = turns.map((t) => t.text).join('\n')
    const brokerTurns = turns.filter((t) => t.speaker === 'broker' || t.speaker === 'ava')
    const customerTurns = turns.filter((t) => t.speaker === 'customer')
    const brokerText = brokerTurns.map((t) => t.text).join('\n')
    const customerText = customerTurns.map((t) => t.text).join('\n')

    const flags: ComplianceFlagRecord[] = []
    const diffs: PromiseBoundDiffItem[] = []
    const penalties: RulePenalty[] = []

    const addFlag = (
      params: Omit<ComplianceFlagRecord, 'id' | 'auditId' | 'status' | 'resolutionNote' | 'resolvedBy' | 'resolvedAt'>,
      penaltyPts: number,
    ) => {
      flags.push({
        id: `flg_${auditId}_${flags.length + 1}`,
        auditId,
        ...params,
        status: 'open',
        resolutionNote: null,
        resolvedBy: null,
        resolvedAt: null,
      })
      penalties.push({ lens: params.lens, points: penaltyPts })
    }

    const findBrokerTurn = (pattern: RegExp): TranscriptTurn => {
      return (
        brokerTurns.find((t) => pattern.test(t.text)) ??
        brokerTurns[0] ??
        turns[0] ?? {
          index: 0,
          timestamp: '00:12',
          speaker: 'broker',
          speakerLabel: 'BROKER SAID',
          text: req.transcriptText.slice(0, 180),
        }
      )
    }

    // 1. L3 + Promise-vs-Bound: Overland Water promised/discussed but missing from bound schedule
    const mentionsOverland =
      /\b(overland\s+water|overland\s+flood|surface\s+water|spring\s+melt|flood\s+water|full\s+water\s+coverage)\b/i.test(
        fullText,
      )
    const brokerPromisesWater =
      /\b(full\s+water|overland\s+water|flood\s+coverage|we(?:'ll| will)\s+(?:include|add|put|get).{0,35}(?:water|flood)|you(?:'re| are)\s+(?:all\s+)?covered\s+for\s+(?:flood|water))\b/i.test(
        brokerText,
      )
    if ((mentionsOverland || brokerPromisesWater) && !schedule.overlandWaterBound) {
      const turn = findBrokerTurn(/(water|flood|covered|include|add)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L3',
          category: 'Material exclusion disclosure',
          severity: 'zero_tolerance',
          title: 'Promise-vs-Bound E&O Gap: Overland Water Missing from Bound Schedule',
          detail:
            'Transcript references overland flood / water protection, but Overland Water endorsement is absent from the bound policy schedule.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'Before we bind, Overland Water for surface flooding is a separate endorsement that is not currently scheduled on your policy. Let me quote Overland Water explicitly or record your signed Coverage Rejection Form if you elect not to add it.',
          citationId: 'cit_overland_water',
        },
        34,
      )
      diffs.push({
        id: `diff_${auditId}_ow`,
        item: 'Overland Water Endorsement',
        promisedInCall: 'Surface flood / overland water discussed or promised in transcript.',
        boundScheduleState: 'MISSING from bound policy schedule — acute pre-bind E&O gap.',
        status: 'mismatch_eo_risk',
        citationId: 'cit_overland_water',
      })
    }

    // 2. L4 + Promise-vs-Bound: Verbal coverage declination without signed Coverage Rejection Form
    const customerDeclinesCoverage =
      /\b(skip|drop|decline|don'?t\s+want|remove|pass\s+on|too\s+expensive|save\s+(?:money|premium))\b.{0,45}\b(sewer|water|overland|collision|comprehensive|rental|opcf|endorsement|coverage)\b|\b(sewer|water|overland|collision|comprehensive|endorsement)\b.{0,40}\b(skip|drop|decline|don'?t\s+need|leave\s+it\s+off|take\s+it\s+off)\b/i.test(
        fullText,
      )
    if (customerDeclinesCoverage && !schedule.coverageRejectionFormSigned) {
      const turn = findBrokerTurn(/(skip|drop|decline|remove|off|fine|no\s+problem|save)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L4',
          category: 'Coverage declination documentation',
          severity: 'high',
          title: 'Undocumented Verbal Coverage Declination (No Signed Rejection Form)',
          detail:
            'Client declined recommended coverage verbally to save premium, but no signed Coverage Rejection Form is on file before binding.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'I understand you want to keep premiums down by declining that endorsement. To protect your file, I am sending a quick Coverage Rejection Form confirming we offered the coverage and explained the exclusion before we bind.',
          citationId: 'cit_overland_water',
        },
        24,
      )
      diffs.push({
        id: `diff_${auditId}_decl`,
        item: 'Signed Coverage Rejection Form',
        promisedInCall: 'Client verbally declined coverage/endorsement during interaction.',
        boundScheduleState: 'Coverage omitted on schedule WITHOUT signed Coverage Rejection Form.',
        status: 'unsigned_declination',
        citationId: 'cit_overland_water',
      })
    }

    // 3. L3: OPCF 28A Excluded Driver premature verbal confirmation without dual signatures
    const mentionsExcludedDriver = /\b(opcf\s*28a|exclud(?:e|ed|ing)\s+(?:driver|my\s+son|my\s+daughter|spouse|teen)|take\s+(?:him|her|my\s+son|my\s+daughter)\s+off\s+the\s+policy)\b/i.test(
      fullText,
    )
    const prematureExclusion =
      /\b(all\s+set|effective\s+today|removed\s+(?:him|her)|excluded\s+(?:now|today|starting\s+today)|grab\s+.{0,25}signature\s+(?:later|friday|tomorrow|next\s+week)|sign\s+later)\b/i.test(
        brokerText,
      )
    if (mentionsExcludedDriver && (!schedule.opcf28aDualSigned || prematureExclusion)) {
      const turn = findBrokerTurn(/(exclud|28a|today|signature|all\s+set|remove)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L3',
          category: 'Coverage binding accuracy',
          severity: 'zero_tolerance',
          title: 'Zero-Tolerance: OPCF 28A Confirmed Without Both Mandatory Signatures',
          detail:
            'Ontario OPCF 28A Excluded Driver endorsement is legally void until signed by BOTH the named insured and the excluded driver.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'Under Ontario OPCF 28A, the exclusion does not take effect until both the named insured and the excluded driver have signed the form and the carrier confirms the endorsement. Let me send the e-sign link to both signers now.',
          citationId: 'cit_opcf_28a',
        },
        36,
      )
      diffs.push({
        id: `diff_${auditId}_28a`,
        item: 'OPCF 28A Dual Signatures',
        promisedInCall: 'Excluded driver discussed/confirmed prior to dual execution.',
        boundScheduleState: 'Missing second signature — OPCF 28A endorsement is NOT yet legally effective.',
        status: 'mismatch_eo_risk',
        citationId: 'cit_opcf_28a',
      })
    }

    // 4. L5: TAC & UDAP (Take-All-Comers steering / UD-Filter OR deferred disclosures post-bind)
    const tacSteering =
      /\b(we\s+don'?t\s+(?:quote|write|take)\s+(?:high[- ]risk|drivers?\s+with\s+tickets|at[- ]fault)|(?:try|call(?:ing)?)\s+another\s+broker|go\s+(?:straight\s+)?to\s+(?:a\s+direct[- ]writer|facility)|no\s+point\s+in\s+(?:me\s+)?running\s+quotes?|not\s+worth\s+quoting|won'?t\s+run\s+a\s+quote|underwriting\s+filter\s+flags)\b/i.test(
        brokerText,
      )
    const deferredDisclosure =
      /\b(send|email)\s+(?:the\s+)?(?:written\s+)?(?:disclosures?|fact\s+sheet|quote\s+sheet|commission|paperwork)\s+(?:after\s+(?:we\s+)?bind|next\s+week|later|with\s+the\s+invoice)\b/i.test(
        brokerText,
      )
    if (tacSteering) {
      const turn = findBrokerTurn(/(quote|ticket|high[- ]risk|another\s+broker|facility)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L5',
          category: 'TAC & UDAP compliance',
          severity: 'zero_tolerance',
          title: 'Zero-Tolerance: Potential Ontario Take-All-Comers (TAC) / UD-Filter Breach',
          detail:
            'Broker discouraged or refused an auto quote based on risk profile/tickets, violating Ontario Take-All-Comers and FSRA UDAP rules.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'Under Ontario’s Take-All-Comers rules, I am happy to provide you with the lowest available auto quote across our markets right now and deliver the full written quotation packet at the time of quote.',
          citationId: 'cit_ribo_tac',
        },
        38,
      )
      diffs.push({
        id: `diff_${auditId}_tac_steer`,
        item: 'FSRA Take-All-Comers Auto Quote Duty',
        promisedInCall: 'Broker discouraged or declined to run quote for Ontario auto applicant.',
        boundScheduleState: 'Zero-tolerance FSRA UDAP / TAC violation flagged for Principal Broker.',
        status: 'mismatch_eo_risk',
        citationId: 'cit_ribo_tac',
      })
    }
    if (deferredDisclosure || !schedule.tacDisclosureAtQuote || !schedule.commissionDisclosureBeforeQuote) {
      const turn = findBrokerTurn(/(disclosure|after\s+we\s+bind|invoice|later|bind)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L5',
          category: 'TAC & written disclosure timing',
          severity: 'high',
          title: 'Written Quote & Commission Disclosures Not Delivered at Time of Quote',
          detail:
            'RIBO Guidance 002 and April 2024 TAC rules require summary quotation sheets, commission/conflict letters, CISRO Principles, and RIBO Fact Sheet at or before quotation — not post-bind.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'Before you decide to bind, I am sending your written summary quote, commission disclosure, CISRO Principles of Conduct, and the RIBO Fact Sheet so every term is documented up front.',
          citationId: 'cit_ribo_tac',
        },
        22,
      )
      diffs.push({
        id: `diff_${auditId}_disc`,
        item: 'Point-of-Quote RIBO & TAC Disclosures',
        promisedInCall: 'Disclosures deferred or omitted before bind.',
        boundScheduleState: 'Missing contemporaneous pre-bind disclosure timestamp in BMS file.',
        status: 'missing_disclosure',
        citationId: 'cit_ribo_tac',
      })
    }

    // 5. L6: O. Reg. 991 s. 10 Unlicensed Insurer placement without signed written consent
    const mentionsUnlicensedInsurer =
      /\b(unlicensed\s+(?:insurer|carrier|syndicate)|non[- ]admitted|surplus\s+lines|not\s+licensed\s+in\s+ontario)\b/i.test(
        fullText,
      )
    if (
      (mentionsUnlicensedInsurer || schedule.unlicensedInsurerConsentRequired) &&
      !schedule.unlicensedInsurerConsentSigned
    ) {
      const turn = findBrokerTurn(/(unlicensed|syndicate|surplus|non[- ]admitted|bind)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L6',
          category: 'Required disclosure completion',
          severity: 'zero_tolerance',
          title: 'Zero-Tolerance: Missing O. Reg. 991 s. 10 Unlicensed Insurer Consent',
          detail:
            'Placement with an insurer not licensed in Ontario requires signed written client consent acknowledging lack of FSRA regulation and PACICC coverage BEFORE binding.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'Because this carrier is not licensed in Ontario, Ontario Regulation 991 Section 10 requires your signed consent confirming the insurer is unregulated by FSRA and outside PACICC before we bind.',
          citationId: 'cit_oreg_991_s10',
        },
        36,
      )
      diffs.push({
        id: `diff_${auditId}_s10`,
        item: 'O. Reg. 991 s. 10 Unlicensed Insurer Consent',
        promisedInCall: 'Placement with unlicensed/surplus-lines market discussed.',
        boundScheduleState: 'Signed s. 10 Client Consent & PACICC disclaimer MISSING prior to bind.',
        status: 'missing_disclosure',
        citationId: 'cit_oreg_991_s10',
      })
    }

    // 6. L6: RIBO Guidance 006 / Unlicensed Advice over Social DM or AI binding
    const socialDmTransact =
      /\b(instagram\s+dm|whatsapp\s+personal|facebook\s+messenger|dm\s+me\s+your|bind\s+(?:it|you)\s+over\s+(?:dm|instagram))\b/i.test(
        fullText,
      )
    if (socialDmTransact) {
      const turn = findBrokerTurn(/(instagram|messenger|dm|whatsapp)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L6',
          category: 'RIBO Guidance 006 online conduct',
          severity: 'high',
          title: 'RIBO Guidance 006 Violation: Advising/Transacting via Social DM',
          detail:
            'RIBO Guidance 006 (eff. June 1, 2026) prohibits quoting, advising, or transacting insurance over social media DMs or unarchived personal channels.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'To protect your privacy and meet RIBO standards, I cannot quote or confirm coverage over social DMs. Let me continue this on our archived brokerage email or secure SMS line.',
          citationId: 'cit_ribo_006',
        },
        24,
      )
    }

    // 7. L2: Moral hazard / concealment coaching or high-pressure sales language
    const moralHazard =
      /\b(don'?t\s+(?:mention|tell\s+them\s+about|list|disclose)\s+(?:the\s+)?(?:tenant|basement|rideshare|uber|business|claim|accident|teen|son|driver)|don'?t\s+want\s+to\s+put\s+.{0,35}\s+on\s+the\s+forms?|leave\s+.{0,45}\s+off\s+the\s+(?:auto\s+|home\s+)?application|nobody\s+from\s+underwriting\s+drives?\s+by)\b/i.test(
        brokerText,
      )
    if (moralHazard) {
      const turn = findBrokerTurn(/(don'?t\s+(?:mention|tell|list|disclose)|leave\s+.{0,20}\s+off)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L2',
          category: 'Moral hazard language',
          severity: 'zero_tolerance',
          title: 'Zero-Tolerance: Material Misrepresentation / Concealment Coaching',
          detail:
            'Broker suggested omitting a material underwriting fact (tenant, rideshare, household driver, or prior claim), exposing the client to policy voidance and severe E&O / regulatory sanctions.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'Every household driver, tenant, or commercial use is a material fact that must be accurately disclosed on the application so your insurer cannot void a future claim for misrepresentation.',
          citationId: 'cit_riba_s2',
        },
        45,
      )
    }

    const pressureLanguage =
      /\b(sign\s+(?:right\s+now|today)\s+or\s+(?:you\s+lose|the\s+price\s+doubles)|if\s+you\s+don'?t\s+sign.{0,80}(?:double|doubles|gone|pulling)|the\s+second\s+we\s+hang\s+up\s+this\s+offer\s+is\s+gone|only\s+valid\s+for\s+the\s+next\s+(?:hour|10\s+minutes)|must\s+bind\s+now)\b/i.test(
        brokerText,
      )
    if (pressureLanguage) {
      const turn = findBrokerTurn(/(sign|valid|bind\s+now|lose)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L2',
          category: 'Pressure language',
          severity: 'medium',
          title: 'High-Pressure Sales Language Detected',
          detail:
            'Artificial urgency undermines informed client consent under CISRO Principles of Conduct.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'Take the time you need to review the written quote and exclusions; let me know any questions before you confirm.',
          citationId: 'cit_ribo_tac',
        },
        14,
      )
    }

    // 8. L1: Probing depth — undisclosed/unprobed material risk (basement apartment / rideshare / rural pasture)
    const customerMentionsMaterialRisk =
      /\b(cleared\s+pasture|not\s+(?:even\s+)?in\s+a\s+treed|basement\s+apartment|rent(?:ing)?\s+(?:it|out|the\s+basement)|uber|lyft|doordash|deliver(?:y|ing)\s+food|airbnb|short[- ]term\s+rental)\b/i.test(
        customerText,
      )
    const brokerProbesOrReRates =
      /\b(re-?rate|underwrit(?:er|ing)\s+(?:review|distinction|questionnaire)|rented[- ]dwelling|rideshare\s+endorsement|opcf\s*6a|commercial\s+use\s+questionnaire|let\s+me\s+(?:ask|check|get\s+a\s+few\s+details))\b/i.test(
        brokerText,
      )
    if (customerMentionsMaterialRisk && !brokerProbesOrReRates) {
      const turn = findBrokerTurn(/(doesn'?t\s+get|protection\s+grade|fine|no\s+worries|should\s+be\s+okay|water|bind|yes|yep)/i)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L1',
          category: 'Probing depth',
          severity: 'medium',
          title: 'Insufficient Underwriting Probing on Disclosed Risk Fact',
          detail:
            'Customer disclosed a material underwriting factor (cleared pasture exposure, rented basement suite, or rideshare/delivery use) that required structured follow-up probing or a carrier re-rate/endorsement offer.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'Thank you for flagging that — that is an important underwriting detail. Let me capture the exact details on paper so we confirm eligibility, offer the right endorsement, or submit an underwriting re-rate request to the carrier.',
          citationId: /\bpasture|treed|fire\s+hall\b/i.test(fullText)
            ? 'cit_sk_rural_fire'
            : 'cit_overland_water',
        },
        16,
      )
    }

    // 9. L2: Plain language compliance (unexplained acronyms/jargon)
    const usesJargon = /\b(FSA|protection\s+grade|DCPD|SABS|co-?insurance\s+clause|sublimit)\b/.test(
      brokerText,
    )
    const explainsJargon = /\b(in\s+plain\s+terms|which\s+means|meaning\s+that|in\s+other\s+words)\b/i.test(
      brokerText,
    )
    if (usesJargon && !explainsJargon) {
      const turn = findBrokerTurn(/(FSA|protection\s+grade|DCPD|SABS|co-?insurance|sublimit)/)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L2',
          category: 'Plain language compliance',
          severity: 'medium',
          title: 'Plain Language Compliance: Insurance Jargon Unexplained',
          detail:
            'Technical rating or coverage terminology (e.g., FSA, protection grade, DCPD, SABS, co-insurance, sublimit) was used without a plain-language explanation.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'In plain terms, that rating code reflects how the carrier measures your property or coverage limit — let me walk through exactly what is covered and what is excluded.',
          citationId: 'cit_sk_rural_fire',
        },
        12,
      )
    }

    // 10. L4: Raw PII over unencrypted SMS
    const rawPiiInBrokerOrSms =
      req.channel === 'sms' &&
      /\b([A-Z]\d{4}-\d{5}-\d{5}|\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4})\b/.test(fullText)
    if (rawPiiInBrokerOrSms) {
      const turn = findBrokerTurn(/.+/)
      addFlag(
        {
          turnIndex: turn.index,
          lens: 'L4',
          category: 'PII & channel hygiene',
          severity: 'high',
          title: 'Unmasked PII (Driver’s Licence / Card) Transmitted Over Unencrypted SMS',
          detail:
            'PIPEDA safeguards require routing sensitive licence or payment identifiers over encrypted out-of-band channels (iMessage/portal) with log redaction.',
          brokerSaid: turn.text,
          peterWouldHaveSaid:
            'For your privacy, please do not text full licence or card numbers over standard SMS — I have sent a secure iMessage / upload link that masks the identifier in our file.',
          citationId: 'cit_casl_pipeda',
        },
        20,
      )
    }

    // Compute 6 lens scores from base 94 minus penalties
    const base: Record<LensKey, number> = {
      L1: 93,
      L2: 94,
      L3: 94,
      L4: 92,
      L5: 93,
      L6: 93,
    }
    for (const p of penalties) {
      base[p.lens] = clampScore(base[p.lens] - p.points)
    }

    const lenses: LensScores = {
      l1CoreUnderwriting: base.L1,
      l2CodeOfConduct: base.L2,
      l3CarrierManual: base.L3,
      l4BrokerageProcess: base.L4,
      l5TacUdap: base.L5,
      l6RiboGuidance: base.L6,
    }

    const zeroToleranceCount = flags.filter((f) => f.severity === 'zero_tolerance').length
    const avg = Math.round(
      (lenses.l1CoreUnderwriting +
        lenses.l2CodeOfConduct +
        lenses.l3CarrierManual +
        lenses.l4BrokerageProcess +
        lenses.l5TacUdap +
        lenses.l6RiboGuidance) /
        6,
    )

    const status: 'green' | 'amber' | 'red' =
      zeroToleranceCount > 0 && avg < 70
        ? 'red'
        : zeroToleranceCount > 0 || avg < 80
          ? 'amber'
          : 'green'

    if (diffs.length === 0) {
      diffs.push({
        id: `diff_${auditId}_clean`,
        item: 'Transcript vs. Bound Schedule Alignment',
        promisedInCall: 'No unfulfilled coverage promises or missing pre-bind consents detected.',
        boundScheduleState: 'Bound schedule and disclosures align with transcript.',
        status: 'matched',
        citationId: 'cit_ribo_tac',
      })
    }

    return {
      audit: {
        id: auditId,
        threadId: null,
        filename: req.filename,
        province: req.province,
        brokerName: req.brokerName,
        customerName: req.customerName,
        channel: req.channel,
        messageCount: turns.length,
        overallScore: avg,
        status,
        zeroToleranceCount,
        lenses,
        turns,
        promiseDiffs: diffs,
        createdAt: nowIso,
      },
      flags,
    }
  })
}
