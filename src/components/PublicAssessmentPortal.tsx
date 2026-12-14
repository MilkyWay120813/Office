import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Lock,
  Loader2,
  Maximize2,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { ExamLongAnswerQuestion, ExamSectionKey } from '../types/recruiting';
import type { ExamSectionMeta, McqSectionKey, PublicExamMcq } from '../lib/examGenerator';

interface LoadedExamPayload {
  jobId: string;
  jobSlug: string;
  jobTitle: string;
  topPercent: number;
  passingScore: number;
  candidateCode: string;
  candidateName: string;
  candidateEmail: string;
  isOpenInvite: boolean;
  alreadySubmitted: boolean;
  existingScore?: number;
  existingMcqScore?: number;
  existingLongAnswerScore?: number;
  existingTotalMarks?: number;
  existingMaxMarks?: number;
  existingVariantCode?: string;
  existingProctorViolations?: number;
  existingFeedback: string;
  existingBreakdown: Array<{ criterion: string; score: number; note: string }>;
  qualifiedForInterview: boolean;
  exam: {
    variantCode: string;
    seedKey: string;
    durationMinutes: number; // 60
    totalMcqs: number; // 50
    totalLongAnswers: number; // 2
    maxMarks: number; // 60
    sections: ExamSectionMeta[];
    mcqs: PublicExamMcq[];
    longAnswerQuestions: ExamLongAnswerQuestion[];
  };
}

interface ExamSubmissionResult {
  score: number; // 0-100
  mcqScore: number; // /50
  longAnswerScore: number; // /10
  totalMarks: number; // /60
  maxMarks: number; // 60
  passed: boolean;
  variantCode: string;
  sectionScores: Record<McqSectionKey, { correct: number; total: number }>;
  longAnswerGrades: Array<{ id: string; title: string; marks: number; maxMarks: number; note: string }>;
  reviewerSummary: string;
  rubricBreakdown: Array<{ criterion: string; score: number; note: string }>;
  rank: number;
  totalEvaluated: number;
  qualifiedForInterview: boolean;
  topPercent: number;
  proctorViolations: number;
  autoSubmittedDueToViolation: boolean;
}

interface PublicAssessmentPortalProps {
  assessmentId: string;
  candidateCode: string;
  onExitPortal: () => void;
}

const MAX_PROCTOR_VIOLATIONS = 3;

function getOrCreateOpenAttemptSeed(assessmentId: string, candidateCode: string): string {
  if (candidateCode !== 'open-invite') return candidateCode;
  try {
    const key = `idecide_exam_seed_${assessmentId}`;
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const fresh = `open-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return `open-${Date.now().toString(36)}`;
  }
}

export const PublicAssessmentPortal: React.FC<PublicAssessmentPortalProps> = ({
  assessmentId,
  candidateCode,
}) => {
  const [attemptSeed] = useState(() => getOrCreateOpenAttemptSeed(assessmentId, candidateCode));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<LoadedExamPayload | null>(null);

  // Pre-exam -> Active Locked Exam -> Submitted
  const [examPhase, setExamPhase] = useState<'briefing' | 'active' | 'submitted'>('briefing');
  const [candidateName, setCandidateName] = useState('');
  const [candidateEmail, setCandidateEmail] = useState('');
  const [briefingError, setBriefingError] = useState<string | null>(null);

  // Exam state
  const [activeSection, setActiveSection] = useState<ExamSectionKey>('technical');
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [longAnswers, setLongAnswers] = useState<[string, string]>(['', '']);
  const [secondsLeft, setSecondsLeft] = useState(60 * 60); // 1 Hour (3600s)
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [result, setResult] = useState<ExamSubmissionResult | null>(null);

  // Strict Proctor & Lockdown State
  const [violationCount, setViolationCount] = useState(0);
  const [violationLog, setViolationLog] = useState<string[]>([]);
  const [blockingAlert, setBlockingAlert] = useState<string | null>(null);
  const [enteredFullscreen, setEnteredFullscreen] = useState(false);
  const [fullscreenBroken, setFullscreenBroken] = useState(false);

  // Refs to avoid stale closures inside lockdown event listeners & auto-submit
  const examPhaseRef = useRef(examPhase);
  examPhaseRef.current = examPhase;
  const submittingRef = useRef(submitting);
  submittingRef.current = submitting;
  const violationCountRef = useRef(violationCount);
  violationCountRef.current = violationCount;
  const lastViolationTsRef = useRef(0);
  const mcqAnswersRef = useRef(mcqAnswers);
  mcqAnswersRef.current = mcqAnswers;
  const longAnswersRef = useRef(longAnswers);
  longAnswersRef.current = longAnswers;
  const candidateNameRef = useRef(candidateName);
  candidateNameRef.current = candidateName;
  const candidateEmailRef = useRef(candidateEmail);
  candidateEmailRef.current = candidateEmail;
  const secondsLeftRef = useRef(secondsLeft);
  secondsLeftRef.current = secondsLeft;
  const enteredFullscreenRef = useRef(enteredFullscreen);
  enteredFullscreenRef.current = enteredFullscreen;

  // 1. Load unique candidate exam paper from backend
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    fetch(
      `/api/public/assessment?assessment=${encodeURIComponent(assessmentId)}&candidate=${encodeURIComponent(
        candidateCode
      )}&seed=${encodeURIComponent(attemptSeed)}`
    )
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Could not load this assessment link.');
        return json as LoadedExamPayload;
      })
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setCandidateName(payload.candidateName || '');
        setCandidateEmail(payload.candidateEmail || '');
        setSecondsLeft((payload.exam.durationMinutes || 60) * 60);
        if (payload.alreadySubmitted && typeof payload.existingScore === 'number') {
          setExamPhase('submitted');
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load assessment.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [assessmentId, candidateCode, attemptSeed]);

  // 2. Submit exam handler (manual, timer expiry, or 3-strike lockdown auto-submit)
  const submitExamNow = useCallback(
    async (opts?: { autoSubmittedDueToViolation?: boolean; violationOverride?: number; reasonNote?: string }) => {
      if (!data || submittingRef.current || examPhaseRef.current === 'submitted') return;
      submittingRef.current = true;
      setSubmitting(true);
      setSubmitError(null);
      setConfirmSubmitOpen(false);
      setBlockingAlert(null);
      setFullscreenBroken(false);

      const finalViolations = opts?.violationOverride ?? violationCountRef.current;
      const timeUsedSeconds = Math.max(
        1,
        (data.exam.durationMinutes || 60) * 60 - secondsLeftRef.current
      );

      try {
        const res = await fetch('/api/public/assessment/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assessmentId: data.jobSlug || assessmentId,
            candidateCode: data.candidateCode || candidateCode,
            attemptSeed,
            candidateName: candidateNameRef.current.trim() || 'Exam Candidate',
            candidateEmail: candidateEmailRef.current.trim(),
            mcqAnswers: mcqAnswersRef.current,
            longAnswers: longAnswersRef.current,
            proctorViolations: finalViolations,
            autoSubmittedDueToViolation: Boolean(opts?.autoSubmittedDueToViolation),
            proctorSummary: opts?.reasonNote || '',
            timeUsedSeconds,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Could not submit exam.');
        setResult(json as ExamSubmissionResult);
        setExamPhase('submitted');
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });

        // Release fullscreen cleanly after exam is locked and submitted
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Submission failed. Please click Submit again.');
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [data, assessmentId, candidateCode, attemptSeed]
  );

  // 3. Countdown 60-minute timer (auto-submits at 00:00)
  useEffect(() => {
    if (examPhase !== 'active') return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          void submitExamNow({ reasonNote: '60-minute exam timer expired — auto-submitted.' });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [examPhase, submitExamNow]);

  // 4. Strict Anti-Leave & Proctoring Lockdown Listeners (active during exam)
  const recordProctorViolation = useCallback(
    (reason: string, isFullscreenExit = false) => {
      if (examPhaseRef.current !== 'active' || submittingRef.current) return;
      const now = Date.now();
      // Debounce simultaneous blur + visibilitychange within 1.2s into 1 strike
      if (!isFullscreenExit && now - lastViolationTsRef.current < 1200) return;
      lastViolationTsRef.current = now;

      const nextCount = violationCountRef.current + 1;
      violationCountRef.current = nextCount;
      setViolationCount(nextCount);
      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setViolationLog((prev) => [`[${stamp}] ${reason}`, ...prev].slice(0, 10));

      if (nextCount >= MAX_PROCTOR_VIOLATIONS) {
        void submitExamNow({
          autoSubmittedDueToViolation: true,
          violationOverride: nextCount,
          reasonNote: `Auto-submitted after ${nextCount} lockdown violations (${reason}).`,
        });
      } else {
        setBlockingAlert(
          `${reason}. Leaving the exam window is prohibited (${nextCount}/${MAX_PROCTOR_VIOLATIONS} warnings — exam auto-submits on strike ${MAX_PROCTOR_VIOLATIONS}).`
        );
      }
    },
    [submitExamNow]
  );

  useEffect(() => {
    if (examPhase !== 'active') return;

    // A. Trap browser Back / Forward button so candidate CANNOT leave the quiz URL
    const lockedUrl = window.location.href;
    window.history.pushState({ idecideLockedExam: true }, '', lockedUrl);
    const handlePopState = () => {
      if (examPhaseRef.current !== 'active') return;
      window.history.pushState({ idecideLockedExam: true }, '', lockedUrl);
      recordProctorViolation('Attempted to navigate away using Browser Back/Forward');
    };

    // B. Trap tab close / page reload
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (examPhaseRef.current !== 'active') return;
      e.preventDefault();
      e.returnValue = 'Exam lockdown is active. Leaving this page will invalidate your assessment.';
      return e.returnValue;
    };

    // C. Detect tab switching & window focus loss
    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordProctorViolation('Switched browser tab or minimized exam window');
      }
    };
    const handleWindowBlur = () => {
      recordProctorViolation('Moved focus outside the locked exam window');
    };

    // D. Detect exiting fullscreen if fullscreen was entered
    const handleFullscreenChange = () => {
      if (enteredFullscreenRef.current && !document.fullscreenElement && examPhaseRef.current === 'active') {
        setFullscreenBroken(true);
        recordProctorViolation('Exited mandatory fullscreen lockdown mode', true);
      } else if (document.fullscreenElement) {
        setFullscreenBroken(false);
      }
    };

    // E. Block right-click, copy, cut, paste, and navigation/devtools shortcuts
    const blockEvent = (e: Event) => {
      e.preventDefault();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const blockedShortcut =
        e.key === 'F12' ||
        (mod && ['c', 'v', 'x', 'u', 'p', 's', 'r', 'w', 't', 'n', 'l'].includes(key)) ||
        (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key)) ||
        (e.altKey && ['arrowleft', 'arrowright', 'tab'].includes(key));
      if (blockedShortcut) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('contextmenu', blockEvent);
    document.addEventListener('copy', blockEvent);
    document.addEventListener('cut', blockEvent);
    document.addEventListener('paste', blockEvent);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('contextmenu', blockEvent);
      document.removeEventListener('copy', blockEvent);
      document.removeEventListener('cut', blockEvent);
      document.removeEventListener('paste', blockEvent);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [examPhase, recordProctorViolation]);

  const handleStartLockedExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setBriefingError(null);
    if (!candidateName.trim()) {
      setBriefingError('Please enter your full name before starting the exam.');
      return;
    }
    if (!candidateEmail.trim() || !candidateEmail.includes('@')) {
      setBriefingError('Please enter a valid email address before starting the exam.');
      return;
    }

    // Request fullscreen lockdown (gracefully proceeds if browser/iframe restricts fullscreen API)
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setEnteredFullscreen(true);
      }
    } catch {
      setEnteredFullscreen(false);
    }
    setExamPhase('active');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleReenterFullscreen = async () => {
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setEnteredFullscreen(true);
        setFullscreenBroken(false);
        setBlockingAlert(null);
        return;
      }
    } catch {
      // Fallback dismiss if fullscreen restricted
    }
    setFullscreenBroken(false);
    setBlockingAlert(null);
  };

  // Computed progress
  const mcqs = data?.exam.mcqs ?? [];
  const longQuestions = data?.exam.longAnswerQuestions ?? [];
  const sections = data?.exam.sections ?? [];

  const sectionMcqs = useMemo(
    () =>
      activeSection === 'long_answer'
        ? []
        : mcqs.filter((q) => q.section === activeSection),
    [mcqs, activeSection]
  );

  const answeredMcqCount = useMemo(
    () => mcqs.filter((q) => typeof mcqAnswers[q.id] === 'number').length,
    [mcqs, mcqAnswers]
  );

  const answeredLongCount = useMemo(
    () => longAnswers.filter((ans) => ans.trim().length >= 20).length,
    [longAnswers]
  );

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formattedTime = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const isLowTime = secondsLeft <= 5 * 60;

  // --- Loading & Error Views ---
  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F6FA] flex items-center justify-center p-6">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-[#3B5BDB]" />
          Preparing your unique 60-minute proctored assessment…
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen bg-[#F4F6FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-sm">
          <Lock className="w-8 h-8 text-slate-400 mx-auto" />
          <h1 className="font-display text-xl font-bold text-slate-950">
            Assessment Link Unavailable
          </h1>
          <p className="text-sm text-slate-600">
            {loadError || 'This quiz link is invalid or has expired. Please contact the hiring team.'}
          </p>
        </div>
      </div>
    );
  }

  // --- Phase 3: Submitted & Graded Result View ---
  if (examPhase === 'submitted') {
    const finalScore = result?.score ?? data.existingScore ?? 0;
    const totalMarks = result?.totalMarks ?? data.existingTotalMarks ?? Math.round((finalScore / 100) * 60);
    const maxMarks = result?.maxMarks ?? data.existingMaxMarks ?? 60;
    const mcqScore = result?.mcqScore ?? data.existingMcqScore;
    const longScore = result?.longAnswerScore ?? data.existingLongAnswerScore;
    const qualified = result?.qualifiedForInterview ?? data.qualifiedForInterview;
    const variantCode = result?.variantCode ?? data.existingVariantCode ?? data.exam.variantCode;
    const violations = result?.proctorViolations ?? data.existingProctorViolations ?? violationCount;
    const summary = result?.reviewerSummary ?? data.existingFeedback;
    const breakdown = result?.rubricBreakdown ?? data.existingBreakdown ?? [];

    return (
      <div className="min-h-screen bg-[#F4F6FA] text-slate-950 flex flex-col">
        <header className="bg-[#161F30] text-white h-14 px-5 sm:px-8 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#3B5BDB] text-white flex items-center justify-center font-display font-bold text-sm">
              iD
            </span>
            <div className="leading-tight">
              <div className="font-display font-bold text-sm text-white">
                iDecide Proctored Assessment
              </div>
              <div className="text-[11px] text-slate-400">{data.jobTitle}</div>
            </div>
          </div>
          <span className="text-xs font-mono text-slate-300 bg-white/10 px-3 py-1 rounded-lg">
            Paper {variantCode}
          </span>
        </header>

        <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-8">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 pb-6">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  Exam Submitted &amp; Graded
                </div>
                <h1 className="font-display text-2xl font-bold text-slate-950 mt-1">
                  {data.jobTitle} — Official Scorecard
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  Candidate: <strong className="text-slate-800">{candidateName || data.candidateName}</strong> ·
                  Unique Variant <span className="font-mono font-semibold text-slate-700">{variantCode}</span>
                </p>
              </div>

              <div className="text-left sm:text-right shrink-0">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                  Total Marks
                </div>
                <div className="font-mono text-4xl font-bold text-slate-950 tabular-nums">
                  {totalMarks}
                  <span className="text-lg font-normal text-slate-400">/{maxMarks}</span>
                </div>
                <div className="text-xs font-mono font-semibold text-[#3B5BDB] mt-0.5">
                  {finalScore}% Overall Score
                </div>
              </div>
            </div>

            {/* Score Split & Proctor Status */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-slate-200 bg-[#FAFAFC] p-3.5">
                <div className="text-[11px] text-slate-500 font-semibold">50 MCQ Section</div>
                <div className="text-xl font-mono font-bold text-slate-950 mt-0.5">
                  {typeof mcqScore === 'number' ? `${mcqScore} / 50` : 'Graded'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-[#FAFAFC] p-3.5">
                <div className="text-[11px] text-slate-500 font-semibold">2 Long Answers (2×5m)</div>
                <div className="text-xl font-mono font-bold text-slate-950 mt-0.5">
                  {typeof longScore === 'number' ? `${longScore} / 10` : 'Graded'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-[#FAFAFC] p-3.5">
                <div className="text-[11px] text-slate-500 font-semibold">Proctor Integrity</div>
                <div
                  className={`text-sm font-semibold mt-1 flex items-center gap-1.5 ${
                    violations === 0 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {violations === 0 ? (
                    <>
                      <ShieldCheck className="w-4 h-4" /> Clean (0 warnings)
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-4 h-4" /> {violations} warning{violations === 1 ? '' : 's'} logged
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Qualification Banner */}
            {qualified ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3">
                <Award className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-bold text-emerald-950">
                    Qualified in the Top {result?.topPercent ?? data.topPercent}%
                    {result ? ` (Rank #${result.rank} of ${result.totalEvaluated})` : ''}
                  </div>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Your score unlocked the Microsoft Teams camera-on interview stage. The hiring team has received your verified results.
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-sm font-semibold text-slate-900">
                  Exam Submitted &amp; Recorded
                  {result ? ` — Current Rank #${result.rank} of ${result.totalEvaluated}` : ''}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Only the Top {result?.topPercent ?? data.topPercent}% advance automatically to the Microsoft Teams interview. Your full section breakdown has been shared with the hiring team.
                </p>
              </div>
            )}

            {result?.autoSubmittedDueToViolation && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 font-medium">
                This exam was automatically locked and submitted after reaching {MAX_PROCTOR_VIOLATIONS} lockdown/focus violations.
              </div>
            )}

            {/* Section-by-Section MCQ Breakdown */}
            {result?.sectionScores && (
              <div className="space-y-2">
                <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  Section Breakdown
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { key: 'technical', label: 'Technical' },
                      { key: 'numerical', label: 'Numerical' },
                      { key: 'logical', label: 'Logical' },
                      { key: 'applied', label: 'Applied' },
                    ] as const
                  ).map((sec) => {
                    const sc = result.sectionScores[sec.key];
                    return (
                      <div key={sec.key} className="rounded-xl border border-slate-200 p-3">
                        <div className="text-[11px] font-medium text-slate-500">{sec.label}</div>
                        <div className="font-mono text-base font-bold text-slate-950 mt-0.5">
                          {sc.correct}/{sc.total}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Long Answer & Rubric Breakdown */}
            {summary && (
              <div className="space-y-1.5">
                <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  Reviewer Summary
                </h2>
                <p className="text-sm text-slate-700 leading-relaxed">{summary}</p>
              </div>
            )}

            {breakdown.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  Detailed Marks &amp; Long-Answer Notes
                </h2>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                  {breakdown.map((b, i) => (
                    <div key={i} className="px-4 py-3 flex items-start justify-between gap-4 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900">{b.criterion}</div>
                        <div className="text-slate-500 mt-0.5">{b.note}</div>
                      </div>
                      <span className="font-mono font-bold text-[#3B5BDB] shrink-0">{b.score}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 text-center text-xs text-slate-500">
              Your exam session is finalized and permanently recorded. You may now safely close this tab.
            </div>
          </div>
        </main>
      </div>
    );
  }

  // --- Phase 1: Pre-Exam Briefing & Lockdown Agreement Gate (NO Back/Exit button!) ---
  if (examPhase === 'briefing') {
    return (
      <div className="min-h-screen bg-[#F4F6FA] text-slate-950 flex flex-col">
        <header className="bg-[#161F30] text-white h-14 px-5 sm:px-8 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#3B5BDB] text-white flex items-center justify-center font-display font-bold text-sm">
              iD
            </span>
            <div className="leading-tight">
              <div className="font-display font-bold text-sm text-white">
                iDecide Proctored Exam Portal
              </div>
              <div className="text-[11px] text-slate-400">{data.jobTitle}</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 text-xs font-mono text-slate-200">
            <Lock className="w-3.5 h-3.5 text-amber-300" />
            Unique Paper {data.exam.variantCode}
          </span>
        </header>

        <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-8">
          <form
            onSubmit={(e) => void handleStartLockedExam(e)}
            className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6 shadow-xs"
          >
            <div className="space-y-1.5 border-b border-slate-100 pb-5">
              <div className="text-xs font-semibold text-[#3B5BDB]">
                Proctored Online Assessment · 60 Minutes (1 Hour) · 60 Total Marks
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950">
                {data.jobTitle}
              </h1>
              <p className="text-sm text-slate-600">
                This exam paper (<span className="font-mono font-semibold text-slate-800">{data.exam.variantCode}</span>) has been generated uniquely for you with individualized questions and numerical values.
              </p>
            </div>

            {/* Exam Blueprint Overview */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {sections.map((sec) => (
                <div key={sec.key} className="rounded-xl border border-slate-200 bg-[#FAFAFC] p-3">
                  <div className="text-[11px] font-semibold text-slate-900">{sec.shortLabel}</div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {sec.questionCount} {sec.key === 'long_answer' ? 'Long' : 'MCQs'}
                  </div>
                  <div className="text-[11px] font-mono font-semibold text-[#3B5BDB] mt-1">
                    {sec.totalMarks} marks
                  </div>
                </div>
              ))}
            </div>

            {/* Strict Lockdown Notice */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                Strict Exam Lockdown Rules (Active Upon Start)
              </div>
              <ul className="list-disc pl-5 text-xs text-amber-900 space-y-1">
                <li>
                  <strong>1 Hour Strict Timer (60:00):</strong> The exam auto-submits immediately when time runs out.
                </li>
                <li>
                  <strong>Cannot Leave This Link:</strong> Fullscreen lockdown is enabled, browser Back/Forward navigation is locked, and copy/paste/right-click are disabled.
                </li>
                <li>
                  <strong>3-Strike Auto-Submit:</strong> Switching tabs, minimizing the window, or exiting fullscreen logs an integrity violation. On strike 3, your exam locks and submits automatically.
                </li>
                <li>
                  <strong>50 MCQs (1 mark each) + 2 Long Answers (5 marks each) = 60 Marks:</strong> Top {data.topPercent}% advance to the Microsoft Teams interview.
                </li>
              </ul>
            </div>

            {/* Candidate Identification */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="portal-cand-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Your Full Name
                </label>
                <input
                  id="portal-cand-name"
                  type="text"
                  required
                  value={candidateName}
                  onChange={(e) => setCandidateName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#3B5BDB]"
                />
              </div>
              <div>
                <label htmlFor="portal-cand-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  id="portal-cand-email"
                  type="email"
                  required
                  value={candidateEmail}
                  onChange={(e) => setCandidateEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#3B5BDB]"
                />
              </div>
            </div>

            {briefingError && (
              <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700 font-medium">
                {briefingError}
              </div>
            )}

            <button
              type="submit"
              className="w-full h-12 rounded-xl bg-[#3B5BDB] hover:bg-[#314EC2] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              Enter Fullscreen Lockdown &amp; Start 60-Minute Exam
            </button>
          </form>
        </main>
      </div>
    );
  }

  // --- Phase 2: Active 60-Minute Locked Proctored Exam ---
  const activeSectionMeta = sections.find((s) => s.key === activeSection) ?? sections[0];
  const sectionOrder: ExamSectionKey[] = ['technical', 'numerical', 'logical', 'applied', 'long_answer'];
  const currentSecIdx = sectionOrder.indexOf(activeSection);

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-slate-950 flex flex-col select-none">
      {/* Locked Exam Top Bar — ZERO Back / Exit buttons */}
      <header className="bg-[#161F30] text-white h-14 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#3B5BDB] text-white flex items-center justify-center font-display font-bold text-sm shrink-0">
            iD
          </span>
          <div className="leading-tight min-w-0">
            <div className="font-display font-bold text-sm text-white truncate">
              {data.jobTitle}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              Paper {data.exam.variantCode} · {candidateName} · 60 Marks Total
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-xs font-semibold border ${
              violationCount === 0
                ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                : 'bg-red-500/20 border-red-400/40 text-red-200'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            {violationCount === 0
              ? 'Lockdown Active'
              : `Warnings: ${violationCount}/${MAX_PROCTOR_VIOLATIONS}`}
          </span>

          <div
            className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-lg font-mono text-xs font-bold tabular-nums border ${
              isLowTime
                ? 'bg-red-600 border-red-400 text-white animate-pulse'
                : 'bg-white/10 border-white/15 text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {formattedTime}
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => setConfirmSubmitOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-[#3B5BDB] hover:bg-[#4C6EF5] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            Finish &amp; Submit
          </button>
        </div>
      </header>

      {/* Section Navigation Bar */}
      <nav
        aria-label="Exam sections"
        className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2 sticky top-14 z-20"
      >
        <div className="max-w-7xl mx-auto flex items-center gap-2 overflow-x-auto">
          {sections.map((sec) => {
            const active = activeSection === sec.key;
            const answeredInSec =
              sec.key === 'long_answer'
                ? answeredLongCount
                : mcqs.filter((q) => q.section === sec.key && typeof mcqAnswers[q.id] === 'number').length;
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => {
                  setActiveSection(sec.key);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`px-3.5 h-9 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                }`}
              >
                <span>{sec.shortLabel}</span>
                <span
                  className={`font-mono text-[11px] px-1.5 py-0.5 rounded-md ${
                    active ? 'bg-white/15 text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  {answeredInSec}/{sec.questionCount}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Two-Column Exam Layout */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Main Column: Active Section Questions */}
        <div className="lg:col-span-9 space-y-5">
          {/* Section Banner */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-lg font-bold text-slate-950">
                {activeSectionMeta.label}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">{activeSectionMeta.description}</p>
            </div>
            <span className="text-xs font-mono font-bold text-[#3B5BDB] bg-[#EEF2FF] px-3 py-1 rounded-lg self-start sm:self-center shrink-0">
              {activeSectionMeta.totalMarks} Marks
            </span>
          </div>

          {submitError && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700 font-medium">
              {submitError}
            </div>
          )}

          {/* MCQ Section Questions */}
          {activeSection !== 'long_answer' ? (
            <div className="space-y-4">
              {sectionMcqs.map((q) => {
                const chosen = mcqAnswers[q.id];
                return (
                  <fieldset
                    key={q.id}
                    id={`exam-q-${q.number}`}
                    className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5"
                  >
                    <legend className="sr-only">
                      Question {q.number}: {q.question}
                    </legend>
                    <div className="flex items-start justify-between gap-3">
                      <div className="text-sm font-semibold text-slate-950 leading-snug">
                        <span className="font-mono text-[#3B5BDB] mr-2">Q{q.number}.</span>
                        {q.question}
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">1 mark</span>
                    </div>

                    <div className="grid grid-cols-1 gap-2">
                      {q.options.map((opt, optIdx) => {
                        const selected = chosen === optIdx;
                        const letter = String.fromCharCode(65 + optIdx);
                        return (
                          <label
                            key={optIdx}
                            className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs sm:text-sm cursor-pointer transition-colors ${
                              selected
                                ? 'border-[#3B5BDB] bg-[#EEF2FF]/70 text-slate-950 font-medium'
                                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`mcq-${q.id}`}
                              checked={selected}
                              onChange={() =>
                                setMcqAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                              }
                              className="mt-0.5 accent-[#3B5BDB]"
                            />
                            <span>
                              <strong className="font-mono text-slate-500 mr-1.5">{letter}.</strong>
                              {opt}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          ) : (
            /* Section 5: Two 5-Mark Long-Answer Questions */
            <div className="space-y-5">
              {longQuestions.map((lq, idx) => (
                <section
                  key={lq.id}
                  id={`exam-long-${idx + 1}`}
                  className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3B5BDB]">
                        <FileText className="w-3.5 h-3.5" />
                        Long-Answer Question {idx + 1} of 2
                      </div>
                      <h2 className="font-display text-base font-bold text-slate-950 mt-0.5">
                        {lq.title}
                      </h2>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[#EEF2FF] text-[#3B5BDB] font-mono text-xs font-bold shrink-0">
                      {lq.maxMarks} Marks
                    </span>
                  </div>

                  <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">
                    {lq.prompt}
                  </p>

                  {lq.rubricPoints.length > 0 && (
                    <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-3.5 space-y-1">
                      <div className="text-[11px] font-semibold text-slate-700">
                        Grading Criteria (5 Marks Total):
                      </div>
                      <ul className="list-disc pl-5 text-xs text-slate-600 space-y-1">
                        {lq.rubricPoints.map((pt, pIdx) => (
                          <li key={pIdx}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label
                      htmlFor={`long-answer-input-${idx + 1}`}
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Your Detailed Response (Question {idx + 1} — 5 Marks)
                    </label>
                    <textarea
                      id={`long-answer-input-${idx + 1}`}
                      rows={8}
                      value={longAnswers[idx]}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLongAnswers((prev) =>
                          idx === 0 ? [val, prev[1]] : [prev[0], val]
                        );
                      }}
                      placeholder="Write a clear, structured answer with concrete trade-offs, calculations, and metrics…"
                      className="w-full rounded-xl border border-slate-200 p-3.5 text-sm text-slate-900 select-text focus:outline-none focus:border-[#3B5BDB]"
                    />
                    <div className="text-[11px] text-slate-400 text-right font-mono">
                      {longAnswers[idx].trim().split(/\s+/).filter(Boolean).length} words
                    </div>
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* Bottom Section Prev / Next Controls */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={currentSecIdx <= 0}
              onClick={() => {
                if (currentSecIdx > 0) {
                  setActiveSection(sectionOrder[currentSecIdx - 1]);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="px-4 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
            >
              ← Previous Section
            </button>

            {currentSecIdx < sectionOrder.length - 1 ? (
              <button
                type="button"
                onClick={() => {
                  setActiveSection(sectionOrder[currentSecIdx + 1]);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="px-5 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white cursor-pointer"
              >
                Next Section →
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmSubmitOpen(true)}
                className="px-6 h-10 rounded-xl bg-[#3B5BDB] hover:bg-[#314EC2] text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Submit Complete Exam
              </button>
            )}
          </div>
        </div>

        {/* Right Sticky Sidebar: 50-MCQ + 2 Long-Answer Navigator */}
        <aside className="lg:col-span-3 lg:sticky lg:top-28 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-[#3B5BDB]" />
                Exam Progress
              </span>
              <span className="font-mono text-xs font-bold text-[#3B5BDB]">
                {answeredMcqCount + answeredLongCount}/52
              </span>
            </div>

            <div className="space-y-1.5 text-[11px] text-slate-600">
              <div className="flex justify-between">
                <span>MCQs Answered</span>
                <span className="font-mono font-semibold text-slate-900">{answeredMcqCount} / 50</span>
              </div>
              <div className="flex justify-between">
                <span>Long Answers (5m each)</span>
                <span className="font-mono font-semibold text-slate-900">{answeredLongCount} / 2</span>
              </div>
            </div>

            {/* 50-Question Quick Jump Grid */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-slate-500">MCQs (1–50)</div>
              <div className="grid grid-cols-10 gap-1">
                {mcqs.map((q) => {
                  const answered = typeof mcqAnswers[q.id] === 'number';
                  const inCurrent = q.section === activeSection;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        setActiveSection(q.section);
                        window.setTimeout(() => {
                          document
                            .getElementById(`exam-q-${q.number}`)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }, 60);
                      }}
                      className={`h-6 rounded text-[10px] font-mono font-semibold cursor-pointer transition-colors ${
                        answered
                          ? 'bg-[#3B5BDB] text-white'
                          : inCurrent
                          ? 'bg-slate-200 text-slate-900'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      {q.number}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2 Long-Answer Jump Buttons */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500">Long Answer (5 Marks Each)</div>
              <div className="grid grid-cols-2 gap-2">
                {[0, 1].map((idx) => {
                  const done = longAnswers[idx].trim().length >= 20;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setActiveSection('long_answer');
                        window.setTimeout(() => {
                          document
                            .getElementById(`exam-long-${idx + 1}`)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 60);
                      }}
                      className={`h-8 rounded-lg text-xs font-semibold cursor-pointer ${
                        done
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Long Q{idx + 1} (5m)
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmSubmitOpen(true)}
              className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Grading Exam…' : 'Submit Exam Now'}
            </button>
          </div>

          {violationLog.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50/90 p-3 space-y-1">
              <div className="text-[11px] font-bold text-red-900">
                Proctor Log ({violationCount}/{MAX_PROCTOR_VIOLATIONS})
              </div>
              {violationLog.slice(0, 3).map((entry, idx) => (
                <div key={idx} className="text-[10.5px] text-red-800 truncate">
                  {entry}
                </div>
              ))}
            </div>
          )}
        </aside>
      </main>

      {/* Blocking Overlay: Fullscreen Exit / Tab-Switch Violation Lock */}
      {(blockingAlert || fullscreenBroken) && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bg-white rounded-2xl border border-red-200 p-6 text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-bold text-slate-950">
                Exam Lockdown Warning ({violationCount}/{MAX_PROCTOR_VIOLATIONS})
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                {blockingAlert ||
                  'Fullscreen mode is required during this assessment. Return to fullscreen immediately to continue.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleReenterFullscreen()}
              className="w-full h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
              {fullscreenBroken ? 'Return to Fullscreen & Resume Exam' : 'Acknowledge & Return to Exam'}
            </button>
          </div>
        </div>
      )}

      {/* Final Submit Confirmation Modal */}
      {confirmSubmitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-2xl">
            <h2 className="font-display text-lg font-bold text-slate-950">
              Submit Final Exam?
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              You have answered <strong>{answeredMcqCount} of 50 MCQs</strong> and{' '}
              <strong>{answeredLongCount} of 2 Long-Answer questions</strong> (5 marks each). Once submitted, your exam is permanently locked and graded out of 60 marks.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="px-4 h-10 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Keep Working
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitExamNow()}
                className="px-5 h-10 rounded-xl bg-[#3B5BDB] hover:bg-[#314EC2] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Grading…
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Confirm &amp; Submit
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
