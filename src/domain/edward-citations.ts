import type { EdwardCitation } from './schemas'

export const EDWARD_CITATIONS: ReadonlyArray<EdwardCitation> = [
  {
    id: 'cit_riba_s2',
    code: 'RIBA s. 2(2)(f) · GM Terms §5.3',
    title: 'Licensed vs. Unlicensed Boundary & Mandatory Human Takeover',
    sourceDoc: 'Registered Insurance Brokers Act (Ontario) & RIBO Principal Broker Handbook',
    pageOrSection: 'RIBA s. 2(2)(f) · Handbook p. 6.72',
    province: 'CA-ON',
    authorityTier: 'Statutory / Regulatory',
    excerpt:
      'Unlicensed clerical staff and autonomous servicing agents may collect contact details, chase billing arrears without advising, and file intake requests with a clear disclaimer, but may not advise on coverage, recommend limits, interpret exclusions, quote binding rates, or confirm coverage in force.',
    brokerTakeaway:
      'Hard-block autonomous replies on coverage advice or binding requests; escalate to a RIBO-licensed broker with full transcript context and pending draft.',
    officialUrl: 'https://www.ribo.com/responsible-ai-use-among-ribo-licensees/',
  },
  {
    id: 'cit_opcf_28a',
    code: 'FSRA OPCF 28A',
    title: 'Excluded Driver Endorsement — Mandatory Dual Signatures',
    sourceDoc: 'Ontario Policy Change Form 28A (Excluded Driver)',
    pageOrSection: 'FSRA Approved Form · Sections 1 & 3',
    province: 'CA-ON',
    authorityTier: 'Endorsement',
    excerpt:
      'OPCF 28A is not effective until signed by BOTH the named insured and the excluded driver. If the excluded driver operates the described automobile, the policy provides neither statutory liability coverage nor physical damage protection.',
    brokerTakeaway:
      'Never tell an insured that a household driver is excluded before both signatures are executed and returned on OPCF 28A.',
    officialUrl: 'https://www.fsrao.ca/industry/auto-insurance',
  },
  {
    id: 'cit_overland_water',
    code: 'Home Water · Overland vs. Sewer Backup',
    title: 'Overland Water & Sewer Backup Separation on Finished Basements',
    sourceDoc: 'Canadian Personal Property Underwriting Manual (Ontario)',
    pageOrSection: 'Property Section · Water Damage & Rented Dwelling Endorsements',
    province: 'CA-ON',
    authorityTier: 'Manual',
    excerpt:
      'Standard homeowner wordings exclude surface water entering at or above grade (Overland Water) and backup through sewers/drains/sump pumps (Sewer Backup) unless each specific endorsement is scheduled. A self-contained rented basement unit requires a rented-dwelling questionnaire and separate tenant contents coverage.',
    brokerTakeaway:
      'Verify BOTH Overland Water and Sewer Backup schedules before binding; obtain a signed Coverage Rejection Form whenever an offered water endorsement is declined.',
    officialUrl: 'https://www.ibc.ca/insurance-basics/home/water-damage',
  },
  {
    id: 'cit_ribo_tac',
    code: 'FSRA TAC / UDAP · RIBO Guidance 002',
    title: 'Take-All-Comers Timing & Point-of-Quote Commission Disclosure',
    sourceDoc: 'RIBO 2024–2025 Spot Check Report & Guidance 002',
    pageOrSection: 'TAC Timing Rule (Apr 2024) · Commission & CISRO Disclosure',
    province: 'CA-ON',
    authorityTier: 'Statutory / Regulatory',
    excerpt:
      'Ontario auto quotes must honour Take-All-Comers without risk-filtering barriers. Written summary quotation sheets, commission/conflict disclosures, CISRO Principles of Conduct, and the RIBO Fact Sheet must be provided at or before the time of quotation — not deferred to post-bind.',
    brokerTakeaway:
      'Attach written disclosure packet at quotation stage; 18% of brokerages failed TAC timing and 25% failed written disclosure record-keeping in RIBO 2024–25 spot checks.',
    officialUrl: 'https://www.ribo.com/about-ribo/publications/other-publications/2024-2025-spot-check-report/',
  },
  {
    id: 'cit_ribo_006',
    code: 'RIBO Guidance 006 · O. Reg. 991 s. 16(9)',
    title: 'Online Conduct, Consumer Messaging Archiving & Record Retention',
    sourceDoc: 'RIBO Guidance 006 (Effective June 1, 2026) & O. Reg. 991',
    pageOrSection: 'Guidance 006 · O. Reg. 991 s. 16(9)',
    province: 'CA-ON',
    authorityTier: 'Statutory / Regulatory',
    excerpt:
      'Brokers must not quote, advise, or transact coverage through unsupervised personal messaging or social DMs. All digital client communications must be captured in a brokerage-controlled, Principal Broker-auditable archive retained for statutory inspection.',
    brokerTakeaway:
      'Keep SMS/iMessage inside the archived brokerage workspace and mask raw PII (driver licences, card numbers) on unencrypted SMS.',
    officialUrl: 'https://www.ribo.com/licensee-resources/broker-standards/guidance/ribo-guidance-006-online-conduct/',
  },
  {
    id: 'cit_oreg_991_s10',
    code: 'O. Reg. 991 s. 10',
    title: 'Unlicensed Insurer Written Client Consent & Risk Acknowledgement',
    sourceDoc: 'Ontario Regulation 991 under the Registered Insurance Brokers Act',
    pageOrSection: 'Section 10 — Placement with Unlicensed Insurers',
    province: 'CA-ON',
    authorityTier: 'Statutory / Regulatory',
    excerpt:
      'Before placing any risk with an insurer not licensed in Ontario, the broker must obtain the insured’s signed written consent confirming the insurer is unregulated by FSRA and not covered by PACICC insolvency protection.',
    brokerTakeaway:
      'Hard pre-bind gate: block binding on any non-licensed E&S / MGA market until the signed O. Reg. 991 s. 10 consent is on file.',
    officialUrl: 'https://www.ontario.ca/laws/regulation/900991',
  },
  {
    id: 'cit_casl_pipeda',
    code: 'CASL s. 6 & s. 11 · PIPEDA',
    title: 'SMS/iMessage Unsubscribe Suppression & PII Minimization',
    sourceDoc: 'Canada’s Anti-Spam Legislation (CASL) & PIPEDA Schedule 1',
    pageOrSection: 'CASL Unsubscribe Mandate · PIPEDA Safeguards',
    province: 'CA-ALL',
    authorityTier: 'Statutory / Regulatory',
    excerpt:
      'Transactional servicing messages remain subject to strict customer opt-out honoring on STOP/UNSUBSCRIBE and cannot include commercial cross-sell without valid consent. Sensitive personal identifiers must be protected with channel-appropriate safeguards rather than logged in cleartext SMS.',
    brokerTakeaway:
      'Enforce immediate atomic STOP suppression at the database layer and route sensitive Ontario driver licences through masked out-of-band iMessage/portal verification.',
    officialUrl: 'https://crtc.gc.ca/eng/internet/anti.htm',
  },
  {
    id: 'cit_sk_rural_fire',
    code: 'SK Property Manual · Rural Protection Grade',
    title: 'Rural Fire-Hall Distance vs. Cleared Pasture Exposure Re-Rate',
    sourceDoc: 'Western Canada Personal Property Underwriting Guide (SK/AB)',
    pageOrSection: 'Fire Protection Grade & Wildfire Exposure Exceptions',
    province: 'CA-SK',
    authorityTier: 'Manual',
    excerpt:
      'Automated postal-code (FSA) and >8 km fire-hall protection grading defaults rural acreage into higher wildfire tiers. Where documented cleared pasture and defensible-space photos contradict default brush/forest mapping, brokers may submit a carrier underwriting re-rate request and explain rating terms in plain language.',
    brokerTakeaway:
      'Translate technical terms (FSA, protection grade) into plain language and offer an underwriting re-rate review when actual site exposure differs from postal-code defaults.',
    officialUrl: 'https://generalmagic.inc/peter',
  },
]

export const CITATION_MAP = new Map<string, EdwardCitation>(
  EDWARD_CITATIONS.map((c) => [c.id, c]),
)
