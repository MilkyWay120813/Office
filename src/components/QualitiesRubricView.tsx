import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  FileText,
  Flag,
  FolderOpen,
  GraduationCap,
  History,
  Link2,
  Loader2,
  Percent,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type {
  CandidateProfile,
  JobRequisition,
  QualityCriterion,
  RubricDimensionKey,
  RubricVersionEntry,
  UserRole,
} from '../types/recruiting';
import {
  CRITERIA_TYPE_META,
  DEFAULT_RESUME_FORMAT,
  REQUIRED_CRITERIA_CATEGORIES,
  auditJobDescriptionBias,
  computeWeightedCandidateScore,
  createRubricVersionEntry,
  detectAgentConflict,
  ensureAllFiveCriteriaTypes,
  evaluateResumeFormat,
  normalizeExplicitWeights,
  rebalanceDimensionWeights,
} from '../lib/recruitingEngine';
import {
  ACCEPTED_UPLOAD_EXTENSIONS,
  UnrelatedFileError,
  extractTextFromUploadedFile,
} from '../lib/fileUploadHelper';
import { validateDocumentRelevance } from '../lib/documentValidator';

interface QualitiesRubricViewProps {
  job: JobRequisition;
  candidates: CandidateProfile[];
  activeRole: UserRole;
  authorName: string;
  runningReview: boolean;
  onUpdateJob: (updated: JobRequisition, auditNote?: string) => void;
  onAddCandidate: (candidate: CandidateProfile) => void;
  onRunReviewAll: () => void;
  onProceedToSearch: () => void;
  onOpenExamples: () => void;
}

const DISPLAY_ORDER: RubricDimensionKey[] = [
  'education',
  'hard_skills',
  'experience',
  'competencies',
  'contextual',
];

const SIMPLE_DIMENSION_META: Record<
  RubricDimensionKey,
  {
    title: string;
    placeholder: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  education: {
    title: 'Education & Degrees',
    placeholder: 'e.g. Relevant degree or certifications',
    icon: GraduationCap,
  },
  hard_skills: {
    title: 'Technical Skills',
    placeholder: 'e.g. Core tools, languages, hands-on skills',
    icon: Wrench,
  },
  experience: {
    title: 'Work Experience',
    placeholder: 'e.g. Years in role, career growth, team size',
    icon: Briefcase,
  },
  competencies: {
    title: 'Role & Team Skills',
    placeholder: 'e.g. Leadership, teamwork, real results',
    icon: Star,
  },
  contextual: {
    title: 'Extra Signals',
    placeholder: 'e.g. Portfolio links, adaptability, timeline',
    icon: Compass,
  },
};

const SIMPLE_PRESETS: Array<{
  id: string;
  label: string;
  weights: Record<RubricDimensionKey, number>;
}> = [
  {
    id: 'balanced',
    label: 'Balanced',
    weights: { education: 15, hard_skills: 30, experience: 20, competencies: 20, contextual: 15 },
  },
  {
    id: 'skills',
    label: 'Focus on Skills',
    weights: { education: 10, hard_skills: 45, experience: 20, competencies: 15, contextual: 10 },
  },
  {
    id: 'experience',
    label: 'Focus on Experience',
    weights: { education: 10, hard_skills: 20, experience: 40, competencies: 20, contextual: 10 },
  },
];

const SIX_AI_REVIEWERS = [
  {
    id: 'ingestion',
    title: 'Resume Reader',
    subtitle: 'Reads resumes & hides personal info',
    icon: FileText,
    offsetClass: 'mx-auto',
  },
  {
    id: 'technical_verifier',
    title: 'Skills Checker',
    subtitle: 'Checks real skills vs. buzzwords',
    icon: Settings2,
    offsetClass: 'mx-auto',
  },
  {
    id: 'experience_trajectory',
    title: 'Experience Checker',
    subtitle: 'Reviews years & career growth',
    icon: Briefcase,
    offsetClass: 'mr-auto ml-1',
  },
  {
    id: 'competency_impact',
    title: 'Impact & Results Checker',
    subtitle: 'Finds real outcomes & teamwork',
    icon: Star,
    offsetClass: 'ml-auto mr-1',
  },
  {
    id: 'devils_advocate',
    title: 'Gap & Risk Finder',
    subtitle: 'Spots missing skills or resume gaps',
    icon: Flag,
    offsetClass: 'mr-auto ml-1',
  },
  {
    id: 'consensus_orchestrator',
    title: 'Final Score Builder',
    subtitle: 'Combines all 5 checks into one score',
    icon: Percent,
    offsetClass: 'mx-auto',
  },
];

export const QualitiesRubricView: React.FC<QualitiesRubricViewProps> = ({
  job,
  candidates,
  authorName,
  runningReview,
  onUpdateJob,
  onAddCandidate,
  onRunReviewAll,
  onProceedToSearch,
  onOpenExamples,
}) => {
  const [showPasteJd, setShowPasteJd] = useState(false);
  const [jdDraft, setJdDraft] = useState(job.rawDescription);
  const [readingJdFile, setReadingJdFile] = useState(false);
  const [extractingJd, setExtractingJd] = useState(false);
  const [jdMessage, setJdMessage] = useState<string | null>(null);
  const [jdError, setJdError] = useState<string | null>(null);

  const [folderInput, setFolderInput] = useState(job.driveFolderUrl || '');
  const [showPasteResume, setShowPasteResume] = useState(false);
  const [pasteCandName, setPasteCandName] = useState('');
  const [pasteResumeText, setPasteResumeText] = useState('');
  const [uploadingResumes, setUploadingResumes] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [disregardedFiles, setDisregardedFiles] = useState<
    Array<{ fileName: string; detectedType: string; reason: string }>
  >([]);

  const [showHistory, setShowHistory] = useState(false);
  const [weightsSavedNotice, setWeightsSavedNotice] = useState(false);

  const jdFileInputRef = useRef<HTMLInputElement | null>(null);
  const resumeFilesInputRef = useRef<HTMLInputElement | null>(null);

  // Sync local text fields when workspace is cleared or reloaded
  useEffect(() => {
    setJdDraft(job.rawDescription || '');
    setFolderInput(job.driveFolderUrl || '');
  }, [job.id, job.rawDescription, job.driveFolderUrl]);

  const allQualities = useMemo(
    () => ensureAllFiveCriteriaTypes(job.qualities, { preserveBlankZero: true }),
    [job.qualities]
  );
  const orderedQualities = useMemo(() => {
    const map = new Map(allQualities.map((q) => [q.category, q]));
    return DISPLAY_ORDER.map((key) => map.get(key)!).filter(Boolean);
  }, [allQualities]);

  const weightSum = useMemo(
    () => orderedQualities.reduce((sum, q) => sum + q.weightPercent, 0),
    [orderedQualities]
  );

  const biasWarnings = useMemo(
    () => auditJobDescriptionBias(jdDraft || job.rawDescription),
    [jdDraft, job.rawDescription]
  );
  const versions: RubricVersionEntry[] = job.rubricVersions ?? [];
  const activeKnockouts = orderedQualities.filter((q) => q.isKnockout);

  const extractRubricFromText = async (
    text: string,
    fileName?: string,
    fallbackTitle?: string
  ) => {
    if (!text.trim()) return;
    setExtractingJd(true);
    setJdMessage(null);
    setJdError(null);
    try {
      const localJdCheck = validateDocumentRelevance(text, 'job_description', fileName);
      if (!localJdCheck.valid) {
        setJdError(`Disregarded & removed unrelated file (${localJdCheck.detectedType}): ${localJdCheck.reason}`);
        setExtractingJd(false);
        return;
      }
      const res = await fetch('/api/ai/extract-job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawDescription: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.rejected) {
        onUpdateJob({ ...job, jdFileName: '', rawDescription: '' });
        setJdDraft('');
        throw new Error(`Disregarded & removed unrelated file: ${data.error || 'Not a job description.'}`);
      }
      if (!res.ok) throw new Error(data.error || 'Could not auto-fill weights right now. Try clicking Auto-fill weights.');

      const rawQualities: QualityCriterion[] = (data.qualities ?? []).map(
        (
          q: {
            name: string;
            description: string;
            priorityRating?: number;
            weightPercent?: number;
            category: RubricDimensionKey;
            isKnockout?: boolean;
            knockoutMinScore?: number;
            configurableParams?: string;
          },
          i: number
        ) => {
          const cat: RubricDimensionKey = REQUIRED_CRITERIA_CATEGORIES.includes(q.category)
            ? q.category
            : REQUIRED_CRITERIA_CATEGORIES[i % 5];
          const meta = CRITERIA_TYPE_META[cat];
          const simple = SIMPLE_DIMENSION_META[cat];
          return {
            id: `dim-${cat}`,
            name: simple.title,
            description: q.description || meta.defaultDesc,
            priorityRating: Math.min(5, Math.max(1, Math.round(q.priorityRating || 3))) as
              | 1
              | 2
              | 3
              | 4
              | 5,
            weightPercent: typeof q.weightPercent === 'number' ? q.weightPercent : meta.defaultWeight,
            category: cat,
            isKnockout: Boolean(q.isKnockout),
            knockoutMinScore: q.knockoutMinScore ?? 65,
            configurableParams: q.configurableParams || q.description || '',
            anchors: {
              score1: 'Missing clear proof in resume.',
              score3: 'Good hands-on experience shown.',
              score5: 'Strong results and leadership shown.',
            },
          };
        }
      );

      const normalized = ensureAllFiveCriteriaTypes(rawQualities);
      const nextVersions = [
        createRubricVersionEntry(
          normalized,
          job.rubricVersions,
          authorName || 'You',
          `Auto-filled from ${fileName || data.title || 'job description'}`
        ),
        ...(job.rubricVersions ?? []),
      ].slice(0, 20);

      onUpdateJob(
        {
          ...job,
          title: data.title || fallbackTitle || job.title,
          minYearsExperience: Number(data.minYearsExperience) || job.minYearsExperience,
          mustHaveSkills: Array.isArray(data.mustHaveSkills) ? data.mustHaveSkills : job.mustHaveSkills,
          rawDescription: text,
          jdFileName: fileName ?? job.jdFileName,
          qualities: normalized,
          rubricVersions: nextVersions,
        },
        'Auto-filled scoring weights from job description'
      );
      setJdDraft(text);
      setJdMessage('Scoring weights updated from job description.');
      setShowPasteJd(false);
    } catch (err) {
      setJdError(err instanceof Error ? err.message : 'Unable to process job description.');
    } finally {
      setExtractingJd(false);
    }
  };

  const handleJdFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setReadingJdFile(true);
    setJdError(null);
    setJdMessage(null);
    try {
      const parsed = await extractTextFromUploadedFile(file, 'job_description');
      const detectedTitle =
        parsed.detectedTitle ||
        job.title ||
        file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      onUpdateJob({
        ...job,
        jdFileName: file.name,
        rawDescription: parsed.text,
        title: detectedTitle,
      });
      setJdDraft(parsed.text);
      setReadingJdFile(false);
      if (parsed.text.length >= 20) {
        void extractRubricFromText(parsed.text, file.name, detectedTitle);
      } else {
        setJdMessage(`Uploaded ${file.name}.`);
      }
    } catch (err) {
      if (err instanceof UnrelatedFileError) {
        setJdError(
          `Disregarded & deleted "${err.fileName}" (${err.detectedType}): ${err.reason}`
        );
      } else {
        setJdError(
          err instanceof Error ? err.message : `Could not read "${file.name}". Please try again.`
        );
      }
      setReadingJdFile(false);
    } finally {
      if (jdFileInputRef.current) jdFileInputRef.current.value = '';
    }
  };

  const handleRemoveJdFile = () => {
    onUpdateJob({ ...job, jdFileName: '', rawDescription: '' });
    setJdDraft('');
    setJdMessage(null);
    setJdError(null);
  };

  const ingestSingleResume = async (
    candidateName: string,
    resumeText: string,
    fileName?: string
  ) => {
    const localCheck = validateDocumentRelevance(resumeText, 'resume', fileName);
    if (!localCheck.valid) {
      throw new UnrelatedFileError(
        fileName || candidateName || 'Uploaded file',
        localCheck.detectedType,
        localCheck.reason
      );
    }

    const formatSpec = job.resumeFormat ?? DEFAULT_RESUME_FORMAT;
    const scoringQualities =
      weightSum > 0 ? orderedQualities : ensureAllFiveCriteriaTypes(orderedQualities);
    const res = await fetch('/api/ai/score-candidate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        candidateName,
        fileName,
        resumeText,
        jobTitle: job.title || 'Open Job',
        qualities: scoringQualities,
        mustHaveSkills: job.mustHaveSkills,
        resumeFormat: formatSpec,
        blindMode: job.blindScreeningMode,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (data?.rejected || data?.isValidResume === false) {
      throw new UnrelatedFileError(
        fileName || candidateName || 'Uploaded file',
        data.detectedDocumentType || 'Unrelated File',
        data.error || 'This file is unrelated to a candidate resume and was disregarded.'
      );
    }
    if (!res.ok) throw new Error(data.error || 'Could not review resume');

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

    const cid = `cand-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const code = `CAND-${Math.floor(1000 + Math.random() * 8999)}`;
    const skills = Array.isArray(data.skills) && data.skills.length > 0 ? data.skills : ['General'];
    const rawAgents = Array.isArray(data.agents) ? data.agents : [];
    const conflictFlag = detectAgentConflict(rawAgents);
    const confidenceInterval =
      conflictFlag.severity === 'high' ? 6 : conflictFlag.severity === 'moderate' ? 4 : 2;
    const localFormat = evaluateResumeFormat(
      resumeText,
      { skills, education: data.education || '', yearsExperience: Number(data.yearsExperience) || 0 },
      formatSpec
    );

    const newCandidate: CandidateProfile = {
      id: cid,
      anonymousCode: code,
      fullName: candidateName,
      email: `${code.toLowerCase()}@applicant.idecide.ai`,
      phone: 'Uploaded Resume',
      avatarUrl: '',
      headline: data.headline || 'Applicant',
      location: data.location || 'Remote',
      timezone: 'UTC',
      yearsExperience: Number(data.yearsExperience) || 0,
      noticePeriodDays: 14,
      expectedComp: job.compensationBand || '',
      education: data.education || 'See resume',
      graduationYear: new Date().getFullYear() - Math.max(1, Number(data.yearsExperience) || 2),
      source: 'upload',
      resumeSummary: data.resumeSummary || resumeText.slice(0, 220),
      resumeRawText: resumeText,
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
              evaluatedAt: 'AI Reviewed',
              piiAnonymized: job.blindScreeningMode,
              dimensionScores: dimScores,
              agents: [
                ...rawAgents.filter((a: { agentId: string }) => a.agentId !== 'consensus_orchestrator'),
                {
                  agentId: 'consensus_orchestrator',
                  agentName: 'Final Score Builder',
                  score: fitScore,
                  confidence: conflictFlag.severity === 'high' ? 'Medium' : 'High',
                  verdict: data.consensusSummary || `Combined score ${fitScore}/100.`,
                  citations: rawAgents.flatMap((a: { citations?: string[] }) => a.citations || []).slice(0, 2),
                },
              ],
              conflictFlag,
              confidenceInterval,
              consensusSummary: data.consensusSummary || `${fitScore}/100 overall match.`,
              probeQuestions: Array.isArray(data.probeQuestions) ? data.probeQuestions : [],
            }
          : undefined,
      resumeClaims: [
        {
          id: `claim-${cid}-1`,
          category: 'experience',
          claimText: data.headline || resumeText.slice(0, 110),
          status: 'pending',
        },
      ],
      matchedCriteria: Array.isArray(data.matchedCriteria) ? data.matchedCriteria : [],
      missingCriteria: Array.isArray(data.missingCriteria) ? data.missingCriteria : [],
      verificationQuestions: Array.isArray(data.verificationQuestions) ? data.verificationQuestions : [],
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
  };

  const handleResumeFilesUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadingResumes(true);
    setUploadNotice(null);
    setUploadError(null);
    setDisregardedFiles([]);
    let addedCount = 0;
    const rejectedList: Array<{ fileName: string; detectedType: string; reason: string }> = [];
    const failedMessages: string[] = [];
    try {
      for (const file of Array.from(fileList).slice(0, 8)) {
        try {
          const parsed = await extractTextFromUploadedFile(file, 'resume');
          const fallbackName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
          const candidateName = parsed.detectedName || fallbackName || 'Uploaded Resume';
          await ingestSingleResume(candidateName, parsed.text, file.name);
          addedCount++;
        } catch (fileErr) {
          if (fileErr instanceof UnrelatedFileError) {
            rejectedList.push({
              fileName: fileErr.fileName || file.name,
              detectedType: fileErr.detectedType,
              reason: fileErr.reason,
            });
          } else {
            failedMessages.push(
              fileErr instanceof Error ? fileErr.message : `Could not read ${file.name}.`
            );
          }
        }
      }
      if (addedCount > 0) {
        setUploadNotice(`Added and scored ${addedCount} valid resume${addedCount === 1 ? '' : 's'}.`);
      }
      if (rejectedList.length > 0) {
        setDisregardedFiles(rejectedList);
      }
      if (failedMessages.length > 0) {
        setUploadError(failedMessages[0]);
      }
    } finally {
      setUploadingResumes(false);
      if (resumeFilesInputRef.current) resumeFilesInputRef.current.value = '';
    }
  };

  const handlePasteResumeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteResumeText.trim()) return;
    setUploadingResumes(true);
    setUploadNotice(null);
    setUploadError(null);
    setDisregardedFiles([]);
    try {
      await ingestSingleResume(
        pasteCandName.trim() || 'New Applicant',
        pasteResumeText.trim(),
        'Pasted Resume'
      );
      setPasteCandName('');
      setPasteResumeText('');
      setShowPasteResume(false);
      setUploadNotice('Resume added and reviewed.');
    } catch (err) {
      if (err instanceof UnrelatedFileError) {
        setPasteResumeText('');
        setDisregardedFiles([
          {
            fileName: err.fileName,
            detectedType: err.detectedType,
            reason: err.reason,
          },
        ]);
      } else {
        setUploadError(err instanceof Error ? err.message : 'Could not review resume right now.');
      }
    } finally {
      setUploadingResumes(false);
    }
  };

  const handleConnectFolder = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateJob({ ...job, driveFolderUrl: folderInput.trim() }, 'Updated shared folder link');
  };

  const handleWeightSlide = (criterionId: string, newWeight: number) => {
    const rebalanced = rebalanceDimensionWeights(allQualities, criterionId, newWeight);
    onUpdateJob({ ...job, qualities: rebalanced });
  };

  const handleCriteriaTextChange = (criterionId: string, value: string) => {
    const next = allQualities.map((q) =>
      q.id === criterionId ? { ...q, configurableParams: value } : q
    );
    onUpdateJob({ ...job, qualities: next });
  };

  const handleToggleMustHave = (criterion: QualityCriterion) => {
    const nextState = !criterion.isKnockout;
    const next = allQualities.map((q) =>
      q.id === criterion.id
        ? { ...q, isKnockout: nextState, knockoutMinScore: q.knockoutMinScore ?? 65 }
        : q
    );
    onUpdateJob({ ...job, qualities: next });
  };

  const handleApplySimplePreset = (preset: (typeof SIMPLE_PRESETS)[number]) => {
    const next = normalizeExplicitWeights(
      allQualities.map((q) => ({ ...q, weightPercent: preset.weights[q.category] }))
    );
    const nextVersions = [
      createRubricVersionEntry(next, job.rubricVersions, authorName || 'You', `Used "${preset.label}" weights`),
      ...(job.rubricVersions ?? []),
    ].slice(0, 20);
    onUpdateJob({ ...job, qualities: next, rubricVersions: nextVersions }, `Applied ${preset.label} weights`);
  };

  const handleSaveWeights = () => {
    const nextVersions = [
      createRubricVersionEntry(allQualities, job.rubricVersions, authorName || 'You', 'Saved scoring weights'),
      ...(job.rubricVersions ?? []),
    ].slice(0, 20);
    onUpdateJob({ ...job, qualities: allQualities, rubricVersions: nextVersions }, 'Saved scoring weights');
    setWeightsSavedNotice(true);
    window.setTimeout(() => setWeightsSavedNotice(false), 2000);
  };

  const handleRestoreVersion = (entry: RubricVersionEntry) => {
    const restored = normalizeExplicitWeights(
      allQualities.map((q) => ({
        ...q,
        weightPercent: entry.weightsSnapshot[q.category] ?? q.weightPercent,
        isKnockout: Boolean(entry.knockoutsSnapshot[q.category]),
      }))
    );
    const nextVersions = [
      createRubricVersionEntry(
        restored,
        job.rubricVersions,
        authorName || 'You',
        `Restored Version ${entry.version}`
      ),
      ...(job.rubricVersions ?? []),
    ].slice(0, 20);
    onUpdateJob({ ...job, qualities: restored, rubricVersions: nextVersions }, `Restored v${entry.version}`);
  };

  return (
    <div className="space-y-4">
      {/* Main 3-Column Layout Matching the Reference Screenshot */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {/* ============================================================ */}
        {/* COLUMN 1: 1. Job & Resumes                                   */}
        {/* ============================================================ */}
        <section className="flex flex-col space-y-2">
          <h2 className="text-[15px] font-display font-bold text-slate-900 px-0.5">
            1. Job &amp; Resumes
          </h2>

          <div className="flex-1 bg-white rounded-2xl border border-slate-200/90 p-4 flex flex-col gap-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            {/* Upload Job Description */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">Upload Job Description</span>
                <span className="text-[11px] font-medium text-slate-500">
                  {job.rawDescription.trim() ? 'Added' : 'Required'}
                </span>
              </div>

              <input
                type="text"
                aria-label="Job title"
                value={job.title}
                onChange={(e) => onUpdateJob({ ...job, title: e.target.value })}
                placeholder="Job title (e.g. Full-Stack Developer)"
                className="w-full h-8 px-3 rounded-lg border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#3B5BDB]"
              />

              {/* Drag & Drop JD Box */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleJdFileUpload(e.dataTransfer.files?.[0]);
                }}
                onClick={() => jdFileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') jdFileInputRef.current?.click();
                }}
                className="rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] hover:bg-slate-50 hover:border-[#3B5BDB] transition-colors px-4 py-3.5 text-center cursor-pointer space-y-1"
              >
                <input
                  ref={jdFileInputRef}
                  type="file"
                  accept={ACCEPTED_UPLOAD_EXTENSIONS}
                  onChange={(e) => void handleJdFileUpload(e.target.files?.[0])}
                  className="hidden"
                />
                <div className="flex items-center justify-center gap-2 text-slate-400">
                  {readingJdFile || extractingJd ? (
                    <Loader2 className="w-5 h-5 animate-spin text-[#3B5BDB]" />
                  ) : (
                    <>
                      <FileText className="w-5 h-5" strokeWidth={1.6} />
                      <Upload className="w-4 h-4" strokeWidth={1.6} />
                    </>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-800">
                  {readingJdFile
                    ? 'Reading file…'
                    : extractingJd
                    ? 'Updating scoring weights…'
                    : 'Drop Job Description Here'}
                </div>
                <div className="text-[11px] text-slate-500">
                  PDF, Word (.docx/.doc), JPEG, PNG, RTF, or text
                </div>
              </div>

              {/* Attached JD File Row (Only shown if user uploaded or loaded Example!) */}
              {job.jdFileName && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="font-medium text-slate-800 truncate">{job.jdFileName}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <button
                      type="button"
                      aria-label="Remove job description"
                      onClick={handleRemoveJdFile}
                      className="text-slate-400 hover:text-slate-800 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-[11px]">
                <button
                  type="button"
                  onClick={() => setShowPasteJd((v) => !v)}
                  className="font-medium text-[#3B5BDB] hover:underline cursor-pointer"
                >
                  {showPasteJd ? 'Hide text box' : 'Or paste job description text'}
                </button>
                {job.rawDescription.trim() && !showPasteJd && (
                  <button
                    type="button"
                    disabled={extractingJd}
                    onClick={() => void extractRubricFromText(job.rawDescription, job.jdFileName)}
                    className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-[#3B5BDB] cursor-pointer"
                  >
                    {extractingJd ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3 text-[#3B5BDB]" />
                    )}
                    Auto-fill weights
                  </button>
                )}
              </div>

              {showPasteJd && (
                <div className="space-y-2 pt-1">
                  <textarea
                    rows={3}
                    value={jdDraft}
                    onChange={(e) => {
                      setJdDraft(e.target.value);
                      onUpdateJob({ ...job, rawDescription: e.target.value });
                    }}
                    placeholder="Paste what you are looking for in this role..."
                    className="w-full p-2.5 rounded-lg border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#3B5BDB]"
                  />
                  {biasWarnings.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        Tip: Try replacing &ldquo;{biasWarnings[0].phrase}&rdquo; —{' '}
                        {biasWarnings[0].suggestion}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={extractingJd || !jdDraft.trim()}
                    onClick={() => void extractRubricFromText(jdDraft, job.jdFileName || 'pasted_job_description.txt')}
                    className="w-full h-8 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {extractingJd ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Updating weights…
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        Auto-Fill Weights with AI
                      </>
                    )}
                  </button>
                </div>
              )}

              {jdMessage && <p className="text-[11px] text-emerald-700 font-medium">{jdMessage}</p>}
              {jdError && <p className="text-[11px] text-red-600 font-medium">{jdError}</p>}
            </div>

            <div className="border-t border-slate-100" />

            {/* Upload Resumes & Folder Link */}
            <div className="space-y-2 flex-1 flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">Upload Resumes</span>
                <span className="text-[11px] font-semibold text-[#3B5BDB] tabular-nums">
                  {candidates.length === 0
                    ? '0 added'
                    : `${candidates.length} ${candidates.length === 1 ? 'resume' : 'resumes'} ready`}
                </span>
              </div>

              {/* Drag & Drop Resumes Box */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleResumeFilesUpload(e.dataTransfer.files);
                }}
                onClick={() => resumeFilesInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') resumeFilesInputRef.current?.click();
                }}
                className="rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] hover:bg-slate-50 hover:border-[#3B5BDB] transition-colors px-4 py-3.5 text-center cursor-pointer space-y-1"
              >
                <input
                  ref={resumeFilesInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_UPLOAD_EXTENSIONS}
                  onChange={(e) => void handleResumeFilesUpload(e.target.files)}
                  className="hidden"
                />
                <div className="flex items-center justify-center gap-2 text-slate-400">
                  {uploadingResumes ? (
                    <Loader2 className="w-5 h-5 animate-spin text-[#3B5BDB]" />
                  ) : (
                    <>
                      <FileText className="w-4 h-4" strokeWidth={1.6} />
                      <FolderOpen className="w-5 h-5" strokeWidth={1.6} />
                    </>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-800">
                  {uploadingResumes ? 'Reading & reviewing resumes…' : 'Drop Resumes Here'}
                </div>
                <div className="text-[11px] text-slate-500">
                  PDF, Word (.docx/.doc), JPEG, PNG, RTF, or text
                </div>
              </div>

              {/* Quick Paste Resume Toggle */}
              <div className="flex items-center justify-between text-[11px]">
                <button
                  type="button"
                  onClick={() => setShowPasteResume((v) => !v)}
                  className="inline-flex items-center gap-1 font-medium text-[#3B5BDB] hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  {showPasteResume ? 'Hide paste box' : 'Or paste a resume'}
                </button>
              </div>

              {showPasteResume && (
                <form onSubmit={handlePasteResumeSubmit} className="space-y-2 rounded-xl border border-slate-200 p-3 bg-[#F8FAFC]">
                  <input
                    type="text"
                    value={pasteCandName}
                    onChange={(e) => setPasteCandName(e.target.value)}
                    placeholder="Candidate name"
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:border-[#3B5BDB]"
                  />
                  <textarea
                    rows={3}
                    required
                    value={pasteResumeText}
                    onChange={(e) => setPasteResumeText(e.target.value)}
                    placeholder="Paste resume text here..."
                    className="w-full p-2.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:border-[#3B5BDB]"
                  />
                  <button
                    type="submit"
                    disabled={uploadingResumes || !pasteResumeText.trim()}
                    className="w-full h-8 rounded-lg bg-[#3B5BDB] hover:bg-[#314EC2] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    {uploadingResumes ? 'Adding…' : 'Add Resume'}
                  </button>
                </form>
              )}

              {/* Connect Shared Folder Link (Starts completely empty!) */}
              <form onSubmit={handleConnectFolder} className="space-y-1.5 pt-1">
                <label
                  htmlFor="folder-link-input"
                  className="flex items-center justify-between text-xs font-medium text-slate-700"
                >
                  <span>Shared Folder Link (Optional)</span>
                  <Link2 className="w-3.5 h-3.5 text-slate-400" />
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="folder-link-input"
                    type="url"
                    value={folderInput}
                    onChange={(e) => setFolderInput(e.target.value)}
                    placeholder="Paste Google Drive or Dropbox folder link..."
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#3B5BDB]"
                  />
                  <button
                    type="submit"
                    className="px-2.5 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0 cursor-pointer"
                  >
                    Save
                  </button>
                </div>
                {job.driveFolderUrl && (
                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Folder link saved</span>
                  </div>
                )}
              </form>

              {/* Added Resumes List (Empty unless uploaded or loaded from Examples) */}
              {candidates.length > 0 ? (
                <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl bg-white overflow-hidden">
                  {candidates.slice(0, 3).map((c) => (
                    <div
                      key={c.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="text-slate-800 font-medium truncate">
                          {job.blindScreeningMode ? `Candidate ${c.anonymousCode}` : c.fullName}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="text-[11px] font-mono font-semibold text-[#3B5BDB]">
                          {c.resumeScoreOutOf50}/50
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">
                          {c.overallFitScore}/100
                        </span>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      </div>
                    </div>
                  ))}
                  {candidates.length > 3 && (
                    <button
                      type="button"
                      onClick={onProceedToSearch}
                      className="w-full px-3 py-1.5 text-[11px] font-semibold text-[#3B5BDB] hover:bg-slate-50 text-center cursor-pointer"
                    >
                      View all {candidates.length} resumes →
                    </button>
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/70 px-3 py-3 text-[11px] text-slate-500 text-center">
                  No resumes added yet. Drop files above or paste a resume to get started.
                </div>
              )}

              {uploadNotice && (
                <p className="text-[11px] text-emerald-700 font-medium">{uploadNotice}</p>
              )}
              {disregardedFiles.length > 0 && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50/90 p-2.5 text-[11px] text-rose-900 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold text-rose-800">
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Disregarded &amp; deleted {disregardedFiles.length} unrelated{' '}
                        {disregardedFiles.length === 1 ? 'file' : 'files'} (not rated)
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss disregarded file alert"
                      onClick={() => setDisregardedFiles([])}
                      className="text-rose-500 hover:text-rose-800 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <ul className="space-y-1 pl-5 list-disc text-rose-800/90">
                    {disregardedFiles.map((item, idx) => (
                      <li key={`${item.fileName}-${idx}`}>
                        <span className="font-semibold">{item.fileName}</span> — {item.detectedType}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {uploadError && (
                <p className="text-[11px] text-red-600 font-medium">{uploadError}</p>
              )}

              {/* Bottom Privacy & Links Checkboxes (Exact match to screenshot) */}
              <div className="mt-auto pt-3 border-t border-slate-100 space-y-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(job.blindScreeningMode)}
                    onChange={(e) =>
                      onUpdateJob(
                        { ...job, blindScreeningMode: e.target.checked },
                        `Hide personal info ${e.target.checked ? 'ON' : 'OFF'}`
                      )
                    }
                    className="rounded border-slate-300 text-[#3B5BDB] focus:ring-[#3B5BDB]"
                  />
                  <span>Hide names &amp; personal info (fair review)</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(job.extractPortfolioLinks)}
                    onChange={(e) =>
                      onUpdateJob({ ...job, extractPortfolioLinks: e.target.checked })
                    }
                    className="rounded border-slate-300 text-[#3B5BDB] focus:ring-[#3B5BDB]"
                  />
                  <span>Check portfolio links (GitHub, LinkedIn)</span>
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================ */}
        {/* COLUMN 2: 2. Scoring Weights                                 */}
        {/* ============================================================ */}
        <section className="flex flex-col space-y-2">
          <h2 className="text-[15px] font-display font-bold text-slate-900 px-0.5">
            2. Scoring Weights
          </h2>

          <div className="flex-1 bg-white rounded-2xl border border-slate-200/90 p-4 flex flex-col gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-slate-900">Choose What Matters Most</div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Adjust sliders for this job. All 5 always add up to 100%.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200/70 shrink-0 cursor-pointer"
              >
                <History className="w-3 h-3" />
                History ({versions.length})
              </button>
            </div>

            {/* Quick 1-Click Presets */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {SIMPLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplySimplePreset(preset)}
                  className="px-2.5 h-6 rounded-md text-[11px] font-medium bg-[#F8FAFC] text-slate-700 border border-slate-200 hover:border-[#3B5BDB] hover:text-[#3B5BDB] transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Inline Version History Drawer (when toggled) */}
            {showHistory && (
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-800">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3 h-3 text-[#3B5BDB]" />
                    Saved Weight Versions
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowHistory(false)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <div className="divide-y divide-slate-200/80 max-h-36 overflow-y-auto">
                  {versions.slice(0, 5).map((entry, idx) => (
                    <div
                      key={`${entry.version}-${entry.timestamp}`}
                      className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-900">
                          v{entry.version}
                        </span>
                        <span className="text-slate-500 ml-1.5 truncate">{entry.summary}</span>
                      </div>
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() => handleRestoreVersion(entry)}
                          className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#3B5BDB] hover:underline shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          Restore
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 5 Clean White Slider Cards */}
            <div className="space-y-2">
              {orderedQualities.map((criterion) => {
                const simple = SIMPLE_DIMENSION_META[criterion.category];
                const Icon = simple.icon;
                return (
                  <div
                    key={criterion.id}
                    className="rounded-xl border border-slate-200/90 bg-white px-3 py-2 space-y-1 hover:border-slate-300 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {simple.title}
                        </span>
                      </div>
                      <span className="text-xs font-mono font-bold text-slate-900 tabular-nums shrink-0">
                        {criterion.weightPercent}%
                      </span>
                    </div>

                    <input
                      type="range"
                      aria-label={`${simple.title} weight`}
                      min={0}
                      max={70}
                      step={1}
                      value={criterion.weightPercent}
                      onChange={(e) => handleWeightSlide(criterion.id, Number(e.target.value))}
                      className="w-full accent-[#3B5BDB] cursor-pointer h-1.5"
                    />

                    <input
                      type="text"
                      aria-label={`${simple.title} notes`}
                      value={criterion.configurableParams ?? ''}
                      onChange={(e) => handleCriteriaTextChange(criterion.id, e.target.value)}
                      placeholder={simple.placeholder}
                      className="w-full text-[11px] text-slate-600 placeholder:text-slate-400 bg-transparent focus:outline-none focus:text-slate-900"
                    />
                  </div>
                );
              })}
            </div>

            {/* Pass Score & Must-Have Rules Box */}
            <div className="mt-auto rounded-xl border border-slate-200/90 bg-[#F8FAFC] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  Pass Score &amp; Must-Have Rules
                </span>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  Total: {weightSum}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs text-slate-700">
                <label htmlFor="min-pass-score">Minimum Pass Score</label>
                <div className="flex items-center gap-1">
                  <input
                    id="min-pass-score"
                    type="number"
                    min={40}
                    max={95}
                    placeholder="75"
                    value={job.minPassScore && job.minPassScore > 0 ? job.minPassScore : ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        onUpdateJob({ ...job, minPassScore: 0 });
                        return;
                      }
                      onUpdateJob({
                        ...job,
                        minPassScore: Math.max(40, Math.min(95, Number(raw) || 0)),
                      });
                    }}
                    className="w-14 h-7 px-2 rounded-md border border-slate-200 bg-white text-xs font-mono font-semibold text-slate-900 text-center tabular-nums placeholder:text-slate-400 focus:outline-none focus:border-[#3B5BDB]"
                  />
                  <span className="text-[11px] text-slate-500">/ 100</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] text-slate-500">
                  Must-Have Requirements ({activeKnockouts.length} active):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {orderedQualities.map((q) => {
                    const active = Boolean(q.isKnockout);
                    return (
                      <button
                        key={`ko-${q.id}`}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleToggleMustHave(q)}
                        className={`px-2 h-6 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {SIMPLE_DIMENSION_META[q.category].title.split(' ')[0]}
                        {active ? ` ≥ ${q.knockoutMinScore ?? 65}` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-emerald-700 font-medium">
                  {weightsSavedNotice ? 'Weights saved to history.' : ''}
                </span>
                <button
                  type="button"
                  onClick={handleSaveWeights}
                  className="px-3 h-7 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-800 cursor-pointer"
                >
                  Save Weights
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================ */}
        {/* COLUMN 3: 3. AI Review Steps                                 */}
        {/* ============================================================ */}
        <section className="flex flex-col space-y-2">
          <h2 className="text-[15px] font-display font-bold text-slate-900 px-0.5">
            3. AI Review Steps
          </h2>

          <div className="flex-1 bg-white rounded-2xl border border-slate-200/90 p-4 flex flex-col justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">6 AI Reviewers</span>
                <span className="text-[11px] font-semibold text-emerald-700">
                  {runningReview ? 'Reviewing now…' : '6 Ready'}
                </span>
              </div>

              {/* Clean Staggered 6-Step Flowchart */}
              <div className="relative py-0.5 space-y-2">
                {/* Subtle vertical center connector line */}
                <div
                  aria-hidden="true"
                  className="absolute left-1/2 top-4 bottom-4 w-px bg-slate-200 -translate-x-1/2"
                />

                {SIX_AI_REVIEWERS.map((step) => {
                  const Icon = step.icon;
                  return (
                    <div
                      key={step.id}
                      className={`relative z-10 w-[88%] ${step.offsetClass} rounded-xl border border-slate-200/90 bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex items-center gap-2.5`}
                    >
                      <div className="w-7 h-7 rounded-lg bg-[#EEF2FF] text-[#3B5BDB] flex items-center justify-center shrink-0">
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 leading-tight truncate">
                          {step.title}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {step.subtitle}
                        </div>
                      </div>
                      <span className="text-[10.5px] font-semibold text-emerald-700 shrink-0">
                        {runningReview ? 'Running' : 'Ready'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom Controls: Double-Check Mode Toggle + Summary + Primary CTA */}
            <div className="space-y-2.5 pt-1">
              <div className="rounded-xl border border-slate-200/90 bg-[#F8FAFC] px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">Double-Check Mode</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    Extra review when AI scores disagree
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(job.highConsensusMode)}
                  aria-label="Toggle Double-Check Mode"
                  onClick={() =>
                    onUpdateJob({ ...job, highConsensusMode: !job.highConsensusMode })
                  }
                  className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                    job.highConsensusMode ? 'bg-[#3B5BDB]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform mt-0.5 ${
                      job.highConsensusMode ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 px-0.5 tabular-nums">
                <span>Total Weight: {weightSum}%</span>
                <span className="text-slate-300">|</span>
                <span>
                  {candidates.length} {candidates.length === 1 ? 'Resume' : 'Resumes'} Ready
                </span>
              </div>

              <button
                type="button"
                disabled={runningReview || candidates.length === 0}
                onClick={onRunReviewAll}
                className="w-full h-10 rounded-xl bg-[#273E6B] hover:bg-[#1E3156] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer"
              >
                {runningReview ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Reviewing {candidates.length} Resumes…
                  </>
                ) : candidates.length > 0 ? (
                  <>Start AI Review ({candidates.length} Resumes)</>
                ) : (
                  <>Start AI Review</>
                )}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
