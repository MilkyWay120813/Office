export type AccountType = 'employer' | 'employee';
export type UserRole = 'recruiter' | 'hiring_manager' | 'org_admin' | 'candidate';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  accountType?: AccountType;
  authProvider?: 'email' | 'microsoft';
  title: string;
  organization: string;
  timezone: string;
  bio: string;
  createdAt: string;
}

export type WorkspaceTab =
  | 'qualities'
  | 'candidates'
  | 'assignments'
  | 'interview'
  | 'scorecards'
  | 'blueprint'
  | 'profile';

export type PipelineStage =
  | 'sourced'
  | 'rated'
  | 'assignment_sent'
  | 'assignment_submitted'
  | 'assignment_passed'
  | 'interview_approved'
  | 'interview_completed'
  | 'offer_ready'
  | 'hold'
  | 'rejected';

export type InterviewStage =
  | 'greeting'
  | 'resume_deep_dive'
  | 'technical_scenarios'
  | 'candidate_qa'
  | 'closing';

/**
 * 5 Core Rubric Dimensions per Dynamic Rubric Engine architecture:
 * 1. education     — Education & Credentials
 * 2. experience    — Experience & Trajectory
 * 3. hard_skills   — Hard & Technical Skills
 * 4. competencies  — Role-Based Competencies (STAR impact)
 * 5. contextual    — Contextual & Research Factors
 */
export type RubricDimensionKey =
  | 'education'
  | 'experience'
  | 'hard_skills'
  | 'competencies'
  | 'contextual';

/** Backward-compatible alias */
export type QualityCategory = RubricDimensionKey;

export type AgentId =
  | 'ingestion'
  | 'technical_verifier'
  | 'competency_impact'
  | 'experience_trajectory'
  | 'devils_advocate'
  | 'consensus_orchestrator';

export type ConfidenceLevel = 'High' | 'Medium' | 'Low';

export interface AgentCitation {
  quote: string;
  section: string;
  dimension: RubricDimensionKey;
}

export interface AgentEvaluation {
  agentId: AgentId;
  agentName: string;
  dimensionKey?: RubricDimensionKey;
  score: number; // 0-100
  confidence: ConfidenceLevel;
  verdict: string;
  citations: string[];
  flags?: string[];
  verifiedSkills?: string[];
  listedOnlySkills?: string[];
  starHighlights?: Array<{
    situation: string;
    action: string;
    result: string;
  }>;
}

export interface AgentConflictFlag {
  detected: boolean;
  severity: 'none' | 'moderate' | 'high';
  spreadPoints: number;
  highAgent: string;
  lowAgent: string;
  summary: string;
}

export interface MultiAgentAssessment {
  evaluatedAt: string;
  piiAnonymized: boolean;
  /** Cached 0-100 sub-scores per 5 rubric dimensions enabling <10ms instant live recalibration */
  dimensionScores: Record<RubricDimensionKey, number>;
  agents: AgentEvaluation[];
  conflictFlag: AgentConflictFlag;
  confidenceInterval: number; // e.g., +/- 3 points
  consensusSummary: string;
  probeQuestions: Array<{
    question: string;
    targetDimension: RubricDimensionKey;
    reason: string;
  }>;
}

export interface RubricVersionEntry {
  version: number;
  timestamp: string;
  author: string;
  summary: string;
  weightsSnapshot: Record<RubricDimensionKey, number>;
  knockoutsSnapshot: Record<RubricDimensionKey, boolean>;
}

export interface ResumeFormatSpec {
  templateName: string;
  requiredSections: string[];
  requireQuantifiedMetrics: boolean;
  strictFormatGate: boolean;
  maxPages: number;
  customInstructions: string;
}

export interface ResumeFormatCheck {
  passed: boolean;
  complianceScore: number; // 0-100
  matchedSections: string[];
  missingSections: string[];
  hasMetrics: boolean;
  feedback: string;
}

export interface QualityCriterion {
  id: string;
  name: string;
  description: string;
  /** Simple 1-5 priority rating (kept synced with weightPercent) */
  priorityRating: 1 | 2 | 3 | 4 | 5;
  /** Normalized percentage weight (sums to 100 across all 5 dimensions) */
  weightPercent: number;
  category: RubricDimensionKey;
  /** Knockout (Must-Have) gate toggle */
  isKnockout?: boolean;
  /** Minimum 0-100 dimension score required to survive knockout */
  knockoutMinScore?: number;
  /** Configurable parameters / rules for this rubric dimension */
  configurableParams?: string;
  anchors: {
    score1: string;
    score3: string;
    score5: string;
  };
}

export interface BiasWarning {
  phrase: string;
  category: 'age' | 'gender' | 'exclusionary_jargon' | 'ableist';
  suggestion: string;
}

export interface JobRequisition {
  id: string;
  title: string;
  department: string;
  roleLevel: string;
  locationPolicy: string;
  minYearsExperience: number;
  maxNoticePeriodDays: number;
  compensationBand: string;
  rawDescription: string;
  mustHaveSkills: string[];
  niceToHaveSkills: string[];
  qualities: QualityCriterion[];
  rubricVersions?: RubricVersionEntry[];
  autopilotMode: boolean;
  blindScreeningMode: boolean;
  assignmentPassThreshold: number; // 0-100 scale, default 75
  positionsNeeded: number;
  resumeLeniencyPercent: number;
  assignmentTopPercent: number;
  jdFileName?: string;
  driveFolderUrl?: string;
  extractPortfolioLinks?: boolean;
  highConsensusMode?: boolean;
  minPassScore?: number;
  resumeFormat?: ResumeFormatSpec;
  companyFaq: { question: string; answer: string }[];
}

export type ExamSectionKey =
  | 'technical'
  | 'numerical'
  | 'logical'
  | 'applied'
  | 'long_answer';

export interface AssessmentQuizQuestion {
  id: string;
  section?: Exclude<ExamSectionKey, 'long_answer'>;
  question: string;
  options: string[];
  correctIndex: number;
  marks?: number;
}

export interface ExamLongAnswerQuestion {
  id: string;
  title: string;
  prompt: string;
  rubricPoints: string[];
  maxMarks: number; // 5 marks each
}

export interface AssignmentSpec {
  id: string;
  jobId: string;
  title: string;
  estimatedMinutes: number; // 60 minutes standard exam
  passingScore: number; // 0-100
  scenarioPrompt: string;
  deliverables: string[];
  evaluationCriteria: string[];
  quizQuestions?: AssessmentQuizQuestion[];
  longAnswerQuestions?: ExamLongAnswerQuestion[];
}

export interface EvidenceQuote {
  qualityId: string;
  qualityName: string;
  quote: string;
  source: string;
  assessment: 'strong' | 'moderate' | 'gap';
}

export interface ResumeClaim {
  id: string;
  category: 'experience' | 'project' | 'metric' | 'education' | 'skill';
  claimText: string;
  status: 'pending' | 'probing' | 'verified' | 'discrepancy';
  verificationNote?: string;
}

export interface AssignmentSubmission {
  status: 'not_sent' | 'sent' | 'submitted' | 'evaluated';
  sentAt?: string;
  submittedAt?: string;
  assignmentLink?: string;
  submissionText: string;
  repoOrArtifactUrl?: string;
  score?: number; // 0-100 normalized
  mcqScore?: number; // out of 50
  longAnswerScore?: number; // out of 10 (2 x 5 marks)
  totalMarks?: number; // out of 60
  maxMarks?: number; // 60
  examVariantCode?: string;
  proctorViolations?: number;
  autoSubmittedDueToViolation?: boolean;
  rubricBreakdown?: { criterion: string; score: number; note: string }[];
  passed?: boolean;
  reviewerSummary?: string;
  evaluatedBy?: 'ai' | 'recruiter';
}

export interface OutreachEvent {
  id: string;
  channel: 'email' | 'whatsapp' | 'linkedin';
  stepDay: 0 | 3 | 7;
  subject: string;
  body: string;
  status: 'draft' | 'approved_sent' | 'replied' | 'halted';
  sentAt?: string;
}

export interface IntegrityFlag {
  timestamp: string;
  type: 'tab_switch' | 'long_pause' | 'audio_anomaly';
  detail: string;
  severity: 'info' | 'review';
}

export interface InterviewTurn {
  id: string;
  timestamp: string;
  secondsElapsed: number;
  speaker: 'ai_interviewer' | 'candidate';
  stage: InterviewStage;
  text: string;
  probeReason?: string;
}

export interface ScorecardDimension {
  qualityId: string;
  qualityName: string;
  score: number; // 1-5
  weightPercent: number;
  evidenceTimestamp: string;
  evidenceQuote: string;
  rationale: string;
}

export interface InterviewScorecard {
  overallScore: number; // 1-5 weighted
  recommendation: 'strong_advance' | 'advance' | 'hold' | 'no_hire';
  executiveSummary: string;
  dimensions: ScorecardDimension[];
  strengths: { point: string; timestamp: string }[];
  gaps: { point: string; timestamp: string }[];
  communicationNotes: string;
  chapters: { title: string; stage: InterviewStage; timestamp: string }[];
  generatedAt: string;
  hiringManagerDecision?: 'advance' | 'hold' | 'reject';
  hiringManagerNote?: string;
}

export interface InterviewSession {
  id: string;
  status: 'locked' | 'ready' | 'in_progress' | 'completed';
  approvedByRecruiter: boolean;
  approvedAt?: string;
  mode: 'video' | 'audio_only' | 'accessible_text';
  scheduledSlot?: string;
  consentCaptured: boolean;
  consentTimestamp?: string;
  accommodationRequested: boolean;
  accommodationNote?: string;
  currentStage: InterviewStage;
  turns: InterviewTurn[];
  integrityFlags: IntegrityFlag[];
  scorecard?: InterviewScorecard;
}

export interface CandidateProfile {
  id: string;
  anonymousCode: string;
  fullName: string;
  email: string;
  phone: string;
  avatarUrl: string;
  headline: string;
  location: string;
  timezone: string;
  yearsExperience: number;
  noticePeriodDays: number;
  expectedComp: string;
  education: string;
  graduationYear: number;
  source: 'upload' | 'ats_sync' | 'silver_medalist';
  priorRoleMatch?: string;
  resumeSummary: string;
  resumeRawText: string;
  skills: string[];
  projects: { name: string; impact: string }[];
  stage: PipelineStage;
  /** 1-5 rating per qualityId */
  qualityRatings: Record<string, number>;
  /** Computed 0-100 composite fit score from live rubric weights + cached agent sub-scores */
  overallFitScore: number;
  /** Resume grade strictly out of 50 */
  resumeScoreOutOf50: number;
  selectedForAssignment?: boolean;
  manualSelectionOverride?: boolean;
  formatCheck?: ResumeFormatCheck;
  /** 6-Agent Multi-Agent Assessment (cached evidence vectors for instant live recalibration) */
  multiAgent?: MultiAgentAssessment;
  resumeClaims: ResumeClaim[];
  matchedCriteria: EvidenceQuote[];
  missingCriteria: string[];
  verificationQuestions: string[];
  outreach: OutreachEvent[];
  assignment: AssignmentSubmission;
  interview: InterviewSession;
  referenceCheckTriggered?: boolean;
  offerSent?: boolean;
  offerSentAt?: string;
  dataRetentionExpiresAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorRole: UserRole;
  action: string;
  target: string;
  complianceTag: 'HITL_GATE' | 'CONSENT' | 'BLIND_MODE' | 'EVALUATION' | 'DATA_PRIVACY' | 'ATS_SYNC';
}
