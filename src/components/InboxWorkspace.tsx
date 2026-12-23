import { useCallback, useEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  Lock,
  Mail,
  MessageCircle,
  Phone,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  UserCheck,
  Zap,
} from 'lucide-react'
import type {
  Channel,
  EdwardCitation,
  PendingActionRecord,
  ThreadBundle,
  WorkspaceSnapshot,
} from '../domain/schemas'
import { rpcClient, type RpcDomainErrorPayload } from '../lib/rpc-client'
import { colors, fonts, radii } from '../styles/tokens.stylex'
import { AppShell } from './AppShell'

const styles = stylex.create({
  layout: {
    display: 'grid',
    gridTemplateColumns: '300px minmax(0, 1fr) 340px',
    gap: 16,
    padding: 16,
    maxWidth: 1640,
    width: '100%',
    marginLeft: 'auto',
    marginRight: 'auto',
    flex: 1,
    alignItems: 'start',
  },
  column: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    padding: 14,
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: '0.06em',
    textTransform: 'uppercase',
    color: colors.textMuted,
    margin: 0,
  },
  threadList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  threadItem: {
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
    gap: 4,
  },
  threadItemActive: {
    backgroundColor: colors.coralSoft,
    borderColor: colors.coralBorder,
  },
  threadTop: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  threadName: {
    fontSize: 13,
    fontWeight: 600,
    color: colors.textPrimary,
  },
  threadMeta: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 1.35,
  },
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    paddingTop: 2,
    paddingBottom: 2,
    paddingLeft: 7,
    paddingRight: 7,
    borderRadius: radii.pill,
    fontSize: 10,
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  badgeCoral: {
    backgroundColor: colors.coralSoft,
    color: colors.coral,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.coralBorder,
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
  badgeBlue: {
    backgroundColor: colors.blueSoft,
    color: colors.blue,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.blueBorder,
  },
  badgeNeutral: {
    backgroundColor: colors.bgSubtle,
    color: colors.textSecondary,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
  },
  channelRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 7,
    paddingBottom: 7,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: colors.bgSurface,
    marginBottom: 6,
    fontSize: 12,
  },
  channelRowActive: {
    backgroundColor: colors.coralSoft,
    borderColor: colors.coralBorder,
  },
  channelName: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    fontWeight: 600,
    color: colors.textPrimary,
  },
  imessagePane: {
    marginTop: 8,
    padding: 10,
    borderRadius: radii.md,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  imessageHeader: {
    fontSize: 11,
    fontWeight: 600,
    color: colors.textMuted,
    marginBottom: 2,
  },
  imessageBubbleIn: {
    alignSelf: 'flex-end',
    backgroundColor: colors.blue,
    color: '#ffffff',
    paddingTop: 6,
    paddingBottom: 6,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: 12,
    fontSize: 11,
    lineHeight: 1.4,
    maxWidth: '90%',
  },
  imessageBubbleOut: {
    alignSelf: 'flex-start',
    backgroundColor: colors.bgSurface,
    color: colors.textPrimary,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    paddingTop: 6,
    paddingBottom: 6,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: 12,
    fontSize: 11,
    lineHeight: 1.4,
    maxWidth: '92%',
  },
  centerHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.border,
    marginBottom: 12,
  },
  customerIdentity: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    backgroundColor: colors.coralSoft,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.coralBorder,
    color: colors.coral,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 700,
    fontSize: 13,
    flexShrink: 0,
  },
  customerTitle: {
    fontSize: 16,
    fontWeight: 700,
    margin: 0,
    color: colors.textPrimary,
  },
  customerSub: {
    fontSize: 12,
    color: colors.textSecondary,
    margin: 0,
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  actionButtons: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  btnPrimary: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    paddingTop: 8,
    paddingBottom: 8,
    paddingLeft: 13,
    paddingRight: 13,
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
    paddingTop: 7,
    paddingBottom: 7,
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
  btnGhost: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    paddingTop: 5,
    paddingBottom: 5,
    paddingLeft: 9,
    paddingRight: 9,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: 500,
    cursor: 'pointer',
  },
  banner: {
    padding: 12,
    borderRadius: radii.md,
    marginBottom: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    fontSize: 12,
    lineHeight: 1.45,
  },
  bannerRed: {
    backgroundColor: colors.redSoft,
    borderColor: colors.redBorder,
    color: colors.red,
  },
  bannerGreen: {
    backgroundColor: colors.greenSoft,
    borderColor: colors.greenBorder,
    color: colors.green,
  },
  bannerAmber: {
    backgroundColor: colors.amberSoft,
    borderColor: colors.amberBorder,
    color: colors.amber,
  },
  monoCode: {
    fontFamily: fonts.mono,
    fontSize: 11,
    fontWeight: 600,
  },
  pendingBox: {
    padding: 12,
    borderRadius: radii.md,
    backgroundColor: colors.amberSoft,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.amberBorder,
    marginBottom: 12,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  pendingTitle: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    fontSize: 12,
    fontWeight: 700,
    color: colors.amber,
  },
  textarea: {
    width: '100%',
    padding: 9,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.borderStrong,
    backgroundColor: colors.bgSurface,
    color: colors.textPrimary,
    fontSize: 12,
    lineHeight: 1.45,
    resize: 'vertical',
  },
  feed: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    maxHeight: 460,
    overflowY: 'auto',
    paddingRight: 4,
    marginBottom: 12,
  },
  msgCard: {
    padding: 11,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    maxWidth: '88%',
    display: 'flex',
    flexDirection: 'column',
    gap: 5,
  },
  msgCustomer: {
    alignSelf: 'flex-end',
    backgroundColor: colors.bgSubtle,
    borderColor: colors.border,
  },
  msgCustomerImessage: {
    alignSelf: 'flex-end',
    backgroundColor: colors.blue,
    borderColor: colors.blue,
    color: '#ffffff',
  },
  msgAva: {
    alignSelf: 'flex-start',
    backgroundColor: colors.bgSurface,
    borderColor: colors.border,
  },
  msgBroker: {
    alignSelf: 'flex-start',
    backgroundColor: colors.coralSoft,
    borderColor: colors.coralBorder,
  },
  msgSystem: {
    alignSelf: 'stretch',
    maxWidth: '100%',
    backgroundColor: colors.bgSubtle,
    borderColor: colors.borderStrong,
    borderStyle: 'dashed',
  },
  msgHead: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    fontSize: 11,
    fontWeight: 600,
  },
  msgBody: {
    fontSize: 13,
    lineHeight: 1.5,
    margin: 0,
  },
  citationRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 4,
  },
  citationChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    paddingTop: 2,
    paddingBottom: 2,
    paddingLeft: 8,
    paddingRight: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.coralSoft,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.coralBorder,
    color: colors.coral,
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer',
  },
  composer: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: colors.border,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  composerRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  select: {
    paddingTop: 6,
    paddingBottom: 6,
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
  tabBar: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: 4,
    padding: 3,
    borderRadius: radii.md,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    marginBottom: 12,
  },
  tabBtn: {
    paddingTop: 6,
    paddingBottom: 6,
    paddingLeft: 6,
    paddingRight: 6,
    borderRadius: radii.sm,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer',
  },
  tabBtnActive: {
    backgroundColor: colors.bgSurface,
    color: colors.textPrimary,
    boxShadow: '0 1px 2px rgba(24,24,27,0.08)',
  },
  stepRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    paddingTop: 7,
    paddingBottom: 7,
  },
  stepCircle: {
    width: 22,
    height: 22,
    borderRadius: radii.pill,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 11,
    fontWeight: 700,
    flexShrink: 0,
    marginTop: 1,
  },
  stepDone: {
    backgroundColor: colors.coral,
    color: '#ffffff',
  },
  stepActive: {
    backgroundColor: colors.coralSoft,
    color: colors.coral,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.coral,
  },
  stepBlocked: {
    backgroundColor: colors.redSoft,
    color: colors.red,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.redBorder,
  },
  stepPending: {
    backgroundColor: colors.bgSubtle,
    color: colors.textMuted,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
  },
  brokerRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 9,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    marginBottom: 6,
  },
  brokerRowAssigned: {
    backgroundColor: colors.coralSoft,
    borderColor: colors.coralBorder,
  },
  presetGrid: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 6,
  },
  coverageCard: {
    padding: 9,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
    marginBottom: 7,
    fontSize: 12,
  },
  coverageAlert: {
    backgroundColor: colors.redSoft,
    borderColor: colors.redBorder,
  },
  citationCard: {
    padding: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: colors.bgSurface,
    marginBottom: 8,
    display: 'flex',
    flexDirection: 'column',
    gap: 5,
  },
  citationCardHighlighted: {
    borderColor: colors.coral,
    backgroundColor: colors.coralSoft,
  },
})

export function InboxWorkspace() {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null)
  const [selectedThreadId, setSelectedThreadId] = useState<string>('thr_owen_fraser')
  const [rightTab, setRightTab] = useState<'workflow' | 'policy' | 'citations'>('workflow')
  const [highlightedCitationId, setHighlightedCitationId] = useState<string | null>(null)

  const [simChannel, setSimChannel] = useState<Channel>('imessage')
  const [simBody, setSimBody] = useState('')
  const [replyChannel, setReplyChannel] = useState<Channel>('imessage')
  const [replyBody, setReplyBody] = useState('')
  const [replyCitations, setReplyCitations] = useState<string[]>([])
  const [pendingEditBodies, setPendingEditBodies] = useState<Record<string, string>>({})

  const [busy, setBusy] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [errorBanner, setErrorBanner] = useState<RpcDomainErrorPayload | null>(null)
  const [successBanner, setSuccessBanner] = useState<string | null>(null)
  const [raceReport, setRaceReport] = useState<{
    startVersion: number
    finalVersion: number
    message: string
  } | null>(null)

  const loadWorkspace = useCallback(async () => {
    const res = await rpcClient.getWorkspace()
    if (res.ok) {
      setSnapshot(res.data)
    }
  }, [])

  useEffect(() => {
    void loadWorkspace()
    const es = new EventSource('/api/events')
    es.addEventListener('workspace_updated', () => {
      void loadWorkspace()
    })
    return () => es.close()
  }, [loadWorkspace])

  const activeBundle: ThreadBundle | null = useMemo(() => {
    if (!snapshot || snapshot.threads.length === 0) return null
    return (
      snapshot.threads.find((b) => b.thread.id === selectedThreadId) ?? snapshot.threads[0]
    )
  }, [snapshot, selectedThreadId])

  const citationById = useMemo(() => {
    const map = new Map<string, EdwardCitation>()
    if (snapshot) {
      for (const c of snapshot.citations) map.set(c.id, c)
    }
    return map
  }, [snapshot])

  const handleReset = async () => {
    setResetting(true)
    setErrorBanner(null)
    setSuccessBanner(null)
    setRaceReport(null)
    const res = await rpcClient.resetWorkspace()
    setResetting(false)
    if (res.ok) {
      setSnapshot(res.data)
      setSuccessBanner('Workspace SQLite database reset cleanly to seed brokerage state.')
    }
  }

  const handleTakeover = async () => {
    if (!activeBundle) return
    setBusy(true)
    setErrorBanner(null)
    setRaceReport(null)
    const res = await rpcClient.takeoverThread({
      threadId: activeBundle.thread.id,
      expectedVersion: activeBundle.thread.version,
      brokerId: activeBundle.thread.assignedBrokerId,
      reason: 'Licensed broker live takeover from inbox',
    })
    setBusy(false)
    if (!res.ok) {
      setErrorBanner(res.error)
      return
    }
    setSuccessBanner(
      `Atomic SQL takeover committed (v${activeBundle.thread.version} -> v${res.data.thread.version}). Ava is now fenced on this thread.`,
    )
    await loadWorkspace()
  }

  const handleReleaseToAva = async () => {
    if (!activeBundle) return
    setBusy(true)
    setErrorBanner(null)
    const res = await rpcClient.releaseToAva({
      threadId: activeBundle.thread.id,
      expectedVersion: activeBundle.thread.version,
      brokerName: activeBundle.thread.assignedBrokerName,
    })
    setBusy(false)
    if (!res.ok) {
      setErrorBanner(res.error)
      return
    }
    setSuccessBanner(`Returned thread to Ava at SQL v${res.data.thread.version}.`)
    await loadWorkspace()
  }

  const handleSimulateRace = async () => {
    if (!activeBundle) return
    setBusy(true)
    setErrorBanner(null)
    setSuccessBanner(null)
    const res = await rpcClient.simulateRace({
      threadId: activeBundle.thread.id,
      brokerId: activeBundle.thread.assignedBrokerId,
    })
    setBusy(false)
    if (!res.ok) {
      setErrorBanner(res.error)
      return
    }
    setRaceReport({
      startVersion: res.data.startVersion,
      finalVersion: res.data.finalVersion,
      message: res.data.avaOutcome.message,
    })
    await loadWorkspace()
  }

  const handleSendCustomer = async (channelOverride?: Channel, bodyOverride?: string) => {
    if (!activeBundle) return
    const text = (bodyOverride ?? simBody).trim()
    if (!text) return
    const ch = channelOverride ?? simChannel
    setBusy(true)
    setErrorBanner(null)
    setSuccessBanner(null)
    const res = await rpcClient.sendCustomerMessage({
      threadId: activeBundle.thread.id,
      channel: ch,
      body: text,
    })
    setBusy(false)
    if (!res.ok) {
      setErrorBanner(res.error)
      await loadWorkspace()
      return
    }
    setSimBody('')
    if (res.data.systemOutcome === 'ribo_escalated') {
      setSuccessBanner(
        'RIBO Guardrail fired (Terms §5.3): Ava halted autonomous advice and queued a cited draft for licensed broker review.',
      )
    } else if (res.data.systemOutcome === 'confirmation_filed') {
      setSuccessBanner(
        `4-digit confirmation accepted! Request ${res.data.thread.requestTicketId} filed with mandatory non-binding disclaimer.`,
      )
    } else if (res.data.systemOutcome === 'casl_opted_out') {
      setSuccessBanner(
        'CASL STOP honored atomically in SQLite. Outbound SMS/iMessage/Email is now hard-blocked.',
      )
    } else if (res.data.systemOutcome === 'pii_masked_imessage') {
      setSuccessBanner('Ontario licence masked in SQLite audit log and routed cleanly to the call.')
    }
    await loadWorkspace()
  }

  const handleSendBrokerReply = async () => {
    if (!activeBundle || !replyBody.trim()) return
    setBusy(true)
    setErrorBanner(null)
    setSuccessBanner(null)
    const res = await rpcClient.sendBrokerReply({
      threadId: activeBundle.thread.id,
      expectedVersion: activeBundle.thread.version,
      channel: replyChannel,
      brokerName: `${activeBundle.thread.assignedBrokerName} (RIBO)`,
      body: replyBody,
      citationIds: replyCitations,
    })
    setBusy(false)
    if (!res.ok) {
      setErrorBanner(res.error)
      return
    }
    setReplyBody('')
    setReplyCitations([])
    setSuccessBanner(
      `Licensed broker reply committed at SQL v${res.data.thread.version} via ${replyChannel}.`,
    )
    await loadWorkspace()
  }

  const handleResolvePending = async (
    action: PendingActionRecord,
    decision: 'approve' | 'reject',
  ) => {
    if (!activeBundle) return
    setBusy(true)
    setErrorBanner(null)
    setSuccessBanner(null)
    const res = await rpcClient.resolvePendingAction({
      actionId: action.id,
      decision,
      brokerName: `${activeBundle.thread.assignedBrokerName} (RIBO #44819)`,
      editedBody: pendingEditBodies[action.id] ?? action.proposedBody,
    })
    setBusy(false)
    if (!res.ok) {
      setErrorBanner(res.error)
      return
    }
    setSuccessBanner(
      decision === 'approve'
        ? `Licensed broker approved & sent draft via ${action.channel} (SQL v${res.data.thread.version}).`
        : `Draft rejected and logged to O. Reg. 991 audit trail.`,
    )
    await loadWorkspace()
  }

  const openCitation = (citationId: string) => {
    setHighlightedCitationId(citationId)
    setRightTab('citations')
  }

  const insertCitationIntoReply = (citation: EdwardCitation) => {
    setReplyBody((prev) =>
      prev.trim()
        ? `${prev.trim()} [${citation.code}: ${citation.brokerTakeaway}]`
        : `${citation.brokerTakeaway} (${citation.code}).`,
    )
    setReplyCitations((prev) => (prev.includes(citation.id) ? prev : [...prev, citation.id]))
  }

  const imessageFeed = useMemo(() => {
    if (!activeBundle) return []
    return activeBundle.messages.filter((m) => m.channel === 'imessage' || m.channel === 'sms')
  }, [activeBundle])

  const openPendingActions = useMemo(() => {
    if (!activeBundle) return []
    return activeBundle.pendingActions.filter((a) => a.status === 'pending')
  }, [activeBundle])

  const fencedActions = useMemo(() => {
    if (!activeBundle) return []
    return activeBundle.pendingActions.filter((a) => a.status === 'fenced')
  }, [activeBundle])

  return (
    <AppShell onReset={handleReset} resetting={resetting}>
      {!activeBundle ? (
        <div style={{ padding: 32, textAlign: 'center', color: '#71717a' }}>
          Loading SQLite brokerage workspace…
        </div>
      ) : (
        <div {...stylex.props(styles.layout)}>
          {/* LEFT COLUMN: Threads + Channels + iMessage Pane + Customer Channel Simulator */}
          <div {...stylex.props(styles.column)}>
            <section {...stylex.props(styles.card)}>
              <div {...stylex.props(styles.cardHeader)}>
                <h2 {...stylex.props(styles.sectionLabel)}>Live Client Threads</h2>
                <span {...stylex.props(styles.badge, styles.badgeNeutral)}>
                  {snapshot?.threads.length ?? 0} active
                </span>
              </div>
              <div {...stylex.props(styles.threadList)}>
                {snapshot?.threads.map((bundle) => {
                  const t = bundle.thread
                  const isSelected = t.id === activeBundle.thread.id
                  const pendingCount = bundle.pendingActions.filter((a) => a.status === 'pending').length
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedThreadId(t.id)
                        setErrorBanner(null)
                        setSuccessBanner(null)
                        setRaceReport(null)
                      }}
                      {...stylex.props(styles.threadItem, isSelected && styles.threadItemActive)}
                      data-testid={`thread-item-${t.id}`}
                    >
                      <div {...stylex.props(styles.threadTop)}>
                        <span {...stylex.props(styles.threadName)}>{t.customerName}</span>
                        <span
                          {...stylex.props(
                            styles.badge,
                            t.caslOptedOut
                              ? styles.badgeRed
                              : pendingCount > 0 || t.status === 'needs_licensed_broker'
                                ? styles.badgeAmber
                                : t.owner === 'broker'
                                  ? styles.badgeCoral
                                  : styles.badgeGreen,
                          )}
                        >
                          {t.caslOptedOut
                            ? 'Opted Out'
                            : pendingCount > 0
                              ? `${pendingCount} RIBO Gate`
                              : t.owner === 'broker'
                                ? 'Broker'
                                : 'Ava'}
                        </span>
                      </div>
                      <div {...stylex.props(styles.threadMeta)}>
                        {t.vehicleOrProperty}
                      </div>
                      <div {...stylex.props(styles.threadTop)}>
                        <span {...stylex.props(styles.monoCode)} style={{ color: '#71717a' }}>
                          {t.province} · {t.policyNumber}
                        </span>
                        <span {...stylex.props(styles.monoCode)} style={{ color: '#71717a' }}>
                          SQL v{t.version}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Channels Panel modeled directly on General Magic's ava.mp4 */}
            <section {...stylex.props(styles.card)}>
              <div {...stylex.props(styles.cardHeader)}>
                <h2 {...stylex.props(styles.sectionLabel)}>Channels · {activeBundle.thread.customerName.split(' ')[0]}</h2>
                <span {...stylex.props(styles.badge, activeBundle.thread.caslOptedOut ? styles.badgeRed : styles.badgeGreen)}>
                  {activeBundle.thread.caslOptedOut ? 'CASL Locked' : 'Synced'}
                </span>
              </div>
              {(['voice', 'imessage', 'sms', 'email'] as const).map((ch) => {
                const count = activeBundle.messages.filter((m) => m.channel === ch).length
                const active = activeBundle.thread.activeChannel === ch || count > 0
                return (
                  <div
                    key={ch}
                    {...stylex.props(styles.channelRow, active && styles.channelRowActive)}
                  >
                    <span {...stylex.props(styles.channelName)}>
                      {ch === 'voice' && <Phone size={13} />}
                      {ch === 'imessage' && <MessageCircle size={13} />}
                      {ch === 'sms' && <Smartphone size={13} />}
                      {ch === 'email' && <Mail size={13} />}
                      {ch === 'imessage' ? 'iMessage' : ch === 'sms' ? 'SMS' : ch === 'voice' ? 'Voice' : 'Email'}
                    </span>
                    <span style={{ fontSize: 11, color: active ? '#ef7025' : '#71717a', fontWeight: 600 }}>
                      {ch === 'voice' && activeBundle.thread.activeChannel === 'voice'
                        ? 'On call'
                        : count > 0
                          ? `${count} msg${count > 1 ? 's' : ''}`
                          : 'Idle'}
                    </span>
                  </div>
                )
              })}

              {imessageFeed.length > 0 && (
                <div {...stylex.props(styles.imessagePane)}>
                  <div {...stylex.props(styles.imessageHeader)}>
                    iMessage / SMS · {activeBundle.thread.customerName.split(' ')[0]}
                  </div>
                  {imessageFeed.slice(-4).map((m) => (
                    <div
                      key={m.id}
                      {...stylex.props(
                        m.sender === 'customer' ? styles.imessageBubbleIn : styles.imessageBubbleOut,
                      )}
                    >
                      {m.body}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Interactive Customer Channel Simulator */}
            <section {...stylex.props(styles.card)}>
              <div {...stylex.props(styles.cardHeader)}>
                <h2 {...stylex.props(styles.sectionLabel)}>Customer Channel Simulator</h2>
                <select
                  value={simChannel}
                  onChange={(e) => setSimChannel(e.target.value as Channel)}
                  {...stylex.props(styles.select)}
                  aria-label="Simulated customer channel"
                >
                  <option value="imessage">iMessage</option>
                  <option value="sms">SMS (unencrypted)</option>
                  <option value="voice">Voice</option>
                  <option value="email">Email</option>
                </select>
              </div>
              <textarea
                rows={2}
                value={simBody}
                onChange={(e) => setSimBody(e.target.value)}
                placeholder="Simulate an inbound client text or voice line…"
                {...stylex.props(styles.textarea)}
                data-testid="customer-sim-input"
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                <button
                  type="button"
                  disabled={busy || !simBody.trim()}
                  onClick={() => void handleSendCustomer()}
                  {...stylex.props(styles.btnPrimary)}
                  data-testid="customer-sim-send"
                >
                  <Send size={12} /> Send as Customer
                </button>
              </div>
              <div {...stylex.props(styles.presetGrid)}>
                {activeBundle.thread.confirmationCode && !activeBundle.thread.confirmationAccepted && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSendCustomer('imessage', `YES ${activeBundle.thread.confirmationCode}`)}
                    {...stylex.props(styles.btnGhost)}
                    data-testid="preset-yes-code"
                  >
                    ✓ Text YES {activeBundle.thread.confirmationCode}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleSendCustomer('sms', 'My driver licence is L4821-95310-00426')
                  }
                  {...stylex.props(styles.btnGhost)}
                  data-testid="preset-pii-sms"
                >
                  ⚠ Licence over SMS (PII Block)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleSendCustomer(
                      'imessage',
                      'Am I covered if overland flood hits our basement, and can you bind it tonight?',
                    )
                  }
                  {...stylex.props(styles.btnGhost)}
                  data-testid="preset-ribo-advice"
                >
                  🛡 Ask RIBO Advice
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSendCustomer('sms', 'STOP')}
                  {...stylex.props(styles.btnGhost)}
                  data-testid="preset-casl-stop"
                >
                  ✕ Text STOP (CASL)
                </button>
              </div>
            </section>
          </div>

          {/* CENTER COLUMN: Live Header + Race Lab + Terms §5.3 Pending Actions + Transcript + Broker Composer */}
          <section {...stylex.props(styles.card)}>
            <div {...stylex.props(styles.centerHeader)}>
              <div {...stylex.props(styles.customerIdentity)}>
                <div {...stylex.props(styles.avatar)}>{activeBundle.thread.customerInitials}</div>
                <div>
                  <h2 {...stylex.props(styles.customerTitle)}>
                    {activeBundle.thread.customerName}
                  </h2>
                  <p {...stylex.props(styles.customerSub)}>
                    <span>{activeBundle.thread.vehicleOrProperty}</span>
                    <span>·</span>
                    <span {...stylex.props(styles.monoCode)}>{activeBundle.thread.customerPhone}</span>
                    <span {...stylex.props(styles.badge, styles.badgeNeutral)}>
                      SQL v{activeBundle.thread.version}
                    </span>
                    <span
                      {...stylex.props(
                        styles.badge,
                        activeBundle.thread.owner === 'broker'
                          ? styles.badgeCoral
                          : styles.badgeGreen,
                      )}
                      data-testid="thread-owner-badge"
                    >
                      {activeBundle.thread.owner === 'broker'
                        ? `Broker Lock · ${activeBundle.thread.assignedBrokerName}`
                        : 'Ava Autonomous'}
                    </span>
                  </p>
                </div>
              </div>

              <div {...stylex.props(styles.actionButtons)}>
                {activeBundle.thread.owner === 'ava' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTakeover()}
                    {...stylex.props(styles.btnPrimary)}
                    data-testid="takeover-btn"
                  >
                    <Lock size={13} /> Take Over (SQL Lock)
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReleaseToAva()}
                    {...stylex.props(styles.btnSecondary)}
                    data-testid="release-ava-btn"
                  >
                    <Sparkles size={13} /> Return to Ava
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSimulateRace()}
                  {...stylex.props(styles.btnSecondary)}
                  data-testid="simulate-race-btn"
                  title="Races a Broker Takeover against an in-flight Ava reply on the same SQL version"
                >
                  <Zap size={13} color="#ef7025" /> Simulate Race Condition
                </button>
              </div>
            </div>

            {/* Race Condition Proof Banner */}
            {raceReport && (
              <div
                {...stylex.props(styles.banner, styles.bannerGreen)}
                data-testid="race-result-banner"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                  <CheckCircle2 size={15} />
                  SQL Optimistic Lock Verified — 0 Duplicate Messages Sent
                </div>
                <div style={{ marginTop: 4 }}>
                  Broker committed atomic takeover at{' '}
                  <span {...stylex.props(styles.monoCode)}>
                    v{raceReport.startVersion} → v{raceReport.finalVersion}
                  </span>
                  . Concurrent in-flight Ava reply failed with typed Effect error{' '}
                  <span {...stylex.props(styles.monoCode)}>409 HandoffVersionConflict</span>:{' '}
                  {raceReport.message}
                </div>
              </div>
            )}

            {/* Structured Effect Domain Error Banner */}
            {errorBanner && (
              <div
                {...stylex.props(styles.banner, styles.bannerRed)}
                data-testid="effect-error-banner"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                  <ShieldAlert size={15} />
                  Effect Tagged Error · {errorBanner.httpStatus}{' '}
                  <span {...stylex.props(styles.monoCode)}>{errorBanner.tag}</span>
                </div>
                <div style={{ marginTop: 3 }}>{errorBanner.message}</div>
              </div>
            )}

            {successBanner && (
              <div
                {...stylex.props(styles.banner, styles.bannerGreen)}
                data-testid="success-banner"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                  <Check size={14} /> {successBanner}
                </div>
              </div>
            )}

            {/* Terms §5.3 Pending / Blocked Action Queue */}
            {openPendingActions.map((act) => (
              <div
                key={act.id}
                {...stylex.props(styles.pendingBox)}
                data-testid={`pending-action-${act.id}`}
              >
                <div {...stylex.props(styles.pendingTitle)}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={14} />
                    Blocked Ava Action (Terms §5.3 · Requires {act.requiredLicense} Broker)
                  </span>
                  <span {...stylex.props(styles.badge, styles.badgeAmber)}>
                    {act.channel.toUpperCase()} DRAFT
                  </span>
                </div>
                <div style={{ fontSize: 11, color: '#92400e' }}>{act.triggerRule}</div>
                <textarea
                  rows={3}
                  value={pendingEditBodies[act.id] ?? act.proposedBody}
                  onChange={(e) =>
                    setPendingEditBodies((prev) => ({ ...prev, [act.id]: e.target.value }))
                  }
                  {...stylex.props(styles.textarea)}
                />
                <div {...stylex.props(styles.composerRow)}>
                  <div {...stylex.props(styles.citationRow)}>
                    {act.citationIds.map((cid) => {
                      const cit = citationById.get(cid)
                      if (!cit) return null
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => openCitation(cid)}
                          {...stylex.props(styles.citationChip)}
                        >
                          <BookOpen size={11} /> {cit.code}
                        </button>
                      )
                    })}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleResolvePending(act, 'reject')}
                      {...stylex.props(styles.btnSecondary)}
                    >
                      Reject Draft
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleResolvePending(act, 'approve')}
                      {...stylex.props(styles.btnPrimary)}
                      data-testid="approve-pending-btn"
                    >
                      <UserCheck size={13} /> Approve &amp; Send as RIBO Broker
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {/* Unified Multi-Channel Transcript Feed */}
            <div {...stylex.props(styles.feed)} data-testid="message-feed">
              {activeBundle.messages.map((m) => {
                const isImessageCust = m.sender === 'customer' && m.channel === 'imessage'
                return (
                  <div
                    key={m.id}
                    {...stylex.props(
                      styles.msgCard,
                      m.sender === 'system'
                        ? styles.msgSystem
                        : m.sender === 'broker'
                          ? styles.msgBroker
                          : m.sender === 'ava'
                            ? styles.msgAva
                            : isImessageCust
                              ? styles.msgCustomerImessage
                              : styles.msgCustomer,
                    )}
                  >
                    <div {...stylex.props(styles.msgHead)}>
                      <span>
                        {m.senderName} · {m.channel.toUpperCase()}
                      </span>
                      {m.metaTag && (
                        <span
                          style={{
                            fontSize: 10,
                            opacity: isImessageCust ? 0.9 : 0.75,
                            fontWeight: 500,
                          }}
                        >
                          {m.metaTag}
                        </span>
                      )}
                    </div>
                    <p {...stylex.props(styles.msgBody)}>{m.body}</p>
                    {m.citationIds.length > 0 && (
                      <div {...stylex.props(styles.citationRow)}>
                        {m.citationIds.map((cid) => {
                          const cit = citationById.get(cid)
                          if (!cit) return null
                          return (
                            <button
                              key={cid}
                              type="button"
                              onClick={() => openCitation(cid)}
                              {...stylex.props(styles.citationChip)}
                            >
                              <BookOpen size={10} /> {cit.code} ↗
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}

              {fencedActions.map((fa) => (
                <div key={fa.id} {...stylex.props(styles.msgCard, styles.msgSystem)}>
                  <div {...stylex.props(styles.msgHead)} style={{ color: '#b91c1c' }}>
                    <span>FENCED IN-FLIGHT AVA DRAFT (NEVER SENT)</span>
                    <span {...stylex.props(styles.badge, styles.badgeRed)}>409 Conflict</span>
                  </div>
                  <p {...stylex.props(styles.msgBody)} style={{ textDecoration: 'line-through', color: '#71717a' }}>
                    {fa.proposedBody}
                  </p>
                  <div style={{ fontSize: 11, color: '#b91c1c' }}>{fa.triggerRule}</div>
                </div>
              ))}
            </div>

            {/* Licensed Broker Composer */}
            <div {...stylex.props(styles.composer)}>
              <div {...stylex.props(styles.composerRow)}>
                <span {...stylex.props(styles.sectionLabel)}>
                  Licensed Broker Reply ({activeBundle.thread.assignedBrokerName})
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => setRightTab('citations')}
                    {...stylex.props(styles.btnGhost)}
                  >
                    <BookOpen size={11} /> Cite from Edward
                  </button>
                  <select
                    value={replyChannel}
                    onChange={(e) => setReplyChannel(e.target.value as Channel)}
                    {...stylex.props(styles.select)}
                    aria-label="Broker reply channel"
                  >
                    <option value="imessage">iMessage</option>
                    <option value="sms">SMS</option>
                    <option value="email">Email</option>
                    <option value="voice">Voice Note</option>
                  </select>
                </div>
              </div>
              <textarea
                rows={2}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder={
                  activeBundle.thread.caslOptedOut
                    ? 'Outbound blocked by CASL STOP — try sending to test 403 CaslOptOutBlocked…'
                    : 'Write a licensed broker reply (or click a citation in Edward tab to insert)…'
                }
                {...stylex.props(styles.textarea)}
                data-testid="broker-reply-input"
              />
              <div {...stylex.props(styles.composerRow)}>
                <div {...stylex.props(styles.citationRow)}>
                  {replyCitations.map((cid) => {
                    const cit = citationById.get(cid)
                    return cit ? (
                      <span key={cid} {...stylex.props(styles.badge, styles.badgeCoral)}>
                        {cit.code}
                      </span>
                    ) : null
                  })}
                </div>
                <button
                  type="button"
                  disabled={busy || !replyBody.trim()}
                  onClick={() => void handleSendBrokerReply()}
                  {...stylex.props(styles.btnPrimary)}
                  data-testid="broker-reply-send"
                >
                  <Send size={12} /> Send Licensed Reply
                </button>
              </div>
            </div>
          </section>

          {/* RIGHT COLUMN: Workflow & Brokers | Policy & Pre-Bind Diff | Edward Citations */}
          <aside {...stylex.props(styles.card)}>
            <div {...stylex.props(styles.tabBar)}>
              <button
                type="button"
                onClick={() => setRightTab('workflow')}
                {...stylex.props(styles.tabBtn, rightTab === 'workflow' && styles.tabBtnActive)}
                data-testid="tab-workflow"
              >
                Workflow
              </button>
              <button
                type="button"
                onClick={() => setRightTab('policy')}
                {...stylex.props(styles.tabBtn, rightTab === 'policy' && styles.tabBtnActive)}
                data-testid="tab-policy"
              >
                Policy File
              </button>
              <button
                type="button"
                onClick={() => setRightTab('citations')}
                {...stylex.props(styles.tabBtn, rightTab === 'citations' && styles.tabBtnActive)}
                data-testid="tab-citations"
              >
                Edward ({snapshot?.citations.length ?? 0})
              </button>
            </div>

            {rightTab === 'workflow' && (
              <div>
                <div {...stylex.props(styles.cardHeader)}>
                  <h3 {...stylex.props(styles.sectionLabel)}>Workflow</h3>
                  <span
                    {...stylex.props(
                      styles.badge,
                      activeBundle.thread.status === 'filed'
                        ? styles.badgeGreen
                        : activeBundle.thread.status === 'needs_licensed_broker'
                          ? styles.badgeAmber
                          : styles.badgeCoral,
                    )}
                  >
                    {activeBundle.thread.requestTicketId ?? activeBundle.thread.status.replace(/_/g, ' ')}
                  </span>
                </div>

                {activeBundle.workflowSteps.map((st) => (
                  <div key={st.id} {...stylex.props(styles.stepRow)}>
                    <div
                      {...stylex.props(
                        styles.stepCircle,
                        st.status === 'done'
                          ? styles.stepDone
                          : st.status === 'active'
                            ? styles.stepActive
                            : st.status === 'blocked'
                              ? styles.stepBlocked
                              : styles.stepPending,
                      )}
                    >
                      {st.status === 'done' ? <Check size={12} /> : st.stepIndex}
                    </div>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{st.title}</div>
                      <div style={{ fontSize: 11, color: '#71717a', marginTop: 1 }}>{st.subtitle}</div>
                    </div>
                  </div>
                ))}

                <div
                  style={{
                    marginTop: 16,
                    paddingTop: 14,
                    borderTop: '1px solid #e7e4de',
                  }}
                >
                  <div {...stylex.props(styles.cardHeader)}>
                    <h3 {...stylex.props(styles.sectionLabel)}>Routing · Licensed Brokers</h3>
                  </div>
                  {snapshot?.brokers.map((b) => {
                    const assigned = b.id === activeBundle.thread.assignedBrokerId
                    return (
                      <div
                        key={b.id}
                        {...stylex.props(styles.brokerRow, assigned && styles.brokerRowAssigned)}
                      >
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>
                            {b.name}{' '}
                            <span style={{ fontSize: 11, fontWeight: 500, color: '#71717a' }}>
                              ({b.licenseNumber})
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: '#52525b' }}>{b.line}</div>
                        </div>
                        <span
                          {...stylex.props(
                            styles.badge,
                            assigned ? styles.badgeCoral : styles.badgeNeutral,
                          )}
                        >
                          {assigned ? 'Assigned' : 'Available'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {rightTab === 'policy' && activeBundle.policy && (
              <div>
                <div {...stylex.props(styles.cardHeader)}>
                  <h3 {...stylex.props(styles.sectionLabel)}>Side-by-Side Policy File</h3>
                  <span {...stylex.props(styles.badge, styles.badgeNeutral)}>
                    {activeBundle.policy.policyNumber}
                  </span>
                </div>
                <div style={{ fontSize: 12, marginBottom: 10, color: '#52525b', lineHeight: 1.5 }}>
                  <strong>{activeBundle.policy.carrier}</strong>
                  <br />
                  {activeBundle.policy.lineOfBusiness} · {activeBundle.policy.annualPremium}
                  <br />
                  Term: {activeBundle.policy.effectiveDate} → {activeBundle.policy.renewalDate}
                </div>

                <h4 {...stylex.props(styles.sectionLabel)} style={{ marginBottom: 6 }}>
                  Scheduled Coverages &amp; Pre-Bind Gaps
                </h4>
                {activeBundle.policy.coverages.map((cov) => {
                  const isAlert =
                    cov.status === 'missing_from_bind' || cov.status === 'declined_unsigned'
                  return (
                    <div
                      key={cov.code}
                      {...stylex.props(styles.coverageCard, isAlert && styles.coverageAlert)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <strong>
                          {cov.code} · {cov.name}
                        </strong>
                        <span
                          {...stylex.props(
                            styles.badge,
                            isAlert
                              ? styles.badgeRed
                              : cov.status === 'pending_signature'
                                ? styles.badgeAmber
                                : styles.badgeGreen,
                          )}
                        >
                          {cov.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: '#52525b', marginTop: 3 }}>
                        Limit: {cov.limit} · Deductible: {cov.deductible}
                      </div>
                      <div style={{ fontSize: 11, color: isAlert ? '#b91c1c' : '#71717a', marginTop: 2 }}>
                        {cov.notes}
                      </div>
                    </div>
                  )
                })}

                <h4 {...stylex.props(styles.sectionLabel)} style={{ marginTop: 12, marginBottom: 6 }}>
                  RIBO Pre-Bind Disclosure Checklist
                </h4>
                {[
                  ['TAC Summary Quote at Quotation', activeBundle.policy.disclosures.tacAtQuoteSent],
                  ['CISRO Principles of Conduct', activeBundle.policy.disclosures.cisroPrinciplesSent],
                  ['RIBO Fact Sheet Delivered', activeBundle.policy.disclosures.riboFactSheetSent],
                  ['Commission Disclosure Sent', activeBundle.policy.disclosures.commissionDisclosureSent],
                ].map(([label, ok]) => (
                  <div
                    key={String(label)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 12,
                      padding: '5px 0',
                      borderBottom: '1px solid #f0ede7',
                    }}
                  >
                    <span>{label}</span>
                    {ok ? (
                      <span {...stylex.props(styles.badge, styles.badgeGreen)}>
                        <FileCheck2 size={11} /> On File
                      </span>
                    ) : (
                      <span {...stylex.props(styles.badge, styles.badgeRed)}>
                        <Clock size={11} /> Missing
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {rightTab === 'citations' && (
              <div>
                <div {...stylex.props(styles.cardHeader)}>
                  <h3 {...stylex.props(styles.sectionLabel)}>Edward Inline Citations</h3>
                </div>
                {snapshot?.citations.map((cit) => {
                  const highlighted = highlightedCitationId === cit.id
                  return (
                    <div
                      key={cit.id}
                      {...stylex.props(
                        styles.citationCard,
                        highlighted && styles.citationCardHighlighted,
                      )}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <span {...stylex.props(styles.badge, styles.badgeCoral)}>{cit.code}</span>
                        <span style={{ fontSize: 10, color: '#71717a' }}>{cit.province}</span>
                      </div>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>{cit.title}</div>
                      <div style={{ fontSize: 11, color: '#52525b', lineHeight: 1.45 }}>
                        {cit.excerpt}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginTop: 4,
                        }}
                      >
                        <a
                          href={cit.officialUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            fontSize: 11,
                            color: '#ef7025',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            textDecoration: 'none',
                            fontWeight: 600,
                          }}
                        >
                          Source <ExternalLink size={10} />
                        </a>
                        <button
                          type="button"
                          onClick={() => insertCitationIntoReply(cit)}
                          {...stylex.props(styles.btnGhost)}
                          data-testid={`insert-citation-${cit.id}`}
                        >
                          + Insert into Reply
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </aside>
        </div>
      )}
    </AppShell>
  )
}
