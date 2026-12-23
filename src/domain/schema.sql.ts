export const SCHEMA_STATEMENTS: ReadonlyArray<string> = [
  `CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    customer_name TEXT NOT NULL,
    customer_initials TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    province TEXT NOT NULL,
    policy_number TEXT NOT NULL,
    vehicle_or_property TEXT NOT NULL,
    active_channel TEXT NOT NULL,
    owner TEXT NOT NULL,
    assigned_broker_id TEXT NOT NULL,
    assigned_broker_name TEXT NOT NULL,
    assigned_broker_line TEXT NOT NULL,
    status TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    casl_opted_out INTEGER NOT NULL DEFAULT 0,
    casl_opted_out_at TEXT,
    identity_verified INTEGER NOT NULL DEFAULT 0,
    confirmation_code TEXT,
    confirmation_accepted INTEGER NOT NULL DEFAULT 0,
    request_ticket_id TEXT,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    sender TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    body TEXT NOT NULL,
    meta_tag TEXT,
    pii_redacted INTEGER NOT NULL DEFAULT 0,
    citation_ids_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, created_at)`,

  `CREATE TABLE IF NOT EXISTS workflow_steps (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    step_index INTEGER NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    status TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_workflow_thread ON workflow_steps(thread_id, step_index)`,

  `CREATE TABLE IF NOT EXISTS pending_actions (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    action_type TEXT NOT NULL,
    channel TEXT NOT NULL,
    proposed_body TEXT NOT NULL,
    trigger_rule TEXT NOT NULL,
    required_license TEXT NOT NULL,
    citation_ids_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL,
    resolved_by TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT
  )`,

  `CREATE INDEX IF NOT EXISTS idx_pending_thread ON pending_actions(thread_id, created_at)`,

  `CREATE TABLE IF NOT EXISTS policies (
    policy_number TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    carrier TEXT NOT NULL,
    line_of_business TEXT NOT NULL,
    province TEXT NOT NULL,
    effective_date TEXT NOT NULL,
    renewal_date TEXT NOT NULL,
    annual_premium TEXT NOT NULL,
    coverages_json TEXT NOT NULL,
    disclosures_json TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS compliance_audits (
    id TEXT PRIMARY KEY,
    thread_id TEXT,
    filename TEXT NOT NULL,
    province TEXT NOT NULL,
    broker_name TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    channel TEXT NOT NULL,
    message_count INTEGER NOT NULL,
    overall_score INTEGER NOT NULL,
    status TEXT NOT NULL,
    zero_tolerance_count INTEGER NOT NULL DEFAULT 0,
    l1_score INTEGER NOT NULL,
    l2_score INTEGER NOT NULL,
    l3_score INTEGER NOT NULL,
    l4_score INTEGER NOT NULL,
    l5_score INTEGER NOT NULL,
    l6_score INTEGER NOT NULL,
    turns_json TEXT NOT NULL,
    promise_diffs_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS compliance_flags (
    id TEXT PRIMARY KEY,
    audit_id TEXT NOT NULL,
    turn_index INTEGER NOT NULL,
    lens TEXT NOT NULL,
    category TEXT NOT NULL,
    severity TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    broker_said TEXT NOT NULL,
    peter_would_have_said TEXT NOT NULL,
    citation_id TEXT NOT NULL,
    status TEXT NOT NULL,
    resolution_note TEXT,
    resolved_by TEXT,
    resolved_at TEXT
  )`,

  `CREATE INDEX IF NOT EXISTS idx_flags_audit ON compliance_flags(audit_id)`,

  `CREATE TABLE IF NOT EXISTS audit_events (
    id TEXT PRIMARY KEY,
    thread_id TEXT,
    actor_type TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    event_type TEXT NOT NULL,
    rpc_procedure TEXT NOT NULL,
    version_before INTEGER,
    version_after INTEGER,
    outcome TEXT NOT NULL,
    error_tag TEXT,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_audit_events_created ON audit_events(created_at DESC)`,
]
