import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sliders,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AgentEvaluation,
  AgentId,
  CandidateProfile,
  JobRequisition,
  MultiAgentAssessment,
  ResumeFormatCheck,
  RubricDimensionKey,
  UserRole,
} from '../types/recruiting';
import {
  CRITERIA_TYPE_META,
  DEFAULT_RESUME_FORMAT,
  buildMultiAgentBaseline,
  computeWeightedCandidateScore,
  detectAgentConflict,
  ensureAllFiveCriteriaTypes,
  evaluateResumeFormat,
  evaluateSemanticMatch,
  maskCandidateForBlindMode,
  rebalanceDimensionWeights,
  runCandidateSelection,
} from '../lib/recruitingEngine';
import { RadarChart } from './RadarChart';
import {
  ACCEPTED_UPLOAD_EXTENSIONS,
  UnrelatedFileError,
  extractTextFromUploadedFile,
} from '../lib/fileUploadHelper';
import { validateDocumentRelevance } from '../lib/documentValidator';

interface TalentSearchViewProps {
  job: JobRequisition;
  candidates: CandidateProfile[];
  activeRole: UserRole;
  selectedCandidateId: string;
  initialSearchQuery?: string;
  onSelectCandidate: (id: string) => void;
  onUpdateJob: (updated: JobRequisition, auditNote?: string) => void;
  onToggleBlindMode: () => void;
  onToggleStrictFormatGate: () => void;
  onUpdateLeniency: (percent: number) => void;
  onToggleResumeSelected: (candidateId: string, selected: boolean) => void;
  onResetManualSelection: (candidateId: string) => void;
  onUpdateCandidateMultiAgent: (
    candidateId: string,
    multiAgent: MultiAgentAssessment,
    formatCheck?: ResumeFormatCheck
  ) => void;
  onBatchMultiAgentChecked: (
    updates: Array<{
      candidateId: string;
      dimensionScores: Record<RubricDimensionKey, number>;
      devilsAdvocateScore?: number;
      primaryRedFlag?: string;
      formatCheck: ResumeFormatCheck;
      topEvidenceQuote?: string;
    }>
  ) => void;
  onBulkSendAssignmentLinks: (candidateIds: string[]) => void;
  onSendAssignment: (candidateId: string) => void;
  onAddCandidate: (candidate: CandidateProfile) => void;
  onGoToAssignments: (candidateId: string) => void;
  onOpenExamples: () => void;
}

type PoolFilter = 'all' | 'shortlisted' | 'conflicts' | 'knocked_out';

const AGENT_ORDER: AgentId[] = [
  'consensus_orchestrator',
  'technical_verifier',
  'competency_impact',
  'experience_trajectory',
  'devils_advocate',
  'ingestion',
];

const AGENT_SHORT_LABELS: Record<AgentId, string> = {
  consensus_orchestrator: 'Final Score',
  technical_verifier: 'Skills',
  competency_impact: 'Results',
  experience_trajectory: 'Experience',
  devils_advocate: 'Gaps & Risks',
  ingestion: 'Reader',
};

const AGENT_SIMPLE_NAMES: Record<AgentId, string> = {
  consensus_orchestrator: 'Final Score Builder',
  technical_verifier: 'Skills Checker',
  competency_impact: 'Impact & Results Checker',
  experience_trajectory: 'Experience Checker',
  devils_advocate: 'Gap & Risk Finder',
  ingestion: 'Resume Reader',
};

export const TalentSearchView: React.FC<TalentSearchViewProps> = ({
  job,
  candidates,
  selectedCandidateId,
  initialSearchQuery = '',
  onSelectCandidate,
  onUpdateJob,
  onToggleBlindMode,
  onToggleStrictFormatGate,
  onUpdateLeniency,
  onToggleResumeSelected,
  onResetManualSelection,
  onUpdateCandidateMultiAgent,
  onBatchMultiAgentChecked,
  onBulkSendAssignmentLinks,
  onSendAssignment,
  onAddCandidate,
  onGoToAssignments,
  onOpenExamples,
}) => {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  React.useEffect(() => {
    if (initialSearchQuery !== undefined) setSearchQuery(initialSearchQuery);
  }, [initialSearchQuery]);
  const [poolFilter, setPoolFilter] = useState<PoolFilter>('all');
  const [showLiveSliders, setShowLiveSliders] = useState(false);
  const [baselineRanks, setBaselineRanks] = useState<Record<string, number>>({});
  const [activeAgentTab, setActiveAgentTab] = useState<AgentId | 'all'>('all');
  const [highlightedQuote, setHighlightedQuote] = useState<string | null>(null);
  const [copiedProbeIdx, setCopiedProbeIdx] = useState<number | null>(null);

  // Live 6-agent single audit state
  const [auditingCandidateId, setAuditingCandidateId] = useState<string | null>(null);
  const [auditDurationMs, setAuditDurationMs] = useState<number | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Batch multi-agent audit state
  const [batchChecking, setBatchChecking] = useState(false);

  // Resume Ingestion Modal state
  const [ingestOpen, setIngestOpen] = useState(false);
  const [ingestName, setIngestName] = useState('');
  const [ingestResumeText, setIngestResumeText] = useState('');
  const [readingUpload, setReadingUpload] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const orderedQualities = useMemo(() => ensureAllFiveCriteriaTypes(job.qualities), [job.qualities]);
  const formatSpec = job.resumeFormat ?? DEFAULT_RESUME_FORMAT;

  // Deterministic selection & ranking engine
  const selectionResult = useMemo(
    () => runCandidateSelection(candidates, job),
    [candidates, job]
  );

  // Order candidates deterministically
  const rankedCandidates = useMemo(() => {
    const byId = new Map(candidates.map((c) => [c.id, c]));
    return selectionResult.orderedIds
      .map((id) => byId.get(id))
      .filter((c): c is CandidateProfile => Boolean(c));
  }, [candidates, selectionResult.orderedIds]);

  // Apply semantic search + filter tabs
  const filteredEntries = useMemo(() => {
    return rankedCandidates
      .map((c) => {
        const decision = selectionResult.decisionsById.get(c.id)!;
        const sem = evaluateSemanticMatch(c, searchQuery, job.blindScreeningMode);
        return { candidate: c, decision, sem };
      })
      .filter(({ candidate, decision, sem }) => {
        if (!sem.matched) return false;
        if (poolFilter === 'shortlisted') return decision.selected;
        if (poolFilter === 'conflicts') return decision.conflictDetected;
        if (poolFilter === 'knocked_out') return decision.knockedOut;
        return true;
      });
  }, [rankedCandidates, selectionResult.decisionsById, searchQuery, job.blindScreeningMode, poolFilter]);

  const activeCandidate =
    filteredEntries.find((e) => e.candidate.id === selectedCandidateId)?.candidate ??
    filteredEntries[0]?.candidate ??
    rankedCandidates[0] ??
    null;

  const activeDecision = activeCandidate
    ? selectionResult.decisionsById.get(activeCandidate.id)
    : undefined;

  const activeMultiAgent: MultiAgentAssessment | null = useMemo(() => {
    if (!activeCandidate) return null;
    return activeCandidate.multiAgent ?? buildMultiAgentBaseline(activeCandidate, job);
  }, [activeCandidate, job]);

  // Summary metrics
  const avgFitScore = useMemo(() => {
    if (candidates.length === 0) return 0;
    return Math.round(
      candidates.reduce((sum, c) => sum + c.overallFitScore, 0) / candidates.length
    );
  }, [candidates]);

  const toggleLiveRecalibration = () => {
    if (!showLiveSliders) {
      // Snapshot current ranks so rank deltas (▲/▼) appear live when user drags sliders
      const snap: Record<string, number> = {};
      selectionResult.decisionsById.forEach((dec, id) => {
        snap[id] = dec.rank;
      });
      setBaselineRanks(snap);
    } else {
      setBaselineRanks({});
    }
    setShowLiveSliders((v) => !v);
  };

  const handleLiveWeightSlide = (criterionId: string, weight: number) => {
    const rebalanced = rebalanceDimensionWeights(orderedQualities, criterionId, weight);
    onUpdateJob({ ...job, qualities: rebalanced });
  };

  const handleLiveKnockoutToggle = (criterionId: string) => {
    const updated = orderedQualities.map((q) =>
      q.id === criterionId
        ? { ...q, isKnockout: !q.isKnockout, knockoutMinScore: q.knockoutMinScore ?? 65 }
        : q
    );
    onUpdateJob({ ...job, qualities: updated });
  };

  const handleRunLiveSixAgentAudit = async (candidate: CandidateProfile) => {
    setAuditingCandidateId(candidate.id);
    setAuditError(null);
    const t0 = performance.now();

    try {
      const res = await fetch('/api/ai/multi-agent-evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate,
          jobTitle: job.title,
          qualities: orderedQualities,
          mustHaveSkills: job.mustHaveSkills,
          blindMode: job.blindScreeningMode,
          resumeFormat: formatSpec,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Multi-agent audit failed' }));
        throw new Error(err.error || 'Multi-agent audit failed');
      }

      const data = await res.json();
      const dimScores: Record<RubricDimensionKey, number> = {
        education: Number(data.dimensionScores?.education) || 70,
        experience: Number(data.dimensionScores?.experience) || 70,
        hard_skills: Number(data.dimensionScores?.hard_skills) || 70,
        competencies: Number(data.dimensionScores?.competencies) || 70,
        contextual: Number(data.dimensionScores?.contextual) || 70,
      };

      const rawAgents: AgentEvaluation[] = Array.isArray(data.agents) ? data.agents : [];
      const conflictFlag = detectAgentConflict(rawAgents);
      const { fitScore } = computeWeightedCandidateScore(
        candidate.qualityRatings,
        orderedQualities,
        dimScores
      );
      const confidenceInterval =
        conflictFlag.severity === 'high' ? 6 : conflictFlag.severity === 'moderate' ? 4 : 2;

      const consensusAgent: AgentEvaluation = {
        agentId: 'consensus_orchestrator',
        agentName: 'Consensus & Calibration Orchestrator',
        score: fitScore,
        confidence: conflictFlag.severity === 'high' ? 'Medium' : 'High',
        verdict:
          data.consensusSummary ||
          `Live 6-agent consensus ${fitScore}/100 (±${confidenceInterval} pts).`,
        citations: rawAgents.flatMap((a) => a.citations || []).slice(0, 2),
      };

      const fullAgents = [
        ...rawAgents.filter((a) => a.agentId !== 'consensus_orchestrator'),
        consensusAgent,
      ];

      const nextAssessment: MultiAgentAssessment = {
        evaluatedAt: `Live Gemini · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        piiAnonymized: job.blindScreeningMode,
        dimensionScores: dimScores,
        agents: fullAgents,
        conflictFlag,
        confidenceInterval,
        consensusSummary:
          data.consensusSummary ||
          `${fitScore}/100 composite (±${confidenceInterval}). ${conflictFlag.summary}`,
        probeQuestions: Array.isArray(data.probeQuestions) ? data.probeQuestions : [],
      };

      const localFormat = evaluateResumeFormat(
        candidate.resumeRawText,
        {
          skills: candidate.skills,
          projects: candidate.projects,
          education: candidate.education,
          yearsExperience: candidate.yearsExperience,
        },
        formatSpec
      );

      onUpdateCandidateMultiAgent(candidate.id, nextAssessment, localFormat);
      setAuditDurationMs(Math.round(performance.now() - t0));
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to run 6-agent audit.');
    } finally {
      setAuditingCandidateId(null);
    }
  };

  const handleRunBatchAudit = async () => {
    if (candidates.length === 0) return;
    setBatchChecking(true);
    setAuditError(null);
    try {
      const res = await fetch('/api/ai/check-pool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobTitle: job.title,
          qualities: orderedQualities,
          resumeFormat: formatSpec,
          candidates: candidates.map((c) => ({
            id: c.id,
            fullName: job.blindScreeningMode ? c.anonymousCode : c.fullName,
            headline: c.headline,
            yearsExperience: c.yearsExperience,
            education: job.blindScreeningMode ? 'Redacted' : c.education,
            skills: c.skills,
            resumeRawText: c.resumeRawText,
          })),
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Batch audit failed' }));
        throw new Error(err.error || 'Batch audit failed');
      }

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
              {
                skills: c.skills,
                projects: c.projects,
                education: c.education,
                yearsExperience: c.yearsExperience,
              },
              formatSpec
            );
            const mergedFmt: ResumeFormatCheck = {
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
            };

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
              formatCheck: mergedFmt,
              topEvidenceQuote: r.topEvidenceQuote,
            };
          }
        )
        .filter(Boolean);

      if (updates.length > 0) {
        onBatchMultiAgentChecked(updates);
      }
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Batch audit failed.');
    } finally {
      setBatchChecking(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReadingUpload(true);
    setIngestError(null);
    try {
      const parsed = await extractTextFromUploadedFile(file, 'resume');
      if (!ingestName.trim()) {
        setIngestName(
          parsed.detectedName || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
        );
      }
      setIngestResumeText(parsed.text);
    } catch (err) {
      setIngestResumeText('');
      if (err instanceof UnrelatedFileError) {
        setIngestError(`Disregarded & removed "${err.fileName}": ${err.reason}`);
      } else {
        setIngestError(
          err instanceof Error ? err.message : `Could not read "${file.name}".`
        );
      }
    } finally {
      setReadingUpload(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleIngestResume = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ingestResumeText.trim()) return;
    const localCheck = validateDocumentRelevance(ingestResumeText, 'resume');
    if (!localCheck.valid) {
      setIngestResumeText('');
      setIngestError(`Disregarded unrelated input (${localCheck.detectedType}): ${localCheck.reason}`);
      return;
    }
    setIngesting(true);
    setIngestError(null);

    try {
      const res = await fetch('/api/ai/score-candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidateName: ingestName.trim() || 'Uploaded Candidate',
          resumeText: ingestResumeText,
          jobTitle: job.title || 'Open Role',
          qualities: orderedQualities,
          mustHaveSkills: job.mustHaveSkills,
          resumeFormat: formatSpec,
          blindMode: job.blindScreeningMode,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (data?.rejected || data?.isValidResume === false) {
        setIngestResumeText('');
        throw new Error(
          `Disregarded unrelated file (${data.detectedDocumentType || 'Not a Resume'}): ${
            data.error || 'This document is not a candidate resume and was not rated.'
          }`
        );
      }
      if (!res.ok) {
        throw new Error(data.error || 'Resume ingestion failed');
      }
      const dimScores: Record<RubricDimensionKey, number> = {
        education: Number(data.dimensionScores?.education) || 68,
        experience: Number(data.dimensionScores?.experience) || 68,
        hard_skills: Number(data.dimensionScores?.hard_skills) || 68,
        competencies: Number(data.dimensionScores?.competencies) || 68,
        contextual: Number(data.dimensionScores?.contextual) || 68,
      };

      const qualityRatings: Record<string, number> = {};
      orderedQualities.forEach((q) => {
        qualityRatings[q.id] = Math.max(1, Math.min(5, Math.round(dimScores[q.category] / 20)));
      });

      const { fitScore, scoreOutOf50 } = computeWeightedCandidateScore(
        qualityRatings,
        orderedQualities,
        dimScores
      );

      const cid = `cand-${Date.now()}`;
      const code = `CAND-${Math.floor(1000 + Math.random() * 8999)}`;
      const skills = Array.isArray(data.skills) && data.skills.length > 0 ? data.skills : ['General'];

      const rawAgents: AgentEvaluation[] = Array.isArray(data.agents) ? data.agents : [];
      const conflictFlag = detectAgentConflict(rawAgents);
      const confidenceInterval =
        conflictFlag.severity === 'high' ? 6 : conflictFlag.severity === 'moderate' ? 4 : 2;

      const localFormat = evaluateResumeFormat(
        ingestResumeText,
        {
          skills,
          education: data.education || '',
          yearsExperience: Number(data.yearsExperience) || 0,
        },
        formatSpec
      );

      const newCandidate: CandidateProfile = {
        id: cid,
        anonymousCode: code,
        fullName: ingestName.trim() || 'Uploaded Candidate',
        email: `${code.toLowerCase()}@applicant.idecide.ai`,
        phone: 'Uploaded Resume',
        avatarUrl: '',
        headline: data.headline || 'Candidate Profile',
        location: data.location || 'Remote',
        timezone: 'UTC',
        yearsExperience: Number(data.yearsExperience) || 0,
        noticePeriodDays: 14,
        expectedComp: job.compensationBand || 'Aligned',
        education: data.education || 'See resume',
        graduationYear: new Date().getFullYear() - Math.max(1, Number(data.yearsExperience) || 2),
        source: 'upload',
        resumeSummary: data.resumeSummary || ingestResumeText.slice(0, 240),
        resumeRawText: ingestResumeText,
        skills,
        projects: [],
        stage: 'rated',
        qualityRatings,
        overallFitScore: fitScore,
        resumeScoreOutOf50: scoreOutOf50,
        formatCheck: localFormat,
        multiAgent:
          rawAgents.length >= 3
            ? {
                evaluatedAt: 'Live Gemini Ingestion',
                piiAnonymized: job.blindScreeningMode,
                dimensionScores: dimScores,
                agents: [
                  ...rawAgents.filter((a) => a.agentId !== 'consensus_orchestrator'),
                  {
                    agentId: 'consensus_orchestrator',
                    agentName: 'Consensus & Calibration Orchestrator',
                    score: fitScore,
                    confidence: conflictFlag.severity === 'high' ? 'Medium' : 'High',
                    verdict:
                      data.consensusSummary ||
                      `Live multi-agent consensus ${fitScore}/100 (±${confidenceInterval} pts).`,
                    citations: rawAgents.flatMap((a) => a.citations || []).slice(0, 2),
                  },
                ],
                conflictFlag,
                confidenceInterval,
                consensusSummary:
                  data.consensusSummary || `${fitScore}/100 composite (±${confidenceInterval}).`,
                probeQuestions: Array.isArray(data.probeQuestions) ? data.probeQuestions : [],
              }
            : undefined,
        resumeClaims: [
          {
            id: `claim-${cid}-1`,
            category: 'experience',
            claimText: data.headline || ingestResumeText.slice(0, 120),
            status: 'pending',
          },
        ],
        matchedCriteria: Array.isArray(data.matchedCriteria) ? data.matchedCriteria : [],
        missingCriteria: Array.isArray(data.missingCriteria) ? data.missingCriteria : [],
        verificationQuestions: Array.isArray(data.verificationQuestions)
          ? data.verificationQuestions
          : [],
        outreach: [],
        assignment: { status: 'not_sent', submissionText: '' },
        interview: {
          id: `int-${cid}`,
          status: 'locked',
          approvedByRecruiter: false,
          mode: 'video',
          consentCaptured: false,
          accommodationRequested: false,
          currentStage: 'greeting',
          turns: [],
          integrityFlags: [],
        },
        dataRetentionExpiresAt: '2026-12-31',
      };

      onAddCandidate(newCandidate);
      onSelectCandidate(cid);
      setIngestName('');
      setIngestResumeText('');
      setIngestOpen(false);
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : 'Unable to ingest resume.');
    } finally {
      setIngesting(false);
    }
  };

  const handleCopyProbe = (text: string, idx: number) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedProbeIdx(idx);
    window.setTimeout(() => setCopiedProbeIdx((curr) => (curr === idx ? null : curr)), 1600);
  };

  const renderResumeHighlight = (rawText: string, quote: string) => {
    const cleanQuote = quote.trim();
    if (!cleanQuote || cleanQuote.length < 8) return rawText;
    const lowerRaw = rawText.toLowerCase();
    const snippet = cleanQuote.slice(0, 60).toLowerCase();
    const idx = lowerRaw.indexOf(snippet);
    if (idx === -1) return rawText;
    const endIdx = Math.min(rawText.length, idx + cleanQuote.length);
    return (
      <>
        {rawText.slice(0, idx)}
        <mark className="bg-indigo-100 text-indigo-950 px-1 rounded-xs font-medium">
          {rawText.slice(idx, endIdx)}
        </mark>
        {rawText.slice(endIdx)}
      </>
    );
  };

  // Empty State
  if (candidates.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200/80">
          <div>
            <h1 className="text-xl font-display font-bold tracking-tight text-slate-950">
              Candidates
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload resumes to see AI rankings, score breakdowns, and interview questions.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center max-w-xl mx-auto space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[#EEF2FF] text-[#3B5BDB] flex items-center justify-center mx-auto">
            <Bot className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-950">No resumes yet</h2>
            <p className="text-xs text-slate-500">
              Add a resume now, or load the 10 sample resumes from the Examples library.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setIngestOpen(true)}
              className="inline-flex items-center gap-2 px-4 h-9 rounded-xl text-xs font-semibold bg-[#3B5BDB] text-white hover:bg-[#314EC2] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Add Resume
            </button>
            <button
              type="button"
              onClick={onOpenExamples}
              className="inline-flex items-center gap-2 px-4 h-9 rounded-xl text-xs font-semibold bg-white text-slate-800 border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Open Examples
            </button>
          </div>
        </div>

        {/* Keep Ingest Modal available even in empty state */}
        {ingestOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/40 backdrop-blur-[1px]">
            <form
              onSubmit={handleIngestResume}
              className="w-full max-w-lg rounded-2xl bg-white border border-zinc-200 shadow-2xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-zinc-950">
                  Add Resume
                </h2>
                <button
                  type="button"
                  onClick={() => setIngestOpen(false)}
                  className="p-1 text-zinc-400 hover:text-zinc-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Candidate Name
                  </label>
                  <input
                    type="text"
                    value={ingestName}
                    onChange={(e) => setIngestName(e.target.value)}
                    placeholder="e.g. Priya Nair"
                    className="w-full h-9 px-3 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:border-[#3B5BDB]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-zinc-700">
                      Resume Text or Upload (PDF, Word, JPEG, PNG, RTF, TXT)
                    </label>
                    <button
                      type="button"
                      disabled={readingUpload}
                      onClick={() => fileInputRef.current?.click()}
                      className="text-xs font-semibold text-[#3B5BDB] hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      {readingUpload ? 'Reading file…' : 'Upload PDF / Word / JPEG'}
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={ACCEPTED_UPLOAD_EXTENSIONS}
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </div>
                  <textarea
                    rows={7}
                    required
                    value={ingestResumeText}
                    onChange={(e) => setIngestResumeText(e.target.value)}
                    placeholder={
                      readingUpload
                        ? 'Extracting text from uploaded file…'
                        : 'Paste resume text or upload a PDF, Word, JPEG, or text file above...'
                    }
                    className="w-full p-3 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:border-[#3B5BDB]"
                  />
                </div>
                {ingestError && <p className="text-xs text-red-600 font-medium">{ingestError}</p>}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIngestOpen(false)}
                  className="px-3.5 h-9 rounded-xl text-xs font-semibold text-zinc-600 hover:bg-zinc-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={ingesting || !ingestResumeText.trim()}
                  className="inline-flex items-center gap-2 px-4 h-9 rounded-xl text-xs font-semibold bg-[#4F46E5] text-white hover:bg-[#4338CA] disabled:opacity-50 cursor-pointer"
                >
                  {ingesting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Running 6-Agent Audit…
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      Ingest & Evaluate
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  const activeDisplay = activeCandidate
    ? maskCandidateForBlindMode(activeCandidate, job.blindScreeningMode)
    : null;

  const selectedIdsArray = Array.from(selectionResult.selectedIds);

  return (
    <div className="space-y-5">
      {/* Page Header & Action Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200/80">
        <div>
          <h1 className="text-xl font-display font-bold tracking-tight text-slate-950">
            Candidates
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Ranked by your 5 scoring weights. Click any candidate to see proof from their resume.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Hide Names Toggle */}
          <button
            type="button"
            aria-pressed={job.blindScreeningMode}
            onClick={onToggleBlindMode}
            className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              job.blindScreeningMode
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {job.blindScreeningMode ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
            {job.blindScreeningMode ? 'Names Hidden' : 'Hide Names'}
          </button>

          {/* Adjust Weights Toggle */}
          <button
            type="button"
            aria-pressed={showLiveSliders}
            onClick={toggleLiveRecalibration}
            className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              showLiveSliders
                ? 'bg-[#EEF2FF] text-[#3B5BDB] border-indigo-300'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Adjust Weights
          </button>

          {/* Review All */}
          <button
            type="button"
            disabled={batchChecking}
            onClick={handleRunBatchAudit}
            className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-semibold bg-white text-slate-800 border border-slate-200 hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {batchChecking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3B5BDB]" />
            ) : (
              <Bot className="w-3.5 h-3.5 text-[#3B5BDB]" />
            )}
            {batchChecking ? 'Reviewing…' : 'Review All'}
          </button>

          {/* Add Resume */}
          <button
            type="button"
            onClick={() => setIngestOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-semibold bg-white text-slate-800 border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Resume
          </button>

          {/* Primary Pipeline CTA */}
          <button
            type="button"
            disabled={selectedIdsArray.length === 0}
            onClick={() => onBulkSendAssignmentLinks(selectedIdsArray)}
            className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg text-xs font-semibold bg-[#3B5BDB] text-white hover:bg-[#314EC2] disabled:opacity-50 transition-colors shadow-xs cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Send Links ({selectedIdsArray.length})
          </button>
        </div>
      </div>

      {/* Expandable Inline Adjust Weights Bar */}
      {showLiveSliders && (
        <section className="rounded-2xl border border-indigo-200/90 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-slate-950 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-[#3B5BDB]" />
                Adjust Weights Live — Rankings update right away
              </h2>
            </div>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              Total: 100% · ▲/▼ shows rank change
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {orderedQualities.map((q) => {
              const meta = CRITERIA_TYPE_META[q.category];
              return (
                <div
                  key={q.id}
                  className="bg-white rounded-xl border border-zinc-200/90 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-zinc-900 truncate">
                      {meta.short}
                    </span>
                    <span className="text-xs font-mono font-bold text-[#4F46E5] tabular-nums">
                      {q.weightPercent}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label={`Live recalibrate ${meta.short}`}
                    min={0}
                    max={70}
                    step={1}
                    value={q.weightPercent}
                    onChange={(e) => handleLiveWeightSlide(q.id, Number(e.target.value))}
                    className="w-full accent-[#4F46E5] cursor-pointer h-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => handleLiveKnockoutToggle(q.id)}
                    className={`w-full h-6 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                      q.isKnockout
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : 'bg-zinc-50 text-zinc-500 border-zinc-200 hover:text-zinc-800'
                    }`}
                  >
                    {q.isKnockout ? `Knockout ≥ ${q.knockoutMinScore ?? 65}` : 'Knockout Off'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4-Card KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setPoolFilter('shortlisted')}
          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
            poolFilter === 'shortlisted'
              ? 'border-[#4F46E5] bg-indigo-50/40'
              : 'border-zinc-200/90 bg-white hover:border-zinc-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Shortlisted
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-display font-bold text-zinc-950">
              {selectionResult.selectedIds.size}
            </span>
            <span className="text-xs text-zinc-400">/ {candidates.length}</span>
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
            Top {job.resumeLeniencyPercent}% · Cutoff {selectionResult.cutoffFitScore}/100
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPoolFilter('all')}
          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
            poolFilter === 'all'
              ? 'border-[#3B5BDB] bg-indigo-50/40'
              : 'border-slate-200/90 bg-white hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Average Score
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-display font-bold text-slate-950">{avgFitScore}</span>
            <span className="text-xs text-slate-400">/ 100</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            Avg {Math.round(avgFitScore / 2)}/50 · {selectionResult.formatPassedCount}/{candidates.length} good format
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPoolFilter('conflicts')}
          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
            poolFilter === 'conflicts'
              ? 'border-amber-400 bg-amber-50/50'
              : 'border-slate-200/90 bg-white hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Review Alerts
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-display font-bold text-amber-700">
              {selectionResult.conflictIds.size}
            </span>
            <span className="text-xs text-slate-400">to check</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            AI reviewers scored differently
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPoolFilter('knocked_out')}
          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
            poolFilter === 'knocked_out'
              ? 'border-red-300 bg-red-50/40'
              : 'border-slate-200/90 bg-white hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Filtered Out
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-display font-bold text-slate-950">
              {selectionResult.knockedOutIds.size}
            </span>
            <span className="text-xs text-slate-400">below minimum</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Missed a Must-Have requirement
          </div>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search skills or names, e.g. React, Python, Kubernetes…"
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#3B5BDB]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
            {(
              [
                ['all', `All (${candidates.length})`],
                ['shortlisted', `Shortlisted (${selectionResult.selectedIds.size})`],
                ['conflicts', `Alerts (${selectionResult.conflictIds.size})`],
                ['knocked_out', `Filtered Out (${selectionResult.knockedOutIds.size})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPoolFilter(key)}
                className={`px-2.5 h-7 rounded-lg font-medium transition-colors cursor-pointer ${
                  poolFilter === key
                    ? 'bg-slate-900 text-white font-semibold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Shortlist percentage"
            value={job.resumeLeniencyPercent}
            onChange={(e) => onUpdateLeniency(Number(e.target.value))}
            className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-[#3B5BDB] cursor-pointer"
          >
            <option value={90}>Shortlist: Top 90%</option>
            <option value={75}>Shortlist: Top 75%</option>
            <option value={50}>Shortlist: Top 50%</option>
            <option value={30}>Shortlist: Top 30%</option>
          </select>

          <button
            type="button"
            onClick={onToggleStrictFormatGate}
            className={`px-2.5 h-8 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
              formatSpec.strictFormatGate
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            Format Check: {formatSpec.strictFormatGate ? 'Strict' : 'Flexible'}
          </button>
        </div>
      </div>

      {auditError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
          {auditError}
        </div>
      )}

      {/* Main Master-Detail Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Ranked Leaderboard */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/80 bg-[#F8FAFC] flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <span>Ranked Candidates ({filteredEntries.length})</span>
            <span>Score / 50</span>
          </div>

          {filteredEntries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No candidates match this filter or search.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200/80 max-h-[760px] overflow-y-auto">
              {filteredEntries.map(({ candidate, decision, sem }) => {
                const isSelectedRow = activeCandidate?.id === candidate.id;
                const display = maskCandidateForBlindMode(candidate, job.blindScreeningMode);
                const prevRank = baselineRanks[candidate.id];
                const rankDelta = typeof prevRank === 'number' ? prevRank - decision.rank : 0;

                return (
                  <button
                    key={candidate.id}
                    type="button"
                    onClick={() => {
                      onSelectCandidate(candidate.id);
                      setHighlightedQuote(null);
                    }}
                    className={`w-full text-left px-4 py-3.5 transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                      isSelectedRow ? 'bg-indigo-50/60' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {/* Rank Column + Live Delta */}
                      <div className="w-7 shrink-0 pt-0.5 text-center">
                        <div className="text-xs font-mono font-bold text-zinc-900 tabular-nums">
                          #{decision.rank}
                        </div>
                        {rankDelta !== 0 && (
                          <div
                            className={`inline-flex items-center text-[10px] font-mono font-semibold tabular-nums ${
                              rankDelta > 0 ? 'text-emerald-600' : 'text-red-600'
                            }`}
                          >
                            {rankDelta > 0 ? (
                              <ArrowUp className="w-2.5 h-2.5" />
                            ) : (
                              <ArrowDown className="w-2.5 h-2.5" />
                            )}
                            {Math.abs(rankDelta)}
                          </div>
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-zinc-950 truncate">
                            {display.displayName}
                          </span>
                          {decision.conflictDetected && (
                            <AlertTriangle
                              className="w-3.5 h-3.5 text-amber-600 shrink-0"
                              aria-label="Agent conflict flagged"
                            />
                          )}
                        </div>
                        <div className="text-xs text-zinc-500 truncate mt-0.5">
                          {candidate.headline}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium">
                          {decision.knockedOut ? (
                            <span className="text-red-600 font-semibold">Filtered Out</span>
                          ) : decision.selected ? (
                            <span className="text-emerald-700 font-semibold">Shortlisted</span>
                          ) : (
                            <span className="text-slate-500">Not Selected</span>
                          )}
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-500 tabular-nums">
                            {candidate.yearsExperience} yrs
                          </span>
                          {decision.conflictDetected && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="text-amber-700 font-semibold">Alert</span>
                            </>
                          )}
                        </div>
                        {sem.matchType === 'semantic' && sem.semanticNotes[0] && (
                          <div className="mt-1 text-[11px] text-[#4F46E5] font-medium truncate">
                            {sem.semanticNotes[0]}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right Score Readout */}
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="text-base font-display font-bold text-zinc-950 leading-none">
                        {candidate.overallFitScore}
                        <span className="text-[11px] font-normal text-zinc-400">/100</span>
                      </div>
                      <div className="text-[11px] font-mono text-zinc-500 mt-1">
                        {candidate.resumeScoreOutOf50}/50
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Explainable Decision & Multi-Agent Audit Scorecard */}
        {activeCandidate && activeDecision && activeMultiAgent && activeDisplay && (
          <div className="lg:col-span-7 space-y-4">
            {/* Candidate Overview + Live 6-Agent Audit Trigger */}
            <section className="rounded-2xl border border-zinc-200/90 bg-white p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-mono font-bold text-[#4F46E5] tabular-nums">
                      RANK #{activeDecision.rank}
                    </span>
                    <span className="text-zinc-300">·</span>
                    <span className="text-xs text-zinc-500">
                      {activeMultiAgent.evaluatedAt}
                      {auditDurationMs !== null && activeMultiAgent.evaluatedAt.startsWith('Live')
                        ? ` (${(auditDurationMs / 1000).toFixed(1)}s)`
                        : ''}
                    </span>
                  </div>
                  <h2 className="text-xl font-display font-bold text-zinc-950 mt-1 truncate">
                    {activeDisplay.displayName}
                  </h2>
                  <p className="text-xs text-zinc-600 mt-0.5">{activeCandidate.headline}</p>
                  <div className="mt-1.5 text-[11px] text-zinc-500">
                    {activeDisplay.displayEducation} · {activeDisplay.displayLocation} ·{' '}
                    {activeCandidate.yearsExperience} yrs exp
                  </div>
                </div>

                {/* Composite Fit Score + Confidence Interval */}
                <div className="sm:text-right shrink-0">
                  <div className="inline-flex items-baseline gap-1 tabular-nums">
                    <span className="text-3xl font-display font-bold text-zinc-950">
                      {activeCandidate.overallFitScore}
                    </span>
                    <span className="text-sm text-zinc-400 font-medium">/100</span>
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 tabular-nums">
                    ±{activeMultiAgent.confidenceInterval} pts confidence ·{' '}
                    {activeCandidate.resumeScoreOutOf50}/50
                  </div>
                  <button
                    type="button"
                    disabled={auditingCandidateId === activeCandidate.id}
                    onClick={() => handleRunLiveSixAgentAudit(activeCandidate)}
                    className="mt-2.5 inline-flex items-center gap-1.5 px-3 h-8 rounded-xl text-xs font-semibold bg-zinc-950 text-white hover:bg-zinc-800 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {auditingCandidateId === activeCandidate.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Running AI Review…
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        Run Full AI Review
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Deterministic Decision + Manual Override Bar */}
              <div
                className={`rounded-xl border px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                  activeDecision.knockedOut
                    ? 'bg-red-50/60 border-red-200 text-red-900'
                    : activeDecision.selected
                    ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                    : 'bg-zinc-50 border-zinc-200 text-zinc-800'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  {activeDecision.knockedOut ? (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  ) : activeDecision.selected ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
                  )}
                  <span className="font-medium">{activeDecision.reason}</span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onToggleResumeSelected(activeCandidate.id, !activeDecision.selected)
                    }
                    className="px-2.5 h-7 rounded-lg text-[11px] font-semibold bg-white text-zinc-800 border border-zinc-200 hover:bg-zinc-50 cursor-pointer"
                  >
                    {activeDecision.selected ? 'Hold Back' : 'Force Shortlist'}
                  </button>
                  {activeDecision.manualOverride && (
                    <button
                      type="button"
                      onClick={() => onResetManualSelection(activeCandidate.id)}
                      title="Reset to automatic selection"
                      className="p-1.5 rounded-lg bg-white text-zinc-600 border border-zinc-200 hover:text-zinc-950 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                  {activeCandidate.assignment.status === 'not_sent' ? (
                    <button
                      type="button"
                      onClick={() => onSendAssignment(activeCandidate.id)}
                      className="px-2.5 h-7 rounded-lg text-[11px] font-semibold bg-[#4F46E5] text-white hover:bg-[#4338CA] cursor-pointer"
                    >
                      Send Link
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onGoToAssignments(activeCandidate.id)}
                      className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg text-[11px] font-semibold bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
                    >
                      Assessment
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Review Alert */}
              {activeMultiAgent.conflictFlag.detected && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-950">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      AI Reviewers Disagreed ({activeMultiAgent.conflictFlag.spreadPoints} pt gap)
                    </span>
                    <span className="font-mono text-[11px] text-amber-800 uppercase">
                      {activeMultiAgent.conflictFlag.severity} gap
                    </span>
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    {activeMultiAgent.conflictFlag.summary}
                  </p>
                </div>
              )}
            </section>

              {/* Score Breakdown */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-950">
                    Score Breakdown
                  </h3>
                  <p className="text-xs text-slate-500">
                    How this candidate scored in each of your 5 categories.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  Format: {activeDecision.formatCheck.complianceScore}%
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                <div className="md:col-span-5 flex justify-center">
                  <RadarChart
                    dimensionScores={activeMultiAgent.dimensionScores}
                    qualities={orderedQualities}
                    size={236}
                  />
                </div>

                <div className="md:col-span-7 space-y-3">
                  {orderedQualities.map((q) => {
                    const score = activeMultiAgent.dimensionScores[q.category] ?? 60;
                    const meta = CRITERIA_TYPE_META[q.category];
                    const failedKnockout = Boolean(
                      q.isKnockout && score < (q.knockoutMinScore ?? 65)
                    );
                    return (
                      <div key={q.id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-zinc-900 truncate">
                              {meta.short}
                            </span>
                            <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
                              {q.weightPercent}% wt
                            </span>
                            {q.isKnockout && (
                              <span
                                className={`text-[10.5px] font-semibold ${
                                  failedKnockout ? 'text-red-600' : 'text-emerald-700'
                                }`}
                              >
                                {failedKnockout
                                  ? `FAIL < ${q.knockoutMinScore ?? 65}`
                                  : `PASS ≥ ${q.knockoutMinScore ?? 65}`}
                              </span>
                            )}
                          </div>
                          <span className="font-mono font-bold text-zinc-950 tabular-nums">
                            {score}
                            <span className="text-zinc-400 font-normal">/100</span>
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-zinc-100 overflow-hidden relative">
                          <div
                            className={`h-full rounded-full transition-all duration-200 ${
                              failedKnockout ? 'bg-red-500' : 'bg-[#4F46E5]'
                            }`}
                            style={{ width: `${score}%` }}
                          />
                          {q.isKnockout && (
                            <div
                              title={`Knockout minimum: ${q.knockoutMinScore ?? 65}`}
                              className="absolute top-0 bottom-0 w-0.5 bg-zinc-900"
                              style={{ left: `${q.knockoutMinScore ?? 65}%` }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* 6 AI Reviewers Breakdown & Clickable Resume Quotes */}
            <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200/80 bg-[#F8FAFC] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-950 flex items-center gap-2">
                    <Bot className="w-4 h-4 text-[#3B5BDB]" />
                    6 AI Reviewers Breakdown
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Click any quote to highlight in resume
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveAgentTab('all')}
                    className={`px-2.5 h-7 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      activeAgentTab === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-950'
                    }`}
                  >
                    All 6
                  </button>
                  {AGENT_ORDER.map((aid) => {
                    const agent = activeMultiAgent.agents.find((a) => a.agentId === aid);
                    if (!agent) return null;
                    return (
                      <button
                        key={aid}
                        type="button"
                        onClick={() => setActiveAgentTab(aid)}
                        className={`px-2.5 h-7 rounded-lg text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                          activeAgentTab === aid
                            ? 'bg-[#3B5BDB] text-white font-semibold'
                            : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-950'
                        }`}
                      >
                        {AGENT_SHORT_LABELS[aid]} · {agent.score}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="divide-y divide-slate-200/80">
                {AGENT_ORDER.filter((aid) => activeAgentTab === 'all' || activeAgentTab === aid)
                  .map((aid) => activeMultiAgent.agents.find((a) => a.agentId === aid))
                  .filter((a): a is AgentEvaluation => Boolean(a))
                  .map((agent) => {
                    const isDevil = agent.agentId === 'devils_advocate';
                    return (
                      <div key={agent.agentId} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-slate-950">
                                {AGENT_SIMPLE_NAMES[agent.agentId] || agent.agentName}
                              </span>
                              <span className="text-[11px] text-slate-400">·</span>
                              <span className="text-[11px] text-slate-500">
                                {agent.confidence} confidence
                              </span>
                            </div>
                            <p className="text-xs text-zinc-600 mt-1 leading-relaxed">
                              {agent.verdict}
                            </p>
                          </div>
                          <span
                            className={`text-sm font-mono font-bold tabular-nums shrink-0 ${
                              isDevil && agent.score < 60
                                ? 'text-amber-700'
                                : agent.score >= 80
                                ? 'text-emerald-700'
                                : 'text-zinc-900'
                            }`}
                          >
                            {agent.score}/100
                          </span>
                        </div>

                        {/* Proven vs Listed-Only Skills */}
                        {(agent.verifiedSkills?.length || agent.listedOnlySkills?.length) ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-2.5">
                              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-700 mb-1">
                                Proven Skills ({agent.verifiedSkills?.length ?? 0})
                              </div>
                              <div className="text-slate-700 leading-relaxed">
                                {agent.verifiedSkills?.join(', ') || 'None proven yet'}
                              </div>
                            </div>
                            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-2.5">
                              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-700 mb-1">
                                Listed Only — Ask in Interview ({agent.listedOnlySkills?.length ?? 0})
                              </div>
                              <div className="text-slate-700 leading-relaxed">
                                {agent.listedOnlySkills?.length
                                  ? agent.listedOnlySkills.join(', ')
                                  : 'None — all skills backed up'}
                              </div>
                            </div>
                          </div>
                        ) : null}

                        {/* Competency & STAR Impact Agent Highlights */}
                        {agent.starHighlights && agent.starHighlights.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            {agent.starHighlights.map((star, idx) => (
                              <div
                                key={idx}
                                className="rounded-xl bg-[#FAFAFB] border border-zinc-200/80 px-3 py-2 text-xs text-zinc-700 space-y-0.5"
                              >
                                <div>
                                  <span className="font-semibold text-zinc-900">STAR:</span>{' '}
                                  {star.action}
                                </div>
                                <div className="text-emerald-800 font-medium">
                                  Result: {star.result}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Devil's Advocate / Ingestion Flags */}
                        {agent.flags && agent.flags.length > 0 && (
                          <ul className="space-y-1 text-xs text-amber-900 bg-amber-50/60 border border-amber-200/80 rounded-xl px-3 py-2">
                            {agent.flags.map((flag, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                <span>{flag}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {/* Clickable Verbatim Resume Citations */}
                        {agent.citations && agent.citations.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {agent.citations.map((cite, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() =>
                                  setHighlightedQuote((prev) => (prev === cite ? null : cite))
                                }
                                className={`text-left text-[11px] px-2.5 py-1 rounded-lg border transition-colors cursor-pointer max-w-full ${
                                  highlightedQuote === cite
                                    ? 'bg-indigo-50 text-indigo-950 border-indigo-300 font-medium'
                                    : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-300'
                                }`}
                              >
                                <span className="text-zinc-400 mr-1">&ldquo;</span>
                                <span className="line-clamp-1 inline">{cite}</span>
                                <span className="text-zinc-400 ml-0.5">&rdquo;</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>

              {/* Inline Highlighted Source Resume Drawer when Citation Clicked */}
              {highlightedQuote && (
                <div className="border-t border-indigo-200 bg-indigo-50/40 p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-indigo-950 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#3B5BDB]" />
                      Matching Quote from Resume
                    </span>
                    <button
                      type="button"
                      onClick={() => setHighlightedQuote(null)}
                      className="text-slate-500 hover:text-slate-900 text-xs font-medium cursor-pointer"
                    >
                      Close preview
                    </button>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap bg-white rounded-xl border border-indigo-200/80 p-3 max-h-44 overflow-y-auto">
                    {renderResumeHighlight(activeCandidate.resumeRawText, highlightedQuote)}
                  </p>
                </div>
              )}
            </section>

            {/* Suggested Interview Questions */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-950 flex items-center gap-2">
                    <ClipboardCheck className="w-4 h-4 text-[#3B5BDB]" />
                    Suggested Interview Questions
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Questions to ask about weaker areas, listed skills, or gaps.
                  </p>
                </div>
                <span className="text-xs font-mono text-zinc-400 tabular-nums">
                  {activeMultiAgent.probeQuestions.length} questions
                </span>
              </div>

              <div className="divide-y divide-zinc-200/80 border border-zinc-200/80 rounded-xl overflow-hidden">
                {activeMultiAgent.probeQuestions.map((probe, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 bg-white hover:bg-zinc-50/70 transition-colors flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="text-xs font-medium text-zinc-950 leading-relaxed">
                        <span className="font-mono text-zinc-400 mr-1.5">Q{idx + 1}.</span>
                        {probe.question}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        <span className="font-semibold text-[#4F46E5]">
                          {CRITERIA_TYPE_META[probe.targetDimension]?.short ?? 'Rubric'}
                        </span>{' '}
                        · {probe.reason}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyProbe(probe.question, idx)}
                      title="Copy interview question"
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 shrink-0 cursor-pointer"
                    >
                      {copiedProbeIdx === idx ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Add Resume Modal */}
      {ingestOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-[1px]">
          <form
            onSubmit={handleIngestResume}
            className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-950">Add Resume</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Paste text or upload a resume file to score against your 5 categories.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIngestOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Candidate Name
                </label>
                <input
                  type="text"
                  value={ingestName}
                  onChange={(e) => setIngestName(e.target.value)}
                  placeholder="e.g. Priya Nair"
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3B5BDB]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    Resume Text or Upload (PDF, Word, JPEG, PNG, RTF, TXT)
                  </label>
                  <button
                    type="button"
                    disabled={readingUpload}
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs font-semibold text-[#3B5BDB] hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    {readingUpload ? 'Reading file…' : 'Upload PDF / Word / JPEG'}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_UPLOAD_EXTENSIONS}
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>
                <textarea
                  rows={7}
                  required
                  value={ingestResumeText}
                  onChange={(e) => setIngestResumeText(e.target.value)}
                  placeholder={
                    readingUpload
                      ? 'Extracting text from uploaded file…'
                      : "Paste the candidate's resume text or upload a PDF, Word, JPEG, or text file above..."
                  }
                  className="w-full p-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3B5BDB]"
                />
              </div>
              {ingestError && <p className="text-xs text-red-600 font-medium">{ingestError}</p>}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIngestOpen(false)}
                className="px-3.5 h-9 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={ingesting || !ingestResumeText.trim()}
                className="inline-flex items-center gap-2 px-4 h-9 rounded-xl text-xs font-semibold bg-[#3B5BDB] text-white hover:bg-[#324EC2] disabled:opacity-50 cursor-pointer"
              >
                {ingesting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Reviewing Resume…
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Add & Score Resume
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
