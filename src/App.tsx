import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Loader2,
  LogOut,
  Save,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  AssignmentSpec,
  AuditLogEntry,
  CandidateProfile,
  IntegrityFlag,
  InterviewScorecard,
  InterviewStage,
  InterviewTurn,
  JobRequisition,
  MultiAgentAssessment,
  ResumeClaim,
  ResumeFormatCheck,
  RubricDimensionKey,
  UserProfile,
  WorkspaceTab,
} from './types/recruiting';
import {
  createBlankWorkspace,
  INITIAL_ASSIGNMENT,
  INITIAL_AUDIT_LOGS,
  INITIAL_CANDIDATES,
  INITIAL_JOB,
} from './data/seedData';
import {
  DEFAULT_RESUME_FORMAT,
  buildAssignmentShareLink,
  buildMultiAgentBaseline,
  detectAgentConflict,
  ensureAllFiveCriteriaTypes,
  evaluateResumeFormat,
  maskCandidateForBlindMode,
  rankFinalCandidatesForOffers,
  recalculateCandidateFromRubric,
  runCandidateSelection,
  selectTopPercentAssignmentQualifiers,
} from './lib/recruitingEngine';
import { AuthScreen } from './components/AuthScreen';
import { PublicAssessmentPortal } from './components/PublicAssessmentPortal';
import { ExamplesDrawer } from './components/ExamplesDrawer';
import { ProfileView } from './components/ProfileView';
import { QualitiesRubricView } from './components/QualitiesRubricView';
import { TalentSearchView } from './components/TalentSearchView';
import { AssignmentGateView } from './components/AssignmentGateView';
import { VideoInterviewView } from './components/VideoInterviewView';
import { ScorecardAnalyticsView } from './components/ScorecardAnalyticsView';
import { BlueprintExplorerView } from './components/BlueprintExplorerView';
import {
  parseAssessmentUrlParams,
  sanitizeSlug,
  type ParsedAssessmentParams,
} from './lib/assessmentHelpers';

interface WorkspaceState {
  job: JobRequisition;
  assignment: AssignmentSpec;
  candidates: CandidateProfile[];
  auditLogs: AuditLogEntry[];
  loadedFromExamples?: boolean;
  explicitDraftSaved?: boolean;
}

function applyRecalibrationAndSelection(
  list: CandidateProfile[],
  activeJob: JobRequisition
): CandidateProfile[] {
  const recalibrated = list.map((c) => recalculateCandidateFromRubric(c, activeJob));
  const { decisionsById } = runCandidateSelection(recalibrated, activeJob);
  return recalibrated.map((c) => {
    const decision = decisionsById.get(c.id);
    if (!decision) return c;
    return {
      ...c,
      selectedForAssignment: decision.selected,
      formatCheck: c.formatCheck ?? decision.formatCheck,
    };
  });
}

export default function App() {
  const [activeAssessmentParams, setActiveAssessmentParams] =
    useState<ParsedAssessmentParams | null>(() =>
      typeof window !== 'undefined' ? parseAssessmentUrlParams(window.location.search) : null
    );
  const [workspaceReloadNonce, setWorkspaceReloadNonce] = useState(0);

  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [workspaceReady, setWorkspaceReady] = useState(false);

  const blankInit = useMemo(() => createBlankWorkspace(), []);
  const [job, setJob] = useState<JobRequisition>(blankInit.job);
  const [assignment, setAssignment] = useState<AssignmentSpec>(blankInit.assignment);
  const [candidates, setCandidates] = useState<CandidateProfile[]>(blankInit.candidates);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(blankInit.auditLogs);
  const [loadedFromExamples, setLoadedFromExamples] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('qualities');
  const [selectedCandidateId, setSelectedCandidateId] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [runningPoolReview, setRunningPoolReview] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);

  const loadedUserIdRef = useRef<string | null>(null);

  // Sync quiz/assessment portal route on browser back/forward
  useEffect(() => {
    const handlePopState = () => {
      setActiveAssessmentParams(parseAssessmentUrlParams(window.location.search));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // 1. Restore session from HttpOnly cookie
  useEffect(() => {
    let active = true;

    async function bootSession() {
      try {
        const meRes = await fetch('/api/auth/me', { credentials: 'include' });
        if (meRes.ok) {
          const data = await meRes.json();
          if (active && data.authenticated && data.user && data.token) {
            setAuthToken(data.token);
            setCurrentUser(data.user);
            setCheckingSession(false);
            return;
          }
        }
      } catch {
        // Show login screen
      } finally {
        if (active) setCheckingSession(false);
      }
    }

    void bootSession();
    return () => {
      active = false;
    };
  }, []);

  // 2. Load per-user saved workspace
  useEffect(() => {
    if (!currentUser || !authToken) {
      loadedUserIdRef.current = null;
      setWorkspaceReady(false);
      return;
    }

    let cancelled = false;
    setWorkspaceReady(false);

    fetch('/api/workspace', {
      credentials: 'include',
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        const saved = data?.workspace as Partial<WorkspaceState> | null;
        const isLegacyPreloaded =
          Boolean(saved) &&
          saved?.loadedFromExamples !== true &&
          (saved?.job?.id === 'job-staff-platform-01' ||
            (Array.isArray(saved?.candidates) &&
              saved.candidates.some(
                (c) => c.id === 'cand-ananya' || c.fullName === 'Ananya Rao'
              )));
        if (
          saved &&
          saved.explicitDraftSaved === true &&
          !isLegacyPreloaded &&
          saved.job &&
          Array.isArray(saved.candidates)
        ) {
          const normalizedJob: JobRequisition = {
            ...saved.job,
            qualities: ensureAllFiveCriteriaTypes(saved.job.qualities, { preserveBlankZero: true }),
            resumeFormat: saved.job.resumeFormat ?? DEFAULT_RESUME_FORMAT,
          };
          const normalizedCandidates = applyRecalibrationAndSelection(
            saved.candidates,
            normalizedJob
          );
          setJob(normalizedJob);
          setAssignment(saved.assignment ?? createBlankWorkspace().assignment);
          setCandidates(normalizedCandidates);
          setAuditLogs(Array.isArray(saved.auditLogs) ? saved.auditLogs : []);
          setLoadedFromExamples(Boolean(saved.loadedFromExamples));
          setSelectedCandidateId(normalizedCandidates[0]?.id ?? '');
          setHasUnsavedDraft(false);
        } else {
          const fresh = createBlankWorkspace();
          setJob(fresh.job);
          setAssignment(fresh.assignment);
          setCandidates(fresh.candidates);
          setAuditLogs(fresh.auditLogs);
          setLoadedFromExamples(false);
          setSelectedCandidateId('');
          setHasUnsavedDraft(false);
        }
        loadedUserIdRef.current = currentUser.id;
        setWorkspaceReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        const fresh = createBlankWorkspace();
        setJob(fresh.job);
        setAssignment(fresh.assignment);
        setCandidates(fresh.candidates);
        setAuditLogs(fresh.auditLogs);
        setSelectedCandidateId('');
        setHasUnsavedDraft(false);
        loadedUserIdRef.current = currentUser.id;
        setWorkspaceReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, authToken, workspaceReloadNonce]);

  // 3. Explicit Save Draft ONLY (No auto-save! Every account stays plain until Save Draft is clicked.)
  const persistWorkspaceNow = async (payload: WorkspaceState): Promise<boolean> => {
    if (!currentUser || !authToken) return false;
    setSavingDraft(true);
    try {
      const res = await fetch('/api/workspace', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'iDecide-Client',
        },
        body: JSON.stringify({
          workspace: { ...payload, explicitDraftSaved: true },
        }),
      });
      if (res.ok) {
        setHasUnsavedDraft(false);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      setSavingDraft(false);
    }
  };

  const clearSavedDraftNow = async (): Promise<void> => {
    if (!currentUser || !authToken) return;
    try {
      await fetch('/api/workspace', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'iDecide-Client',
        },
        body: JSON.stringify({ clearDraft: true }),
      });
    } catch {
      // Non-fatal network error
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeTab]);

  const handleAuthenticated = (token: string, user: UserProfile) => {
    setAuthToken(token);
    setCurrentUser(user);
    setActiveTab('qualities');
  };

  const handleSignOut = async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        'X-Requested-With': 'iDecide-Client',
      },
    }).catch(() => {});
    setAuthToken(null);
    setCurrentUser(null);
    setWorkspaceReady(false);
    setExamplesOpen(false);
    setActiveTab('qualities');
  };

  const existingCandidateIds = useMemo(() => new Set(candidates.map((c) => c.id)), [candidates]);
  const selectedForAssignmentCount = useMemo(
    () => runCandidateSelection(candidates, job).selectedIds.size,
    [candidates, job]
  );
  const interviewReadyCount = useMemo(() => {
    const topCut = selectTopPercentAssignmentQualifiers(candidates, job.assignmentTopPercent);
    return candidates.filter(
      (c) => topCut.qualifiedIds.has(c.id) || c.interview.approvedByRecruiter
    ).length;
  }, [candidates, job.assignmentTopPercent]);
  const offerReadyCount = useMemo(
    () => rankFinalCandidatesForOffers(candidates, job.positionsNeeded).length,
    [candidates, job.positionsNeeded]
  );

  const handleOpenAssessmentLink = async (jobId: string, candidateCode: string) => {
    // Ensure the backend immediately has the latest job, quiz, and candidates before opening the quiz link
    await persistWorkspaceNow({ job, assignment, candidates, auditLogs, loadedFromExamples });
    const jobSlug = sanitizeSlug(jobId, 'active-role');
    const codeSlug = sanitizeSlug(candidateCode, 'open-invite');
    const nextUrl = `${window.location.pathname}?assessment=${encodeURIComponent(jobSlug)}&candidate=${encodeURIComponent(codeSlug)}`;
    window.history.pushState({}, '', nextUrl);
    setActiveAssessmentParams({ assessmentId: jobSlug, candidateCode: codeSlug });
  };

  const handleExitAssessmentPortal = () => {
    window.history.replaceState({}, '', window.location.pathname);
    setActiveAssessmentParams(null);
    if (currentUser && authToken) {
      setWorkspaceReloadNonce((n) => n + 1);
    }
  };

  // PUBLIC LOCKED EXAM PORTAL: Renders directly from ?assessment=... links without redirecting to Login or Setup
  if (activeAssessmentParams) {
    return (
      <PublicAssessmentPortal
        assessmentId={activeAssessmentParams.assessmentId}
        candidateCode={activeAssessmentParams.candidateCode}
        onExitPortal={handleExitAssessmentPortal}
      />
    );
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F6FA] text-sm text-slate-500">
        Loading iDecide…
      </div>
    );
  }

  if (!authToken || !currentUser) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const activeRole = currentUser.role;
  const initials = currentUser.fullName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const appendAudit = (
    action: string,
    target: string,
    complianceTag: AuditLogEntry['complianceTag']
  ) => {
    const now = new Date();
    const ts = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 5)}`;
    const entry: AuditLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: ts,
      actorRole: activeRole,
      action,
      target,
      complianceTag,
    };
    setAuditLogs((prev) => [entry, ...prev].slice(0, 60));
  };

  const flashBanner = (msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((current) => (current === msg ? null : current));
    }, 3200);
  };

  // Examples Drawer handlers (In-memory preview only until Save Draft is clicked!)
  const handleLoadFullExample = () => {
    const synced = applyRecalibrationAndSelection(INITIAL_CANDIDATES, INITIAL_JOB);
    setJob(INITIAL_JOB);
    setAssignment(INITIAL_ASSIGNMENT);
    setCandidates(synced);
    setAuditLogs(INITIAL_AUDIT_LOGS);
    setLoadedFromExamples(true);
    setSelectedCandidateId(synced[0]?.id ?? '');
    setHasUnsavedDraft(true);
    flashBanner('Loaded sample job and 10 sample resumes (click Save Draft to keep).');
  };

  const handleLoadRoleOnly = () => {
    setJob(INITIAL_JOB);
    setAssignment(INITIAL_ASSIGNMENT);
    setLoadedFromExamples(true);
    setHasUnsavedDraft(true);
    appendAudit('Loaded sample job description & weights', INITIAL_JOB.title, 'EVALUATION');
    flashBanner('Loaded sample job description and weights (click Save Draft to keep).');
  };

  const handleAddExampleCandidate = (exampleCand: CandidateProfile) => {
    if (existingCandidateIds.has(exampleCand.id)) return;
    setCandidates((prev) => applyRecalibrationAndSelection([exampleCand, ...prev], job));
    setLoadedFromExamples(true);
    setSelectedCandidateId(exampleCand.id);
    setHasUnsavedDraft(true);
    flashBanner(`Added ${exampleCand.fullName} from Examples.`);
  };

  const handleStartFresh = () => {
    const fresh = createBlankWorkspace();
    setJob(fresh.job);
    setAssignment(fresh.assignment);
    setCandidates(fresh.candidates);
    setAuditLogs(fresh.auditLogs);
    setLoadedFromExamples(false);
    setSelectedCandidateId('');
    setHasUnsavedDraft(false);
    setActiveTab('qualities');
    void clearSavedDraftNow();
    flashBanner('Workspace cleared to blank.');
  };

  const handleUpdateJob = (updated: JobRequisition, auditNote?: string) => {
    const normalized: JobRequisition = {
      ...updated,
      qualities: ensureAllFiveCriteriaTypes(updated.qualities, { preserveBlankZero: true }),
      resumeFormat: updated.resumeFormat ?? DEFAULT_RESUME_FORMAT,
    };
    setHasUnsavedDraft(true);
    const prevFmt = job.resumeFormat ?? DEFAULT_RESUME_FORMAT;
    const nextFmt = normalized.resumeFormat ?? DEFAULT_RESUME_FORMAT;
    const formatRulesChanged =
      JSON.stringify(prevFmt.requiredSections) !== JSON.stringify(nextFmt.requiredSections) ||
      prevFmt.requireQuantifiedMetrics !== nextFmt.requireQuantifiedMetrics ||
      prevFmt.customInstructions !== nextFmt.customInstructions;

    setJob(normalized);
    setCandidates((prev) => {
      const prepared = prev.map((c) => ({
        ...c,
        formatCheck: formatRulesChanged ? undefined : c.formatCheck,
      }));
      return applyRecalibrationAndSelection(prepared, normalized);
    });
    if (auditNote) {
      appendAudit(
        auditNote,
        normalized.title || 'New Job',
        normalized.blindScreeningMode ? 'BLIND_MODE' : 'EVALUATION'
      );
    }
  };

  const handleUpdateLeniency = (percent: number) => {
    handleUpdateJob(
      { ...job, resumeLeniencyPercent: percent },
      `Updated shortlist cutoff to Top ${percent}%`
    );
    flashBanner(`Shortlist updated to Top ${percent}%.`);
  };

  const handleToggleStrictFormatGate = () => {
    const currentFmt = job.resumeFormat ?? DEFAULT_RESUME_FORMAT;
    const nextStrict = !currentFmt.strictFormatGate;
    handleUpdateJob(
      { ...job, resumeFormat: { ...currentFmt, strictFormatGate: nextStrict } },
      `Format check rule ${nextStrict ? 'required' : 'optional'}`
    );
    flashBanner(nextStrict ? 'Resume format check is now required.' : 'Resume format check is now optional.');
  };

  const handleToggleResumeSelected = (candidateId: string, selected: boolean) => {
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candidateId
          ? { ...c, manualSelectionOverride: selected, selectedForAssignment: selected }
          : c
      )
    );
  };

  const handleResetManualSelection = (candidateId: string) => {
    setCandidates((prev) => {
      const cleared = prev.map((c) =>
        c.id === candidateId ? { ...c, manualSelectionOverride: undefined } : c
      );
      return applyRecalibrationAndSelection(cleared, job);
    });
    flashBanner('Reset back to automatic ranking.');
  };

  const handleUpdateCandidateMultiAgent = (
    candidateId: string,
    multiAgent: MultiAgentAssessment,
    formatCheck?: ResumeFormatCheck
  ) => {
    setCandidates((prev) => {
      const patched = prev.map((c) =>
        c.id === candidateId
          ? {
              ...c,
              multiAgent,
              formatCheck: formatCheck ?? c.formatCheck,
              stage: c.stage === 'sourced' ? 'rated' : c.stage,
            }
          : c
      );
      return applyRecalibrationAndSelection(patched, job);
    });
    const target = candidates.find((c) => c.id === candidateId);
    appendAudit('Completed full 6-reviewer AI check', target?.anonymousCode || candidateId, 'EVALUATION');
    flashBanner('AI review complete — scores and rankings updated.');
  };

  const handleBatchMultiAgentChecked = (
    updates: Array<{
      candidateId: string;
      dimensionScores: Record<RubricDimensionKey, number>;
      devilsAdvocateScore?: number;
      primaryRedFlag?: string;
      formatCheck: ResumeFormatCheck;
      topEvidenceQuote?: string;
    }>
  ) => {
    const updateMap = new Map(updates.map((u) => [u.candidateId, u]));
    setCandidates((prev) => {
      const updatedList = prev.map((c) => {
        const patch = updateMap.get(c.id);
        if (!patch) return c;
        const base = c.multiAgent ?? buildMultiAgentBaseline(c, job);
        const nextAgents = base.agents.map((agent) => {
          if (agent.agentId === 'devils_advocate' && typeof patch.devilsAdvocateScore === 'number') {
            const flags =
              patch.primaryRedFlag && patch.primaryRedFlag.trim().length > 4
                ? [patch.primaryRedFlag.trim(), ...(agent.flags ?? [])].slice(0, 3)
                : agent.flags;
            return {
              ...agent,
              score: patch.devilsAdvocateScore,
              flags,
              verdict: patch.primaryRedFlag || agent.verdict,
            };
          }
          if (agent.dimensionKey && typeof patch.dimensionScores[agent.dimensionKey] === 'number') {
            return {
              ...agent,
              score: patch.dimensionScores[agent.dimensionKey],
              citations:
                patch.topEvidenceQuote && agent.agentId === 'technical_verifier'
                  ? [patch.topEvidenceQuote, ...(agent.citations ?? [])].slice(0, 3)
                  : agent.citations,
            };
          }
          return agent;
        });

        const nextConflict = detectAgentConflict(nextAgents);
        const nextMultiAgent: MultiAgentAssessment = {
          ...base,
          evaluatedAt: `AI Reviewed · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          dimensionScores: patch.dimensionScores,
          agents: nextAgents,
          conflictFlag: nextConflict,
          confidenceInterval:
            nextConflict.severity === 'high' ? 6 : nextConflict.severity === 'moderate' ? 4 : 2,
        };

        return {
          ...c,
          multiAgent: nextMultiAgent,
          formatCheck: patch.formatCheck,
          stage: c.stage === 'sourced' ? 'rated' : c.stage,
        };
      });
      return applyRecalibrationAndSelection(updatedList, job);
    });
    appendAudit(`Reviewed ${updates.length} resumes with 6 AI reviewers`, job.title || 'Candidates', 'EVALUATION');
    flashBanner(`Reviewed ${updates.length} resumes — rankings updated.`);
  };

  // Start AI Review directly from Setup or Top Header CTA
  const handleRunReviewFromSetup = async () => {
    if (candidates.length === 0) {
      setExamplesOpen(true);
      return;
    }
    setRunningPoolReview(true);
    try {
      const orderedQualities = ensureAllFiveCriteriaTypes(job.qualities);
      const formatSpec = job.resumeFormat ?? DEFAULT_RESUME_FORMAT;
      const res = await fetch('/api/ai/check-pool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobTitle: job.title || 'Open Role',
          qualities: orderedQualities,
          resumeFormat: formatSpec,
          candidates: candidates.map((c) => ({
            id: c.id,
            fullName: job.blindScreeningMode ? c.anonymousCode : c.fullName,
            headline: c.headline,
            yearsExperience: c.yearsExperience,
            education: job.blindScreeningMode ? 'Hidden' : c.education,
            skills: c.skills,
            resumeRawText: c.resumeRawText,
          })),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const results = Array.isArray(data.results) ? data.results : [];
        const candById = new Map(candidates.map((c) => [c.id, c]));
        const updates = results
          .map(
            (r: {
              candidateId: string;
              dimensionScores?: Record<RubricDimensionKey, number>;
              devilsAdvocateScore?: number;
              primaryRedFlag?: string;
              formatPassed?: boolean;
              formatComplianceScore?: number;
              missingFormatSections?: string[];
              formatFeedback?: string;
              topEvidenceQuote?: string;
            }) => {
              const c = candById.get(r.candidateId);
              if (!c) return null;
              const localFmt = evaluateResumeFormat(
                c.resumeRawText,
                { skills: c.skills, projects: c.projects, education: c.education, yearsExperience: c.yearsExperience },
                formatSpec
              );
              return {
                candidateId: r.candidateId,
                dimensionScores: {
                  education: Number(r.dimensionScores?.education) || 70,
                  experience: Number(r.dimensionScores?.experience) || 70,
                  hard_skills: Number(r.dimensionScores?.hard_skills) || 70,
                  competencies: Number(r.dimensionScores?.competencies) || 70,
                  contextual: Number(r.dimensionScores?.contextual) || 70,
                },
                devilsAdvocateScore:
                  typeof r.devilsAdvocateScore === 'number' ? r.devilsAdvocateScore : undefined,
                primaryRedFlag: r.primaryRedFlag,
                formatCheck: {
                  passed: typeof r.formatPassed === 'boolean' ? r.formatPassed : localFmt.passed,
                  complianceScore:
                    typeof r.formatComplianceScore === 'number'
                      ? r.formatComplianceScore
                      : localFmt.complianceScore,
                  matchedSections: localFmt.matchedSections,
                  missingSections: Array.isArray(r.missingFormatSections)
                    ? r.missingFormatSections
                    : localFmt.missingSections,
                  hasMetrics: localFmt.hasMetrics,
                  feedback: r.formatFeedback || localFmt.feedback,
                },
                topEvidenceQuote: r.topEvidenceQuote,
              };
            }
          )
          .filter(Boolean);
        if (updates.length > 0) handleBatchMultiAgentChecked(updates);
      }
      setActiveTab('candidates');
    } catch {
      setActiveTab('candidates');
    } finally {
      setRunningPoolReview(false);
    }
  };

  const handleBulkSendAssignmentLinks = (candidateIds: string[]) => {
    const idSet = new Set(candidateIds);
    const updatedCandidates = candidates.map((c) => {
      if (!idSet.has(c.id)) return c;
      const link = buildAssignmentShareLink(job.id, c.anonymousCode);
      return {
        ...c,
        selectedForAssignment: true,
        stage: c.stage === 'sourced' || c.stage === 'rated' ? ('assignment_sent' as const) : c.stage,
        assignment: {
          ...c.assignment,
          assignmentLink: link,
          status: c.assignment.status === 'not_sent' ? ('sent' as const) : c.assignment.status,
          sentAt: c.assignment.sentAt ?? 'Just now',
        },
      };
    });
    setCandidates(updatedCandidates);
    void persistWorkspaceNow({
      job,
      assignment,
      candidates: updatedCandidates,
      auditLogs,
      loadedFromExamples,
    });
    appendAudit(`Sent quiz links to ${candidateIds.length} shortlisted candidates`, job.title || 'New Job', 'HITL_GATE');
    flashBanner(`Quiz & assessment links published for ${candidateIds.length} candidates.`);
  };

  const handleSendAssignment = (candidateId: string) => {
    const target = candidates.find((c) => c.id === candidateId);
    if (!target) return;
    const link = buildAssignmentShareLink(job.id, target.anonymousCode);
    const updatedCandidates = candidates.map((c) =>
      c.id === candidateId
        ? {
            ...c,
            stage: 'assignment_sent' as const,
            assignment: { ...c.assignment, status: 'sent' as const, sentAt: 'Just now', assignmentLink: link },
          }
        : c
    );
    setCandidates(updatedCandidates);
    void persistWorkspaceNow({
      job,
      assignment,
      candidates: updatedCandidates,
      auditLogs,
      loadedFromExamples,
    });
    const display = maskCandidateForBlindMode(target, job.blindScreeningMode);
    appendAudit(`Sent quiz link`, target.anonymousCode, 'HITL_GATE');
    flashBanner(`Quiz link ready for ${display.displayName}.`);
  };

  const handleSubmitAssignment = (candidateId: string, submissionText: string, artifactUrl: string) => {
    const target = candidates.find((c) => c.id === candidateId);
    if (!target) return;
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candidateId
          ? {
              ...c,
              stage: 'assignment_submitted',
              assignment: {
                ...c.assignment,
                status: 'submitted',
                submittedAt: 'Just now',
                submissionText,
                repoOrArtifactUrl: artifactUrl || undefined,
              },
            }
          : c
      )
    );
    appendAudit('Assignment submitted', target.anonymousCode, 'EVALUATION');
    flashBanner('Assignment submitted and ready to grade.');
  };

  const handleEvaluateAssignment = (
    candidateId: string,
    result: {
      score: number;
      passed: boolean;
      reviewerSummary: string;
      rubricBreakdown: { criterion: string; score: number; note: string }[];
      evaluatedBy: 'ai' | 'recruiter';
    }
  ) => {
    const target = candidates.find((c) => c.id === candidateId);
    if (!target) return;
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candidateId
          ? {
              ...c,
              stage: result.passed ? 'assignment_passed' : 'hold',
              assignment: {
                ...c.assignment,
                status: 'evaluated',
                score: result.score,
                passed: result.passed,
                reviewerSummary: result.reviewerSummary,
                rubricBreakdown: result.rubricBreakdown,
                evaluatedBy: result.evaluatedBy,
              },
            }
          : c
      )
    );
    appendAudit(`Graded assignment: ${result.score}/100`, target.anonymousCode, 'EVALUATION');
    flashBanner(`Assignment graded: ${result.score}/100.`);
  };

  const handleApproveInterview = (candidateId: string) => {
    const target = candidates.find((c) => c.id === candidateId);
    if (!target) return;
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candidateId
          ? {
              ...c,
              stage: 'interview_approved',
              interview: { ...c.interview, status: 'ready', approvedByRecruiter: true, approvedAt: 'Just now' },
            }
          : c
      )
    );
    const display = maskCandidateForBlindMode(target, job.blindScreeningMode);
    appendAudit('Unlocked video interview', target.anonymousCode, 'HITL_GATE');
    flashBanner(`Interview unlocked for ${display.displayName}.`);
  };

  const handleSaveConsent = (
    candidateId: string,
    mode: 'video' | 'audio_only' | 'accessible_text',
    accommodationRequested: boolean,
    accommodationNote: string
  ) => {
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candidateId
          ? {
              ...c,
              interview: {
                ...c.interview,
                status: 'in_progress',
                mode,
                consentCaptured: true,
                consentTimestamp: new Date().toISOString(),
                accommodationRequested,
                accommodationNote: accommodationNote || undefined,
              },
            }
          : c
      )
    );
    appendAudit(`Interview consent signed (${mode})`, candidateId, 'CONSENT');
  };

  const handleUpdateInterviewState = (
    candidateId: string,
    stage: InterviewStage,
    turns: InterviewTurn[],
    integrityFlags: IntegrityFlag[]
  ) => {
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candidateId
          ? { ...c, interview: { ...c.interview, currentStage: stage, turns, integrityFlags } }
          : c
      )
    );
  };

  const handleUpdateResumeClaims = (candidateId: string, claims: ResumeClaim[]) => {
    setCandidates((prev) => prev.map((c) => (c.id === candidateId ? { ...c, resumeClaims: claims } : c)));
  };

  const handleCompleteInterview = (candidateId: string, scorecard: InterviewScorecard) => {
    const target = candidates.find((c) => c.id === candidateId);
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candidateId
          ? {
              ...c,
              stage: 'interview_completed',
              interview: { ...c.interview, status: 'completed', currentStage: 'closing', scorecard },
            }
          : c
      )
    );
    if (target) {
      appendAudit(`Completed interview (${scorecard.overallScore.toFixed(1)}/5)`, target.anonymousCode, 'EVALUATION');
    }
    setSelectedCandidateId(candidateId);
    setActiveTab('scorecards');
    flashBanner('Final score calculated — top candidates ready for offers.');
  };

  const handleSendOffer = (candidateId: string) => {
    const target = candidates.find((c) => c.id === candidateId);
    if (!target) return;
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candidateId ? { ...c, stage: 'offer_ready', offerSent: true, offerSentAt: 'Just now' } : c
      )
    );
    const display = maskCandidateForBlindMode(target, job.blindScreeningMode);
    appendAudit('Sent job offer', target.anonymousCode, 'HITL_GATE');
    flashBanner(`Job offer sent to ${display.displayName}!`);
  };

  const handleHiringManagerDecision = (
    candidateId: string,
    decision: 'advance' | 'hold' | 'reject',
    note: string
  ) => {
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.id !== candidateId || !c.interview.scorecard) return c;
        return {
          ...c,
          stage: decision === 'advance' ? 'offer_ready' : decision === 'hold' ? 'hold' : 'rejected',
          interview: {
            ...c.interview,
            scorecard: { ...c.interview.scorecard, hiringManagerDecision: decision, hiringManagerNote: note || undefined },
          },
        };
      })
    );
  };

  const handleTriggerReferenceCheck = (candidateId: string) => {
    setCandidates((prev) =>
      prev.map((c) => (c.id === candidateId ? { ...c, referenceCheckTriggered: true } : c))
    );
  };

  const handleExportCandidateData = (candidateId: string) => {
    const target = candidates.find((c) => c.id === candidateId);
    if (!target) return;
    const blob = new Blob([JSON.stringify(target, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${target.anonymousCode.toLowerCase()}_export.json`;
    a.click();
    URL.revokeObjectURL(url);
    appendAudit('Exported candidate data', target.anonymousCode, 'DATA_PRIVACY');
  };

  const handleDeleteCandidateData = (candidateId: string) => {
    const target = candidates.find((c) => c.id === candidateId);
    if (!target) return;
    setCandidates((prev) => prev.filter((c) => c.id !== candidateId));
    appendAudit('Deleted candidate data', target.anonymousCode, 'DATA_PRIVACY');
    flashBanner(`Deleted records for ${target.anonymousCode}.`);
  };

  const navTabs: Array<{ id: WorkspaceTab; label: string; count?: number }> = [
    { id: 'qualities', label: 'Setup' },
    { id: 'candidates', label: 'Candidates', count: candidates.length },
    { id: 'assignments', label: 'Assignments', count: selectedForAssignmentCount },
    { id: 'interview', label: 'Interviews', count: interviewReadyCount },
    { id: 'scorecards', label: 'Offers', count: offerReadyCount },
    { id: 'blueprint', label: 'System Docs' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6FA] text-slate-950">
      {/* ================================================================ */}
      {/* Dark Navy Top Header Bar (Matches Reference Screenshot)          */}
      {/* ================================================================ */}
      <header className="bg-[#161F30] text-white h-14 px-5 sm:px-7 flex items-center justify-between gap-4 sticky top-0 z-30">
        {/* Left Brand */}
        <button
          type="button"
          onClick={() => setActiveTab('qualities')}
          className="flex items-center gap-2.5 text-left shrink-0 cursor-pointer"
        >
          <span className="w-8 h-8 rounded-lg bg-[#3B5BDB] text-white flex items-center justify-center font-display font-bold text-sm">
            iD
          </span>
          <div className="leading-tight">
            <div className="font-display font-bold text-sm tracking-tight text-white">iDecide</div>
            <div className="text-[11px] text-slate-400 hidden sm:block">Resume Review Platform</div>
          </div>
        </button>

        {/* Center Search Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setActiveTab('candidates');
          }}
          className="hidden md:flex flex-1 max-w-md relative"
        >
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={globalSearch}
            onChange={(e) => {
              setGlobalSearch(e.target.value);
              if (e.target.value.trim() && activeTab !== 'candidates') {
                setActiveTab('candidates');
              }
            }}
            placeholder="Search candidates or skills..."
            className="w-full h-8 pl-8 pr-3 rounded-lg bg-white/10 border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#5C7CFA] focus:bg-white/15"
          />
        </form>

        {/* Right Profile & Sign Out */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="flex items-center gap-2.5 text-left hover:opacity-90 transition-opacity cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-[#3B5BDB] text-white text-xs font-bold flex items-center justify-center">
              {initials || 'ID'}
            </div>
            <div className="hidden sm:block leading-tight">
              <div className="text-xs font-semibold text-white">{currentUser.fullName}</div>
              <div className="text-[10.5px] text-slate-400">Hiring Team</div>
            </div>
          </button>

          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            onClick={handleSignOut}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* ================================================================ */}
      {/* White Sub-Header Bar: Breadcrumb + Simple Tabs + Actions         */}
      {/* ================================================================ */}
      <div className="bg-white border-b border-slate-200/90 px-5 sm:px-7 py-2.5 sticky top-14 z-20">
        <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Left: Breadcrumb & Single-Line Step Navigation */}
          <div className="flex flex-wrap items-center gap-4 min-w-0">
            <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500 pr-3 border-r border-slate-200">
              <span>Dashboard</span>
              <span>/</span>
              <span className="font-semibold text-slate-900 truncate max-w-[200px]">
                {job.title.trim() || 'New Job'}
              </span>
            </div>

            <nav aria-label="Main steps" className="flex items-center gap-1 overflow-x-auto">
              {navTabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 h-8 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white font-semibold'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.count === 'number' && tab.count > 0 && (
                      <span
                        className={`text-[10.5px] font-mono tabular-nums ${
                          active ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Examples + Save Draft + Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExamplesOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-semibold bg-[#EEF2FF] text-[#3B5BDB] border border-indigo-200/80 hover:bg-indigo-100/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Examples
            </button>

            <button
              type="button"
              disabled={savingDraft}
              onClick={async () => {
                const ok = await persistWorkspaceNow({
                  job,
                  assignment,
                  candidates,
                  auditLogs,
                  loadedFromExamples,
                  explicitDraftSaved: true,
                });
                flashBanner(ok ? 'Draft saved to your account.' : 'Could not save draft right now.');
              }}
              className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hasUnsavedDraft
                  ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {savingDraft ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {savingDraft ? 'Saving…' : 'Save Draft'}
            </button>

            <button
              type="button"
              disabled={runningPoolReview}
              onClick={() => {
                if (activeTab === 'qualities') {
                  void handleRunReviewFromSetup();
                } else {
                  setActiveTab('candidates');
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg text-xs font-semibold bg-[#3B5BDB] hover:bg-[#314EC2] disabled:opacity-60 text-white transition-colors shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              {runningPoolReview ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Reviewing…
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  {activeTab === 'qualities' ? 'Start AI Review' : 'View Results'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {statusBanner && (
        <div
          role="status"
          className="bg-[#EEF2FF] border-b border-indigo-200/80 px-6 py-2 text-center text-xs font-semibold text-[#3B5BDB]"
        >
          {statusBanner}
        </div>
      )}

      {/* ================================================================ */}
      {/* Main Content Canvas                                              */}
      {/* ================================================================ */}
      <main className="flex-1 w-full max-w-[1400px] mx-auto px-5 sm:px-7 py-4">
        {activeTab === 'qualities' && (
          <QualitiesRubricView
            job={job}
            candidates={candidates}
            activeRole={activeRole}
            authorName={currentUser.fullName}
            runningReview={runningPoolReview}
            onUpdateJob={handleUpdateJob}
            onAddCandidate={(newCand) => {
              setCandidates((prev) => applyRecalibrationAndSelection([newCand, ...prev], job));
              setHasUnsavedDraft(true);
              appendAudit('Added and scored resume', newCand.anonymousCode, 'EVALUATION');
              flashBanner(`Added ${newCand.fullName} (${newCand.overallFitScore}/100).`);
            }}
            onRunReviewAll={() => void handleRunReviewFromSetup()}
            onProceedToSearch={() => setActiveTab('candidates')}
            onOpenExamples={() => setExamplesOpen(true)}
          />
        )}

        {activeTab === 'candidates' && (
          <TalentSearchView
            job={job}
            candidates={candidates}
            activeRole={activeRole}
            selectedCandidateId={selectedCandidateId}
            initialSearchQuery={globalSearch}
            onSelectCandidate={setSelectedCandidateId}
            onUpdateJob={handleUpdateJob}
            onToggleBlindMode={() =>
              handleUpdateJob(
                { ...job, blindScreeningMode: !job.blindScreeningMode },
                `Hide personal info ${!job.blindScreeningMode ? 'ON' : 'OFF'}`
              )
            }
            onToggleStrictFormatGate={handleToggleStrictFormatGate}
            onUpdateLeniency={handleUpdateLeniency}
            onToggleResumeSelected={handleToggleResumeSelected}
            onResetManualSelection={handleResetManualSelection}
            onUpdateCandidateMultiAgent={handleUpdateCandidateMultiAgent}
            onBatchMultiAgentChecked={handleBatchMultiAgentChecked}
            onBulkSendAssignmentLinks={handleBulkSendAssignmentLinks}
            onSendAssignment={handleSendAssignment}
            onAddCandidate={(newCand) => {
              setCandidates((prev) => applyRecalibrationAndSelection([newCand, ...prev], job));
              appendAudit('Added and scored resume', newCand.anonymousCode, 'EVALUATION');
              flashBanner(`Added ${newCand.fullName}: ${newCand.overallFitScore}/100.`);
            }}
            onGoToAssignments={(candId) => {
              setSelectedCandidateId(candId);
              setActiveTab('assignments');
            }}
            onOpenExamples={() => setExamplesOpen(true)}
          />
        )}

        {activeTab === 'assignments' && (
          <AssignmentGateView
            job={job}
            assignment={assignment}
            candidates={candidates}
            activeRole={activeRole}
            selectedCandidateId={selectedCandidateId}
            onSelectCandidate={setSelectedCandidateId}
            onUpdateTopPercent={(pct) =>
              handleUpdateJob(
                { ...job, assignmentTopPercent: pct },
                `Set assignment cutoff to Top ${pct}%`
              )
            }
            onUpdateAssignment={(updated, note) => {
              setAssignment(updated);
              void persistWorkspaceNow({
                job,
                assignment: updated,
                candidates,
                auditLogs,
                loadedFromExamples,
              });
              if (note) appendAudit(note, updated.title, 'EVALUATION');
            }}
            onSendAssignment={handleSendAssignment}
            onSubmitAssignment={handleSubmitAssignment}
            onEvaluateAssignment={handleEvaluateAssignment}
            onApproveInterview={handleApproveInterview}
            onLaunchInterview={(candId) => {
              setSelectedCandidateId(candId);
              setActiveTab('interview');
            }}
            onOpenAssessmentLink={(jId, cCode) => void handleOpenAssessmentLink(jId, cCode)}
            onOpenExamples={() => setExamplesOpen(true)}
          />
        )}

        {activeTab === 'interview' && (
          <VideoInterviewView
            job={job}
            candidates={candidates}
            selectedCandidateId={selectedCandidateId}
            onSelectCandidate={setSelectedCandidateId}
            onSaveConsent={handleSaveConsent}
            onUpdateInterviewState={handleUpdateInterviewState}
            onUpdateResumeClaims={handleUpdateResumeClaims}
            onCompleteInterview={handleCompleteInterview}
            onBackToAssignments={() => setActiveTab('assignments')}
            onOpenExamples={() => setExamplesOpen(true)}
          />
        )}

        {activeTab === 'scorecards' && (
          <ScorecardAnalyticsView
            job={job}
            candidates={candidates}
            auditLogs={auditLogs}
            activeRole={activeRole}
            selectedCandidateId={selectedCandidateId}
            onSelectCandidate={setSelectedCandidateId}
            onUpdatePositionsNeeded={(n) =>
              handleUpdateJob({ ...job, positionsNeeded: n }, `Updated hires needed to ${n}`)
            }
            onSendOffer={handleSendOffer}
            onHiringManagerDecision={handleHiringManagerDecision}
            onTriggerReferenceCheck={handleTriggerReferenceCheck}
            onDeleteCandidateData={handleDeleteCandidateData}
            onExportCandidateData={handleExportCandidateData}
            onOpenBlueprint={() => setActiveTab('blueprint')}
            onOpenExamples={() => setExamplesOpen(true)}
          />
        )}

        {activeTab === 'blueprint' && <BlueprintExplorerView />}

        {activeTab === 'profile' && (
          <ProfileView
            user={currentUser}
            authToken={authToken}
            onProfileUpdated={(updated) => {
              setCurrentUser(updated);
              flashBanner('Profile updated.');
            }}
            onSignOut={handleSignOut}
            onOpenBlueprint={() => setActiveTab('blueprint')}
          />
        )}
      </main>

      {/* Slide-Over Examples Drawer (Houses all preloaded sample jobs & resumes) */}
      <ExamplesDrawer
        open={examplesOpen}
        existingCandidateIds={existingCandidateIds}
        onClose={() => setExamplesOpen(false)}
        onLoadFullExample={handleLoadFullExample}
        onLoadRoleOnly={handleLoadRoleOnly}
        onAddExampleCandidate={handleAddExampleCandidate}
        onStartFresh={handleStartFresh}
      />
    </div>
  );
}
