import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  OAUTH_STATE_COOKIE_NAME,
  consumeMicrosoftOAuthState,
  createMicrosoftOAuthState,
  getExpectedOrigin,
  getRedirectUri,
  renderOAuthCallbackHtml,
  type OAuthAccountType,
} from './server/oauthHelpers.ts';
import {
  extractOfficeOrTextDocument,
  isLocalParsableDocument,
} from './server/documentParser.ts';
import {
  generateUniqueCandidateExam,
  gradeGeneratedExam,
  stripExamAnswerKeys,
} from './src/lib/examGenerator.ts';
import { validateDocumentRelevance } from './src/lib/documentValidator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parseCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  return inline ? inline.slice(prefix.length) : undefined;
}

const PORT = Number(parseCliArg('--port') || process.env.PORT || 3000);
const HOST = parseCliArg('--host') || '0.0.0.0';
const MODEL_NAME = 'gemini-4-hydrogen';
const FAST_EXTRACT_MODEL = 'gemini-3.5-flash-lite';
const SESSION_COOKIE_NAME = 'idecide_session';
const DATA_DIR = path.resolve(__dirname, '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'idecide-store.json');

const MICROSOFT_AUTHORIZE_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const MICROSOFT_TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const MICROSOFT_GRAPH_ME_URL = 'https://graph.microsoft.com/v1.0/me';
const MICROSOFT_SCOPES = 'openid profile email User.Read';

interface ServerUser {
  id: string;
  fullName: string;
  email: string;
  role: 'recruiter' | 'hiring_manager' | 'candidate' | 'org_admin';
  accountType: 'employer' | 'employee';
  authProvider: 'email' | 'microsoft';
  title: string;
  organization: string;
  timezone: string;
  bio: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
}

type PublicUser = Omit<ServerUser, 'passwordSalt' | 'passwordHash'>;

interface ResumeFormatSpec {
  templateName: string;
  requiredSections: string[];
  requireQuantifiedMetrics: boolean;
  strictFormatGate: boolean;
  maxPages: number;
  customInstructions: string;
}

interface ResumeFormatCheck {
  passed: boolean;
  complianceScore: number;
  matchedSections: string[];
  missingSections: string[];
  hasMetrics: boolean;
  feedback: string;
}

const DEFAULT_SERVER_RESUME_FORMAT: ResumeFormatSpec = {
  templateName: 'Employer Structured Impact Resume',
  requiredSections: [
    'Work Experience & Dates',
    'Measurable Metrics / Impact',
    'Core Skills',
    'Projects / Portfolio',
    'Education',
  ],
  requireQuantifiedMetrics: true,
  strictFormatGate: false,
  maxPages: 2,
  customInstructions:
    'Include reverse-chronological roles with years/dates, quantified impact metrics (%, latency, scale, or revenue), core skills list, key projects, and education.',
};

interface PublishedOpportunity {
  job: {
    id: string;
    title: string;
    department: string;
    roleLevel: string;
    locationPolicy: string;
    compensationBand: string;
    rawDescription: string;
    resumeLeniencyPercent: number;
    assignmentTopPercent: number;
    assignmentPassThreshold: number;
    positionsNeeded: number;
    resumeFormat?: ResumeFormatSpec;
    qualities: Array<{
      id: string;
      name: string;
      description: string;
      priorityRating: number;
      weightPercent: number;
      category?: string;
    }>;
  };
  assignment: {
    id: string;
    title: string;
    estimatedMinutes: number;
    passingScore: number;
    scenarioPrompt: string;
    deliverables: string[];
    evaluationCriteria: string[];
    quizQuestions?: Array<{
      id: string;
      question: string;
      options: string[];
      correctIndex: number;
    }>;
  };
}

interface PublishedAssessmentRecord {
  jobSlug: string;
  jobId: string;
  jobTitle: string;
  ownerUserId: string;
  topPercent: number;
  passingScore: number;
  assignment: PublishedOpportunity['assignment'];
  updatedAt: string;
}

interface EmployeeApplicationRecord {
  userId: string;
  fullName: string;
  email: string;
  headline: string;
  location: string;
  yearsExperience: number;
  skills: string[];
  resumeText: string;
  coverNote: string;
  submittedAt: string;
  resumeScoreOutOf50: number;
  qualityBreakdown: Array<{ qualityId: string; qualityName: string; scoreOutOf5: number }>;
  resumeSummaryFeedback: string;
  formatCheck?: ResumeFormatCheck;
  qualifiedForAssessment: boolean;
  assessmentStatus: 'locked' | 'available' | 'submitted' | 'evaluated';
  assessmentSubmissionText: string;
  assessmentArtifactUrl?: string;
  assessmentSubmittedAt?: string;
  assessmentScore?: number;
  assessmentFeedback?: string;
  assessmentRubricBreakdown?: Array<{ criterion: string; score: number; note: string }>;
  qualifiedForInterview: boolean;
  interviewStatus: 'locked' | 'unlocked' | 'completed';
  interviewScoreOutOf5?: number;
  interviewSummary?: string;
  finalCompositeScore?: number;
  qualificationStage:
    | 'not_applied'
    | 'application_under_review'
    | 'qualified_for_assessment'
    | 'not_qualified_resume'
    | 'qualified_for_interview'
    | 'not_qualified_assessment'
    | 'interview_completed'
    | 'offer_extended';
}

interface PersistedStore {
  users: ServerUser[];
  sessions: Record<string, string>; // token -> userId
  workspaces: Record<string, unknown>; // employer userId -> workspace payload
  employeeApplications: Record<string, EmployeeApplicationRecord>; // employee userId -> app
  publishedOpportunity?: PublishedOpportunity;
  publishedAssessments?: Record<string, PublishedAssessmentRecord>;
}

const DEFAULT_OPPORTUNITY: PublishedOpportunity = {
  job: {
    id: 'job-idecide-open-01',
    title: 'Staff Distributed Systems & AI Platform Engineer',
    department: 'Core Platform Engineering',
    roleLevel: 'Senior / Staff',
    locationPolicy: 'Hybrid / Remote',
    compensationBand: '$175K – $215K + Equity',
    rawDescription:
      'Architect scalable APIs, hybrid search, structured AI pipelines, and reliable low-latency services. Resumes are checked against our Employer Resume Format and graded out of 50 across 5 criteria types with 90% leniency; selected applicants complete a practical assessment where the Top 10% advance to a camera-on Microsoft Teams interview.',
    resumeLeniencyPercent: 90,
    assignmentTopPercent: 10,
    assignmentPassThreshold: 75,
    positionsNeeded: 1,
    resumeFormat: { ...DEFAULT_SERVER_RESUME_FORMAT },
    qualities: [
      {
        id: 'q-systems',
        name: 'Distributed Systems & Architecture Craft',
        description: 'Builds resilient APIs, low-latency services, and fault-tolerant data pipelines.',
        priorityRating: 5,
        weightPercent: 26,
        category: 'technical',
      },
      {
        id: 'q-problem-solving',
        name: 'Structured Problem Decomposition',
        description: 'Breaks ambiguous engineering bottlenecks into concrete trade-offs and tests.',
        priorityRating: 4,
        weightPercent: 21,
        category: 'problem_solving',
      },
      {
        id: 'q-communication',
        name: 'Clear Technical Communication',
        description: 'Explains personal ownership, architecture choices, and measurable impact concisely.',
        priorityRating: 3,
        weightPercent: 16,
        category: 'communication',
      },
      {
        id: 'q-ai-grounding',
        name: 'Applied AI & Evaluation Discipline',
        description: 'Enforces structured outputs, reliable evaluation metrics, and safe guardrails.',
        priorityRating: 3,
        weightPercent: 16,
        category: 'domain_ownership',
      },
      {
        id: 'q-craft',
        name: 'Execution Velocity & Engineering Craft',
        description: 'Delivers reliable production systems quickly while raising quality standards.',
        priorityRating: 4,
        weightPercent: 21,
        category: 'culture_craft',
      },
    ],
  },
  assignment: {
    id: 'asgn-idecide-open-01',
    title: 'Low-Latency Interview Orchestrator & Evidence Store Design',
    estimatedMinutes: 45,
    passingScore: 75,
    scenarioPrompt:
      'Design the backend architecture for an autonomous video interview service that must maintain <800ms voice turn-around while logging every spoken turn with millisecond-accurate timestamps so post-interview scorecards link directly to transcript evidence. Explain your media path, streaming STT/LLM/TTS pipeline, bandwidth degradation fallback, and human-in-the-loop approval guardrails.',
    deliverables: [
      'End-to-end latency budget breakdown (target <800ms p95 from end-of-speech to first audio byte)',
      'Graceful degradation design (video -> audio-only -> accessible text fallback)',
      'Data model & idempotent persistence strategy for timestamped transcript turns and audit logs',
    ],
    evaluationCriteria: [
      'Concrete latency budget math across VAD, STT, LLM TTFT, and streaming TTS',
      'Practical failure handling for packet loss, timeouts, and retries',
      'Clear compliance & human-in-the-loop state-transition enforcement',
    ],
    quizQuestions: [
      {
        id: 'qq-default-1',
        question: 'Which approach best keeps real-time AI voice responses under 800ms?',
        options: [
          'Wait for the full LLM response before starting TTS',
          'Stream LLM tokens directly into sentence-chunked TTS right after fast VAD endpointing',
          'Buffer 5 seconds of candidate audio before transcribing',
          'Process audio offline after the interview ends',
        ],
        correctIndex: 1,
      },
      {
        id: 'qq-default-2',
        question: 'When a candidate’s internet slows down mid-interview, what is the best fallback?',
        options: [
          'Disconnect and disqualify the candidate immediately',
          'Force 1080p video regardless of packet loss',
          'Pause video and switch smoothly to audio-only or accessible text without losing state',
          'Restart the interview from question 1',
        ],
        correctIndex: 2,
      },
      {
        id: 'qq-default-3',
        question: 'How should spoken interview turns be stored so scorecards link accurately to quotes?',
        options: [
          'Save a single unformatted text paragraph at the end',
          'Upsert idempotent (interview_id, turn_seq) rows with exact millisecond offsets',
          'Store turns only in browser memory',
          'Overwrite the previous row on each reply',
        ],
        correctIndex: 1,
      },
    ],
  },
};

const usersByEmail = new Map<string, ServerUser>();
const sessionsByToken = new Map<string, string>(); // token -> userId
const workspacesByUserId = new Map<string, unknown>();
const employeeAppsByUserId = new Map<string, EmployeeApplicationRecord>();
const publishedAssessmentsBySlug = new Map<string, PublishedAssessmentRecord>();
let publishedOpportunity: PublishedOpportunity = DEFAULT_OPPORTUNITY;

function slugifyId(raw: string, fallback = 'open-role'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9-]/g, '')
    .toLowerCase();
  return cleaned || fallback;
}

function buildFallbackAssignmentForJob(jobTitle: string, existing?: Partial<PublishedOpportunity['assignment']>): PublishedOpportunity['assignment'] {
  const cleanTitle = (jobTitle || 'Open Role').trim();
  const hasCustomPrompt = Boolean(existing?.scenarioPrompt && existing.scenarioPrompt.trim().length > 15);
  const hasQuestions = Array.isArray(existing?.quizQuestions) && existing.quizQuestions.length > 0;
  return {
    id: existing?.id || `asgn-${slugifyId(cleanTitle, 'role')}`,
    title:
      existing?.title && existing.title.trim().length > 2
        ? existing.title.trim()
        : `${cleanTitle} Practical Assessment & Quiz`,
    estimatedMinutes: Number(existing?.estimatedMinutes) || 35,
    passingScore: Number(existing?.passingScore) || 75,
    scenarioPrompt: hasCustomPrompt
      ? existing!.scenarioPrompt!.trim()
      : `Describe how you would design, deliver, and measure a high-impact project for the ${cleanTitle} role. Outline your key technical or workflow decisions, trade-offs, edge cases, and the concrete metrics you would track to prove success.`,
    deliverables:
      Array.isArray(existing?.deliverables) && existing.deliverables.length > 0
        ? existing.deliverables
        : [
            'Clear step-by-step approach and core architecture or execution plan',
            'Handling of realistic failure modes, bottlenecks, or stakeholder trade-offs',
            'Concrete success metrics and how you would verify quality before launch',
          ],
    evaluationCriteria:
      Array.isArray(existing?.evaluationCriteria) && existing.evaluationCriteria.length > 0
        ? existing.evaluationCriteria
        : [
            'Clarity and depth of role-relevant problem solving',
            'Practical trade-off reasoning and risk mitigation',
            'Measurable outcomes and real-world execution rigor',
          ],
    quizQuestions: hasQuestions
      ? existing!.quizQuestions
      : [
          {
            id: 'qq-gen-1',
            question: `When scoping an ambiguous project for ${cleanTitle}, what is the most effective first step?`,
            options: [
              'Start coding or executing immediately without aligning on goals',
              'Define success metrics, constraints, and key risks before choosing an approach',
              'Wait until every possible future requirement is 100% finalized',
              'Copy a previous solution without checking current bottlenecks',
            ],
            correctIndex: 1,
          },
          {
            id: 'qq-gen-2',
            question: 'How should you validate that a high-priority change actually worked in production?',
            options: [
              'Assume it works if there are no immediate complaints',
              'Track concrete before-and-after metrics and monitor error or latency regressions',
              'Only test locally on a single happy-path example',
              'Skip post-launch review once the deliverable is handed off',
            ],
            correctIndex: 1,
          },
          {
            id: 'qq-gen-3',
            question: 'When a critical dependency fails unexpectedly under load, what is the best response?',
            options: [
              'Let the entire user workflow crash with an unhandled error',
              'Gracefully degrade with safe fallbacks, clear alerts, and idempotent retries',
              'Silently discard user submissions without logging',
              'Disable monitoring to reduce noise',
            ],
            correctIndex: 1,
          },
        ],
  };
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!salt || !expectedHash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function toPublicUser(u: ServerUser): PublicUser {
  const { passwordSalt: _s, passwordHash: _h, ...pub } = u;
  return pub;
}

function saveStoreToDisk() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) return;
    const payload: PersistedStore = {
      users: Array.from(usersByEmail.values()),
      sessions: Object.fromEntries(sessionsByToken.entries()),
      workspaces: Object.fromEntries(workspacesByUserId.entries()),
      employeeApplications: Object.fromEntries(employeeAppsByUserId.entries()),
      publishedOpportunity,
      publishedAssessments: Object.fromEntries(publishedAssessmentsBySlug.entries()),
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(payload, null, 2), { mode: 0o600 });
  } catch (err) {
    console.error('[Store Save Error]:', err);
  }
}

function loadStoreFromDisk() {
  try {
    if (!fs.existsSync(STORE_PATH)) return;
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedStore>;
    if (Array.isArray(parsed.users)) {
      for (const u of parsed.users) {
        if (u && typeof u.email === 'string') {
          // Drop legacy seeded bypass account if present
          if (u.email.toLowerCase() === 'maya.lin@idecide.ai' && u.id === 'usr-recruiter-1') {
            continue;
          }
          usersByEmail.set(u.email.toLowerCase(), {
            ...u,
            accountType: 'employer',
            role: u.role === 'candidate' ? 'recruiter' : u.role,
            authProvider: u.authProvider === 'microsoft' ? 'microsoft' : 'email',
          });
        }
      }
    }
    if (parsed.sessions && typeof parsed.sessions === 'object') {
      for (const [tok, uid] of Object.entries(parsed.sessions)) {
        if (typeof tok === 'string' && typeof uid === 'string') {
          sessionsByToken.set(tok, uid);
        }
      }
    }
    const isLegacyPreloadedWorkspace = (ws: unknown): boolean => {
      if (!ws || typeof ws !== 'object') return false;
      const rec = ws as {
        loadedFromExamples?: boolean;
        job?: { id?: string; title?: string };
        candidates?: Array<{ id?: string; fullName?: string }>;
      };
      if (rec.loadedFromExamples === true) return false;
      if (rec.job?.id === 'job-staff-platform-01') return true;
      if (
        Array.isArray(rec.candidates) &&
        rec.candidates.some(
          (c) =>
            c?.id === 'cand-ananya' ||
            c?.id === 'cand-kenji' ||
            c?.fullName === 'Ananya Rao'
        )
      ) {
        return true;
      }
      return false;
    };

    let cleanedLegacy = false;
    if (parsed.workspaces && typeof parsed.workspaces === 'object') {
      for (const [uid, ws] of Object.entries(parsed.workspaces)) {
        const wsRecord = ws as { explicitDraftSaved?: boolean } | null;
        if (!wsRecord || wsRecord.explicitDraftSaved !== true || isLegacyPreloadedWorkspace(ws)) {
          cleanedLegacy = true;
          continue;
        }
        workspacesByUserId.set(uid, ws);
      }
    }
    if (parsed.employeeApplications && typeof parsed.employeeApplications === 'object') {
      for (const [uid, appRec] of Object.entries(parsed.employeeApplications)) {
        if (appRec && typeof appRec === 'object') {
          employeeAppsByUserId.set(uid, appRec as EmployeeApplicationRecord);
        }
      }
    }
    if (
      parsed.publishedOpportunity &&
      parsed.publishedOpportunity.job?.title &&
      parsed.publishedOpportunity.job?.id !== 'job-staff-platform-01'
    ) {
      publishedOpportunity = parsed.publishedOpportunity;
    } else if (parsed.publishedOpportunity?.job?.id === 'job-staff-platform-01') {
      cleanedLegacy = true;
    }
    if (parsed.publishedAssessments && typeof parsed.publishedAssessments === 'object') {
      for (const [slug, rec] of Object.entries(parsed.publishedAssessments)) {
        if (rec && typeof rec === 'object' && typeof rec.jobSlug === 'string') {
          publishedAssessmentsBySlug.set(slug, rec);
        }
      }
    }
    if (cleanedLegacy) {
      saveStoreToDisk();
    }
  } catch (err) {
    console.error('[Store Load Error]:', err);
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function isHttpsRequest(req: express.Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim();
  return req.secure || proto === 'https';
}

function appendSetCookie(res: express.Response, cookieStr: string) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieStr]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.map(String), cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

// Unpartitioned SameSite=None; Secure; HttpOnly over HTTPS so OAuth popup and iframe share the same cookie jar
function setSessionCookie(req: express.Request, res: express.Response, token: string) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=2592000',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None');
  } else {
    parts.push('SameSite=Lax');
  }
  appendSetCookie(res, parts.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response) {
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None');
  } else {
    parts.push('SameSite=Lax');
  }
  appendSetCookie(res, parts.join('; '));
}

function setOAuthStateCookie(req: express.Request, res: express.Response, nonce: string) {
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(nonce)}`,
    'Path=/auth/callback',
    'HttpOnly',
    'Max-Age=600',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None');
  } else {
    parts.push('SameSite=Lax');
  }
  appendSetCookie(res, parts.join('; '));
}

function clearOAuthStateCookie(req: express.Request, res: express.Response) {
  const parts = [`${OAUTH_STATE_COOKIE_NAME}=`, 'Path=/auth/callback', 'HttpOnly', 'Max-Age=0'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None');
  } else {
    parts.push('SameSite=Lax');
  }
  appendSetCookie(res, parts.join('; '));
}

function extractSessionToken(req: express.Request): { token: string | null; viaCookie: boolean } {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return { token: auth.slice(7).trim(), viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

function verifyMutationCsrfIfCookie(req: express.Request, viaCookie: boolean): boolean {
  if (!viaCookie) return true;
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originObj = new URL(origin);
      const expected = getExpectedOrigin();
      if (origin === expected) return true;
      const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
      if (host && originObj.host === host) return true;
      return false;
    } catch {
      return false;
    }
  }
  return req.headers['x-requested-with'] === 'iDecide-Client';
}

function getAuthenticatedUser(
  req: express.Request
): { user: ServerUser; token: string; viaCookie: boolean } | null {
  const { token, viaCookie } = extractSessionToken(req);
  if (!token) return null;
  const userId = sessionsByToken.get(token);
  if (!userId) return null;
  for (const u of usersByEmail.values()) {
    if (u.id === userId) return { user: u, token, viaCookie };
  }
  return null;
}

let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to run live AI actions.'
    );
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

let cachedTtsAi: GoogleGenAI | null = null;
function getTtsGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable human-like voice.'
    );
  }
  if (!cachedTtsAi) {
    // speechMetadata and speechConfig require v1beta (SDK 3.0+ defaults to v1).
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAi;
}

function handleApiError(res: express.Response, err: unknown, context: string) {
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  const status =
    message.includes('GEMINI_API_KEY')
      ? 503
      : message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
      ? 429
      : message.includes('403') || message.includes('PERMISSION_DENIED')
      ? 403
      : 500;
  console.error(`[API Error - ${context}]:`, message);
  res.status(status).json({ error: message });
}

async function generateContentWithRetry(
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const ai = getGeminiClient();
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const useFallbackModel = attempt === 2 && params.model === FAST_EXTRACT_MODEL;
      const effectiveParams = useFallbackModel
        ? {
            ...params,
            model: MODEL_NAME,
            config: params.config
              ? {
                  ...params.config,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                }
              : undefined,
          }
        : params;
      return await ai.models.generateContent(effectiveParams);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('500') ||
        msg.includes('DEADLINE_EXCEEDED');
      if (!isTransient || attempt === 2) break;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw lastErr;
}

function isNonEmptyString(val: unknown, maxLen = 20000): val is string {
  return typeof val === 'string' && val.trim().length > 0 && val.length <= maxLen;
}

function evaluateResumeFormatServer(
  resumeText: string,
  skills: string[],
  yearsExperience: number,
  formatSpec?: ResumeFormatSpec
): ResumeFormatCheck {
  const spec = formatSpec ?? DEFAULT_SERVER_RESUME_FORMAT;
  const raw = (resumeText || '').trim();
  const lower = raw.toLowerCase();
  const required =
    spec.requiredSections.length > 0
      ? spec.requiredSections
      : DEFAULT_SERVER_RESUME_FORMAT.requiredSections;

  const hasMetrics =
    /\d+%|\d+\s*(ms|s|sec|x|k|m|b|users|requests|sessions|tps|rps|engineers|clients)|\$\d+|₹\d+|p9[59]/i.test(
      raw
    );
  const matchedSections: string[] = [];
  const missingSections: string[] = [];

  for (const section of required) {
    const s = section.toLowerCase();
    let ok = false;
    if (s.includes('experience') || s.includes('date')) {
      ok =
        /\b(20\d{2}|19\d{2})\b|\b\d+\+?\s*(years?|yrs?)\b|engineer|lead|manager|architect|developer|designer|analyst/i.test(
          raw
        ) || yearsExperience > 0;
    } else if (s.includes('metric') || s.includes('impact')) {
      ok = hasMetrics;
    } else if (s.includes('skill')) {
      ok = skills.length >= 2 || /skills?:|typescript|python|react|sql|go|java|aws|kubernetes|figma/i.test(lower);
    } else if (s.includes('project') || s.includes('portfolio')) {
      ok = /built|architected|designed|launched|shipped|led|github|portfolio|project/i.test(lower);
    } else if (s.includes('education') || s.includes('degree')) {
      ok = /\b(b\.?s\.?|m\.?s\.?|b\.?tech|m\.?tech|bachelor|master|ph\.?d|university|college|institute|iit|mit|stanford|degree)\b/i.test(
        lower
      );
    } else if (s.includes('summary') || s.includes('profile')) {
      ok = raw.split(/\s+/).filter(Boolean).length >= 20;
    } else {
      const words = s.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
      ok = words.length === 0 ? true : words.some((w) => lower.includes(w));
    }
    if (ok) matchedSections.push(section);
    else missingSections.push(section);
  }

  let complianceScore =
    required.length > 0 ? Math.round((matchedSections.length / required.length) * 100) : 100;
  if (spec.requireQuantifiedMetrics && !hasMetrics) {
    complianceScore = Math.min(complianceScore, 70);
  }
  const passed = missingSections.length === 0 && (!spec.requireQuantifiedMetrics || hasMetrics);
  const feedback = passed
    ? `Follows employer format (${matchedSections.length}/${required.length} required sections verified).`
    : `Missing ${missingSections.join(', ')}${
        spec.requireQuantifiedMetrics && !hasMetrics && !missingSections.some((m) => m.toLowerCase().includes('metric'))
          ? ' + quantified metrics'
          : ''
      }.`;
  return { passed, complianceScore, matchedSections, missingSections, hasMetrics, feedback };
}

function computeDeterministicResumeGrade(
  resumeText: string,
  skills: string[],
  yearsExperience: number,
  qualities: PublishedOpportunity['job']['qualities']
): {
  scoreOutOf50: number;
  breakdown: Array<{ qualityId: string; qualityName: string; scoreOutOf5: number }>;
  feedback: string;
} {
  const lower = `${resumeText} ${skills.join(' ')}`.toLowerCase();
  const wordCount = resumeText.trim().split(/\s+/).filter(Boolean).length;
  const hasMetrics = /\d+%|\d+ms|\d+k|\d+m|\$\d+|\d+\s*(users|requests|tps|sessions)/i.test(resumeText);

  let weightedSum = 0;
  let totalWeight = 0;
  const breakdown = qualities.map((q) => {
    const keywords = `${q.name} ${q.description}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    const matches = keywords.filter((kw) => lower.includes(kw)).length;
    let score = 2;
    if (wordCount >= 25) score += 1;
    if (matches >= 2 || yearsExperience >= 3) score += 1;
    if (hasMetrics && (matches >= 3 || skills.length >= 4)) score += 1;
    score = Math.min(5, Math.max(1, score));
    weightedSum += score * q.weightPercent;
    totalWeight += q.weightPercent;
    return { qualityId: q.id, qualityName: q.name, scoreOutOf5: score };
  });

  const composite = totalWeight > 0 ? weightedSum / totalWeight : 3;
  const scoreOutOf50 = Math.round((composite / 5) * 50);
  const feedback =
    scoreOutOf50 >= 30
      ? `Strong match (${scoreOutOf50}/50) across ${qualities.length} role qualities with ${skills.length} listed skills.`
      : `Application recorded (${scoreOutOf50}/50). Adding specific project outcomes and metrics improves alignment.`;

  return { scoreOutOf50, breakdown, feedback };
}

function computeDeterministicAssessmentGrade(
  submissionText: string,
  criteria: string[]
): {
  score: number;
  feedback: string;
  rubricBreakdown: Array<{ criterion: string; score: number; note: string }>;
} {
  const wordCount = submissionText.trim().split(/\s+/).filter(Boolean).length;
  const hasNumbers = /\d+\s*(ms|s|%|kbps|mb|gb|sec)/i.test(submissionText);
  const hasFallback = /fallback|degrad|retry|audio|text|recovery|timeout/i.test(submissionText);
  const hasPersistence = /postgres|database|idempotent|audit|schema|timestamp|lock|approval/i.test(
    submissionText
  );

  const base =
    Math.min(55, Math.round((wordCount / 90) * 55)) +
    (hasNumbers ? 16 : 6) +
    (hasFallback ? 15 : 5) +
    (hasPersistence ? 14 : 6);
  const score = Math.min(97, Math.max(42, base));

  const rubricBreakdown = criteria.map((criterion, idx) => {
    const jitter = idx === 0 ? 2 : idx === 1 ? -1 : 0;
    const cScore = Math.min(99, Math.max(40, score + jitter));
    return {
      criterion,
      score: cScore,
      note:
        cScore >= 80
          ? 'Addressed thoroughly with concrete technical trade-offs.'
          : 'Covered core concepts; adding explicit quantitative budgets would strengthen this area.',
    };
  });

  const feedback =
    score >= 85
      ? `Excellent practical assessment (${score}/100) — ranks in the Top 10% tier and qualifies for the Microsoft Teams video interview.`
      : score >= 75
      ? `Solid submission (${score}/100) meeting the baseline bar, currently below the strict Top 10% automatic cut.`
      : `Submission scored ${score}/100. More concrete latency/architecture specifics are needed to qualify.`;

  return { score, feedback, rubricBreakdown };
}

async function createServer() {
  loadStoreFromDisk();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      app: 'iDecide',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      microsoftOAuthConfigured: Boolean(
        process.env['MICROSOFT_CLIENT_ID'] && process.env['MICROSOFT_CLIENT_SECRET']
      ),
    });
  });

  // =========================================================================
  // 1. REAL MICROSOFT ACCOUNT OAUTH 2.0 (Entra ID / Microsoft Account)
  // =========================================================================
  app.get('/api/auth/microsoft/url', (req, res) => {
    const clientId = process.env['MICROSOFT_CLIENT_ID'];
    const clientSecret = process.env['MICROSOFT_CLIENT_SECRET'];
    const redirectUri = getRedirectUri('/auth/callback');

    if (!clientId || !clientSecret) {
      return res.status(503).json({
        configured: false,
        callbackUrl: redirectUri,
        error:
          'Microsoft Sign-In requires MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in Settings > Secrets. Add your Azure App Registration credentials to authenticate with your real Microsoft account.',
      });
    }

    const { state, nonce, codeChallenge } = createMicrosoftOAuthState('employer');

    setOAuthStateCookie(req, res, nonce);

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: MICROSOFT_SCOPES,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });

    return res.json({
      configured: true,
      url: `${MICROSOFT_AUTHORIZE_URL}?${params.toString()}`,
    });
  });

  // Register BOTH /auth/callback and /auth/callback/ per OAuth guidelines
  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const oauthError =
      typeof req.query['error_description'] === 'string'
        ? req.query['error_description']
        : typeof req.query['error'] === 'string'
        ? req.query['error']
        : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const cookies = parseCookies(req.headers.cookie);
    const stateNonce = cookies[OAUTH_STATE_COOKIE_NAME];

    clearOAuthStateCookie(req, res);

    if (oauthError || !code) {
      return res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, oauthError || 'Microsoft sign-in was cancelled.'));
    }

    const consumed = consumeMicrosoftOAuthState(state, stateNonce);
    if (!consumed.valid) {
      return res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'Invalid or expired Microsoft sign-in state. Please try again.'
          )
        );
    }

    const clientId = process.env['MICROSOFT_CLIENT_ID'] || '';
    const clientSecret = process.env['MICROSOFT_CLIENT_SECRET'] || '';
    if (!clientId || !clientSecret) {
      return res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Microsoft OAuth credentials are not configured.'));
    }

    try {
      const tokenResp = await fetch(MICROSOFT_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: getRedirectUri('/auth/callback'),
          code_verifier: consumed.codeVerifier,
          scope: MICROSOFT_SCOPES,
        }),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
      }

      const profileResp = await fetch(MICROSOFT_GRAPH_ME_URL, {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          Accept: 'application/json',
        },
      });
      const msProfile = (await profileResp.json()) as {
        displayName?: string;
        mail?: string;
        userPrincipalName?: string;
        jobTitle?: string;
      };
      if (!profileResp.ok) {
        throw new Error('Could not read Microsoft profile.');
      }

      const email = (msProfile.mail || msProfile.userPrincipalName || '').trim().toLowerCase();
      if (!email || !email.includes('@')) {
        throw new Error('Your Microsoft account did not return an email address.');
      }

      let user = usersByEmail.get(email);
      if (!user) {
        user = {
          id: `usr-ms-${crypto.randomUUID()}`,
          fullName: (msProfile.displayName || email.split('@')[0]).trim(),
          email,
          role: 'recruiter',
          accountType: 'employer',
          authProvider: 'microsoft',
          title: msProfile.jobTitle || 'Hiring Team',
          organization: 'Microsoft Account',
          timezone: 'UTC',
          bio: '',
          passwordSalt: '',
          passwordHash: '',
          createdAt: new Date().toISOString().slice(0, 10),
        };
        usersByEmail.set(email, user);
      } else {
        user.authProvider = 'microsoft';
        if (msProfile.displayName) user.fullName = msProfile.displayName.trim();
        user.accountType = 'employer';
        user.role = user.role === 'candidate' ? 'recruiter' : user.role;
      }

      const token = crypto.randomBytes(32).toString('hex');
      sessionsByToken.set(token, user.id);
      saveStoreToDisk();
      setSessionCookie(req, res, token);

      return res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('[Microsoft OAuth Callback Error]:', err);
      // Avoid 502/503/504 which Nginx intercepts with warmup.html
      return res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            err instanceof Error ? err.message : 'Microsoft authentication failed.'
          )
        );
    }
  });

  // =========================================================================
  // 2. STRICT EMAIL/PASSWORD REGISTRATION & LOGIN (No Unregistered Bypass!)
  // =========================================================================
  app.post('/api/auth/signup', (req, res) => {
    const { fullName, email, password, accountType, organization } = req.body ?? {};
    if (!isNonEmptyString(fullName, 120)) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!isNonEmptyString(email, 160) || !email.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (usersByEmail.has(normalizedEmail)) {
      return res.status(409).json({
        error: 'An account with this email is already registered. Switch to Log In instead.',
      });
    }

    const { salt, hash } = hashPassword(password);

    const newUser: ServerUser = {
      id: `usr-${crypto.randomUUID()}`,
      fullName: fullName.trim(),
      email: normalizedEmail,
      role: 'recruiter',
      accountType: 'employer',
      authProvider: 'email',
      title: 'Hiring Manager / Recruiter',
      organization: isNonEmptyString(organization, 120)
        ? organization.trim()
        : 'iDecide Hiring Workspace',
      timezone: 'UTC',
      bio: '',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString().slice(0, 10),
    };

    usersByEmail.set(normalizedEmail, newUser);
    const token = crypto.randomBytes(32).toString('hex');
    sessionsByToken.set(token, newUser.id);
    saveStoreToDisk();
    setSessionCookie(req, res, token);
    return res.status(201).json({ token, user: toPublicUser(newUser) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (!isNonEmptyString(email, 160) || typeof password !== 'string' || password.length === 0) {
      return res.status(400).json({ error: 'Enter both your registered email and password.' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const user = usersByEmail.get(normalizedEmail);
    if (!user) {
      return res.status(401).json({
        error: 'This email is not registered yet. Please Sign Up first to create your account.',
      });
    }
    if (user.authProvider === 'microsoft' && !user.passwordHash) {
      return res.status(401).json({
        error: 'This account uses Microsoft Sign-In. Please click "Continue with Microsoft".',
      });
    }
    if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      return res.status(401).json({
        error: 'Incorrect password. Try again or use Forgot Password to set a new one.',
      });
    }
    const token = crypto.randomBytes(32).toString('hex');
    sessionsByToken.set(token, user.id);
    saveStoreToDisk();
    setSessionCookie(req, res, token);
    return res.json({ token, user: toPublicUser(user) });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const { email, newPassword } = req.body ?? {};
    if (!isNonEmptyString(email, 160) || !email.includes('@')) {
      return res.status(400).json({ error: 'Enter the registered email address on your account.' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const user = usersByEmail.get(normalizedEmail);
    if (!user) {
      return res.status(404).json({
        error: 'No registered account exists with that email. Please Sign Up first.',
      });
    }

    const { salt, hash } = hashPassword(newPassword);
    user.passwordSalt = salt;
    user.passwordHash = hash;

    for (const [tok, uid] of sessionsByToken.entries()) {
      if (uid === user.id) sessionsByToken.delete(tok);
    }
    const token = crypto.randomBytes(32).toString('hex');
    sessionsByToken.set(token, user.id);
    saveStoreToDisk();
    setSessionCookie(req, res, token);
    return res.json({ token, user: toPublicUser(user) });
  });

  app.get('/api/auth/me', (req, res) => {
    const auth = getAuthenticatedUser(req);
    if (!auth) {
      return res.json({ authenticated: false, token: null, user: null });
    }
    return res.json({ authenticated: true, token: auth.token, user: toPublicUser(auth.user) });
  });

  app.patch('/api/auth/profile', (req, res) => {
    const auth = getAuthenticatedUser(req);
    if (!auth) return res.status(401).json({ error: 'Authentication required.' });
    if (!verifyMutationCsrfIfCookie(req, auth.viaCookie)) {
      return res.status(403).json({ error: 'Request origin check failed.' });
    }

    const { fullName, title, organization, timezone, bio, role } = req.body ?? {};
    if (isNonEmptyString(fullName, 120)) auth.user.fullName = fullName.trim();
    if (typeof title === 'string' && title.length <= 120) auth.user.title = title.trim();
    if (typeof organization === 'string' && organization.length <= 120) {
      auth.user.organization = organization.trim();
    }
    if (typeof timezone === 'string' && timezone.length <= 60) auth.user.timezone = timezone.trim();
    if (typeof bio === 'string' && bio.length <= 600) auth.user.bio = bio.trim();

    // Prevent Employee (candidate) accounts from elevating themselves into Employer/Admin roles
    if (auth.user.accountType === 'employer') {
      const employerRoles = ['recruiter', 'hiring_manager', 'org_admin'] as const;
      if (employerRoles.includes(role)) auth.user.role = role;
    }

    saveStoreToDisk();
    return res.json({ user: toPublicUser(auth.user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const { token, viaCookie } = extractSessionToken(req);
    if (viaCookie && !verifyMutationCsrfIfCookie(req, true)) {
      return res.status(403).json({ error: 'Request origin check failed.' });
    }
    if (token) {
      sessionsByToken.delete(token);
      saveStoreToDisk();
    }
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  });

  // =========================================================================
  // 3. EMPLOYER-ONLY WORKSPACE ROUTES (Strict Server-Side RBAC)
  // =========================================================================
  app.get('/api/workspace', (req, res) => {
    const auth = getAuthenticatedUser(req);
    if (!auth) return res.status(401).json({ error: 'Authentication required.' });
    const stored = workspacesByUserId.get(auth.user.id) as { explicitDraftSaved?: boolean } | undefined;
    const explicitDraft = stored && stored.explicitDraftSaved === true ? stored : null;
    return res.json({
      workspace: explicitDraft,
      employeeSubmissions: [],
    });
  });

  app.put('/api/workspace', (req, res) => {
    const auth = getAuthenticatedUser(req);
    if (!auth) return res.status(401).json({ error: 'Authentication required.' });
    if (!verifyMutationCsrfIfCookie(req, auth.viaCookie)) {
      return res.status(403).json({ error: 'Request origin check failed.' });
    }
    const { workspace, clearDraft } = req.body ?? {};
    if (clearDraft === true) {
      workspacesByUserId.delete(auth.user.id);
      saveStoreToDisk();
      return res.json({ ok: true, cleared: true });
    }
    if (!workspace || typeof workspace !== 'object') {
      return res.status(400).json({ error: 'Valid workspace payload required.' });
    }
    const stampedWorkspace = {
      ...(workspace as Record<string, unknown>),
      explicitDraftSaved: true,
      savedAt: new Date().toISOString(),
    };
    workspacesByUserId.set(auth.user.id, stampedWorkspace);

    // Publish active employer role & assignment so shared quiz links work live
    const wsObj = stampedWorkspace as {
      job?: PublishedOpportunity['job'];
      assignment?: PublishedOpportunity['assignment'];
    };
    if (wsObj.job && wsObj.assignment) {
      const effectiveTitle = isNonEmptyString(wsObj.job.title, 200)
        ? wsObj.job.title.trim()
        : publishedOpportunity.job.title;
      const hydratedAssignment = buildFallbackAssignmentForJob(effectiveTitle, wsObj.assignment);
      const jobSlug = slugifyId(wsObj.job.id || effectiveTitle, 'open-role');
      publishedAssessmentsBySlug.set(jobSlug, {
        jobSlug,
        jobId: wsObj.job.id || jobSlug,
        jobTitle: effectiveTitle,
        ownerUserId: auth.user.id,
        topPercent: Number(wsObj.job.assignmentTopPercent) || 10,
        passingScore: Number(wsObj.job.assignmentPassThreshold) || 75,
        assignment: hydratedAssignment,
        updatedAt: new Date().toISOString(),
      });
      if (isNonEmptyString(wsObj.job.title, 200)) {
        publishedOpportunity = {
          job: wsObj.job,
          assignment: hydratedAssignment,
        };
      }
    }

    saveStoreToDisk();
    return res.json({ ok: true });
  });

  // =========================================================================
  // 3b. PUBLIC QUIZ & ASSESSMENT LINK ROUTES (Zero Login Redirect!)
  // =========================================================================
  interface WorkspaceCandidateLike {
    id: string;
    anonymousCode: string;
    fullName: string;
    email?: string;
    headline?: string;
    stage?: string;
    overallFitScore?: number;
    resumeScoreOutOf50?: number;
    selectedForAssignment?: boolean;
    assignment?: {
      status: 'not_sent' | 'sent' | 'submitted' | 'evaluated';
      sentAt?: string;
      submittedAt?: string;
      assignmentLink?: string;
      submissionText: string;
      repoOrArtifactUrl?: string;
      score?: number;
      mcqScore?: number;
      longAnswerScore?: number;
      totalMarks?: number;
      maxMarks?: number;
      examVariantCode?: string;
      proctorViolations?: number;
      autoSubmittedDueToViolation?: boolean;
      passed?: boolean;
      reviewerSummary?: string;
      rubricBreakdown?: Array<{ criterion: string; score: number; note: string }>;
      evaluatedBy?: 'ai' | 'recruiter';
    };
    interview?: {
      id: string;
      status: string;
      approvedByRecruiter: boolean;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  }

  function resolveAssessmentContext(rawJobSlug: string, rawCandSlug: string) {
    const jobSlug = slugifyId(rawJobSlug, 'open-role');
    const candSlug = slugifyId(rawCandSlug, 'open-invite');

    // 1. Direct lookup in publishedAssessmentsBySlug
    let record = publishedAssessmentsBySlug.get(jobSlug);

    // 2. Search live saved workspaces if not indexed yet
    type OwnerWorkspaceShape = {
      job?: PublishedOpportunity['job'];
      assignment?: PublishedOpportunity['assignment'];
      candidates?: WorkspaceCandidateLike[];
      auditLogs?: Array<Record<string, unknown>>;
    };
    let ownerWs: OwnerWorkspaceShape | null = null;
    let ownerUserId = record?.ownerUserId || '';

    if (ownerUserId && workspacesByUserId.has(ownerUserId)) {
      ownerWs = workspacesByUserId.get(ownerUserId) as OwnerWorkspaceShape;
    }

    if (!record || !ownerWs) {
      for (const [uid, rawWs] of workspacesByUserId.entries()) {
        const ws = rawWs as OwnerWorkspaceShape | null | undefined;
        if (!ws?.job) continue;
        const wsSlug = slugifyId(ws.job.id || ws.job.title || '', 'open-role');
        if (wsSlug === jobSlug || slugifyId(ws.job.title || '', '') === jobSlug) {
          ownerWs = ws;
          ownerUserId = uid;
          const title = ws.job.title?.trim() || 'Open Role';
          record = {
            jobSlug: wsSlug,
            jobId: ws.job.id || wsSlug,
            jobTitle: title,
            ownerUserId: uid,
            topPercent: Number(ws.job.assignmentTopPercent) || 10,
            passingScore: Number(ws.job.assignmentPassThreshold) || 75,
            assignment: buildFallbackAssignmentForJob(title, ws.assignment),
            updatedAt: new Date().toISOString(),
          };
          publishedAssessmentsBySlug.set(wsSlug, record);
          break;
        }
      }
    }

    // 3. Fallback to publishedOpportunity or most recently saved workspace so valid links NEVER 404
    if (!record) {
      const latestEntry = Array.from(publishedAssessmentsBySlug.values()).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      )[0];
      if (latestEntry) {
        record = latestEntry;
        ownerUserId = latestEntry.ownerUserId;
        if (ownerUserId && workspacesByUserId.has(ownerUserId)) {
          ownerWs = workspacesByUserId.get(ownerUserId) as OwnerWorkspaceShape;
        }
      } else {
        const title = publishedOpportunity.job.title || 'Open Role';
        record = {
          jobSlug,
          jobId: publishedOpportunity.job.id || jobSlug,
          jobTitle: title,
          ownerUserId: '',
          topPercent: Number(publishedOpportunity.job.assignmentTopPercent) || 10,
          passingScore: Number(publishedOpportunity.job.assignmentPassThreshold) || 75,
          assignment: buildFallbackAssignmentForJob(title, publishedOpportunity.assignment),
          updatedAt: new Date().toISOString(),
        };
      }
    }

    const candidates = Array.isArray(ownerWs?.candidates) ? ownerWs!.candidates : [];
    const matchedCandidate =
      candSlug !== 'open-invite'
        ? candidates.find(
            (c) =>
              slugifyId(c.anonymousCode || '', '') === candSlug ||
              slugifyId(c.id || '', '') === candSlug
          )
        : undefined;

    return { record, ownerWs, ownerUserId, candidates, matchedCandidate, candSlug };
  }

  function computeTopCutForCandidates(candidates: WorkspaceCandidateLike[], topPercent: number) {
    const evaluated = candidates
      .filter((c) => c.assignment?.status === 'evaluated' && typeof c.assignment?.score === 'number')
      .sort((a, b) => (b.assignment?.score ?? 0) - (a.assignment?.score ?? 0));
    if (evaluated.length === 0) {
      return { rankedIds: [] as string[], qualifiedIds: new Set<string>(), topSlots: 0 };
    }
    const clampedPct = Math.min(100, Math.max(5, topPercent || 10));
    const topSlots = Math.max(1, Math.ceil((evaluated.length * clampedPct) / 100));
    return {
      rankedIds: evaluated.map((c) => c.id),
      qualifiedIds: new Set(evaluated.slice(0, topSlots).map((c) => c.id)),
      topSlots,
    };
  }

  async function gradeAssessmentSubmissionServer(
    assignment: PublishedOpportunity['assignment'],
    submissionText: string,
    quizAnswers: Record<string, number> | undefined,
    passingScore: number
  ) {
    const questions = Array.isArray(assignment.quizQuestions) ? assignment.quizQuestions : [];
    let quizCorrectCount = 0;
    const quizTotalCount = questions.length;
    if (quizTotalCount > 0 && quizAnswers && typeof quizAnswers === 'object') {
      for (const q of questions) {
        if (typeof quizAnswers[q.id] === 'number' && quizAnswers[q.id] === q.correctIndex) {
          quizCorrectCount++;
        }
      }
    }
    const quizScorePercent =
      quizTotalCount > 0 ? Math.round((quizCorrectCount / quizTotalCount) * 100) : null;

    const trimmedWritten = (submissionText || '').trim();
    let writtenScore = quizScorePercent ?? 70;
    let reviewerSummary = '';
    let rubricBreakdown: Array<{ criterion: string; score: number; note: string }> = [];

    if (trimmedWritten.length > 0) {
      // Try live Gemini grading first; fall back seamlessly to deterministic rubric grading
      try {
        if (process.env.GEMINI_API_KEY) {
          const response = await generateContentWithRetry({
            model: FAST_EXTRACT_MODEL,
            contents: JSON.stringify({
              assignmentTitle: assignment.title,
              scenarioPrompt: assignment.scenarioPrompt,
              deliverables: assignment.deliverables,
              evaluationCriteria: assignment.evaluationCriteria,
              passingScore,
              submissionText: trimmedWritten,
            }),
            config: {
              systemInstruction:
                'Grade this practical assessment objectively on a 0-100 scale against the deliverables and criteria. Reward concrete reasoning, edge-case handling, and clear metrics. Return concise, plain-English feedback.',
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                required: ['score', 'passed', 'reviewerSummary', 'rubricBreakdown'],
                properties: {
                  score: { type: Type.INTEGER },
                  passed: { type: Type.BOOLEAN },
                  reviewerSummary: { type: Type.STRING },
                  rubricBreakdown: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      required: ['criterion', 'score', 'note'],
                      properties: {
                        criterion: { type: Type.STRING },
                        score: { type: Type.INTEGER },
                        note: { type: Type.STRING },
                      },
                    },
                  },
                },
              },
            },
          });
          const parsed = JSON.parse((response.text ?? '{}').trim());
          writtenScore = Math.max(0, Math.min(100, Number(parsed.score) || 75));
          reviewerSummary = String(parsed.reviewerSummary || '');
          rubricBreakdown = Array.isArray(parsed.rubricBreakdown) ? parsed.rubricBreakdown : [];
        } else {
          throw new Error('Fallback to deterministic');
        }
      } catch {
        const det = computeDeterministicAssessmentGrade(
          trimmedWritten,
          assignment.evaluationCriteria?.length
            ? assignment.evaluationCriteria
            : ['Problem solving depth', 'Practical execution', 'Metrics & clarity']
        );
        writtenScore = det.score;
        reviewerSummary = det.feedback;
        rubricBreakdown = det.rubricBreakdown;
      }
    }

    const finalScore =
      quizScorePercent !== null && trimmedWritten.length > 0
        ? Math.round(quizScorePercent * 0.4 + writtenScore * 0.6)
        : quizScorePercent !== null
        ? quizScorePercent
        : writtenScore;

    if (quizTotalCount > 0) {
      rubricBreakdown = [
        {
          criterion: `Multiple-Choice Quiz (${quizCorrectCount}/${quizTotalCount} correct)`,
          score: quizScorePercent ?? 0,
          note:
            quizCorrectCount === quizTotalCount
              ? 'Answered every role quiz question correctly.'
              : `Got ${quizCorrectCount} of ${quizTotalCount} quiz questions right.`,
        },
        ...rubricBreakdown,
      ];
    }

    if (!reviewerSummary) {
      reviewerSummary =
        finalScore >= passingScore
          ? `Strong assessment result (${finalScore}/100).`
          : `Completed assessment (${finalScore}/100).`;
    }

    return {
      score: Math.max(0, Math.min(100, finalScore)),
      passed: finalScore >= passingScore,
      reviewerSummary,
      rubricBreakdown,
      quizCorrectCount,
      quizTotalCount,
    };
  }

  async function gradeTwoLongAnswersServer(
    jobTitle: string,
    longQuestions: Array<{ id: string; title: string; prompt: string; rubricPoints: string[]; maxMarks: number }>,
    answers: [string, string]
  ): Promise<{
    q1Marks: number;
    q1Note: string;
    q2Marks: number;
    q2Note: string;
    summary: string;
  }> {
    const a1 = (answers[0] || '').trim();
    const a2 = (answers[1] || '').trim();

    const deterministicScore = (text: string): { marks: number; note: string } => {
      if (!text) return { marks: 0, note: 'No written response submitted.' };
      const words = text.split(/\s+/).filter(Boolean).length;
      const hasNumbers = /\d+%|\d+\s?(ms|s|gb|mb|req|rps|qps|k|m|\$)/i.test(text);
      const hasTradeoff = /(trade-?off|fallback|latency|bottleneck|metric|monitor|rollback|scale|idempoten|retry|cache|index|root cause)/i.test(text);
      let pts = 1.5;
      if (words >= 35) pts += 1;
      if (words >= 80) pts += 0.5;
      if (hasNumbers) pts += 1;
      if (hasTradeoff) pts += 1;
      const clamped = Math.min(5, Math.max(0.5, Math.round(pts * 2) / 2));
      return {
        marks: clamped,
        note: `Scored ${clamped}/5 (${words} words${hasNumbers ? ', includes quantitative reasoning' : ''}${hasTradeoff ? ', covers trade-offs/safeguards' : ''}).`,
      };
    };

    const fb1 = deterministicScore(a1);
    const fb2 = deterministicScore(a2);

    if (!a1 && !a2) {
      return {
        q1Marks: 0,
        q1Note: fb1.note,
        q2Marks: 0,
        q2Note: fb2.note,
        summary: 'No long-answer responses were submitted.',
      };
    }

    if (!process.env.GEMINI_API_KEY) {
      return {
        q1Marks: fb1.marks,
        q1Note: fb1.note,
        q2Marks: fb2.marks,
        q2Note: fb2.note,
        summary: `Long-answer responses scored ${fb1.marks + fb2.marks}/10 across both 5-mark prompts.`,
      };
    }

    try {
      const response = await generateContentWithRetry({
        model: FAST_EXTRACT_MODEL,
        contents: `Grade two 5-mark long-answer exam responses for the role "${jobTitle}".
Be fair, strict, and award half-mark increments from 0 to 5 (0 if blank/nonsense, 5 for thorough structured reasoning with numbers, trade-offs, and metrics).

QUESTION 1 (5 Marks): ${longQuestions[0]?.prompt || ''}
RUBRIC 1: ${(longQuestions[0]?.rubricPoints || []).join(' | ')}
CANDIDATE ANSWER 1:
${a1 || '(Blank)'}

QUESTION 2 (5 Marks): ${longQuestions[1]?.prompt || ''}
RUBRIC 2: ${(longQuestions[1]?.rubricPoints || []).join(' | ')}
CANDIDATE ANSWER 2:
${a2 || '(Blank)'}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['q1Marks', 'q1Note', 'q2Marks', 'q2Note', 'summary'],
            properties: {
              q1Marks: { type: Type.NUMBER },
              q1Note: { type: Type.STRING },
              q2Marks: { type: Type.NUMBER },
              q2Note: { type: Type.STRING },
              summary: { type: Type.STRING },
            },
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        q1Marks?: number;
        q1Note?: string;
        q2Marks?: number;
        q2Note?: string;
        summary?: string;
      };
      const clamp5 = (n: unknown, fallback: number) => {
        const val = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
        return Math.max(0, Math.min(5, Math.round(val * 2) / 2));
      };
      const q1Marks = a1 ? clamp5(parsed.q1Marks, fb1.marks) : 0;
      const q2Marks = a2 ? clamp5(parsed.q2Marks, fb2.marks) : 0;
      return {
        q1Marks,
        q1Note: parsed.q1Note || fb1.note,
        q2Marks,
        q2Note: parsed.q2Note || fb2.note,
        summary: parsed.summary || `Graded long answers: ${q1Marks + q2Marks}/10.`,
      };
    } catch {
      return {
        q1Marks: fb1.marks,
        q1Note: fb1.note,
        q2Marks: fb2.marks,
        q2Note: fb2.note,
        summary: `Long-answer responses scored ${fb1.marks + fb2.marks}/10 across both 5-mark prompts.`,
      };
    }
  }

  app.get('/api/public/assessment', (req, res) => {
    const rawAssessment = String(req.query['assessment'] || req.query['quiz'] || '').trim();
    const rawCandidate = String(req.query['candidate'] || 'open-invite').trim();
    const rawSeed = String(req.query['seed'] || '').trim();
    if (!rawAssessment) {
      return res.status(400).json({ error: 'Missing assessment link ID.' });
    }

    const ctx = resolveAssessmentContext(rawAssessment, rawCandidate);
    const { record, candidates, matchedCandidate, candSlug } = ctx;
    const topCut = computeTopCutForCandidates(candidates, record.topPercent);
    const alreadySubmitted =
      matchedCandidate?.assignment?.status === 'submitted' ||
      matchedCandidate?.assignment?.status === 'evaluated';
    const qualifiedForInterview = Boolean(
      matchedCandidate &&
        (topCut.qualifiedIds.has(matchedCandidate.id) ||
          matchedCandidate.interview?.approvedByRecruiter)
    );

    const candidateSeed =
      candSlug === 'open-invite' && rawSeed
        ? slugifyId(rawSeed, `open-${Date.now()}`)
        : matchedCandidate?.anonymousCode || candSlug;

    const generatedExam = generateUniqueCandidateExam({
      jobSlug: record.jobSlug,
      jobTitle: record.jobTitle,
      candidateSeed,
      customMcqs: record.assignment.quizQuestions,
      customScenarioPrompt: record.assignment.scenarioPrompt,
      customDeliverables: record.assignment.deliverables,
    });

    const publicExam = stripExamAnswerKeys(generatedExam);

    return res.json({
      found: true,
      jobId: record.jobId,
      jobSlug: record.jobSlug,
      jobTitle: record.jobTitle,
      topPercent: record.topPercent,
      passingScore: record.passingScore,
      candidateCode:
        matchedCandidate?.anonymousCode ||
        (candSlug === 'open-invite' ? 'OPEN' : candSlug.toUpperCase()),
      candidateName: matchedCandidate?.fullName || '',
      candidateEmail: matchedCandidate?.email || '',
      isOpenInvite: !matchedCandidate,
      alreadySubmitted,
      existingScore: matchedCandidate?.assignment?.score,
      existingMcqScore: matchedCandidate?.assignment?.mcqScore,
      existingLongAnswerScore: matchedCandidate?.assignment?.longAnswerScore,
      existingTotalMarks: matchedCandidate?.assignment?.totalMarks,
      existingMaxMarks: matchedCandidate?.assignment?.maxMarks ?? 60,
      existingVariantCode: matchedCandidate?.assignment?.examVariantCode,
      existingProctorViolations: matchedCandidate?.assignment?.proctorViolations ?? 0,
      existingFeedback: matchedCandidate?.assignment?.reviewerSummary || '',
      existingBreakdown: matchedCandidate?.assignment?.rubricBreakdown || [],
      qualifiedForInterview,
      exam: publicExam,
    });
  });

  app.post('/api/public/assessment/submit', async (req, res) => {
    try {
      const {
        assessmentId,
        candidateCode,
        attemptSeed,
        candidateName,
        candidateEmail,
        mcqAnswers,
        longAnswers,
        proctorViolations,
        autoSubmittedDueToViolation,
        proctorSummary,
      } = req.body ?? {};

      if (!isNonEmptyString(assessmentId, 200)) {
        return res.status(400).json({ error: 'Invalid assessment link.' });
      }

      const ctx = resolveAssessmentContext(assessmentId, String(candidateCode || 'open-invite'));
      const { record, ownerWs, ownerUserId, candidates, matchedCandidate, candSlug } = ctx;

      const effectiveSeed =
        candSlug === 'open-invite' && typeof attemptSeed === 'string' && attemptSeed.trim()
          ? slugifyId(attemptSeed.trim(), 'open-invite')
          : matchedCandidate?.anonymousCode || candSlug;

      // Reconstruct the exact unique exam paper server-side so answer keys never touch the browser
      const generatedExam = generateUniqueCandidateExam({
        jobSlug: record.jobSlug,
        jobTitle: record.jobTitle,
        candidateSeed: effectiveSeed,
        customMcqs: record.assignment.quizQuestions,
        customScenarioPrompt: record.assignment.scenarioPrompt,
        customDeliverables: record.assignment.deliverables,
      });

      const safeMcqMap: Record<string, number> =
        mcqAnswers && typeof mcqAnswers === 'object' ? (mcqAnswers as Record<string, number>) : {};
      const safeLongTuple: [string, string] = [
        Array.isArray(longAnswers) && typeof longAnswers[0] === 'string' ? longAnswers[0].trim() : '',
        Array.isArray(longAnswers) && typeof longAnswers[1] === 'string' ? longAnswers[1].trim() : '',
      ];

      const longGrades = await gradeTwoLongAnswersServer(
        record.jobTitle,
        generatedExam.longAnswerQuestions,
        safeLongTuple
      );

      const examGrade = gradeGeneratedExam(generatedExam, safeMcqMap, [
        longGrades.q1Marks,
        longGrades.q2Marks,
      ]);

      const violations = Math.max(0, Math.min(20, Number(proctorViolations) || 0));
      const autoSub = Boolean(autoSubmittedDueToViolation);
      const passed = examGrade.normalizedScoreOutOf100 >= record.passingScore;

      const rubricBreakdown = [
        {
          criterion: `Section 1 · Technical Core (${examGrade.sectionScores.technical.correct}/${examGrade.sectionScores.technical.total})`,
          score: Math.round(
            (examGrade.sectionScores.technical.correct / Math.max(1, examGrade.sectionScores.technical.total)) * 100
          ),
          note: `${examGrade.sectionScores.technical.correct} of ${examGrade.sectionScores.technical.total} MCQs correct.`,
        },
        {
          criterion: `Section 2 · Quantitative & Numerical (${examGrade.sectionScores.numerical.correct}/${examGrade.sectionScores.numerical.total})`,
          score: Math.round(
            (examGrade.sectionScores.numerical.correct / Math.max(1, examGrade.sectionScores.numerical.total)) * 100
          ),
          note: `${examGrade.sectionScores.numerical.correct} of ${examGrade.sectionScores.numerical.total} numericals solved accurately.`,
        },
        {
          criterion: `Section 3 · Logical & Analytical (${examGrade.sectionScores.logical.correct}/${examGrade.sectionScores.logical.total})`,
          score: Math.round(
            (examGrade.sectionScores.logical.correct / Math.max(1, examGrade.sectionScores.logical.total)) * 100
          ),
          note: `${examGrade.sectionScores.logical.correct} of ${examGrade.sectionScores.logical.total} logical problems correct.`,
        },
        {
          criterion: `Section 4 · Applied & Practical (${examGrade.sectionScores.applied.correct}/${examGrade.sectionScores.applied.total})`,
          score: Math.round(
            (examGrade.sectionScores.applied.correct / Math.max(1, examGrade.sectionScores.applied.total)) * 100
          ),
          note: `${examGrade.sectionScores.applied.correct} of ${examGrade.sectionScores.applied.total} applied scenarios correct.`,
        },
        {
          criterion: `Long Answer Q1 (${longGrades.q1Marks}/5 marks)`,
          score: Math.round((longGrades.q1Marks / 5) * 100),
          note: longGrades.q1Note,
        },
        {
          criterion: `Long Answer Q2 (${longGrades.q2Marks}/5 marks)`,
          score: Math.round((longGrades.q2Marks / 5) * 100),
          note: longGrades.q2Note,
        },
      ];

      const proctorTag = autoSub
        ? `Auto-submitted after ${violations} lockdown violations.`
        : violations > 0
        ? `${violations} proctor warning(s) logged.`
        : 'Clean proctored session (0 warnings).';

      const reviewerSummary = `Scored ${examGrade.totalMarks}/${examGrade.maxMarks} marks (${examGrade.normalizedScoreOutOf100}%) on Paper ${generatedExam.variantCode}: ${examGrade.mcqCorrect}/50 MCQs + ${examGrade.longAnswerScore}/10 Long Answers. ${longGrades.summary} ${proctorTag}${proctorSummary ? ` ${String(proctorSummary).slice(0, 140)}` : ''}`.trim();

      const combinedWrittenText = `[Paper ${generatedExam.variantCode} | ${examGrade.mcqCorrect}/50 MCQs | ${examGrade.longAnswerScore}/10 Long Answers | Warnings: ${violations}]\n\n--- Long Answer Q1 (5 Marks) ---\n${safeLongTuple[0] || '(No response)'}\n\n--- Long Answer Q2 (5 Marks) ---\n${safeLongTuple[1] || '(No response)'}`;

      const safeName =
        (typeof candidateName === 'string' && candidateName.trim()) ||
        matchedCandidate?.fullName ||
        'Exam Applicant';
      const safeEmail =
        (typeof candidateEmail === 'string' && candidateEmail.trim().toLowerCase()) ||
        matchedCandidate?.email ||
        `${slugifyId(safeName, 'applicant')}@applicant.idecide.ai`;

      let targetCandidateId = matchedCandidate?.id || '';

      const assignmentPatch = {
        status: 'evaluated' as const,
        submittedAt: 'Just now',
        submissionText: combinedWrittenText,
        score: examGrade.normalizedScoreOutOf100,
        mcqScore: examGrade.mcqCorrect,
        longAnswerScore: examGrade.longAnswerScore,
        totalMarks: examGrade.totalMarks,
        maxMarks: examGrade.maxMarks,
        examVariantCode: generatedExam.variantCode,
        proctorViolations: violations,
        autoSubmittedDueToViolation: autoSub,
        passed,
        reviewerSummary,
        rubricBreakdown,
        evaluatedBy: 'ai' as const,
      };

      if (ownerWs && Array.isArray(ownerWs.candidates)) {
        if (matchedCandidate) {
          matchedCandidate.stage = passed ? 'assignment_passed' : 'hold';
          matchedCandidate.selectedForAssignment = true;
          matchedCandidate.assignment = {
            ...(matchedCandidate.assignment ?? { submissionText: '' }),
            ...assignmentPatch,
          };
        } else {
          const newId = `cand-exam-${Date.now()}`;
          const newCode = `EX-${Math.floor(1000 + Math.random() * 8999)}`;
          targetCandidateId = newId;
          ownerWs.candidates.unshift({
            id: newId,
            anonymousCode: newCode,
            fullName: safeName,
            email: safeEmail,
            phone: 'Submitted via Proctored Exam Link',
            avatarUrl: '',
            headline: `Exam Candidate · ${record.jobTitle}`,
            location: 'Remote',
            timezone: 'UTC',
            yearsExperience: 3,
            noticePeriodDays: 14,
            expectedComp: '',
            education: 'Submitted via Proctored Exam',
            graduationYear: new Date().getFullYear() - 3,
            source: 'upload',
            resumeSummary: reviewerSummary,
            resumeRawText: combinedWrittenText,
            skills: ['Proctored Exam Completed'],
            projects: [],
            stage: passed ? 'assignment_passed' : 'hold',
            qualityRatings: {},
            overallFitScore: examGrade.normalizedScoreOutOf100,
            resumeScoreOutOf50: Math.round(examGrade.normalizedScoreOutOf100 / 2),
            selectedForAssignment: true,
            resumeClaims: [
              {
                id: `claim-${newId}-1`,
                category: 'project',
                claimText: `Scored ${examGrade.totalMarks}/60 (${examGrade.normalizedScoreOutOf100}%) on unique Paper ${generatedExam.variantCode}`,
                status: 'pending',
              },
            ],
            matchedCriteria: [],
            missingCriteria: [],
            verificationQuestions: [],
            outreach: [],
            assignment: {
              sentAt: 'Shared Link',
              ...assignmentPatch,
            },
            interview: {
              id: `int-${newId}`,
              status: 'locked',
              approvedByRecruiter: false,
              mode: 'video',
              consentCaptured: false,
              accommodationRequested: false,
              currentStage: 'greeting',
              turns: [],
              integrityFlags: [],
            },
            dataRetentionExpiresAt: '2027-03-31',
          });
        }

        const topCut = computeTopCutForCandidates(ownerWs.candidates, record.topPercent);
        const qualifiedForInterview = topCut.qualifiedIds.has(targetCandidateId);
        if (qualifiedForInterview) {
          const targetObj = ownerWs.candidates.find((c) => c.id === targetCandidateId);
          if (targetObj && targetObj.interview) {
            targetObj.interview.approvedByRecruiter = true;
            targetObj.interview.status = 'ready';
          }
        }

        if (ownerUserId) {
          workspacesByUserId.set(ownerUserId, ownerWs);
        }
        saveStoreToDisk();

        const rankIdx = topCut.rankedIds.indexOf(targetCandidateId);
        return res.json({
          ok: true,
          score: examGrade.normalizedScoreOutOf100,
          mcqScore: examGrade.mcqCorrect,
          longAnswerScore: examGrade.longAnswerScore,
          totalMarks: examGrade.totalMarks,
          maxMarks: examGrade.maxMarks,
          passed,
          variantCode: generatedExam.variantCode,
          sectionScores: examGrade.sectionScores,
          longAnswerGrades: [
            {
              id: generatedExam.longAnswerQuestions[0].id,
              title: generatedExam.longAnswerQuestions[0].title,
              marks: longGrades.q1Marks,
              maxMarks: 5,
              note: longGrades.q1Note,
            },
            {
              id: generatedExam.longAnswerQuestions[1].id,
              title: generatedExam.longAnswerQuestions[1].title,
              marks: longGrades.q2Marks,
              maxMarks: 5,
              note: longGrades.q2Note,
            },
          ],
          reviewerSummary,
          rubricBreakdown,
          rank: rankIdx >= 0 ? rankIdx + 1 : 1,
          totalEvaluated: topCut.rankedIds.length || 1,
          qualifiedForInterview,
          topPercent: record.topPercent,
          proctorViolations: violations,
          autoSubmittedDueToViolation: autoSub,
        });
      }

      const qualifiedForInterview = examGrade.normalizedScoreOutOf100 >= Math.max(record.passingScore, 80);
      return res.json({
        ok: true,
        score: examGrade.normalizedScoreOutOf100,
        mcqScore: examGrade.mcqCorrect,
        longAnswerScore: examGrade.longAnswerScore,
        totalMarks: examGrade.totalMarks,
        maxMarks: examGrade.maxMarks,
        passed,
        variantCode: generatedExam.variantCode,
        sectionScores: examGrade.sectionScores,
        longAnswerGrades: [
          {
            id: generatedExam.longAnswerQuestions[0].id,
            title: generatedExam.longAnswerQuestions[0].title,
            marks: longGrades.q1Marks,
            maxMarks: 5,
            note: longGrades.q1Note,
          },
          {
            id: generatedExam.longAnswerQuestions[1].id,
            title: generatedExam.longAnswerQuestions[1].title,
            marks: longGrades.q2Marks,
            maxMarks: 5,
            note: longGrades.q2Note,
          },
        ],
        reviewerSummary,
        rubricBreakdown,
        rank: 1,
        totalEvaluated: Math.max(1, candidates.length),
        qualifiedForInterview,
        topPercent: record.topPercent,
        proctorViolations: violations,
        autoSubmittedDueToViolation: autoSub,
      });
    } catch (err) {
      return handleApiError(res, err, 'public-assessment-submit');
    }
  });

  // =========================================================================
  // 4. MULTI-AGENT RESUME ASSESSMENT & DYNAMIC RUBRIC ENGINE AI ROUTES
  // =========================================================================

  // 0. Parse Uploaded PDF / Word (.docx, .doc) / RTF / ODT / JPEG / PNG / WEBP / HTML / Text Document
  app.post('/api/ai/parse-file', async (req, res) => {
    try {
      const { fileName, mimeType, dataBase64, kind } = req.body ?? {};
      const safeName = typeof fileName === 'string' ? fileName.slice(0, 200) : 'document';
      const docKind: 'resume' | 'job_description' =
        kind === 'job_description' ? 'job_description' : 'resume';
      const normalizedMime = String(mimeType || '')
        .trim()
        .toLowerCase()
        .replace(/^image\/jpg$/, 'image/jpeg');

      const allowedMultimodal = new Set([
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif',
        'image/bmp',
      ]);

      if (typeof dataBase64 !== 'string' || !dataBase64.trim()) {
        return res.status(400).json({ error: 'File content is empty.' });
      }
      if (dataBase64.length > 22 * 1024 * 1024) {
        return res.status(413).json({ error: 'File is too large. Please keep files under 15 MB.' });
      }

      const cleanBase64 = dataBase64.includes(',')
        ? dataBase64.slice(dataBase64.indexOf(',') + 1).trim()
        : dataBase64.trim();

      // Handle Word (.docx, .doc), RTF, ODT, HTML, TXT, MD, CSV, JSON directly on server
      if (isLocalParsableDocument(safeName, normalizedMime)) {
        const buf = Buffer.from(cleanBase64, 'base64');
        const localParsed = await extractOfficeOrTextDocument(
          buf,
          safeName,
          normalizedMime,
          docKind
        );
        if (!localParsed.extractedText) {
          return res.status(422).json({
            rejected: true,
            isRelevant: false,
            detectedDocumentType: 'Empty or Unreadable Document',
            error: `"${safeName}" contained no readable text and was disregarded.`,
          });
        }
        const relevance = validateDocumentRelevance(localParsed.extractedText, docKind, safeName);
        if (!relevance.valid) {
          return res.status(422).json({
            rejected: true,
            isRelevant: false,
            detectedDocumentType: relevance.detectedType,
            error: relevance.reason,
          });
        }
        return res.json({
          ...localParsed,
          isRelevant: true,
          detectedDocumentType: relevance.detectedType,
        });
      }

      if (!allowedMultimodal.has(normalizedMime)) {
        return res.status(400).json({
          error:
            'Unsupported file format. Supported formats: PDF, Word (.docx, .doc), JPEG, PNG, WEBP, RTF, ODT, HTML, TXT, MD, CSV.',
        });
      }

      const docLabel = docKind === 'job_description' ? 'job description' : 'candidate resume / CV';
      const response = await generateContentWithRetry({
        model: MODEL_NAME,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: cleanBase64,
              },
            },
            {
              text: `FIRST, strictly verify whether this uploaded file ("${safeName}") is genuinely a ${docLabel}.
If this file is UNRELATED — such as a personal photo, selfie, meme, animal/nature image, random screenshot, invoice, receipt, tax form, recipe, grocery list, blank page, school homework, legal contract, or a ${
                docKind === 'resume' ? 'job description instead of a resume' : 'candidate resume instead of a job description'
              } — set isRelevant to FALSE, describe what the file actually is in detectedDocumentType, write a short clear explanation in rejectionReason, and leave extractedText empty.
ONLY if isRelevant is TRUE, extract ALL readable text accurately and completely (preserving section headings, job titles, companies, dates, skills, education, bullet points, metrics, and links verbatim without inventing anything).
${
  docKind === 'job_description'
    ? 'If relevant, also extract the concise job title into detectedTitle (leave detectedName empty).'
    : 'If relevant, also extract the candidate full name into detectedName if visible (leave detectedTitle empty).'
}`,
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['isRelevant', 'detectedDocumentType', 'extractedText'],
            properties: {
              isRelevant: { type: Type.BOOLEAN },
              detectedDocumentType: { type: Type.STRING },
              rejectionReason: { type: Type.STRING },
              extractedText: { type: Type.STRING },
              detectedName: { type: Type.STRING },
              detectedTitle: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const detectedDocumentType =
        typeof parsed.detectedDocumentType === 'string' && parsed.detectedDocumentType.trim()
          ? parsed.detectedDocumentType.trim()
          : 'Unrelated File';
      if (parsed.isRelevant === false) {
        return res.status(422).json({
          rejected: true,
          isRelevant: false,
          detectedDocumentType,
          error:
            (typeof parsed.rejectionReason === 'string' && parsed.rejectionReason.trim()) ||
            `"${safeName}" appears to be "${detectedDocumentType}" rather than a ${docLabel}, so it was disregarded.`,
        });
      }

      const extractedText =
        typeof parsed.extractedText === 'string' ? parsed.extractedText.trim() : '';
      if (!extractedText) {
        return res.status(422).json({
          rejected: true,
          isRelevant: false,
          detectedDocumentType,
          error: `"${safeName}" had no readable ${docLabel} content and was disregarded.`,
        });
      }

      const relevanceGuard = validateDocumentRelevance(extractedText, docKind, safeName);
      if (!relevanceGuard.valid) {
        return res.status(422).json({
          rejected: true,
          isRelevant: false,
          detectedDocumentType: relevanceGuard.detectedType,
          error: relevanceGuard.reason,
        });
      }

      return res.json({
        isRelevant: true,
        detectedDocumentType,
        extractedText,
        detectedName: typeof parsed.detectedName === 'string' ? parsed.detectedName.trim() : '',
        detectedTitle: typeof parsed.detectedTitle === 'string' ? parsed.detectedTitle.trim() : '',
      });
    } catch (err) {
      return handleApiError(res, err, 'parse-file');
    }
  });

  // 1. Auto-Generate 5-Dimension Dynamic Rubric from JD (~1.7s)
  app.post('/api/ai/extract-job', async (req, res) => {
    try {
      const { rawDescription } = req.body ?? {};
      if (!isNonEmptyString(rawDescription, 15000)) {
        return res.status(400).json({ error: 'Please provide a job description or role prompt.' });
      }
      const jdCheck = validateDocumentRelevance(rawDescription, 'job_description');
      if (!jdCheck.valid) {
        return res.status(422).json({
          rejected: true,
          detectedDocumentType: jdCheck.detectedType,
          error: jdCheck.reason,
        });
      }

      const response = await generateContentWithRetry({
        model: FAST_EXTRACT_MODEL,
        contents: `FIRST verify whether this text is genuinely a job description or hiring requirement. If it is unrelated content (an invoice, receipt, recipe, personal story, gibberish, or non-hiring document), set isValidJobDescription to false and explain briefly in rejectionReason.
Otherwise set isValidJobDescription to true and parse this Job Description into a structured hiring profile and a 5-dimension Dynamic Rubric:
1) role title, roleLevel, minYearsExperience, and 5-8 mustHaveSkills
2) EXACTLY 5 rubric dimensions — ONE for EACH of these 5 categories:
   - education (Education & Credentials)
   - experience (Experience & Trajectory)
   - hard_skills (Hard & Technical Skills)
   - competencies (Role-Based Competencies / STAR impact)
   - contextual (Contextual & Research Factors / portfolio & adaptability)
   For each dimension provide: name, concise description (<=18 words), weightPercent (integers summing to 100), isKnockout (boolean: mark 1-2 core dimensions as knockout must-haves), knockoutMinScore (integer 55-75), and configurableParams (concise parameter string).
3) A tailored resumeFormat (templateName, 4-5 requiredSections, requireQuantifiedMetrics, customInstructions).

Job Description:
${rawDescription.trim()}`,
        config: {
          systemInstruction:
            'You are a Principal HR-Tech AI Architect. Reject unrelated non-job documents with isValidJobDescription=false. For valid job descriptions, always output all 5 distinct rubric dimensions (education, experience, hard_skills, competencies, contextual) with integer weights summing to 100 and clear knockout vs weighted classification.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['isValidJobDescription', 'title', 'mustHaveSkills', 'qualities', 'resumeFormat'],
            properties: {
              isValidJobDescription: { type: Type.BOOLEAN },
              rejectionReason: { type: Type.STRING },
              title: { type: Type.STRING },
              roleLevel: { type: Type.STRING },
              minYearsExperience: { type: Type.INTEGER },
              mustHaveSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
              qualities: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: [
                    'name',
                    'description',
                    'weightPercent',
                    'category',
                    'isKnockout',
                    'knockoutMinScore',
                    'configurableParams',
                  ],
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                    weightPercent: { type: Type.INTEGER },
                    category: {
                      type: Type.STRING,
                      enum: ['education', 'experience', 'hard_skills', 'competencies', 'contextual'],
                    },
                    isKnockout: { type: Type.BOOLEAN },
                    knockoutMinScore: { type: Type.INTEGER },
                    configurableParams: { type: Type.STRING },
                  },
                },
              },
              resumeFormat: {
                type: Type.OBJECT,
                required: ['templateName', 'requiredSections', 'requireQuantifiedMetrics', 'customInstructions'],
                properties: {
                  templateName: { type: Type.STRING },
                  requiredSections: { type: Type.ARRAY, items: { type: Type.STRING } },
                  requireQuantifiedMetrics: { type: Type.BOOLEAN },
                  customInstructions: { type: Type.STRING },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      if (parsed.isValidJobDescription === false) {
        return res.status(422).json({
          rejected: true,
          error:
            (typeof parsed.rejectionReason === 'string' && parsed.rejectionReason.trim()) ||
            'The uploaded text does not appear to be a job description and was disregarded.',
        });
      }
      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'extract-job');
    }
  });

  // 2. Single-Candidate Ingestion + 6-Agent Multi-Agent Assessment (~2.5s)
  app.post('/api/ai/score-candidate', async (req, res) => {
    try {
      const { resumeText, jobTitle, qualities, blindMode, resumeFormat, fileName } = req.body ?? {};
      if (!isNonEmptyString(resumeText, 24000) || !Array.isArray(qualities) || qualities.length === 0) {
        return res.status(400).json({ error: 'Resume text and active rubric dimensions are required.' });
      }

      const preCheck = validateDocumentRelevance(
        resumeText,
        'resume',
        typeof fileName === 'string' ? fileName : undefined
      );
      if (!preCheck.valid) {
        return res.status(422).json({
          rejected: true,
          isValidResume: false,
          detectedDocumentType: preCheck.detectedType,
          error: preCheck.reason,
        });
      }

      const activeFormat: ResumeFormatSpec = resumeFormat ?? DEFAULT_SERVER_RESUME_FORMAT;
      const response = await generateContentWithRetry({
        model: FAST_EXTRACT_MODEL,
        contents: JSON.stringify({
          jobTitle,
          piiAnonymized: Boolean(blindMode),
          employerResumeFormat: {
            templateName: activeFormat.templateName,
            requiredSections: activeFormat.requiredSections,
            requireQuantifiedMetrics: activeFormat.requireQuantifiedMetrics,
            customInstructions: activeFormat.customInstructions,
          },
          rubricDimensions: qualities.map(
            (q: {
              id: string;
              name: string;
              category?: string;
              description: string;
              weightPercent?: number;
              isKnockout?: boolean;
              configurableParams?: string;
            }) => ({
              id: q.id,
              name: q.name,
              category: q.category || 'hard_skills',
              weightPercent: q.weightPercent ?? 20,
              isKnockout: Boolean(q.isKnockout),
              params: q.configurableParams || q.description,
            })
          ),
          resumeText,
        }),
        config: {
          systemInstruction:
            'You are a 6-Agent Multi-Agent Resume Assessment Orchestrator. CRITICAL GATEKEEPER STEP: First determine whether resumeText is genuinely a candidate resume/CV. If resumeText is UNRELATED (an invoice, receipt, recipe, essay, story, news article, textbook notes, product manual, job description, random chat, or gibberish), you MUST set isValidResume=false, specify detectedDocumentType and a concise rejectionReason, and DO NOT invent scores (set all dimensionScores to 0). Only when isValidResume=true, independently evaluate across: (1) Ingestion & Normalization, (2) Domain & Technical Verifier, (3) Competency & STAR Impact Agent, (4) Experience & Trajectory Auditor, and (5) Devil’s Advocate Red-Flag Agent. Also verify employerResumeFormat and generate 3-5 targeted interview probeQuestions. Every claim must cite verbatim spans from resumeText.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: [
              'isValidResume',
              'detectedDocumentType',
              'fullName',
              'headline',
              'location',
              'yearsExperience',
              'education',
              'skills',
              'resumeSummary',
              'projects',
              'formatCheck',
              'dimensionScores',
              'agents',
              'probeQuestions',
              'matchedCriteria',
              'missingCriteria',
            ],
            properties: {
              isValidResume: { type: Type.BOOLEAN },
              detectedDocumentType: { type: Type.STRING },
              rejectionReason: { type: Type.STRING },
              fullName: { type: Type.STRING },
              headline: { type: Type.STRING },
              location: { type: Type.STRING },
              yearsExperience: { type: Type.NUMBER },
              education: { type: Type.STRING },
              skills: { type: Type.ARRAY, items: { type: Type.STRING } },
              resumeSummary: { type: Type.STRING },
              projects: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['name', 'impact'],
                  properties: { name: { type: Type.STRING }, impact: { type: Type.STRING } },
                },
              },
              formatCheck: {
                type: Type.OBJECT,
                required: ['passed', 'complianceScore', 'matchedSections', 'missingSections', 'hasMetrics', 'feedback'],
                properties: {
                  passed: { type: Type.BOOLEAN },
                  complianceScore: { type: Type.INTEGER },
                  matchedSections: { type: Type.ARRAY, items: { type: Type.STRING } },
                  missingSections: { type: Type.ARRAY, items: { type: Type.STRING } },
                  hasMetrics: { type: Type.BOOLEAN },
                  feedback: { type: Type.STRING },
                },
              },
              dimensionScores: {
                type: Type.OBJECT,
                required: ['education', 'experience', 'hard_skills', 'competencies', 'contextual'],
                properties: {
                  education: { type: Type.INTEGER },
                  experience: { type: Type.INTEGER },
                  hard_skills: { type: Type.INTEGER },
                  competencies: { type: Type.INTEGER },
                  contextual: { type: Type.INTEGER },
                },
              },
              agents: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['agentId', 'agentName', 'score', 'confidence', 'verdict', 'citations'],
                  properties: {
                    agentId: {
                      type: Type.STRING,
                      enum: [
                        'ingestion',
                        'technical_verifier',
                        'competency_impact',
                        'experience_trajectory',
                        'devils_advocate',
                      ],
                    },
                    agentName: { type: Type.STRING },
                    score: { type: Type.INTEGER },
                    confidence: { type: Type.STRING, enum: ['High', 'Medium', 'Low'] },
                    verdict: { type: Type.STRING },
                    citations: { type: Type.ARRAY, items: { type: Type.STRING } },
                    flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    verifiedSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
                    listedOnlySkills: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                },
              },
              probeQuestions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['question', 'targetDimension', 'reason'],
                  properties: {
                    question: { type: Type.STRING },
                    targetDimension: {
                      type: Type.STRING,
                      enum: ['education', 'experience', 'hard_skills', 'competencies', 'contextual'],
                    },
                    reason: { type: Type.STRING },
                  },
                },
              },
              matchedCriteria: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['qualityId', 'qualityName', 'quote', 'source', 'assessment'],
                  properties: {
                    qualityId: { type: Type.STRING },
                    qualityName: { type: Type.STRING },
                    quote: { type: Type.STRING },
                    source: { type: Type.STRING },
                    assessment: { type: Type.STRING },
                  },
                },
              },
              missingCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      if (parsed.isValidResume === false) {
        const docType =
          typeof parsed.detectedDocumentType === 'string' && parsed.detectedDocumentType.trim()
            ? parsed.detectedDocumentType.trim()
            : 'Unrelated Document';
        const reason =
          (typeof parsed.rejectionReason === 'string' && parsed.rejectionReason.trim()) ||
          `Disregarded unrelated file (${docType}) — not a candidate resume.`;
        return res.status(422).json({
          rejected: true,
          isValidResume: false,
          detectedDocumentType: docType,
          error: reason,
        });
      }
      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'score-candidate');
    }
  });

  // 2b. Deep 6-Agent Live Audit for a Specific Candidate (Parallel Specialized Agents)
  app.post('/api/ai/multi-agent-evaluate', async (req, res) => {
    try {
      const { candidate, jobTitle, qualities, blindMode } = req.body ?? {};
      if (!candidate || !isNonEmptyString(candidate.resumeRawText || candidate.resumeSummary, 24000)) {
        return res.status(400).json({ error: 'Candidate resume text is required for multi-agent audit.' });
      }

      // PII Anonymization Gate (US 2.1): strip PII before agent prompts when blindMode is active
      const anonymizedResume = Boolean(blindMode)
        ? String(candidate.resumeRawText || candidate.resumeSummary || '')
            .replace(new RegExp(String(candidate.fullName || '___').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[REDACTED_NAME]')
            .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
            .replace(/\b(19|20)\d{2}\b/g, '[YEAR]')
        : String(candidate.resumeRawText || candidate.resumeSummary || '');

      const rubricContext = JSON.stringify(
        (Array.isArray(qualities) ? qualities : []).map(
          (q: { category: string; name: string; weightPercent: number; isKnockout?: boolean; configurableParams?: string }) => ({
            dimension: q.category,
            name: q.name,
            weightPercent: q.weightPercent,
            isKnockout: Boolean(q.isKnockout),
            params: q.configurableParams || '',
          })
        )
      );

      const candidateContext = JSON.stringify({
        candidateCode: candidate.anonymousCode || 'CAND',
        headline: candidate.headline || '',
        yearsExperience: candidate.yearsExperience || 0,
        skills: Array.isArray(candidate.skills) ? candidate.skills : [],
        projects: Array.isArray(candidate.projects) ? candidate.projects : [],
        education: Boolean(blindMode) ? '[REDACTED_INSTITUTION]' : candidate.education || '',
        resumeText: anonymizedResume.slice(0, 4500),
      });

      const ai = getGeminiClient();

      // Run 2 parallel specialized agent groups to keep total latency ~2.2-3.0s while ensuring genuine independent adversarial critique!
      const [coreAgentsRes, adversarialRes] = await Promise.all([
        ai.models.generateContent({
          model: FAST_EXTRACT_MODEL,
          contents: `Role: ${jobTitle || 'Open Role'}\nLive Rubric: ${rubricContext}\nCandidate JSON: ${candidateContext}`,
          config: {
            systemInstruction:
              'Run 4 independent hiring evaluation agents on this Candidate JSON: (1) Ingestion & Education Credentials Agent -> education (0-100), (2) Domain & Technical Verifier -> hard_skills (0-100), classify verifiedSkills (proven in projects) vs listedOnlySkills (unsubstantiated keywords), (3) Competency & STAR Impact Agent -> competencies (0-100) with 2 STAR highlights (situation, action, result), (4) Experience & Trajectory Auditor -> experience (0-100). Cite verbatim quotes from resumeText.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              required: [
                'educationScore',
                'educationVerdict',
                'educationCitations',
                'hardSkillsScore',
                'hardSkillsVerdict',
                'hardSkillsCitations',
                'verifiedSkills',
                'listedOnlySkills',
                'competenciesScore',
                'competenciesVerdict',
                'competenciesCitations',
                'starHighlights',
                'experienceScore',
                'experienceVerdict',
                'experienceCitations',
              ],
              properties: {
                educationScore: { type: Type.INTEGER },
                educationVerdict: { type: Type.STRING },
                educationCitations: { type: Type.ARRAY, items: { type: Type.STRING } },
                hardSkillsScore: { type: Type.INTEGER },
                hardSkillsVerdict: { type: Type.STRING },
                hardSkillsCitations: { type: Type.ARRAY, items: { type: Type.STRING } },
                verifiedSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
                listedOnlySkills: { type: Type.ARRAY, items: { type: Type.STRING } },
                competenciesScore: { type: Type.INTEGER },
                competenciesVerdict: { type: Type.STRING },
                competenciesCitations: { type: Type.ARRAY, items: { type: Type.STRING } },
                starHighlights: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: ['situation', 'action', 'result'],
                    properties: {
                      situation: { type: Type.STRING },
                      action: { type: Type.STRING },
                      result: { type: Type.STRING },
                    },
                  },
                },
                experienceScore: { type: Type.INTEGER },
                experienceVerdict: { type: Type.STRING },
                experienceCitations: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        }),
        ai.models.generateContent({
          model: FAST_EXTRACT_MODEL,
          contents: `Role: ${jobTitle || 'Open Role'}\nLive Rubric: ${rubricContext}\nCandidate JSON: ${candidateContext}`,
          config: {
            systemInstruction:
              'You are the independent Devil’s Advocate (Red-Flag & Gap) Agent and Contextual Factor Auditor. Actively scrutinize this candidate for missing knockout criteria, keyword stuffing, inflated titles, unverified impact claims, or timeline gaps to prevent over-scoring. Output contextualScore (0-100), devilsAdvocateScore (0-100 where lower = more severe risk), specific flags[], verdict, and 3-5 sharp, evidence-backed interview probeQuestions targeting weak or ambiguous areas.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              required: ['contextualScore', 'devilsAdvocateScore', 'verdict', 'flags', 'citations', 'probeQuestions'],
              properties: {
                contextualScore: { type: Type.INTEGER },
                devilsAdvocateScore: { type: Type.INTEGER },
                verdict: { type: Type.STRING },
                flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                citations: { type: Type.ARRAY, items: { type: Type.STRING } },
                probeQuestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: ['question', 'targetDimension', 'reason'],
                    properties: {
                      question: { type: Type.STRING },
                      targetDimension: {
                        type: Type.STRING,
                        enum: ['education', 'experience', 'hard_skills', 'competencies', 'contextual'],
                      },
                      reason: { type: Type.STRING },
                    },
                  },
                },
              },
            },
          },
        }),
      ]);

      const core = JSON.parse((coreAgentsRes.text ?? '{}').trim());
      const adv = JSON.parse((adversarialRes.text ?? '{}').trim());

      const clamp100 = (n: unknown, fb = 65) =>
        typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fb;

      const dimensionScores = {
        education: clamp100(core.educationScore, 70),
        experience: clamp100(core.experienceScore, 70),
        hard_skills: clamp100(core.hardSkillsScore, 70),
        competencies: clamp100(core.competenciesScore, 70),
        contextual: clamp100(adv.contextualScore, 70),
      };

      const agents = [
        {
          agentId: 'ingestion',
          agentName: 'Ingestion & Normalization Agent',
          dimensionKey: 'education',
          score: dimensionScores.education,
          confidence: 'High',
          verdict: core.educationVerdict || 'Normalized resume & verified credentials.',
          citations: Array.isArray(core.educationCitations) ? core.educationCitations : [],
          flags: Boolean(blindMode) ? ['PII redacted before downstream agent scoring.'] : [],
        },
        {
          agentId: 'technical_verifier',
          agentName: 'Domain & Technical Verifier',
          dimensionKey: 'hard_skills',
          score: dimensionScores.hard_skills,
          confidence: (core.verifiedSkills?.length ?? 0) >= 3 ? 'High' : 'Medium',
          verdict: core.hardSkillsVerdict || 'Audited technical stack depth.',
          citations: Array.isArray(core.hardSkillsCitations) ? core.hardSkillsCitations : [],
          verifiedSkills: Array.isArray(core.verifiedSkills) ? core.verifiedSkills : [],
          listedOnlySkills: Array.isArray(core.listedOnlySkills) ? core.listedOnlySkills : [],
        },
        {
          agentId: 'competency_impact',
          agentName: 'Competency & STAR Impact Agent',
          dimensionKey: 'competencies',
          score: dimensionScores.competencies,
          confidence: (core.starHighlights?.length ?? 0) >= 1 ? 'High' : 'Medium',
          verdict: core.competenciesVerdict || 'Evaluated STAR outcomes & leadership scope.',
          citations: Array.isArray(core.competenciesCitations) ? core.competenciesCitations : [],
          starHighlights: Array.isArray(core.starHighlights) ? core.starHighlights : [],
        },
        {
          agentId: 'experience_trajectory',
          agentName: 'Experience & Trajectory Auditor',
          dimensionKey: 'experience',
          score: dimensionScores.experience,
          confidence: 'High',
          verdict: core.experienceVerdict || 'Audited career progression and tenure.',
          citations: Array.isArray(core.experienceCitations) ? core.experienceCitations : [],
        },
        {
          agentId: 'devils_advocate',
          agentName: "Devil's Advocate (Red-Flag Agent)",
          dimensionKey: 'contextual',
          score: clamp100(adv.devilsAdvocateScore, 65),
          confidence: 'High',
          verdict: adv.verdict || 'Completed adversarial gap and red-flag review.',
          citations: Array.isArray(adv.citations) ? adv.citations : [],
          flags: Array.isArray(adv.flags) ? adv.flags : [],
        },
      ];

      res.json({
        evaluatedAt: new Date().toISOString().slice(11, 19) + ' UTC',
        piiAnonymized: Boolean(blindMode),
        dimensionScores,
        agents,
        probeQuestions: Array.isArray(adv.probeQuestions) ? adv.probeQuestions.slice(0, 5) : [],
      });
    } catch (err) {
      handleApiError(res, err, 'multi-agent-evaluate');
    }
  });

  // 2c. Fast Batch Multi-Agent Audit & Format Check for the Entire Talent Pool (~2-3s)
  app.post('/api/ai/check-pool', async (req, res) => {
    try {
      const { jobTitle, qualities, resumeFormat, candidates, blindMode } = req.body ?? {};
      if (!Array.isArray(qualities) || qualities.length === 0 || !Array.isArray(candidates) || candidates.length === 0) {
        return res.status(400).json({ error: 'Rubric dimensions and candidates list are required.' });
      }
      const activeFormat: ResumeFormatSpec = resumeFormat ?? DEFAULT_SERVER_RESUME_FORMAT;
      const batch = candidates
        .slice(0, 15)
        .map((c: { id: string; fullName?: string; headline?: string; resumeRawText?: string; skills?: string[] }) => ({
          id: c.id,
          headline: c.headline || '',
          skills: Array.isArray(c.skills) ? c.skills.slice(0, 10) : [],
          resumeSnippet: String(c.resumeRawText || '').slice(0, 950),
        }));

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: FAST_EXTRACT_MODEL,
        contents: JSON.stringify({
          jobTitle: jobTitle || 'Open Role',
          piiAnonymized: Boolean(blindMode),
          employerResumeFormat: {
            requiredSections: activeFormat.requiredSections,
            requireQuantifiedMetrics: activeFormat.requireQuantifiedMetrics,
            customInstructions: activeFormat.customInstructions,
          },
          rubricDimensions: qualities.map(
            (q: { id: string; name: string; category?: string; weightPercent?: number; isKnockout?: boolean; configurableParams?: string }) => ({
              dimension: q.category || 'hard_skills',
              name: q.name,
              weightPercent: q.weightPercent ?? 20,
              isKnockout: Boolean(q.isKnockout),
              params: q.configurableParams || '',
            })
          ),
          candidates: batch,
        }),
        config: {
          systemInstruction:
            'Run a consistent, zero-randomness Multi-Agent Batch Audit across every candidateId. For each candidate return: (1) dimensionScores (0-100 for education, experience, hard_skills, competencies, contextual), (2) devilsAdvocateScore (0-100 where lower = more severe risk/gap) + primaryRedFlag (empty string if none), (3) formatCheck (passed, complianceScore 0-100, missingSections, hasMetrics, feedback), and (4) topEvidenceQuote (verbatim snippet).',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['results'],
            properties: {
              results: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: [
                    'candidateId',
                    'dimensionScores',
                    'devilsAdvocateScore',
                    'primaryRedFlag',
                    'formatCheck',
                    'topEvidenceQuote',
                  ],
                  properties: {
                    candidateId: { type: Type.STRING },
                    dimensionScores: {
                      type: Type.OBJECT,
                      required: ['education', 'experience', 'hard_skills', 'competencies', 'contextual'],
                      properties: {
                        education: { type: Type.INTEGER },
                        experience: { type: Type.INTEGER },
                        hard_skills: { type: Type.INTEGER },
                        competencies: { type: Type.INTEGER },
                        contextual: { type: Type.INTEGER },
                      },
                    },
                    devilsAdvocateScore: { type: Type.INTEGER },
                    primaryRedFlag: { type: Type.STRING },
                    formatCheck: {
                      type: Type.OBJECT,
                      required: ['passed', 'complianceScore', 'missingSections', 'hasMetrics', 'feedback'],
                      properties: {
                        passed: { type: Type.BOOLEAN },
                        complianceScore: { type: Type.INTEGER },
                        missingSections: { type: Type.ARRAY, items: { type: Type.STRING } },
                        hasMetrics: { type: Type.BOOLEAN },
                        feedback: { type: Type.STRING },
                      },
                    },
                    topEvidenceQuote: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'check-pool');
    }
  });

  // 3. Draft Hyper-Personalized Multi-Channel Outreach
  app.post('/api/ai/draft-outreach', async (req, res) => {
    try {
      const { candidateName, projects, skills, jobTitle, channel, stepDay } = req.body ?? {};
      if (!isNonEmptyString(jobTitle, 300)) {
        return res.status(400).json({ error: 'Job title is required to draft outreach.' });
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: FAST_EXTRACT_MODEL,
        contents: JSON.stringify({ candidateName, projects, skills, jobTitle, channel, stepDay }),
        config: {
          systemInstruction:
            'Draft concise, respectful, hyper-personalized recruiting outreach referencing 1-2 concrete candidate projects. Match channel tone (email: crisp professional; whatsapp: warm 3-sentence note with opt-out line; linkedin: brief InMail). Include clear next step (practical assignment before video interview).',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['subject', 'body'],
            properties: {
              subject: { type: Type.STRING },
              body: { type: Type.STRING },
            },
          },
        },
      });

      res.json(JSON.parse((response.text ?? '{}').trim()));
    } catch (err) {
      handleApiError(res, err, 'draft-outreach');
    }
  });

  // 4. Generate Practical Assignment & Quiz tailored to Job Qualities
  app.post('/api/ai/assignment-generate', async (req, res) => {
    try {
      const { jobTitle, roleLevel, qualities, passingScore } = req.body ?? {};
      if (!isNonEmptyString(jobTitle, 300) || !Array.isArray(qualities)) {
        return res.status(400).json({ error: 'Job title and qualities are required.' });
      }

      const response = await generateContentWithRetry({
        model: FAST_EXTRACT_MODEL,
        contents: JSON.stringify({ jobTitle, roleLevel, qualities, passingScore }),
        config: {
          systemInstruction:
            'Design a realistic, respectful 35-45 minute practical assessment AND 4 sharp multiple-choice quiz questions (each with 4 clear options and correctIndex 0-3) that directly test the role qualities before candidates advance to a video interview. Use simple, clear language.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: [
              'title',
              'estimatedMinutes',
              'scenarioPrompt',
              'deliverables',
              'evaluationCriteria',
              'quizQuestions',
            ],
            properties: {
              title: { type: Type.STRING },
              estimatedMinutes: { type: Type.INTEGER },
              scenarioPrompt: { type: Type.STRING },
              deliverables: { type: Type.ARRAY, items: { type: Type.STRING } },
              evaluationCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
              quizQuestions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['id', 'question', 'options', 'correctIndex'],
                  properties: {
                    id: { type: Type.STRING },
                    question: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                  },
                },
              },
            },
          },
        },
      });

      res.json(JSON.parse((response.text ?? '{}').trim()));
    } catch (err) {
      handleApiError(res, err, 'assignment-generate');
    }
  });

  // 5. Evaluate Candidate Assignment Submission against Passing Bar
  app.post('/api/ai/assignment-evaluate', async (req, res) => {
    try {
      const { assignment, submissionText, passingScore } = req.body ?? {};
      if (!isNonEmptyString(submissionText, 18000) || !assignment) {
        return res.status(400).json({ error: 'Assignment spec and candidate submission text are required.' });
      }

      const response = await generateContentWithRetry({
        model: MODEL_NAME,
        contents: JSON.stringify({
          assignmentTitle: assignment.title,
          scenarioPrompt: assignment.scenarioPrompt,
          deliverables: assignment.deliverables,
          evaluationCriteria: assignment.evaluationCriteria,
          passingScore: Number(passingScore || 75),
          submissionText,
        }),
        config: {
          systemInstruction:
            'Grade this practical assignment objectively on a 0-100 scale against the deliverables and evaluation criteria. Reward concrete reasoning, edge-case handling, and clear trade-offs. Penalize vague hand-waving. Set passed = (score >= passingScore).',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['score', 'passed', 'reviewerSummary', 'rubricBreakdown'],
            properties: {
              score: { type: Type.INTEGER },
              passed: { type: Type.BOOLEAN },
              reviewerSummary: { type: Type.STRING },
              rubricBreakdown: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['criterion', 'score', 'note'],
                  properties: {
                    criterion: { type: Type.STRING },
                    score: { type: Type.INTEGER },
                    note: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      res.json(JSON.parse((response.text ?? '{}').trim()));
    } catch (err) {
      handleApiError(res, err, 'assignment-evaluate');
    }
  });

  // 6. Adaptive Real-Time Teams Video Interview Turn Orchestrator (Verifies Resume Claims)
  app.post('/api/ai/interview-turn', async (req, res) => {
    try {
      const {
        candidateName,
        jobTitle,
        qualities,
        resumeSummary,
        resumeRawText,
        resumeClaims,
        assignmentSummary,
        companyFaq,
        currentStage,
        transcript,
        latestCandidateMessage,
      } = req.body ?? {};

      if (!isNonEmptyString(latestCandidateMessage, 6000)) {
        return res.status(400).json({ error: 'Candidate response text is required.' });
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: JSON.stringify({
          candidateName,
          jobTitle,
          qualities,
          resumeSummary,
          resumeRawText,
          resumeClaims,
          assignmentSummary,
          companyFaq,
          currentStage,
          transcript,
          latestCandidateMessage,
        }),
        config: {
          systemInstruction:
            'You are Clara, a warm, natural, genuinely human-sounding Senior Engineering Interviewer conducting a Microsoft Teams video interview. Speak naturally like a friendly senior colleague—use natural transitions, brief acknowledgments, and plain conversational phrasing (never sound scripted, stiff, or robotic). Your primary responsibility is to systematically CONFIRM EVERY CLAIM WRITTEN IN THE CANDIDATE RESUME (companies, roles, metrics, technical architectures, and education) alongside their practical assignment. Follow the 5-stage state machine: greeting -> resume_deep_dive -> technical_scenarios -> candidate_qa -> closing. For any resumeClaims discussed in the candidate message, return claimUpdates marking each claimId as "verified", "probing", or "discrepancy" with a short evidence note. Keep spokenResponse concise (2-3 warm natural sentences) so voice playback feels fluid.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: [
              'spokenResponse',
              'nextStage',
              'action',
              'probeReason',
              'shouldEndInterview',
              'claimUpdates',
            ],
            properties: {
              spokenResponse: { type: Type.STRING },
              nextStage: { type: Type.STRING },
              action: { type: Type.STRING },
              probeReason: { type: Type.STRING },
              shouldEndInterview: { type: Type.BOOLEAN },
              claimUpdates: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['claimId', 'status', 'note'],
                  properties: {
                    claimId: { type: Type.STRING },
                    status: { type: Type.STRING },
                    note: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      res.json(JSON.parse((response.text ?? '{}').trim()));
    } catch (err) {
      handleApiError(res, err, 'interview-turn');
    }
  });

  // 6b. Human-Like Studio Voice TTS via Gemini 3.8 Flash Lite TTS (WAV output, zero robotic speech)
  app.post('/api/ai/tts', async (req, res) => {
    try {
      const { text, voiceName } = req.body ?? {};
      if (!isNonEmptyString(text, 2500)) {
        return res.status(400).json({ error: 'Text is required for speech synthesis.' });
      }

      const allowedVoices = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'] as const;
      const selectedVoice = allowedVoices.includes(voiceName) ? voiceName : 'Kore';

      const ttsAi = getTtsGeminiClient();
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: text.trim(),
                speechMetadata: {
                  style:
                    'Warm, friendly, calm, genuinely human hiring manager speaking naturally on a Microsoft Teams video call with conversational phrasing and natural breath pacing',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: selectedVoice },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({ error: 'Voice model returned empty audio payload.' });
      }

      res.json({
        mimeType: 'audio/wav',
        audioBase64: base64Audio,
        voiceName: selectedVoice,
      });
    } catch (err) {
      handleApiError(res, err, 'tts');
    }
  });

  // 7. Post-Interview Evidence-Linked Scorecard Generator
  app.post('/api/ai/generate-scorecard', async (req, res) => {
    try {
      const { candidateName, jobTitle, qualities, turns } = req.body ?? {};
      if (!Array.isArray(turns) || turns.length === 0 || !Array.isArray(qualities)) {
        return res.status(400).json({ error: 'Interview transcript turns and rubric qualities are required.' });
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: JSON.stringify({ candidateName, jobTitle, qualities, turns }),
        config: {
          systemInstruction:
            'Synthesize an objective, evidence-linked interview scorecard. Every 1-5 dimension score, strength, and gap MUST cite an exact timestamp (MM:SS) and verbatim quote from the candidate turns in the transcript. Compute weighted overallScore (1.0-5.0). Never auto-reject solely on integrity flags or accessibility mode.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: [
              'overallScore',
              'recommendation',
              'executiveSummary',
              'dimensions',
              'strengths',
              'gaps',
              'communicationNotes',
              'chapters',
            ],
            properties: {
              overallScore: { type: Type.NUMBER },
              recommendation: { type: Type.STRING },
              executiveSummary: { type: Type.STRING },
              dimensions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: [
                    'qualityId',
                    'qualityName',
                    'score',
                    'weightPercent',
                    'evidenceTimestamp',
                    'evidenceQuote',
                    'rationale',
                  ],
                  properties: {
                    qualityId: { type: Type.STRING },
                    qualityName: { type: Type.STRING },
                    score: { type: Type.INTEGER },
                    weightPercent: { type: Type.INTEGER },
                    evidenceTimestamp: { type: Type.STRING },
                    evidenceQuote: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                  },
                },
              },
              strengths: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['point', 'timestamp'],
                  properties: {
                    point: { type: Type.STRING },
                    timestamp: { type: Type.STRING },
                  },
                },
              },
              gaps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['point', 'timestamp'],
                  properties: {
                    point: { type: Type.STRING },
                    timestamp: { type: Type.STRING },
                  },
                },
              },
              communicationNotes: { type: Type.STRING },
              chapters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['title', 'stage', 'timestamp'],
                  properties: {
                    title: { type: Type.STRING },
                    stage: { type: Type.STRING },
                    timestamp: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      res.json(JSON.parse((response.text ?? '{}').trim()));
    } catch (err) {
      handleApiError(res, err, 'generate-scorecard');
    }
  });

  // Mount Vite dev middleware in development, or serve built dist/ in production.
  // Start listening immediately so port 3000 binds within milliseconds on cold boot,
  // while the Vite middleware finishes warming up in parallel for incoming page requests.
  let viteServerRef: { close: () => Promise<void> } | null = null;

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const viteMiddlewarePromise = import('vite').then(async ({ createServer: createViteServer }) => {
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
        },
        appType: 'spa',
      });
      viteServerRef = vite;
      return vite.middlewares;
    });

    // Attach catch so an early rejection is logged rather than crashing unhandled
    viteMiddlewarePromise.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });

    app.use(async (req, res, next) => {
      try {
        const middlewares = await viteMiddlewarePromise;
        middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`iDecide server listening on http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      if (viteServerRef) {
        void viteServerRef.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

createServer().catch((err) => {
  console.error('Failed to start iDecide server:', err);
  process.exit(1);
});
