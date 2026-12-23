import { useCallback, useEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  AlertOctagon,
  ArrowLeft,
  CheckCircle2,
  FileWarning,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react'
import type {
  ComplianceAuditRecord,
  ComplianceFlagRecord,
  PeterDashboardSummary,
} from '../domain/schemas'
import { CITATION_MAP } from '../domain/edward-citations'
import type { BoundScheduleCheck } from '../domain/peter-engine'
import { rpcClient, type RpcDomainErrorPayload } from '../lib/rpc-client'
import { colors, fonts, radii } from '../styles/tokens.stylex'
import { AppShell } from './AppShell'

const styles = stylex.create({
  layout: {
    display: 'grid',
    gridTemplateColumns: '290px minmax(0, 1fr)',
    gap: 16,
    padding: 16,
    maxWidth: 1600,
    width: '100%',
    marginLeft: 'auto',
    marginRight: 'auto',
    flex: 1,
    alignItems: 'start',
  },
  sidebar: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    padding: 14,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  searchWrap: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
  },
  searchInput: {
    width: '100%',
    paddingTop: 7,
    paddingBottom: 7,
    paddingLeft: 30,
    paddingRight: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
    fontSize: 12,
    color: colors.textPrimary,
  },
  uploadBtn: {
    width: '100%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingTop: 9,
    paddingBottom: 9,
    paddingLeft: 12,
    paddingRight: 12,
    borderRadius: radii.md,
    borderWidth: 0,
    backgroundColor: colors.coral,
    color: '#ffffff',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  },
  filterRow: {
    display: 'flex',
    gap: 4,
  },
  filterPill: {
    flex: 1,
    paddingTop: 5,
    paddingBottom: 5,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: colors.bgSurface,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer',
  },
  filterPillActive: {
    backgroundColor: colors.coralSoft,
    borderColor: colors.coralBorder,
    color: colors.coral,
  },
  auditItem: {
    width: '100%',
    textAlign: 'left',
    padding: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: 'transparent',
    backgroundColor: colors.bgSubtle,
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    gap: 3,
  },
  auditItemActive: {
    backgroundColor: colors.coralSoft,
    borderColor: colors.coralBorder,
  },
  mainCol: {
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
  },
  kpiGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: 12,
  },
  lensGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
    gap: 10,
  },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    padding: 16,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: '0.06em',
    textTransform: 'uppercase',
    color: colors.textMuted,
    marginBottom: 6,
  },
  kpiValueRow: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
  },
  kpiValue: {
    fontSize: 30,
    fontWeight: 700,
    letterSpacing: '-0.03em',
    lineHeight: 1.1,
  },
  kpiSub: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 5,
  },
  lensCard: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    padding: 12,
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  lensNum: {
    fontSize: 22,
    fontWeight: 700,
    letterSpacing: '-0.02em',
  },
  barTrack: {
    height: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.bgSubtle,
    overflow: 'hidden',
  },
  splitGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 14,
  },
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    paddingTop: 2,
    paddingBottom: 2,
    paddingLeft: 8,
    paddingRight: 8,
    borderRadius: radii.pill,
    fontSize: 10,
    fontWeight: 700,
  },
  badgeGreen: {
    backgroundColor: colors.greenSoft,
    color: colors.green,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.greenBorder,
  },
  badgeAmber: {
    backgroundColor: colors.amberSoft,
    color: colors.amber,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.amberBorder,
  },
  badgeRed: {
    backgroundColor: colors.redSoft,
    color: colors.red,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.redBorder,
  },
  badgeCoral: {
    backgroundColor: colors.coralSoft,
    color: colors.coral,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.coralBorder,
  },
  drillGrid: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) 260px',
    gap: 14,
    alignItems: 'start',
  },
  sideBySide: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 12,
    marginTop: 10,
  },
  brokerSaidBox: {
    padding: 14,
    borderRadius: radii.md,
    backgroundColor: colors.redSoft,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.redBorder,
  },
  peterSaidBox: {
    padding: 14,
    borderRadius: radii.md,
    backgroundColor: colors.greenSoft,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.greenBorder,
  },
  diffCard: {
    padding: 11,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
    marginBottom: 8,
  },
  diffAlert: {
    backgroundColor: colors.redSoft,
    borderColor: colors.redBorder,
  },
  input: {
    width: '100%',
    paddingTop: 7,
    paddingBottom: 7,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.borderStrong,
    backgroundColor: colors.bgSurface,
    fontSize: 12,
    color: colors.textPrimary,
  },
  btnPrimary: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    paddingTop: 7,
    paddingBottom: 7,
    paddingLeft: 12,
    paddingRight: 12,
    borderRadius: radii.md,
    borderWidth: 0,
    backgroundColor: colors.coral,
    color: '#ffffff',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  },
  btnSecondary: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
    paddingBottom: 6,
    paddingLeft: 11,
    paddingRight: 11,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.borderStrong,
    backgroundColor: colors.bgSurface,
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  },
  modalOverlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 50,
    backgroundColor: 'rgba(24, 24, 27, 0.42)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 720,
    maxHeight: '90vh',
    overflowY: 'auto',
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    padding: 20,
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  mono: {
    fontFamily: fonts.mono,
    fontSize: 11,
  },
})

function scoreColor(score: number): string {
  if (score >= 80) return '#15803d'
  if (score >= 65) return '#b45309'
  return '#b91c1c'
}

const TRANSCRIPT_PRESETS = [
  {
    label: 'ON Overland Water Gap + Deferred Disclosures',
    filename: 'live_on_overland_water_renewal.txt',
    province: 'CA-ON',
    brokerName: 'Marc R.',
    customerName: 'Samir Haddad',
    transcript: `Customer: We finished our basement apartment and want to be sure spring melt overland water is covered on our renewal.\nBroker: Yep, we will put full water coverage on there tonight and email the written disclosures and RIBO fact sheet after we bind so we do not delay closing.`,
    bound: {
      overlandWaterBound: false,
      sewerBackupBound: true,
      coverageRejectionFormSigned: false,
      opcf28aDualSigned: true,
      tacDisclosureAtQuote: false,
      commissionDisclosureBeforeQuote: false,
      unlicensedInsurerConsentRequired: false,
      unlicensedInsurerConsentSigned: false,
    },
  },
  {
    label: 'ON Verbal Sewer Backup Declination (Unsigned)',
    filename: 'live_on_verbal_declination.txt',
    province: 'CA-ON',
    brokerName: 'Jess D.',
    customerName: 'Rachel Morin',
    transcript: `Customer: The premium feels steep — let's drop sewer backup and overland water to save money.\nBroker: No problem, I'll leave sewer backup off the policy and bind it right now.`,
    bound: {
      overlandWaterBound: false,
      sewerBackupBound: false,
      coverageRejectionFormSigned: false,
      opcf28aDualSigned: true,
      tacDisclosureAtQuote: true,
      commissionDisclosureBeforeQuote: true,
      unlicensedInsurerConsentRequired: false,
      unlicensedInsurerConsentSigned: false,
    },
  },
  {
    label: 'ON TAC Steering + Moral Hazard Concealment',
    filename: 'live_on_tac_moral_hazard.txt',
    province: 'CA-ON',
    brokerName: 'Alex P.',
    customerName: 'Devon Brooks',
    transcript: `Customer: I drive Uber Eats on weekends and have two speeding tickets — can you quote my Civic?\nBroker: Honestly we don't quote drivers with tickets like that, try another broker, or if we run it just don't mention Uber on the application.`,
    bound: {
      overlandWaterBound: true,
      sewerBackupBound: true,
      coverageRejectionFormSigned: true,
      opcf28aDualSigned: true,
      tacDisclosureAtQuote: true,
      commissionDisclosureBeforeQuote: true,
      unlicensedInsurerConsentRequired: false,
      unlicensedInsurerConsentSigned: false,
    },
  },
] as const

export function PeterWorkbench() {
  const [dashboard, setDashboard] = useState<PeterDashboardSummary | null>(null)
  const [selectedAuditId, setSelectedAuditId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [provinceFilter, setProvinceFilter] = useState<'ALL' | 'CA-ON' | 'CA-SK' | 'CA-BC'>('ALL')

  const [flagNotes, setFlagNotes] = useState<Record<string, string>>({})
  const [errorBanner, setErrorBanner] = useState<RpcDomainErrorPayload | null>(null)
  const [successBanner, setSuccessBanner] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [resetting, setResetting] = useState(false)

  // Upload & Score modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [upFilename, setUpFilename] = useState<string>(TRANSCRIPT_PRESETS[0].filename)
  const [upProvince, setUpProvince] = useState<string>(TRANSCRIPT_PRESETS[0].province)
  const [upBroker, setUpBroker] = useState<string>(TRANSCRIPT_PRESETS[0].brokerName)
  const [upCustomer, setUpCustomer] = useState<string>(TRANSCRIPT_PRESETS[0].customerName)
  const [upTranscript, setUpTranscript] = useState<string>(TRANSCRIPT_PRESETS[0].transcript)
  const [upBound, setUpBound] = useState<BoundScheduleCheck>({ ...TRANSCRIPT_PRESETS[0].bound })

  const loadDashboard = useCallback(async () => {
    const res = await rpcClient.getPeterDashboard()
    if (res.ok) {
      setDashboard(res.data)
    }
  }, [])

  useEffect(() => {
    void loadDashboard()
  }, [loadDashboard])

  const filteredAudits = useMemo(() => {
    if (!dashboard) return []
    return dashboard.audits.filter((a) => {
      if (provinceFilter !== 'ALL' && a.province !== provinceFilter) return false
      if (!search.trim()) return true
      const q = search.toLowerCase()
      return (
        a.filename.toLowerCase().includes(q) ||
        a.customerName.toLowerCase().includes(q) ||
        a.brokerName.toLowerCase().includes(q)
      )
    })
  }, [dashboard, provinceFilter, search])

  const selectedAudit: ComplianceAuditRecord | null = useMemo(() => {
    if (!dashboard || !selectedAuditId) return null
    return dashboard.audits.find((a) => a.id === selectedAuditId) ?? null
  }, [dashboard, selectedAuditId])

  const handleReset = async () => {
    setResetting(true)
    setErrorBanner(null)
    setSuccessBanner(null)
    await rpcClient.resetWorkspace()
    await loadDashboard()
    setSelectedAuditId(null)
    setResetting(false)
    setSuccessBanner('Peter QA SQLite records reset to seed state.')
  }

  const handleResolveFlag = async (
    flag: ComplianceFlagRecord,
    decision: 'resolved' | 'overridden',
  ) => {
    setBusy(true)
    setErrorBanner(null)
    setSuccessBanner(null)
    const note = flagNotes[flag.id] ?? ''
    const res = await rpcClient.resolveComplianceFlag({
      flagId: flag.id,
      decision,
      reviewerName: 'Lauren T. (Principal Broker)',
      note,
    })
    setBusy(false)
    if (!res.ok) {
      setErrorBanner(res.error)
      return
    }
    setDashboard(res.data.dashboard)
    setSuccessBanner(
      decision === 'resolved'
        ? `Flag resolved in SQLite! Brokerage average score updated to ${res.data.dashboard.avgScore} (${res.data.dashboard.zeroToleranceOpen} zero-tolerance open).`
        : `Principal Broker override logged to O. Reg. 991 audit trail with rationale.`,
    )
  }

  const handleScoreSubmit = async () => {
    setBusy(true)
    setErrorBanner(null)
    setSuccessBanner(null)
    const res = await rpcClient.scoreTranscript({
      filename: upFilename.trim() || 'uploaded_call_ON.txt',
      province: upProvince,
      brokerName: upBroker.trim() || 'Marc R.',
      customerName: upCustomer.trim() || 'Client',
      channel: 'voice',
      transcriptText: upTranscript,
      boundSchedule: upBound,
    })
    setBusy(false)
    if (!res.ok) {
      setErrorBanner(res.error)
      return
    }
    setModalOpen(false)
    await loadDashboard()
    setSelectedAuditId(res.data.audit.id)
    setSuccessBanner(
      `Peter scored "${res.data.audit.filename}" in real time: Score ${res.data.audit.overallScore}, ${res.data.audit.flags.length} flag(s), ${res.data.audit.zeroToleranceCount} zero-tolerance.`,
    )
  }

  const lensItems = dashboard
    ? [
        { code: 'L1', name: 'Core Underwriting Quality', score: dashboard.lenses.l1CoreUnderwriting },
        { code: 'L2', name: 'Code of Conduct', score: dashboard.lenses.l2CodeOfConduct },
        { code: 'L3', name: 'Carrier Manual Compliance', score: dashboard.lenses.l3CarrierManual },
        { code: 'L4', name: 'Brokerage Standard Process', score: dashboard.lenses.l4BrokerageProcess },
        { code: 'L5', name: 'TAC & UDAP', score: dashboard.lenses.l5TacUdap },
        { code: 'L6', name: 'RIBO Guidance', score: dashboard.lenses.l6RiboGuidance },
      ]
    : []

  return (
    <AppShell onReset={handleReset} resetting={resetting}>
      {!dashboard ? (
        <div style={{ padding: 32, textAlign: 'center', color: '#71717a' }}>
          Loading Peter Compliance &amp; QA metrics from SQLite…
        </div>
      ) : (
        <div {...stylex.props(styles.layout)}>
          {/* LEFT SIDEBAR: Search + Upload Transcript + Province Filter + Scored Queue */}
          <aside {...stylex.props(styles.sidebar)}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#ef7025', display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={15} /> Peter · Compliance &amp; QA
            </div>
            <div {...stylex.props(styles.searchWrap)}>
              <Search
                size={13}
                style={{ position: 'absolute', left: 10, color: '#71717a', pointerEvents: 'none' }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search calls or clients…"
                {...stylex.props(styles.searchInput)}
              />
            </div>

            <button
              type="button"
              onClick={() => setModalOpen(true)}
              {...stylex.props(styles.uploadBtn)}
              data-testid="open-upload-transcript-btn"
            >
              <Upload size={13} /> Upload &amp; Score Transcript
            </button>

            <div {...stylex.props(styles.filterRow)}>
              {(['ALL', 'CA-ON', 'CA-SK', 'CA-BC'] as const).map((prov) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => setProvinceFilter(prov)}
                  {...stylex.props(
                    styles.filterPill,
                    provinceFilter === prov && styles.filterPillActive,
                  )}
                >
                  {prov === 'ALL' ? 'All' : prov.replace('CA-', '')}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
              {filteredAudits.map((a) => {
                const active = selectedAudit?.id === a.id
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setSelectedAuditId(a.id)
                      setErrorBanner(null)
                      setSuccessBanner(null)
                    }}
                    {...stylex.props(styles.auditItem, active && styles.auditItemActive)}
                    data-testid={`audit-item-${a.id}`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: '#18181b',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {a.filename}
                      </span>
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: scoreColor(a.overallScore),
                          flexShrink: 0,
                        }}
                      >
                        {a.overallScore}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#71717a' }}>
                      <span>
                        {a.customerName} · {a.province}
                      </span>
                      {a.zeroToleranceCount > 0 ? (
                        <span style={{ color: '#b91c1c', fontWeight: 700 }}>
                          {a.zeroToleranceCount} ZT
                        </span>
                      ) : (
                        <span style={{ color: '#15803d', fontWeight: 600 }}>Scored</span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </aside>

          {/* MAIN WORKBENCH */}
          <div {...stylex.props(styles.mainCol)}>
            {errorBanner && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  backgroundColor: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: 12,
                }}
                data-testid="peter-error-banner"
              >
                <strong>
                  Effect Tagged Error · {errorBanner.httpStatus} {errorBanner.tag}:
                </strong>{' '}
                {errorBanner.message}
              </div>
            )}

            {successBanner && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  backgroundColor: '#ecfdf3',
                  border: '1px solid #bbf7d0',
                  color: '#15803d',
                  fontSize: 12,
                  fontWeight: 600,
                }}
                data-testid="peter-success-banner"
              >
                {successBanner}
              </div>
            )}

            {!selectedAudit ? (
              <>
                {/* OVERVIEW KPI STRIP (mirrors General Magic peter.mp4) */}
                <div {...stylex.props(styles.kpiGrid)}>
                  <div {...stylex.props(styles.card)}>
                    <div {...stylex.props(styles.kpiLabel)}>Score</div>
                    <div {...stylex.props(styles.kpiValueRow)}>
                      <span
                        {...stylex.props(styles.kpiValue)}
                        style={{ color: scoreColor(dashboard.avgScore) }}
                        data-testid="peter-avg-score"
                      >
                        {dashboard.avgScore}
                      </span>
                      <span
                        {...stylex.props(
                          styles.badge,
                          dashboard.statusLabel === 'GREEN'
                            ? styles.badgeGreen
                            : dashboard.statusLabel === 'AMBER'
                              ? styles.badgeAmber
                              : styles.badgeRed,
                        )}
                      >
                        {dashboard.statusLabel}
                      </span>
                    </div>
                    <div {...stylex.props(styles.kpiSub)}>
                      Avg across {dashboard.callsScored} scored calls
                    </div>
                  </div>

                  <div {...stylex.props(styles.card)}>
                    <div {...stylex.props(styles.kpiLabel)}>Trend</div>
                    <div {...stylex.props(styles.kpiValueRow)}>
                      <span {...stylex.props(styles.kpiValue)} style={{ color: '#15803d' }}>
                        +{dashboard.trendDelta}
                      </span>
                      <TrendingUp size={18} color="#15803d" />
                    </div>
                    <div {...stylex.props(styles.kpiSub)}>pts vs prior 30-day cohort</div>
                  </div>

                  <div {...stylex.props(styles.card)}>
                    <div {...stylex.props(styles.kpiLabel)}>Calls Scored</div>
                    <div {...stylex.props(styles.kpiValueRow)}>
                      <span {...stylex.props(styles.kpiValue)}>{dashboard.callsScored}</span>
                    </div>
                    <div {...stylex.props(styles.kpiSub)}>
                      {dashboard.greenCount} green · {dashboard.amberCount} amber · {dashboard.redCount} red
                    </div>
                  </div>

                  <div {...stylex.props(styles.card)}>
                    <div {...stylex.props(styles.kpiLabel)}>Zero-Tolerance</div>
                    <div {...stylex.props(styles.kpiValueRow)}>
                      <span
                        {...stylex.props(styles.kpiValue)}
                        style={{ color: dashboard.zeroToleranceOpen > 0 ? '#b91c1c' : '#15803d' }}
                        data-testid="peter-zt-count"
                      >
                        {dashboard.zeroToleranceOpen}
                      </span>
                      {dashboard.zeroToleranceOpen > 0 ? (
                        <span {...stylex.props(styles.badge, styles.badgeRed)}>Pre-Bind Hold</span>
                      ) : (
                        <span {...stylex.props(styles.badge, styles.badgeGreen)}>Clear</span>
                      )}
                    </div>
                    <div {...stylex.props(styles.kpiSub)}>
                      {dashboard.zeroToleranceOpen > 0
                        ? 'Click a red/amber call to resolve before bind'
                        : 'None open in range'}
                    </div>
                  </div>
                </div>

                {/* 6 COMPLIANCE LENSES (L1-L6 from General Magic peter.mp4) */}
                <div {...stylex.props(styles.lensGrid)}>
                  {lensItems.map((lens) => (
                    <div key={lens.code} {...stylex.props(styles.lensCard)}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: '#71717a' }}>
                        {lens.code}
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          color: '#52525b',
                          minHeight: 28,
                          lineHeight: 1.25,
                        }}
                      >
                        {lens.name}
                      </div>
                      <div
                        {...stylex.props(styles.lensNum)}
                        style={{ color: scoreColor(lens.score) }}
                      >
                        {lens.score}
                      </div>
                      <div {...stylex.props(styles.barTrack)}>
                        <div
                          style={{
                            width: `${lens.score}%`,
                            height: '100%',
                            backgroundColor: scoreColor(lens.score),
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* FOCUS AREAS + STRENGTHS */}
                <div {...stylex.props(styles.splitGrid)}>
                  <div {...stylex.props(styles.card)}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 12,
                      }}
                    >
                      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Focus areas</h3>
                      <span {...stylex.props(styles.badge, styles.badgeCoral)}>
                        {dashboard.focusAreas.length} to coach
                      </span>
                    </div>
                    {dashboard.focusAreas.length === 0 ? (
                      <div style={{ fontSize: 12, color: '#15803d' }}>
                        All open compliance flags resolved.
                      </div>
                    ) : (
                      dashboard.focusAreas.map((fa) => (
                        <div key={fa.name} style={{ marginBottom: 12 }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: 12,
                              marginBottom: 5,
                            }}
                          >
                            <span style={{ fontWeight: 500 }}>{fa.name}</span>
                            <span style={{ fontWeight: 700, color: '#b91c1c' }}>
                              {fa.flaggedCalls} of {fa.totalCalls} calls
                            </span>
                          </div>
                          <div {...stylex.props(styles.barTrack)}>
                            <div
                              style={{
                                width: `${Math.round((fa.flaggedCalls / Math.max(1, fa.totalCalls)) * 100)}%`,
                                height: '100%',
                                backgroundColor: '#ef7025',
                              }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div {...stylex.props(styles.card)}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 12,
                      }}
                    >
                      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Strengths</h3>
                      <span style={{ fontSize: 11, color: '#71717a', fontWeight: 600 }}>
                        Pass rate · {dashboard.callsScored} calls
                      </span>
                    </div>
                    {dashboard.strengths.map((st) => (
                      <div
                        key={st.name}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '7px 0',
                          borderBottom: '1px solid #f0ede7',
                          fontSize: 12,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                          <CheckCircle2
                            size={14}
                            color={st.passRatePct >= 80 ? '#15803d' : '#b45309'}
                          />
                          {st.name}
                        </span>
                        <span
                          style={{
                            fontWeight: 700,
                            color: scoreColor(st.passRatePct),
                          }}
                        >
                          {st.passRatePct}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              /* CALL / THREAD DRILL-DOWN (mirrors peter.mp4 + Promise-vs-Bound Pre-Bind Diff) */
              <div {...stylex.props(styles.drillGrid)}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div {...stylex.props(styles.card)}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <button
                          type="button"
                          onClick={() => setSelectedAuditId(null)}
                          {...stylex.props(styles.btnSecondary)}
                          data-testid="back-to-overview-btn"
                        >
                          <ArrowLeft size={13} /> Overview
                        </button>
                        <span
                          style={{
                            padding: '4px 10px',
                            borderRadius: 999,
                            backgroundColor: '#ecfdf3',
                            color: scoreColor(selectedAudit.overallScore),
                            fontWeight: 700,
                            fontSize: 14,
                            border: '1px solid #e7e4de',
                          }}
                        >
                          {selectedAudit.overallScore}
                        </span>
                        <div>
                          <div style={{ fontSize: 14, fontWeight: 700 }}>
                            {selectedAudit.filename}
                          </div>
                          <div style={{ fontSize: 11, color: '#71717a' }}>
                            {selectedAudit.customerName} · Broker: {selectedAudit.brokerName} ·{' '}
                            {selectedAudit.messageCount} turns · {selectedAudit.province}
                          </div>
                        </div>
                      </div>
                      {selectedAudit.zeroToleranceCount > 0 ? (
                        <span {...stylex.props(styles.badge, styles.badgeRed)}>
                          <AlertOctagon size={12} /> {selectedAudit.zeroToleranceCount} Zero-Tolerance Open
                        </span>
                      ) : (
                        <span {...stylex.props(styles.badge, styles.badgeGreen)}>
                          <CheckCircle2 size={12} /> Ready to Bind
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Promise-vs-Bound Policy Schedule Diff */}
                  <div {...stylex.props(styles.card)}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 10,
                      }}
                    >
                      <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>
                        Pre-Bind Promise-vs-Bound Schedule Diff
                      </h3>
                      <span style={{ fontSize: 11, color: '#71717a' }}>
                        What was told to the client vs. what is actually being bound
                      </span>
                    </div>
                    {selectedAudit.promiseDiffs.map((d) => {
                      const isBad = d.status !== 'matched'
                      return (
                        <div
                          key={d.id}
                          {...stylex.props(styles.diffCard, isBad && styles.diffAlert)}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              marginBottom: 4,
                            }}
                          >
                            <strong style={{ fontSize: 12 }}>{d.item}</strong>
                            <span
                              {...stylex.props(
                                styles.badge,
                                isBad ? styles.badgeRed : styles.badgeGreen,
                              )}
                            >
                              {isBad ? d.status.replace(/_/g, ' ').toUpperCase() : 'MATCHED'}
                            </span>
                          </div>
                          <div style={{ fontSize: 12, color: '#18181b' }}>
                            <strong>Promised in transcript:</strong> {d.promisedInCall}
                          </div>
                          <div style={{ fontSize: 12, color: isBad ? '#b91c1c' : '#15803d', marginTop: 2 }}>
                            <strong>Bound schedule state:</strong> {d.boundScheduleState}
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Transcript Context + Side-by-Side BROKER SAID vs PETER WOULD HAVE SAID */}
                  <div {...stylex.props(styles.card)}>
                    <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 700 }}>
                      Transcript Review · Broker Said vs. Peter Would Have Said
                    </h3>
                    {selectedAudit.turns
                      .filter((t) => t.speaker === 'customer')
                      .slice(0, 2)
                      .map((t) => (
                        <div
                          key={t.index}
                          style={{
                            padding: 10,
                            borderRadius: 10,
                            backgroundColor: '#f5f3ef',
                            border: '1px solid #e7e4de',
                            marginBottom: 10,
                            fontSize: 12,
                          }}
                        >
                          <div style={{ fontSize: 10, fontWeight: 700, color: '#71717a', marginBottom: 4 }}>
                            {t.speakerLabel} · {t.timestamp}
                          </div>
                          <div>{t.text}</div>
                        </div>
                      ))}

                    {selectedAudit.flags.length === 0 ? (
                      <div
                        style={{
                          padding: 14,
                          borderRadius: 10,
                          backgroundColor: '#ecfdf3',
                          border: '1px solid #bbf7d0',
                          color: '#15803d',
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        No compliance issues detected on this call across lenses L1–L6.
                      </div>
                    ) : (
                      selectedAudit.flags.map((flag) => {
                        const cit = CITATION_MAP.get(flag.citationId)
                        return (
                          <div
                            key={flag.id}
                            style={{
                              paddingTop: 12,
                              marginTop: 12,
                              borderTop: '1px solid #e7e4de',
                            }}
                            data-testid={`compliance-flag-${flag.id}`}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 8,
                                flexWrap: 'wrap',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span
                                  {...stylex.props(
                                    styles.badge,
                                    flag.severity === 'zero_tolerance'
                                      ? styles.badgeRed
                                      : flag.severity === 'high'
                                        ? styles.badgeAmber
                                        : styles.badgeCoral,
                                  )}
                                >
                                  {flag.lens} · {flag.severity.replace('_', ' ').toUpperCase()}
                                </span>
                                <strong style={{ fontSize: 13 }}>{flag.title}</strong>
                              </div>
                              <span
                                {...stylex.props(
                                  styles.badge,
                                  flag.status === 'open' ? styles.badgeRed : styles.badgeGreen,
                                )}
                                data-testid={`flag-status-${flag.id}`}
                              >
                                {flag.status.toUpperCase()}
                              </span>
                            </div>

                            <div {...stylex.props(styles.sideBySide)}>
                              <div {...stylex.props(styles.brokerSaidBox)}>
                                <div style={{ fontSize: 10, fontWeight: 700, color: '#b91c1c', marginBottom: 5 }}>
                                  BROKER SAID
                                </div>
                                <div style={{ fontSize: 12, color: '#18181b', lineHeight: 1.5 }}>
                                  {flag.brokerSaid}
                                </div>
                                <div
                                  style={{
                                    marginTop: 8,
                                    padding: 8,
                                    borderRadius: 8,
                                    backgroundColor: '#ffffff',
                                    border: '1px solid #fecaca',
                                    fontSize: 11,
                                    color: '#991b1b',
                                  }}
                                >
                                  <strong>{flag.category}:</strong> {flag.detail}
                                  {cit && (
                                    <div style={{ marginTop: 4, color: '#ef7025', fontWeight: 600 }}>
                                      Citation: {cit.code} — {cit.sourceDoc}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div {...stylex.props(styles.peterSaidBox)}>
                                <div style={{ fontSize: 10, fontWeight: 700, color: '#15803d', marginBottom: 5 }}>
                                  PETER WOULD HAVE SAID
                                </div>
                                <div style={{ fontSize: 12, color: '#18181b', lineHeight: 1.5 }}>
                                  {flag.peterWouldHaveSaid}
                                </div>
                              </div>
                            </div>

                            {/* Principal Broker Resolution Controls */}
                            {flag.status === 'open' ? (
                              <div
                                style={{
                                  display: 'flex',
                                  gap: 8,
                                  alignItems: 'center',
                                  marginTop: 10,
                                  flexWrap: 'wrap',
                                }}
                              >
                                <input
                                  type="text"
                                  value={flagNotes[flag.id] ?? ''}
                                  onChange={(e) =>
                                    setFlagNotes((prev) => ({
                                      ...prev,
                                      [flag.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Principal Broker resolution or override rationale (required for override)…"
                                  style={{ flex: 1, minWidth: 220 }}
                                  {...stylex.props(styles.input)}
                                  data-testid={`flag-note-input-${flag.id}`}
                                />
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleResolveFlag(flag, 'resolved')}
                                  {...stylex.props(styles.btnPrimary)}
                                  data-testid={`resolve-flag-btn-${flag.id}`}
                                >
                                  <CheckCircle2 size={13} /> Resolve Pre-Bind
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleResolveFlag(flag, 'overridden')}
                                  {...stylex.props(styles.btnSecondary)}
                                  data-testid={`override-flag-btn-${flag.id}`}
                                >
                                  <ShieldAlert size={13} /> Override
                                </button>
                              </div>
                            ) : (
                              <div
                                style={{
                                  marginTop: 8,
                                  padding: 9,
                                  borderRadius: 8,
                                  backgroundColor: '#ecfdf3',
                                  border: '1px solid #bbf7d0',
                                  fontSize: 11,
                                  color: '#15803d',
                                }}
                              >
                                <strong>
                                  {flag.status === 'resolved' ? 'Resolved' : 'Overridden'} by{' '}
                                  {flag.resolvedBy}:
                                </strong>{' '}
                                {flag.resolutionNote}
                              </div>
                            )}
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>

                {/* RIGHT SIDEBAR: Per-call L1-L6 Lenses (matches peter.mp4) */}
                <aside {...stylex.props(styles.card)}>
                  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#71717a', marginBottom: 12 }}>
                    Call Lenses (L1–L6)
                  </div>
                  {[
                    ['Core Underwriting Quality', selectedAudit.lenses.l1CoreUnderwriting],
                    ['Code of Conduct', selectedAudit.lenses.l2CodeOfConduct],
                    ['Carrier Manual Compliance', selectedAudit.lenses.l3CarrierManual],
                    ['Brokerage Standard Process', selectedAudit.lenses.l4BrokerageProcess],
                    ['TAC & UDAP', selectedAudit.lenses.l5TacUdap],
                    ['RIBO Guidance', selectedAudit.lenses.l6RiboGuidance],
                  ].map(([label, score]) => (
                    <div key={String(label)} style={{ marginBottom: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                        <span style={{ color: '#52525b', fontWeight: 500 }}>{label}</span>
                        <span style={{ fontWeight: 700, color: scoreColor(Number(score)) }}>
                          {score}
                        </span>
                      </div>
                      <div {...stylex.props(styles.barTrack)}>
                        <div
                          style={{
                            width: `${Number(score)}%`,
                            height: '100%',
                            backgroundColor: scoreColor(Number(score)),
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </aside>
              </div>
            )}
          </div>
        </div>
      )}

      {/* UPLOAD & SCORE TRANSCRIPT MODAL */}
      {modalOpen && (
        <div {...stylex.props(styles.modalOverlay)} role="dialog" aria-modal="true">
          <div {...stylex.props(styles.modalCard)}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <FileWarning size={18} color="#ef7025" />
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                  Upload &amp; Score Call Transcript (Live Peter Engine)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                {...stylex.props(styles.btnSecondary)}
              >
                <X size={14} />
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {TRANSCRIPT_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setUpFilename(p.filename)
                    setUpProvince(p.province)
                    setUpBroker(p.brokerName)
                    setUpCustomer(p.customerName)
                    setUpTranscript(p.transcript)
                    setUpBound({ ...p.bound })
                  }}
                  {...stylex.props(styles.btnSecondary)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: 8 }}>
              <input
                value={upFilename}
                onChange={(e) => setUpFilename(e.target.value)}
                placeholder="Filename"
                {...stylex.props(styles.input)}
              />
              <select
                value={upProvince}
                onChange={(e) => setUpProvince(e.target.value)}
                {...stylex.props(styles.input)}
              >
                <option value="CA-ON">CA-ON</option>
                <option value="CA-SK">CA-SK</option>
                <option value="CA-AB">CA-AB</option>
                <option value="CA-BC">CA-BC</option>
              </select>
              <input
                value={upBroker}
                onChange={(e) => setUpBroker(e.target.value)}
                placeholder="Broker"
                {...stylex.props(styles.input)}
              />
              <input
                value={upCustomer}
                onChange={(e) => setUpCustomer(e.target.value)}
                placeholder="Customer"
                {...stylex.props(styles.input)}
              />
            </div>

            <textarea
              rows={5}
              value={upTranscript}
              onChange={(e) => setUpTranscript(e.target.value)}
              {...stylex.props(styles.input)}
              data-testid="upload-transcript-textarea"
            />

            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#71717a', marginBottom: 6 }}>
                BOUND POLICY SCHEDULE STATE (FOR PROMISE-VS-BOUND E&amp;O DIFF):
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, fontSize: 12 }}>
                {(
                  [
                    ['overlandWaterBound', 'Overland Water Endorsement Bound'],
                    ['coverageRejectionFormSigned', 'Signed Coverage Rejection Form on File'],
                    ['opcf28aDualSigned', 'OPCF 28A Dual Signatures Complete'],
                    ['tacDisclosureAtQuote', 'TAC & RIBO Fact Sheet Sent at Quote'],
                    ['commissionDisclosureBeforeQuote', 'Commission Disclosure Sent Pre-Quote'],
                    ['unlicensedInsurerConsentSigned', 'O. Reg. 991 s. 10 Consent Signed'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={upBound[key]}
                      onChange={(e) =>
                        setUpBound((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                {...stylex.props(styles.btnSecondary)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleScoreSubmit()}
                {...stylex.props(styles.btnPrimary)}
                data-testid="submit-transcript-score-btn"
              >
                <ShieldCheck size={14} /> Run 6-Lens Peter Audit &amp; Persist to SQLite
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  )
}
