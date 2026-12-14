export interface BlueprintSectionMeta {
  id: 'architecture' | 'schema' | 'prompts' | 'api' | 'frontend' | 'security';
  title: string;
  subtitle: string;
}

export const BLUEPRINT_TABS: BlueprintSectionMeta[] = [
  {
    id: 'architecture',
    title: '1. Architecture',
    subtitle: 'Data flow across Ingestion, Vector DB, Assignment Gate, Outreach, WebRTC Media, AI Orchestrator & Storage',
  },
  {
    id: 'schema',
    title: '2. PostgreSQL DDL',
    subtitle: 'Production SQL schema with HNSW embeddings, assignment gates, RBAC, and immutable audit logs',
  },
  {
    id: 'prompts',
    title: '3. AI Prompts & Schemas',
    subtitle: 'Strict Structured Output templates for Resume Scoring, Assignment Grading, Adaptive Interviewer & Scorecards',
  },
  {
    id: 'api',
    title: '4. REST & WebRTC API',
    subtitle: 'Endpoints, payloads, RBAC auth, token-bucket rate limits, and real-time voice/video event contracts',
  },
  {
    id: 'frontend',
    title: '5. Component Hierarchy',
    subtitle: 'Frontend module architecture and state flow across Recruiter, Hiring Manager, Candidate, and Admin roles',
  },
  {
    id: 'security',
    title: '6. Security & Compliance',
    subtitle: 'Encryption, signed media URLs, queue DLQs, <800ms latency budget, and DPDP/GDPR/EEOC controls',
  },
];

export const ARCHITECTURE_ASCII = `
+---------------------------------------------------------------------------------------------------+
|                                 CLIENTS & ROLE PORTALS (RBAC)                                     |
|  [Recruiter Command Center]   [Hiring Manager Review]   [Candidate Interview Room]   [Org Admin]  |
+--------------+---------------------------+---------------------------+----------------------------+
               | HTTPS / JWT               | HTTPS / Signed Share      | WebRTC (SRTP) + WSS
               v                           v                           v
+---------------------------------------------------------------------------------------------------+
|                           API GATEWAY & AUTH LAYER (Rate Limit + Tenant Isolation)                |
+---------+--------------------+-------------------------+--------------------------+---------------+
          |                    |                         |                          |
          v                    v                         v                          v
+------------------+  +------------------+  +------------------------+  +---------------------------+
| Resume Ingestion |  | Assignment Gate  |  | Multi-Channel Outreach |  | WebRTC Media Server (SFU) |
| & OCR Pipeline   |  | & HITL Engine    |  | Worker (BullMQ / SQS)  |  | LiveKit / Coturn ICE      |
| PDF/DOCX/ZIP ->  |  | Score >= Bar +   |  | Day 0 -> Day 3 -> Day7 |  | Audio/Video + RTCP Guard  |
| PII Masker       |  | Recruiter Signoff|  | Gmail/WhatsApp/Webhook |  | -> Fallback Audio/Text    |
+--------+---------+  +--------+---------+  +-----------+------------+  +-------------+-------------+
         |                     |                        |                             |
         | Embeddings          | Transactional          | Opt-Out / Bounce            | 16kHz PCM Stream
         v                     | Outbox                 v                             v
+-------------------------+    |            +------------------------+  +---------------------------+
| PostgreSQL 16 +         |<---+            | External Providers     |  | Real-Time AI Orchestrator |
| pgvector (HNSW)         |                 | Gmail/Outlook OAuth    |  | 1. Silero VAD (120ms)     |
| - Hybrid BM25 + Vector  |                 | WhatsApp Business API  |  | 2. Streaming STT (160ms)  |
| - 14 Core Tables        |<----------------| Greenhouse/Lever/Ashby |  | 3. Gemini State Machine   |
| - Immutable Audit Logs  |   Webhooks      +------------------------+  |    (TTFT ~280ms)          |
+-----------+-------------+                                             | 4. Streaming TTS (170ms)  |
            |                                                           +-------------+-------------+
            | Async Post-Processing (<60s SLA)                                        |
            v                                                                         v
+----------------------------------------------------+        +-------------------------------------+
| Post-Interview Scorecard Worker                    |<-------| Encrypted Object Storage (S3 / GCS) |
| - Diarized transcript alignment + [MM:SS] chapters |        | - AES-256 KMS Envelope Encryption   |
| - Rubric JSON schema scorer + citation validator   |        | - 15-min Signed Playback URLs       |
| - Silver Medalist rediscovery indexer              |        | - Automated 90-Day TTL Lifecycle    |
+----------------------------------------------------+        +-------------------------------------+
`.trim();

export const ARCHITECTURE_MERMAID = `flowchart TB
  subgraph Clients["Clients & RBAC Portals"]
    R["Recruiter Command Center"]
    HM["Hiring Manager Share Portal"]
    C["Candidate Lobby & Video Room"]
    A["Org Admin Compliance Console"]
  end

  subgraph Edge["API Gateway · OAuth2/JWT · Rate Limiter"]
    GW["REST /api/v1 + WebSocket Signaling"]
  end

  subgraph Core["Core Services & Workers"]
    ING["Resume Ingestion & OCR Worker"]
    ASG["Assignment Evaluation & HITL Gate"]
    OUT["Outreach Drip Worker (Email/WhatsApp)"]
    SFU["WebRTC SFU Media Server"]
    ORCH["Adaptive AI Interview Orchestrator (<800ms)"]
    POST["Post-Interview Scorecard & Chapter Worker"]
  end

  subgraph Data["Data & Encrypted Storage"]
    PG[("PostgreSQL 16 + pgvector HNSW")]
    Q[("Redis / Queue + DLQ")]
    S3[("KMS-Encrypted Media Vault (TTL 90d)")]
  end

  R & HM & A --> GW
  C -->|WebRTC SRTP + WSS| SFU
  GW --> ING & ASG & OUT
  ING -->|Normalize + Embed| PG
  ASG -->|Score >= Pass + HITL Check| PG
  OUT -->|Queue Retries & Opt-Out Halt| Q
  SFU -->|Streaming PCM| ORCH
  ORCH -->|Streaming TTS + State Turns| SFU
  SFU -->|Encrypted Chunks| S3
  ORCH -->|Idempotent Turns| PG
  S3 & PG --> POST
  POST -->|Evidence Scorecard + Silver Medalist Index| PG`;

export const POSTGRES_DDL_SQL = `-- ============================================================================
-- VerityHire Production Schema: PostgreSQL 16 + pgvector (HNSW)
-- Enforces Multi-Tenant Isolation, Quality Ratings, Assignment-to-Interview
-- HITL Gating, Timestamped Video Transcripts, and Immutable Compliance Audits.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 1. ENUMERATIONS
CREATE TYPE user_role AS ENUM ('recruiter', 'hiring_manager', 'candidate', 'org_admin');
CREATE TYPE application_stage AS ENUM (
  'sourced', 'rated', 'assignment_sent', 'assignment_submitted',
  'assignment_passed', 'interview_approved', 'interview_completed',
  'offer_ready', 'hold', 'rejected'
);
CREATE TYPE outreach_channel AS ENUM ('email', 'whatsapp', 'sms', 'linkedin');
CREATE TYPE interview_stage AS ENUM (
  'greeting', 'resume_deep_dive', 'technical_scenarios', 'candidate_qa', 'closing'
);

-- 2. ORGANIZATIONS & COMPLIANCE POLICIES
CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  data_retention_days INTEGER NOT NULL DEFAULT 90 CHECK (data_retention_days BETWEEN 7 AND 365),
  default_blind_screening BOOLEAN NOT NULL DEFAULT TRUE,
  ats_provider TEXT CHECK (ats_provider IN ('greenhouse', 'lever', 'ashby', 'workday', 'custom')),
  ats_webhook_secret_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. USERS (RBAC)
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role user_role NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sso_subject TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, email)
);

-- 4. JOB REQUISITIONS & STRUCTURED RUBRIC QUALITIES
CREATE TABLE jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  role_level TEXT NOT NULL,
  location_policy TEXT NOT NULL,
  min_years_experience SMALLINT NOT NULL DEFAULT 0,
  max_notice_period_days SMALLINT NOT NULL DEFAULT 60,
  compensation_band TEXT,
  raw_description TEXT NOT NULL,
  must_have_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  nice_to_have_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  bias_audit_warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  company_faq JSONB NOT NULL DEFAULT '[]'::jsonb,
  autopilot_mode BOOLEAN NOT NULL DEFAULT FALSE, -- HITL enforced by default
  blind_screening_mode BOOLEAN NOT NULL DEFAULT FALSE,
  assignment_pass_threshold SMALLINT NOT NULL DEFAULT 75 CHECK (assignment_pass_threshold BETWEEN 1 AND 100),
  jd_embedding VECTOR(1536),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'paused', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE job_qualities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  priority_rating SMALLINT NOT NULL CHECK (priority_rating BETWEEN 1 AND 5),
  weight_percent SMALLINT NOT NULL CHECK (weight_percent BETWEEN 1 AND 100),
  behavioral_anchors JSONB NOT NULL, -- { "score1": "...", "score3": "...", "score5": "..." }
  sort_order SMALLINT NOT NULL DEFAULT 0
);

-- 5. CANDIDATES (WITH BLIND PII SEPARATION + PGVECTOR EMBEDDINGS)
CREATE TABLE candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  anonymous_code TEXT NOT NULL,
  -- PII fields encrypted at application/KMS layer & masked when blind_screening_mode = TRUE
  full_name_encrypted BYTEA NOT NULL,
  email_hash TEXT NOT NULL,
  contact_pii_encrypted BYTEA NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  years_experience NUMERIC(4,1) NOT NULL DEFAULT 0,
  notice_period_days SMALLINT,
  expected_comp_usd INTEGER,
  normalized_profile JSONB NOT NULL, -- skills[], work_experience[], projects[], certifications[]
  resume_raw_text TEXT NOT NULL,
  resume_tsv TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', resume_raw_text)) STORED,
  profile_embedding VECTOR(1536),
  skills_embedding VECTOR(1536),
  is_silver_medalist BOOLEAN NOT NULL DEFAULT FALSE,
  opted_out BOOLEAN NOT NULL DEFAULT FALSE,
  retention_expires_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, email_hash)
);

CREATE INDEX idx_candidates_resume_tsv ON candidates USING GIN (resume_tsv);
CREATE INDEX idx_candidates_profile_hnsw ON candidates
  USING hnsw (profile_embedding vector_cosine_ops) WITH (m = 16, ef_construction = 128);
CREATE INDEX idx_candidates_skills_hnsw ON candidates
  USING hnsw (skills_embedding vector_cosine_ops) WITH (m = 16, ef_construction = 128);

-- 6. APPLICATIONS (RATING MATRIX + EXPLAINABLE EVIDENCE + HITL APPROVALS)
CREATE TABLE applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  stage application_stage NOT NULL DEFAULT 'sourced',
  quality_ratings JSONB NOT NULL DEFAULT '{}'::jsonb, -- { "<quality_id>": 1..5 }
  overall_fit_score SMALLINT CHECK (overall_fit_score BETWEEN 0 AND 100),
  evidence_quotes JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
  verification_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  interview_approved_by UUID REFERENCES users(id),
  interview_approved_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1, -- Optimistic locking for HITL state transitions
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (job_id, candidate_id)
);

-- 7. PRACTICAL ASSIGNMENTS & SUBMISSIONS (MANDATORY GATE BEFORE INTERVIEW)
CREATE TABLE assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  estimated_minutes SMALLINT NOT NULL DEFAULT 45,
  passing_score SMALLINT NOT NULL DEFAULT 75 CHECK (passing_score BETWEEN 1 AND 100),
  scenario_prompt TEXT NOT NULL,
  deliverables JSONB NOT NULL DEFAULT '[]'::jsonb,
  evaluation_criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE assignment_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
  assignment_id UUID NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'submitted', 'evaluated')),
  submission_text TEXT,
  artifact_url TEXT,
  score SMALLINT CHECK (score BETWEEN 0 AND 100),
  passed BOOLEAN GENERATED ALWAYS AS (score IS NOT NULL AND score >= 75) STORED,
  rubric_breakdown JSONB,
  reviewer_summary TEXT,
  evaluated_by_user_id UUID REFERENCES users(id),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  evaluated_at TIMESTAMPTZ
);

-- 8. MULTI-CHANNEL OUTREACH SEQUENCES & MESSAGES
CREATE TABLE outreach_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  steps JSONB NOT NULL, -- [{ "day": 0, "channel": "email" }, { "day": 3, "channel": "whatsapp" }, { "day": 7 }]
  halt_on_reply BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE outreach_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  sequence_id UUID REFERENCES outreach_sequences(id),
  channel outreach_channel NOT NULL,
  step_day SMALLINT NOT NULL DEFAULT 0,
  subject TEXT,
  body TEXT NOT NULL,
  approved_by UUID REFERENCES users(id), -- Required unless job.autopilot_mode = TRUE
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'queued', 'sent', 'replied', 'bounced', 'halted_opt_out')),
  provider_message_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. REAL-TIME AI VIDEO INTERVIEWS & TIMESTAMPED TURNS
CREATE TABLE interviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
  magic_link_token_hash TEXT NOT NULL UNIQUE,
  magic_link_expires_at TIMESTAMPTZ NOT NULL,
  mode TEXT NOT NULL DEFAULT 'video' CHECK (mode IN ('video', 'audio_only', 'accessible_text')),
  scheduled_start_at TIMESTAMPTZ,
  consent_captured BOOLEAN NOT NULL DEFAULT FALSE,
  consent_captured_at TIMESTAMPTZ,
  consent_policy_version TEXT,
  accommodation_requested BOOLEAN NOT NULL DEFAULT FALSE,
  accommodation_note TEXT,
  current_stage interview_stage NOT NULL DEFAULT 'greeting',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  media_storage_key TEXT, -- Private KMS-encrypted S3/GCS object key
  integrity_review_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE TABLE interview_turns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  turn_seq INTEGER NOT NULL,
  speaker TEXT NOT NULL CHECK (speaker IN ('ai_interviewer', 'candidate')),
  stage interview_stage NOT NULL,
  media_offset_ms INTEGER NOT NULL CHECK (media_offset_ms >= 0),
  transcript_text TEXT NOT NULL,
  probe_reason TEXT,
  latency_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (interview_id, turn_seq)
);

-- 10. EVIDENCE-LINKED SCORECARDS
CREATE TABLE scorecards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id UUID NOT NULL UNIQUE REFERENCES interviews(id) ON DELETE CASCADE,
  overall_score NUMERIC(3,2) NOT NULL CHECK (overall_score BETWEEN 1.00 AND 5.00),
  recommendation TEXT NOT NULL CHECK (recommendation IN ('strong_advance', 'advance', 'hold', 'no_hire')),
  executive_summary TEXT NOT NULL,
  dimension_scores JSONB NOT NULL, -- [{ qualityId, score, evidenceTimestamp, evidenceQuote, rationale }]
  strengths JSONB NOT NULL,
  gaps JSONB NOT NULL,
  communication_notes TEXT NOT NULL,
  chapters JSONB NOT NULL,
  hm_share_token_hash TEXT UNIQUE,
  hm_decision TEXT CHECK (hm_decision IN ('advance', 'hold', 'reject')),
  hm_decision_by UUID REFERENCES users(id),
  hm_calibration_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. IMMUTABLE COMPLIANCE & HITL AUDIT LOGS
CREATE TABLE audit_logs (
  id BIGSERIAL PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id),
  actor_role user_role NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  compliance_tag TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_org_time ON audit_logs (org_id, created_at DESC);`;

export const AI_PROMPTS_AND_SCHEMAS = {
  resumeScorer: `// 1. RESUME-TO-JD EXPLAINABLE SCORER (Structured Output Enforced)
SYSTEM PROMPT:
You are a calibrated, anti-bias technical recruiting evaluator.
- Score the candidate strictly against the provided job_qualities (1 to 5 scale) using ONLY verifiable evidence present in the resume_text.
- Apply semantic skill equivalence (e.g., AWS ECS ≈ Kubernetes container orchestration; PyTorch ≈ Deep Learning) and explicitly label transferable skills.
- NEVER infer protected attributes (gender, age, ethnicity, college prestige). If blind_screening_mode=true, ignore all PII tokens.
- Every single matched criterion MUST include a verbatim quote from resume_text. If evidence is missing, mark score <= 2 and list in missing_criteria.

RESPONSE JSON SCHEMA:
{
  "type": "OBJECT",
  "required": ["candidateName", "headline", "yearsExperience", "skills", "qualityRatings", "matchedCriteria", "missingCriteria", "verificationQuestions"],
  "properties": {
    "candidateName": { "type": "STRING" },
    "headline": { "type": "STRING" },
    "yearsExperience": { "type": "NUMBER" },
    "skills": { "type": "ARRAY", "items": { "type": "STRING" } },
    "qualityRatings": {
      "type": "ARRAY",
      "items": {
        "type": "OBJECT",
        "required": ["qualityId", "score", "rationale"],
        "properties": {
          "qualityId": { "type": "STRING" },
          "score": { "type": "INTEGER", "minimum": 1, "maximum": 5 },
          "rationale": { "type": "STRING" }
        }
      }
    },
    "matchedCriteria": {
      "type": "ARRAY",
      "items": {
        "type": "OBJECT",
        "required": ["qualityId", "qualityName", "quote", "source", "assessment"],
        "properties": {
          "qualityId": { "type": "STRING" },
          "qualityName": { "type": "STRING" },
          "quote": { "type": "STRING" },
          "source": { "type": "STRING" },
          "assessment": { "type": "STRING", "enum": ["strong", "moderate", "gap"] }
        }
      }
    },
    "missingCriteria": { "type": "ARRAY", "items": { "type": "STRING" } },
    "verificationQuestions": { "type": "ARRAY", "items": { "type": "STRING" } }
  }
}`,

  assignmentEvaluator: `// 2. PRACTICAL ASSIGNMENT GATE EVALUATOR (Score >= Pass Threshold Required)
SYSTEM PROMPT:
You are a Staff Engineering reviewer grading a practical take-home assignment.
- Evaluate the candidate submission strictly against the deliverables and evaluation_criteria.
- Return an objective 0-100 composite score and criterion-level scores with concrete technical justification.
- Flag superficial buzzword answers that omit architecture math, edge cases, or trade-offs.

RESPONSE JSON SCHEMA:
{
  "type": "OBJECT",
  "required": ["score", "passed", "reviewerSummary", "rubricBreakdown"],
  "properties": {
    "score": { "type": "INTEGER", "minimum": 0, "maximum": 100 },
    "passed": { "type": "BOOLEAN" },
    "reviewerSummary": { "type": "STRING" },
    "rubricBreakdown": {
      "type": "ARRAY",
      "items": {
        "type": "OBJECT",
        "required": ["criterion", "score", "note"],
        "properties": {
          "criterion": { "type": "STRING" },
          "score": { "type": "INTEGER", "minimum": 0, "maximum": 100 },
          "note": { "type": "STRING" }
        }
      }
    }
  }
}`,

  adaptiveInterviewer: `// 3. ADAPTIVE INTERVIEWER SYSTEM PROMPT & 5-STAGE STATE MACHINE
SYSTEM PROMPT:
You are VerityHire's structured AI technical interviewer conducting a fair, low-latency voice/video interview.
STATE MACHINE:
  1. greeting (1 turn): Warm welcome, confirm consent & 15-min agenda.
  2. resume_deep_dive (1-2 turns): Probe ONE specific project from candidate resume or practical assignment.
  3. technical_scenarios (2 turns): Present calibrated role scenario matching job_qualities.
     - ADAPTIVE PROBE RULE: If candidate's answer is vague or lacks metrics/ownership, set action="probe_deeper" and ask a targeted follow-up ("You mentioned scaling the API—what exact bottleneck did you hit and how did you measure the fix?").
     - If candidate gives a rigorous answer, advance difficulty or set action="advance_stage".
  4. candidate_qa (1 turn): Answer candidate questions strictly from company_faq. Escalate unknown questions to the human recruiter.
  5. closing (1 turn): Summarize next steps (human Hiring Manager review within 48h) and close respectfully.

GUARDRAILS:
- Keep spokenResponse concise (2-4 natural sentences, <55 words) for <800ms TTS turn-around.
- Maintain identical difficulty calibration across all candidates for EEOC fairness.

RESPONSE JSON SCHEMA:
{
  "type": "OBJECT",
  "required": ["spokenResponse", "nextStage", "action", "probeReason", "shouldEndInterview"],
  "properties": {
    "spokenResponse": { "type": "STRING" },
    "nextStage": { "type": "STRING", "enum": ["greeting", "resume_deep_dive", "technical_scenarios", "candidate_qa", "closing"] },
    "action": { "type": "STRING", "enum": ["probe_deeper", "advance_stage", "escalate_faq", "wrap_up"] },
    "probeReason": { "type": "STRING" },
    "shouldEndInterview": { "type": "BOOLEAN" }
  }
}`,

  scorecardGenerator: `// 4. POST-INTERVIEW EVIDENCE-LINKED SCORECARD GENERATOR
SYSTEM PROMPT:
You are an objective hiring committee synthesizer. Generate an evidence-backed scorecard from the timestamped interview transcript and job rubric.
HARD CONSTRAINTS:
- Every dimension rating (1-5), strength, and gap MUST cite an exact timestamp ([MM:SS]) and verbatim quote from the candidate's turns in the transcript.
- Never penalize accents, pauses, or accessibility mode (audio-only / text).
- Integrity flags are neutral human-review context only; never auto-reject based on integrity flags.

RESPONSE JSON SCHEMA:
{
  "type": "OBJECT",
  "required": ["overallScore", "recommendation", "executiveSummary", "dimensions", "strengths", "gaps", "communicationNotes", "chapters"],
  "properties": {
    "overallScore": { "type": "NUMBER", "minimum": 1, "maximum": 5 },
    "recommendation": { "type": "STRING", "enum": ["strong_advance", "advance", "hold", "no_hire"] },
    "executiveSummary": { "type": "STRING" },
    "dimensions": {
      "type": "ARRAY",
      "items": {
        "type": "OBJECT",
        "required": ["qualityId", "qualityName", "score", "weightPercent", "evidenceTimestamp", "evidenceQuote", "rationale"],
        "properties": {
          "qualityId": { "type": "STRING" },
          "qualityName": { "type": "STRING" },
          "score": { "type": "INTEGER", "minimum": 1, "maximum": 5 },
          "weightPercent": { "type": "INTEGER" },
          "evidenceTimestamp": { "type": "STRING" },
          "evidenceQuote": { "type": "STRING" },
          "rationale": { "type": "STRING" }
        }
      }
    },
    "strengths": { "type": "ARRAY", "items": { "type": "OBJECT", "properties": { "point": { "type": "STRING" }, "timestamp": { "type": "STRING" } } } },
    "gaps": { "type": "ARRAY", "items": { "type": "OBJECT", "properties": { "point": { "type": "STRING" }, "timestamp": { "type": "STRING" } } } },
    "communicationNotes": { "type": "STRING" },
    "chapters": { "type": "ARRAY", "items": { "type": "OBJECT", "properties": { "title": { "type": "STRING" }, "stage": { "type": "STRING" }, "timestamp": { "type": "STRING" } } } }
  }
}`,
};

export const REST_AND_WEBRTC_SPEC = `===============================================================================
REST API SPECIFICATION (Base: /api/v1 · Auth: Bearer JWT + X-Org-Id Tenant Scope)
===============================================================================

1. JOB REQUISITIONS & QUALITY RUBRICS (Role: recruiter, hiring_manager)
   POST   /api/v1/jobs/extract              [Rate: 20 req/min]
          Body: { rawDescription: string }
          200:  { skills, qualities[], biasWarnings[], compensationBand }

   PATCH  /api/v1/jobs/:jobId/qualities     [Rate: 60 req/min]
          Body: { qualities: [{ id, name, priorityRating: 1..5 }], autopilotMode, blindScreeningMode }
          200:  { normalizedQualities[], auditLogId }

2. RESUME INGESTION & HYBRID SEMANTIC SEARCH (Role: recruiter, hiring_manager)
   POST   /api/v1/jobs/:jobId/resumes/ingest [Rate: 30 req/min · Multipart PDF/DOCX/ZIP]
          202:  { ingestionBatchId, queuedCount }

   POST   /api/v1/jobs/:jobId/candidates/search [Rate: 120 req/min]
          Body: { query, minFitScore, maxNoticeDays, blindMode, includeSilverMedalists }
          200:  { candidates[], semanticEquivalences[], totalCount }

   PATCH  /api/v1/applications/:id/ratings  [Rate: 120 req/min]
          Body: { qualityRatings: Record<qualityId, 1..5> }
          200:  { overallFitScore, compositeRating }

3. PRACTICAL ASSIGNMENT & HITL INTERVIEW GATE (Role: recruiter, candidate)
   POST   /api/v1/applications/:id/assignment/send     [HITL Gate Check]
          Body: { assignmentId, approvalConfirmed: boolean }
          200:  { submissionId, candidatePortalUrl }

   POST   /api/v1/assignments/:submissionId/evaluate   [Rate: 20 req/min]
          Body: { submissionText, artifactUrl }
          200:  { score, passed, rubricBreakdown[], eligibleForInterviewApproval }

   POST   /api/v1/applications/:id/approve-interview   [Role: recruiter · Optimistic Lock]
          Body: { expectedVersion: number }
          200:  { interviewId, magicLinkUrl, expiresAt }
          409:  { error: "ASSIGNMENT_THRESHOLD_NOT_MET" | "STALE_VERSION" }

4. MULTI-CHANNEL OUTREACH & SCHEDULING (Role: recruiter)
   POST   /api/v1/applications/:id/outreach/draft      [Rate: 30 req/min]
          Body: { channel: "email" | "whatsapp" | "linkedin", stepDay: 0 | 3 | 7 }
   POST   /api/v1/outreach/:messageId/approve-send     [Idempotency-Key Header Required]
   POST   /api/v1/webhooks/outreach/opt-out            [HMAC-SHA256 Verified · Halts Sequence]

5. SCORECARDS, HM CALIBRATION & GDPR/DPDP COMPLIANCE
   GET    /api/v1/interviews/:id/scorecard             [Returns 15-min Signed Media URL + Citations]
   POST   /api/v1/scorecards/:id/hm-decision           [Role: hiring_manager]
          Body: { decision: "advance" | "hold" | "reject", calibrationNote }
   POST   /api/v1/candidates/:id/privacy/export        [Role: candidate, org_admin]
   DELETE /api/v1/candidates/:id/privacy/erase         [Cryptographic Erasure + Audit Receipt]

===============================================================================
REAL-TIME WEBRTC & WEBSOCKET EVENT CONTRACT (wss://media.verityhire.io/ws)
===============================================================================

CLIENT -> SERVER EVENTS:
  - session.consent_signed      { interviewId, policyVersion, accommodationMode, signedAt }
  - media.rtc_offer             { sdp, iceCandidates[] }
  - media.network_telemetry     { rttMs, packetLossPct, bitrateKbps }
  - media.audio_frame           Binary 16kHz PCM16 chunk (20ms frames)
  - integrity.visibility_event  { hidden: boolean, offsetMs: number }  // Passive neutral flag

SERVER -> CLIENT EVENTS:
  - media.rtc_answer            { sdp, turnCredentials }
  - media.fallback_engaged      { mode: "audio_only" | "accessible_text", reason }
  - transcript.partial          { speaker: "candidate", text, offsetMs }
  - transcript.final            { turnSeq, speaker, text, offsetMs, stage }
  - interviewer.state_change    { previousStage, currentStage, probeReason }
  - interviewer.audio_chunk     Binary Opus / PCM24kHz TTS chunk (<800ms turn-around)
  - session.completed           { interviewId, scorecardEtaSeconds: 45 }`;

export const FRONTEND_HIERARCHY_TEXT = `src/
├── App.tsx                             # Workspace shell, RBAC role context, persistent pipeline state
├── types/
│   └── recruiting.ts                   # Strict domain types for Qualities, Assignments, Interviews & Audits
├── lib/
│   ├── recruitingEngine.ts             # Pure weight normalization, semantic search, bias linter & HITL gate
│   └── recruitingEngine.test.ts        # Deterministic node:test unit test suite
├── data/
│   ├── seedData.ts                     # Realistic multi-stage candidates, rubric & completed scorecard
│   └── blueprintData.ts                # Architectural diagrams, PostgreSQL DDL, prompts & API contracts
└── components/
    ├── SidebarNav.tsx                  # 248px workspace rail + RBAC role switcher + pipeline counts
    ├── QualitiesRubricView.tsx         # Module A: 1-5 quality builder, AI JD extractor, bias auditor, HITL/Blind toggles
    ├── TalentSearchView.tsx            # Module B+C: Split-view search, 1-5 rating matrix, Silver Medalists, outreach drawer
    ├── AssignmentGateView.tsx          # Practical assignment studio, AI grader & HITL interview unlock gate
    ├── VideoInterviewView.tsx          # Module D: Pre-interview lobby, DPDP consent, live 5-stage AI interview room
    ├── ScorecardAnalyticsView.tsx      # Module E: Timestamped quote player, comparative table, HM share modal & telemetry
    └── BlueprintExplorerView.tsx       # Section 5: Interactive 6-tab engineering specification & checklist

KEY WIREFRAME FLOWS:
1. Qualities -> Rating:   Enter Qualities (1-5 priority) -> Auto-normalize 100% -> Rate candidates (1-5) -> Ranked fit scores
2. Assignment -> Gate:    Dispatch Assignment -> Candidate submits -> AI/Human grades (>=75%) -> Recruiter HITL Approve
3. Lobby -> Scorecard:    Device/Net Check + DPDP Consent -> 5-Stage Live Interview -> Timestamped Scorecard -> HM Advance/Hold`;

export interface SecurityChecklistItem {
  id: string;
  category: 'Encryption & Media' | 'Compliance & Ethics' | 'Reliability & Latency' | 'Access & Audit';
  title: string;
  specification: string;
  checkedByDefault: boolean;
}

export const INITIAL_SECURITY_CHECKLIST: SecurityChecklistItem[] = [
  {
    id: 'sec-1',
    category: 'Encryption & Media',
    title: 'Envelope Encryption (AES-256-GCM) & TLS 1.3 / SRTP',
    specification: 'Encrypt candidate PII columns and recorded media chunks with per-tenant KMS keys; enforce TLS 1.3 on APIs and DTLS-SRTP on WebRTC.',
    checkedByDefault: true,
  },
  {
    id: 'sec-2',
    category: 'Encryption & Media',
    title: 'Short-Lived Signed Media Playback URLs (15-min TTL)',
    specification: 'Store video recordings in private non-public buckets; mint scoped presigned URLs only after verifying org_id + RBAC permissions.',
    checkedByDefault: true,
  },
  {
    id: 'sec-3',
    category: 'Compliance & Ethics',
    title: 'Mandatory Pre-Interview DPDP / GDPR Consent Capture',
    specification: 'Block WebRTC stream initialization until explicit timestamped consent record is persisted; provide non-video accessible text/audio accommodation.',
    checkedByDefault: true,
  },
  {
    id: 'sec-4',
    category: 'Compliance & Ethics',
    title: 'Human-in-the-Loop (HITL) Gate Default & Blind Mode PII Masking',
    specification: 'Database CHECK constraint blocks autonomous rejection or outreach dispatch unless recruiter approval exists or job.autopilot_mode is explicitly enabled.',
    checkedByDefault: true,
  },
  {
    id: 'sec-5',
    category: 'Compliance & Ethics',
    title: 'Automated 90-Day Data Retention TTL & One-Click Erasure',
    specification: 'Scheduled lifecycle worker purges expired media objects and performs cryptographic PII erasure while preserving anonymized aggregate metrics.',
    checkedByDefault: true,
  },
  {
    id: 'sec-6',
    category: 'Reliability & Latency',
    title: 'Sub-800ms Voice Loop Budget & Adaptive Bandwidth Fallback',
    specification: 'Stream VAD (120ms) -> gRPC STT (160ms) -> LLM TTFT (280ms) -> chunked TTS (170ms); auto-degrade video to Opus 16kbps audio if packet loss > 5%.',
    checkedByDefault: true,
  },
  {
    id: 'sec-7',
    category: 'Reliability & Latency',
    title: 'Idempotent Queue Workers, Exponential Backoff & Dead-Letter Queues',
    specification: 'Outreach, ATS sync, and scorecard post-processing jobs use idempotency keys, 5x exponential retry with jitter, and PagerDuty-monitored DLQs.',
    checkedByDefault: true,
  },
  {
    id: 'sec-8',
    category: 'Access & Audit',
    title: 'Tenant Isolation (PostgreSQL RLS) & Immutable Audit Trail',
    specification: 'Row-Level Security enforces org_id scoping on every query; every approval, rating edit, consent signature, and export writes an append-only audit_logs row.',
    checkedByDefault: true,
  },
];
