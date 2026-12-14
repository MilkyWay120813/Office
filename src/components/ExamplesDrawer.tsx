import React, { useState } from 'react';
import {
  Award,
  BookOpen,
  Briefcase,
  Check,
  ClipboardList,
  Plus,
  RotateCcw,
  Sparkles,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { CandidateProfile } from '../types/recruiting';
import {
  INITIAL_ASSIGNMENT,
  INITIAL_CANDIDATES,
  INITIAL_JOB,
} from '../data/seedData';

interface ExamplesDrawerProps {
  open: boolean;
  existingCandidateIds: Set<string>;
  onClose: () => void;
  onLoadFullExample: () => void;
  onLoadRoleOnly: () => void;
  onAddExampleCandidate: (candidate: CandidateProfile) => void;
  onStartFresh: () => void;
}

export const ExamplesDrawer: React.FC<ExamplesDrawerProps> = ({
  open,
  existingCandidateIds,
  onClose,
  onLoadFullExample,
  onLoadRoleOnly,
  onAddExampleCandidate,
  onStartFresh,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'resumes' | 'role'>('overview');

  if (!open) return null;

  const ananya = INITIAL_CANDIDATES[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Examples"
      className="fixed inset-0 z-50 flex justify-end"
    >
      {/* Subtle Backdrop */}
      <div
        className="fixed inset-0 bg-zinc-950/30 backdrop-blur-[1px]"
        onClick={onClose}
      />

      {/* Right Slide-Over Panel */}
      <div className="relative z-10 w-full max-w-xl bg-white h-full border-l border-zinc-200 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 border-b border-zinc-200 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4F46E5]">
              <BookOpen className="w-3.5 h-3.5" />
              Sample Library
            </div>
            <h2 className="font-display text-xl font-bold text-zinc-950 mt-0.5">
              Examples
            </h2>
            <p className="text-xs text-zinc-500 mt-1">
              All sample jobs and sample resumes live here. Load them anytime to try out iDecide, or
              clear your workspace to start fresh.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Examples drawer"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Clean Tabs */}
        <div className="px-6 pt-3 border-b border-zinc-200 flex items-center gap-5 shrink-0">
          {(
            [
              { id: 'overview', label: 'Full Example' },
              { id: 'resumes', label: `Sample Resumes (${INITIAL_CANDIDATES.length})` },
              { id: 'role', label: 'Job & Interview' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`pb-3 text-[13px] font-medium border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#4F46E5] text-zinc-950 font-semibold'
                    : 'border-transparent text-zinc-500 hover:text-zinc-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {activeTab === 'overview' && (
            <>
              {/* Hero Card for Full Example */}
              <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4F46E5]">
                      <Sparkles className="w-3.5 h-3.5" />
                      Ready-to-Try Sample Role
                    </span>
                    <h3 className="font-display text-base font-bold text-zinc-950 mt-1">
                      {INITIAL_JOB.title}
                    </h3>
                    <p className="text-xs text-zinc-600 mt-1">
                      {INITIAL_JOB.locationPolicy} · {INITIAL_JOB.compensationBand}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="bg-white rounded-xl border border-zinc-200/80 p-3 flex items-center gap-2.5">
                    <Briefcase className="w-4 h-4 text-[#4F46E5] shrink-0" />
                    <div>
                      <div className="font-semibold text-zinc-900">5 Scoring Categories</div>
                      <div className="text-[11px] text-zinc-500">100% total weight</div>
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-zinc-200/80 p-3 flex items-center gap-2.5">
                    <Users className="w-4 h-4 text-[#4F46E5] shrink-0" />
                    <div>
                      <div className="font-semibold text-zinc-900">
                        {INITIAL_CANDIDATES.length} Sample Resumes
                      </div>
                      <div className="text-[11px] text-zinc-500">Ready for AI review</div>
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-zinc-200/80 p-3 flex items-center gap-2.5">
                    <ClipboardList className="w-4 h-4 text-[#4F46E5] shrink-0" />
                    <div>
                      <div className="font-semibold text-zinc-900">Sample Assignment</div>
                      <div className="text-[11px] text-zinc-500">Top 10% move on</div>
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-zinc-200/80 p-3 flex items-center gap-2.5">
                    <Video className="w-4 h-4 text-[#4F46E5] shrink-0" />
                    <div>
                      <div className="font-semibold text-zinc-900">2 Sample Interviews</div>
                      <div className="text-[11px] text-zinc-500">Scores & offers ready</div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onLoadFullExample();
                      onClose();
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-[13px] font-semibold transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    Load Full Example
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadRoleOnly();
                      onClose();
                    }}
                    className="inline-flex items-center justify-center h-10 px-3.5 rounded-xl bg-white border border-zinc-300 hover:bg-zinc-50 text-zinc-800 text-[13px] font-medium transition-colors cursor-pointer"
                  >
                    Job Only
                  </button>
                </div>
              </div>

              {/* Quick Preview of Top Example Candidates */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Top Sample Resumes Preview
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveTab('resumes')}
                    className="text-xs font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                  >
                    Browse all {INITIAL_CANDIDATES.length} →
                  </button>
                </div>

                <div className="space-y-2">
                  {INITIAL_CANDIDATES.slice(0, 4).map((cand) => {
                    const added = existingCandidateIds.has(cand.id);
                    return (
                      <div
                        key={cand.id}
                        className="rounded-xl border border-zinc-200 p-3.5 flex items-center justify-between gap-3 hover:border-zinc-300 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13.5px] font-semibold text-zinc-950 truncate">
                              {cand.fullName}
                            </span>
                            <span className="text-xs font-mono font-semibold text-[#4F46E5] tabular-nums">
                              {cand.resumeScoreOutOf50}/50
                            </span>
                          </div>
                          <p className="text-xs text-zinc-500 truncate mt-0.5">{cand.headline}</p>
                        </div>

                        <button
                          type="button"
                          disabled={added}
                          onClick={() => onAddExampleCandidate(cand)}
                          className={`inline-flex items-center gap-1 px-3 h-8 rounded-lg text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                            added
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                              : 'bg-zinc-100 hover:bg-zinc-900 hover:text-white text-zinc-800'
                          }`}
                        >
                          {added ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Added
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" />
                              Add
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {activeTab === 'resumes' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-500">
                  Add individual example resumes or load the full pool into your workspace.
                </p>
              </div>
              {INITIAL_CANDIDATES.map((cand) => {
                const added = existingCandidateIds.has(cand.id);
                return (
                  <div
                    key={cand.id}
                    className="rounded-xl border border-zinc-200 p-4 space-y-2 hover:border-zinc-300 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-zinc-950">
                            {cand.fullName}
                          </span>
                          <span className="text-xs font-mono font-bold text-[#4F46E5] bg-indigo-50 px-1.5 py-0.5 rounded tabular-nums">
                            {cand.resumeScoreOutOf50}/50
                          </span>
                          {typeof cand.assignment.score === 'number' && (
                            <span className="text-[11px] font-mono text-zinc-600 bg-zinc-100 px-1.5 py-0.5 rounded tabular-nums">
                              Task {cand.assignment.score}/100
                            </span>
                          )}
                          {cand.interview.scorecard && (
                            <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded inline-flex items-center gap-1">
                              <Award className="w-3 h-3" />
                              {cand.interview.scorecard.overallScore.toFixed(1)}/5
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-500 mt-0.5">
                          {cand.headline} · {cand.location}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={added}
                        onClick={() => onAddExampleCandidate(cand)}
                        className={`inline-flex items-center gap-1 px-3 h-8 rounded-lg text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                          added
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                            : 'bg-zinc-900 hover:bg-zinc-800 text-white'
                        }`}
                      >
                        {added ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            In Workspace
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            Add Resume
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-xs text-zinc-600 leading-relaxed">{cand.resumeSummary}</p>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {cand.skills.slice(0, 5).map((sk) => (
                        <span
                          key={sk}
                          className="text-[11px] text-zinc-600 bg-zinc-100 px-2 py-0.5 rounded-md"
                        >
                          {sk}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'role' && (
            <div className="space-y-5">
              {/* Role Spec */}
              <div className="rounded-xl border border-zinc-200 p-4 space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Example Role & Qualities
                </div>
                <h3 className="font-display text-sm font-bold text-zinc-950">
                  {INITIAL_JOB.title}
                </h3>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  {INITIAL_JOB.rawDescription}
                </p>
                <div className="pt-2 space-y-1.5">
                  {INITIAL_JOB.qualities.map((q) => (
                    <div
                      key={q.id}
                      className="flex items-center justify-between text-xs bg-zinc-50 rounded-lg px-3 py-2"
                    >
                      <span className="font-medium text-zinc-900">{q.name}</span>
                      <span className="font-mono text-[#4F46E5] font-semibold tabular-nums">
                        Priority {q.priorityRating}/5 · {q.weightPercent}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Assignment Spec */}
              <div className="rounded-xl border border-zinc-200 p-4 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Example Practical Assignment
                </div>
                <h3 className="text-sm font-semibold text-zinc-950">
                  {INITIAL_ASSIGNMENT.title} ({INITIAL_ASSIGNMENT.estimatedMinutes} min)
                </h3>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  {INITIAL_ASSIGNMENT.scenarioPrompt}
                </p>
              </div>

              {/* Completed Teams Interview Preview */}
              {ananya?.interview.scorecard && (
                <div className="rounded-xl border border-zinc-200 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Example Completed Teams Interview
                    </span>
                    <span className="text-xs font-mono font-bold text-emerald-700">
                      {ananya.interview.scorecard.overallScore.toFixed(1)} / 5.0
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-zinc-950">{ananya.fullName}</div>
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    {ananya.interview.scorecard.executiveSummary}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Drawer Footer */}
        <div className="px-6 py-4 border-t border-zinc-200 bg-[#FAFAFB] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              onStartFresh();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Clear Workspace (Start Blank)
          </button>

          <button
            type="button"
            onClick={() => {
              onLoadFullExample();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Load All Examples
          </button>
        </div>
      </div>
    </div>
  );
};
