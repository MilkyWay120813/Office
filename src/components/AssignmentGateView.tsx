import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Edit3,
  ExternalLink,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react';
import type {
  AssignmentSpec,
  AssessmentQuizQuestion,
  CandidateProfile,
  JobRequisition,
  UserRole,
} from '../types/recruiting';
import {
  maskCandidateForBlindMode,
  selectTopPercentAssignmentQualifiers,
} from '../lib/recruitingEngine';
import { normalizeAssessmentLink } from '../lib/assessmentHelpers';

interface AssignmentGateViewProps {
  job: JobRequisition;
  assignment: AssignmentSpec;
  candidates: CandidateProfile[];
  activeRole: UserRole;
  selectedCandidateId: string;
  onSelectCandidate: (id: string) => void;
  onUpdateTopPercent: (topPercent: number) => void;
  onUpdateAssignment: (updated: AssignmentSpec, auditNote?: string) => void;
  onSendAssignment: (candidateId: string) => void;
  onSubmitAssignment: (candidateId: string, submissionText: string, artifactUrl: string) => void;
  onEvaluateAssignment: (
    candidateId: string,
    result: {
      score: number;
      passed: boolean;
      reviewerSummary: string;
      rubricBreakdown: { criterion: string; score: number; note: string }[];
      evaluatedBy: 'ai' | 'recruiter';
    }
  ) => void;
  onApproveInterview: (candidateId: string) => void;
  onLaunchInterview: (candidateId: string) => void;
  onOpenAssessmentLink: (jobId: string, candidateCode: string) => void;
  onOpenExamples: () => void;
}

export const AssignmentGateView: React.FC<AssignmentGateViewProps> = ({
  job,
  assignment,
  candidates,
  activeRole,
  onSelectCandidate,
  onUpdateTopPercent,
  onUpdateAssignment,
  onSendAssignment,
  onEvaluateAssignment,
  onApproveInterview,
  onLaunchInterview,
  onOpenAssessmentLink,
  onOpenExamples,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const canManage =
    activeRole === 'recruiter' || activeRole === 'hiring_manager' || activeRole === 'org_admin';

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://idecide.app';

  const assignmentPool = useMemo(
    () =>
      candidates
        .filter((c) => c.selectedForAssignment !== false || c.assignment.status !== 'not_sent')
        .sort((a, b) => (b.assignment.score ?? -1) - (a.assignment.score ?? -1)),
    [candidates]
  );

  const topCut = useMemo(
    () => selectTopPercentAssignmentQualifiers(assignmentPool, job.assignmentTopPercent),
    [assignmentPool, job.assignmentTopPercent]
  );

  const masterAssignmentLink = normalizeAssessmentLink(
    undefined,
    job.id,
    'open-invite',
    currentOrigin
  );

  const quizQuestions: AssessmentQuizQuestion[] = assignment.quizQuestions ?? [];

  const handleCopy = (key: string, url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(key);
    window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleGenerateQuizWithAi = async () => {
    setGeneratingQuiz(true);
    setEvalError(null);
    try {
      const res = await fetch('/api/ai/assignment-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobTitle: job.title || 'Open Role',
          roleLevel: job.roleLevel || 'Mid-Senior',
          qualities: job.qualities,
          passingScore: job.assignmentPassThreshold,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate quiz & task.');

      const generatedQuiz: AssessmentQuizQuestion[] = Array.isArray(data.quizQuestions)
        ? data.quizQuestions.map(
            (q: { id?: string; question?: string; options?: string[]; correctIndex?: number }, idx: number) => ({
              id: q.id || `quiz-${idx + 1}`,
              question: q.question || `Question ${idx + 1}`,
              options: Array.isArray(q.options) && q.options.length >= 2 ? q.options : ['Option A', 'Option B', 'Option C', 'Option D'],
              correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
            })
          )
        : [];

      const updated: AssignmentSpec = {
        ...assignment,
        id: assignment.id || `assign-${Date.now()}`,
        title: data.title || `${job.title || 'Role'} Quiz & Practical Task`,
        estimatedMinutes: Number(data.estimatedMinutes) || 35,
        passingScore: job.assignmentPassThreshold,
        scenarioPrompt: data.scenarioPrompt || assignment.scenarioPrompt,
        deliverables: Array.isArray(data.deliverables) ? data.deliverables : assignment.deliverables,
        evaluationCriteria: Array.isArray(data.evaluationCriteria)
          ? data.evaluationCriteria
          : assignment.evaluationCriteria,
        quizQuestions: generatedQuiz.length > 0 ? generatedQuiz : assignment.quizQuestions,
      };
      onUpdateAssignment(updated, 'Generated quiz & practical task with AI');
      setEditorOpen(true);
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Could not generate quiz.');
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const handleAiGrade = async (cand: CandidateProfile) => {
    if (!cand.assignment.submissionText.trim()) return;
    setEvaluatingId(cand.id);
    setEvalError(null);
    try {
      const res = await fetch('/api/ai/assignment-evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignment,
          submissionText: cand.assignment.submissionText,
          passingScore: job.assignmentPassThreshold,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not evaluate assignment.');
      onEvaluateAssignment(cand.id, {
        score: Number(data.score || 0),
        passed: Boolean(data.passed),
        reviewerSummary: data.reviewerSummary || 'Evaluated against rubric.',
        rubricBreakdown: Array.isArray(data.rubricBreakdown) ? data.rubricBreakdown : [],
        evaluatedBy: 'ai',
      });
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setEvaluatingId(null);
    }
  };

  const handleAddQuizQuestion = () => {
    const nextIdx = quizQuestions.length + 1;
    const nextQ: AssessmentQuizQuestion = {
      id: `quiz-${Date.now()}-${nextIdx}`,
      question: '',
      options: ['', '', '', ''],
      correctIndex: 0,
    };
    onUpdateAssignment({
      ...assignment,
      quizQuestions: [...quizQuestions, nextQ],
    });
  };

  const handleUpdateQuizQuestion = (
    idx: number,
    patch: Partial<AssessmentQuizQuestion>
  ) => {
    const updated = quizQuestions.map((q, i) => (i === idx ? { ...q, ...patch } : q));
    onUpdateAssignment({ ...assignment, quizQuestions: updated });
  };

  const handleRemoveQuizQuestion = (idx: number) => {
    onUpdateAssignment({
      ...assignment,
      quizQuestions: quizQuestions.filter((_, i) => i !== idx),
    });
  };

  const topCandidate =
    assignmentPool.find((c) => topCut.qualifiedIds.has(c.id)) ??
    assignmentPool.find((c) => c.interview.approvedByRecruiter) ??
    assignmentPool[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <span className="text-xs font-semibold text-[#4F46E5]">
            Step 3 of 5 · Proctored 1-Hour Exam Links (50 MCQs + 2 Long Answers)
          </span>
          <h1 className="font-display text-3xl font-bold tracking-tight text-zinc-950 mt-1">
            Unique Locked Assessments &amp; Top {job.assignmentTopPercent}% Cut
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Every candidate link generates a unique 60-minute locked exam (50 MCQs across Technical,
            Numerical, Logical &amp; Applied + 2 five-mark Long Answers = 60 marks). Candidates cannot
            leave the link until submitted. Top{' '}
            <span className="font-semibold text-[#4F46E5]">
              {job.assignmentTopPercent}% ({topCut.topSlots} finalist
              {topCut.topSlots === 1 ? '' : 's'})
            </span>{' '}
            unlock the Microsoft Teams camera-on interview.
          </p>
        </div>

        {topCandidate && (
          <button
            type="button"
            onClick={() => {
              if (!topCandidate.interview.approvedByRecruiter) {
                onApproveInterview(topCandidate.id);
              }
              onLaunchInterview(topCandidate.id);
            }}
            className="inline-flex items-center justify-center gap-2 px-5 h-10 text-[13.5px] font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
          >
            <Video className="w-4 h-4" />
            Start Teams Interview (Top {job.assignmentTopPercent}%)
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Shareable Quiz & Assignment Link Card */}
      <section className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-zinc-950 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#4F46E5]" />
              {assignment.title
                ? `Proctored Exam Link — ${assignment.title}`
                : 'Proctored 60-Minute Exam Link'}
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              60 min locked exam · 50 unique MCQs (15 Technical, 10 Numerical, 13 Logical, 12 Applied) + 2 Long Answers (5 marks each) · Unique paper per candidate.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {canManage && (
              <>
                <button
                  type="button"
                  disabled={generatingQuiz}
                  onClick={() => void handleGenerateQuizWithAi()}
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-[#4F46E5] font-semibold border border-indigo-200/80 disabled:opacity-50 cursor-pointer"
                >
                  {generatingQuiz ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Generating Quiz…
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      Generate Quiz with AI
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setEditorOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-white hover:bg-zinc-50 text-zinc-700 font-semibold border border-zinc-200 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {editorOpen ? 'Hide Quiz Editor' : 'Edit Quiz & Task'}
                </button>
              </>
            )}

            <label htmlFor="assignment-top-cut" className="text-zinc-600 font-medium ml-1">
              Advance:
            </label>
            <select
              id="assignment-top-cut"
              disabled={!canManage}
              value={job.assignmentTopPercent}
              onChange={(e) => onUpdateTopPercent(Number(e.target.value))}
              className="h-9 rounded-xl border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-900"
            >
              <option value={10}>Top 10% (Strict)</option>
              <option value={20}>Top 20%</option>
              <option value={30}>Top 30%</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1 h-10 rounded-xl border border-zinc-200 bg-[#FAFAFB] px-3.5 flex items-center text-xs font-mono text-zinc-700 overflow-x-auto select-all">
            {masterAssignmentLink}
          </div>
          <button
            type="button"
            onClick={() => handleCopy('master', masterAssignmentLink)}
            className="inline-flex items-center justify-center gap-1.5 px-4 h-10 text-[13px] font-semibold text-zinc-800 bg-white border border-zinc-200 hover:bg-zinc-50 rounded-xl whitespace-nowrap cursor-pointer"
          >
            {copiedId === 'master' ? (
              <>
                <Check className="w-4 h-4 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                Copy Link
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => onOpenAssessmentLink(job.id, 'open-invite')}
            className="inline-flex items-center justify-center gap-1.5 px-4 h-10 text-[13px] font-semibold text-white bg-[#4F46E5] hover:bg-[#4338CA] rounded-xl whitespace-nowrap cursor-pointer"
          >
            <ExternalLink className="w-4 h-4" />
            Open Quiz Link
          </button>
        </div>

        {/* Collapsible Quiz & Practical Task Editor */}
        {editorOpen && canManage && (
          <div className="pt-4 border-t border-zinc-100 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-3 space-y-1">
                <label htmlFor="quiz-title-input" className="text-xs font-semibold text-zinc-700">
                  Quiz &amp; Assessment Title
                </label>
                <input
                  id="quiz-title-input"
                  type="text"
                  value={assignment.title}
                  onChange={(e) => onUpdateAssignment({ ...assignment, title: e.target.value })}
                  placeholder="e.g., Backend Systems Quiz & Practical Task"
                  className="w-full h-9 rounded-lg border border-zinc-200 px-3 text-xs text-zinc-900 focus:outline-none focus:border-[#4F46E5]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="quiz-minutes-input" className="text-xs font-semibold text-zinc-700">
                  Time Limit (min)
                </label>
                <input
                  id="quiz-minutes-input"
                  type="number"
                  min={10}
                  max={180}
                  value={assignment.estimatedMinutes || 35}
                  onChange={(e) =>
                    onUpdateAssignment({
                      ...assignment,
                      estimatedMinutes: Math.max(10, Number(e.target.value) || 35),
                    })
                  }
                  className="w-full h-9 rounded-lg border border-zinc-200 px-3 text-xs text-zinc-900 focus:outline-none focus:border-[#4F46E5]"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="quiz-prompt-input" className="text-xs font-semibold text-zinc-700">
                Practical Written Task Prompt
              </label>
              <textarea
                id="quiz-prompt-input"
                rows={3}
                value={assignment.scenarioPrompt}
                onChange={(e) =>
                  onUpdateAssignment({ ...assignment, scenarioPrompt: e.target.value })
                }
                placeholder="Describe the real-world problem candidates should solve in writing…"
                className="w-full rounded-lg border border-zinc-200 p-2.5 text-xs text-zinc-900 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-800">
                  Multiple-Choice Quiz Questions ({quizQuestions.length})
                </span>
                <button
                  type="button"
                  onClick={handleAddQuizQuestion}
                  className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Question
                </button>
              </div>

              {quizQuestions.length === 0 ? (
                <p className="text-xs text-zinc-500 bg-zinc-50 rounded-lg border border-zinc-200/70 p-3">
                  No custom quiz questions added yet — click &ldquo;Generate Quiz with AI&rdquo; or
                  &ldquo;Add Question&rdquo; above (default role questions will be used automatically if left empty).
                </p>
              ) : (
                <div className="space-y-3">
                  {quizQuestions.map((q, qIdx) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-zinc-200 bg-[#FAFAFB] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start gap-2">
                        <span className="text-xs font-mono font-bold text-[#4F46E5] mt-2">
                          Q{qIdx + 1}
                        </span>
                        <input
                          type="text"
                          value={q.question}
                          onChange={(e) =>
                            handleUpdateQuizQuestion(qIdx, { question: e.target.value })
                          }
                          placeholder="Enter quiz question…"
                          className="flex-1 h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900"
                        />
                        <button
                          type="button"
                          aria-label={`Remove question ${qIdx + 1}`}
                          onClick={() => handleRemoveQuizQuestion(qIdx)}
                          className="p-1.5 text-zinc-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-6">
                        {q.options.map((opt, oIdx) => (
                          <div key={oIdx} className="flex items-center gap-1.5">
                            <input
                              type="radio"
                              name={`correct-${q.id}`}
                              checked={q.correctIndex === oIdx}
                              onChange={() =>
                                handleUpdateQuizQuestion(qIdx, { correctIndex: oIdx })
                              }
                              title="Mark as correct answer"
                              className="text-[#4F46E5]"
                            />
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => {
                                const nextOpts = [...q.options];
                                nextOpts[oIdx] = e.target.value;
                                handleUpdateQuizQuestion(qIdx, { options: nextOpts });
                              }}
                              placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                              className="flex-1 h-7 rounded-md border border-zinc-200 bg-white px-2 text-xs text-zinc-800"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {evalError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700"
        >
          {evalError}
        </div>
      )}

      {/* Ranked Assignment Submissions Table or Empty State */}
      {assignmentPool.length === 0 ? (
        <section className="bg-white rounded-2xl border border-zinc-200 p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-zinc-100 text-zinc-600 flex items-center justify-center mx-auto">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="font-display text-lg font-bold text-zinc-950">
              No candidates in the assessment pool yet
            </h2>
            <p className="text-sm text-zinc-500">
              Upload resumes in Setup, share the Open Quiz Link above, or load the sample pipeline
              from the Examples drawer.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenAssessmentLink(job.id, 'open-invite')}
              className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-sm font-semibold cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
              Test Open Quiz Link
            </button>
            <button
              type="button"
              onClick={onOpenExamples}
              className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-[#4F46E5] border border-indigo-200/80 text-sm font-semibold cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              Open Examples Drawer
            </button>
          </div>
        </section>
      ) : (
        <section className="bg-white rounded-2xl border border-zinc-200 overflow-hidden">
          <div className="px-6 py-3.5 border-b border-zinc-100 bg-[#FAFAFB] grid grid-cols-12 text-xs font-semibold text-zinc-500">
            <span className="col-span-1">Rank</span>
            <span className="col-span-3">Candidate</span>
            <span className="col-span-3">Direct Quiz Link</span>
            <span className="col-span-2 text-right">Score</span>
            <span className="col-span-3 text-right">Teams Interview Gate</span>
          </div>

          <div className="divide-y divide-zinc-100">
            {assignmentPool.map((cand) => {
              const display = maskCandidateForBlindMode(cand, job.blindScreeningMode);
              const rankIdx = topCut.rankedIds.indexOf(cand.id);
              const isTopTen = topCut.qualifiedIds.has(cand.id);
              const shareUrl = normalizeAssessmentLink(
                cand.assignment.assignmentLink,
                job.id,
                cand.anonymousCode,
                currentOrigin
              );
              const unlocked = isTopTen || cand.interview.approvedByRecruiter;

              return (
                <div
                  key={cand.id}
                  onClick={() => onSelectCandidate(cand.id)}
                  className={`px-6 py-4 grid grid-cols-12 items-center gap-3 transition-colors ${
                    isTopTen ? 'bg-indigo-50/40' : 'hover:bg-zinc-50/70'
                  }`}
                >
                  <div className="col-span-1 font-mono text-sm font-semibold text-zinc-500 tabular-nums">
                    {rankIdx >= 0 ? `#${rankIdx + 1}` : '—'}
                  </div>

                  <div className="col-span-3 min-w-0">
                    <div className="text-sm font-semibold text-zinc-950 truncate">
                      {display.displayName}
                    </div>
                    <div className="text-xs text-zinc-500 truncate">
                      Resume {cand.resumeScoreOutOf50}/50 ·{' '}
                      {cand.assignment.status === 'evaluated'
                        ? 'Graded'
                        : cand.assignment.status === 'submitted'
                        ? 'Submitted'
                        : cand.assignment.status === 'sent'
                        ? 'Link Sent'
                        : 'Ready to Send'}
                    </div>
                  </div>

                  <div className="col-span-3 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopy(cand.id, shareUrl);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 hover:text-[#4F46E5] cursor-pointer"
                    >
                      {copiedId === cand.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy Link
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenAssessmentLink(job.id, cand.anonymousCode);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open Quiz
                    </button>
                  </div>

                  <div className="col-span-2 text-right font-mono tabular-nums">
                    {typeof cand.assignment.score === 'number' ? (
                      <div>
                        <span className="text-base font-bold text-zinc-950">
                          {cand.assignment.score}
                          <span className="text-xs font-normal text-zinc-400">/100</span>
                        </span>
                        {typeof cand.assignment.totalMarks === 'number' && (
                          <div className="text-[10.5px] text-zinc-500">
                            {cand.assignment.totalMarks}/{cand.assignment.maxMarks ?? 60}m
                            {cand.assignment.examVariantCode
                              ? ` · ${cand.assignment.examVariantCode}`
                              : ''}
                          </div>
                        )}
                        {typeof cand.assignment.proctorViolations === 'number' &&
                          cand.assignment.proctorViolations > 0 && (
                            <div className="text-[10.5px] font-sans font-semibold text-amber-700">
                              {cand.assignment.proctorViolations} lockdown warning
                              {cand.assignment.proctorViolations === 1 ? '' : 's'}
                            </div>
                          )}
                      </div>
                    ) : (
                      <span className="text-xs text-zinc-400">Pending</span>
                    )}
                  </div>

                  <div className="col-span-3 flex items-center justify-end gap-2">
                    {cand.assignment.status === 'not_sent' && canManage && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSendAssignment(cand.id);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-zinc-700 border border-zinc-200 hover:bg-zinc-50 rounded-lg cursor-pointer"
                      >
                        Send Link
                      </button>
                    )}

                    {cand.assignment.status === 'submitted' && canManage && (
                      <button
                        type="button"
                        disabled={evaluatingId === cand.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleAiGrade(cand);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {evaluatingId === cand.id ? 'Grading…' : 'Grade with AI'}
                      </button>
                    )}

                    {cand.assignment.status === 'evaluated' && unlocked && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!cand.interview.approvedByRecruiter) {
                            onApproveInterview(cand.id);
                          }
                          onLaunchInterview(cand.id);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#4338CA] rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isTopTen
                          ? `Top ${job.assignmentTopPercent}% · Interview`
                          : 'Open Teams Interview'}
                      </button>
                    )}

                    {cand.assignment.status === 'evaluated' && !unlocked && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-zinc-400">
                          Outside Top {job.assignmentTopPercent}%
                        </span>
                        {canManage &&
                          (cand.assignment.score ?? 0) >= job.assignmentPassThreshold && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onApproveInterview(cand.id);
                              }}
                              className="text-xs font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
