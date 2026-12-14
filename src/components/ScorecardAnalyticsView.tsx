import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Download,
  FileCheck2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AuditLogEntry, CandidateProfile, JobRequisition, UserRole } from '../types/recruiting';
import { maskCandidateForBlindMode, rankFinalCandidatesForOffers } from '../lib/recruitingEngine';

interface ScorecardAnalyticsViewProps {
  job: JobRequisition;
  candidates: CandidateProfile[];
  auditLogs: AuditLogEntry[];
  activeRole: UserRole;
  selectedCandidateId: string;
  onSelectCandidate: (id: string) => void;
  onUpdatePositionsNeeded: (count: number) => void;
  onSendOffer: (candidateId: string) => void;
  onHiringManagerDecision: (
    candidateId: string,
    decision: 'advance' | 'hold' | 'reject',
    note: string
  ) => void;
  onTriggerReferenceCheck: (candidateId: string) => void;
  onDeleteCandidateData: (candidateId: string) => void;
  onExportCandidateData: (candidateId: string) => void;
  onOpenBlueprint: () => void;
  onOpenExamples: () => void;
}

export const ScorecardAnalyticsView: React.FC<ScorecardAnalyticsViewProps> = ({
  job,
  candidates,
  auditLogs,
  activeRole,
  selectedCandidateId,
  onSelectCandidate,
  onUpdatePositionsNeeded,
  onSendOffer,
  onDeleteCandidateData,
  onExportCandidateData,
  onOpenExamples,
}) => {
  const [subTab, setSubTab] = useState<'offers' | 'audit'>('offers');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const canHire = activeRole === 'recruiter' || activeRole === 'hiring_manager' || activeRole === 'org_admin';

  const finalRankings = useMemo(
    () => rankFinalCandidatesForOffers(candidates, job.positionsNeeded),
    [candidates, job.positionsNeeded]
  );

  const activeRanked =
    finalRankings.find((r) => r.candidateId === selectedCandidateId) ?? finalRankings[0];
  const activeCandidate = candidates.find((c) => c.id === activeRanked?.candidateId);
  const activeDisplay = activeCandidate
    ? maskCandidateForBlindMode(activeCandidate, job.blindScreeningMode)
    : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <span className="text-xs font-semibold text-[#4F46E5]">
            Step 5 of 5 · Final Offers & Hiring Decision
          </span>
          <h1 className="font-display text-3xl font-bold tracking-tight text-zinc-950 mt-1">
            Highest Scores Get the Job
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Final ranking combines Resume (/50), Assessment (/100), Resume Verification, and Teams Interview score. Top{' '}
            <span className="font-semibold text-[#4F46E5]">
              {job.positionsNeeded} {job.positionsNeeded === 1 ? 'candidate' : 'candidates'}
            </span>{' '}
            selected for the offer.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="final-positions-needed" className="text-xs font-semibold text-zinc-600">
            People Needed:
          </label>
          <select
            id="final-positions-needed"
            disabled={!canHire}
            value={job.positionsNeeded}
            onChange={(e) => onUpdatePositionsNeeded(Number(e.target.value))}
            className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-semibold text-zinc-900"
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                Top {n} {n === 1 ? 'Hire' : 'Hires'}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-6 border-b border-zinc-200">
        <button
          type="button"
          onClick={() => setSubTab('offers')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
            subTab === 'offers'
              ? 'border-[#4F46E5] text-zinc-950 font-semibold'
              : 'border-transparent text-zinc-500 hover:text-zinc-900'
          }`}
        >
          Final Rankings & Offers ({finalRankings.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('audit')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
            subTab === 'audit'
              ? 'border-[#4F46E5] text-zinc-950 font-semibold'
              : 'border-transparent text-zinc-500 hover:text-zinc-900'
          }`}
        >
          Compliance & Audit Trail ({auditLogs.length})
        </button>
      </div>

      {subTab === 'offers' && (
        <div className="space-y-6">
          {/* Final Leaderboard Table */}
          <section className="bg-white rounded-2xl border border-zinc-200 overflow-hidden">
            {finalRankings.length === 0 ? (
              <div className="p-12 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-zinc-100 text-zinc-500 flex items-center justify-center mx-auto">
                  <Award className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h2 className="font-display text-lg font-bold text-zinc-950">
                    No interviewed finalists yet
                  </h2>
                  <p className="text-sm text-zinc-500">
                    Complete a Microsoft Teams video interview to generate final rankings and send offers, or load completed interview examples from the Examples drawer.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenExamples}
                  className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-[#4F46E5] border border-indigo-200/80 text-sm font-semibold cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" />
                  Open Examples Drawer
                </button>
              </div>
            ) : (
              <>
                <div className="px-6 py-3.5 border-b border-zinc-100 bg-[#FAFAFB] grid grid-cols-12 text-xs font-semibold text-zinc-500">
                  <span className="col-span-1">Rank</span>
                  <span className="col-span-3">Finalist</span>
                  <span className="col-span-1 text-right">Resume</span>
                  <span className="col-span-1 text-right">Task</span>
                  <span className="col-span-2 text-right">Interview</span>
                  <span className="col-span-2 text-right">Final Score</span>
                  <span className="col-span-2 text-right">Outcome</span>
                </div>

                <div className="divide-y divide-zinc-100">
                  {finalRankings.map((row) => {
                    const cand = candidates.find((c) => c.id === row.candidateId);
                    if (!cand) return null;
                    const display = maskCandidateForBlindMode(cand, job.blindScreeningMode);
                    const isActive = activeCandidate?.id === cand.id;

                    return (
                      <div
                        key={row.candidateId}
                        onClick={() => onSelectCandidate(cand.id)}
                        className={`px-6 py-4 grid grid-cols-12 items-center gap-2 cursor-pointer transition-colors ${
                          row.recommendedForOffer
                            ? 'bg-indigo-50/45'
                            : isActive
                            ? 'bg-zinc-50'
                            : 'hover:bg-zinc-50/60'
                        }`}
                      >
                        <div className="col-span-1 font-mono text-sm font-bold text-[#4F46E5] tabular-nums">
                          #{row.rank}
                        </div>

                        <div className="col-span-3 min-w-0">
                          <div className="text-sm font-semibold text-zinc-950 truncate flex items-center gap-1.5">
                            {row.recommendedForOffer && (
                              <Award className="w-4 h-4 text-[#4F46E5] shrink-0" />
                            )}
                            {display.displayName}
                          </div>
                          <div className="text-xs text-zinc-500">
                            {row.verifiedClaimsCount}/{row.totalClaimsCount} resume claims verified
                          </div>
                        </div>

                        <div className="col-span-1 text-right font-mono text-sm text-zinc-700 tabular-nums">
                          {row.resumeScoreOutOf50}/50
                        </div>

                        <div className="col-span-1 text-right font-mono text-sm text-zinc-700 tabular-nums">
                          {row.assignmentScore}/100
                        </div>

                        <div className="col-span-2 text-right font-mono text-sm text-zinc-700 tabular-nums">
                          {row.interviewScoreOutOf5.toFixed(1)} / 5.0
                        </div>

                        <div className="col-span-2 text-right font-display text-lg font-bold text-zinc-950 tabular-nums">
                          {row.finalCompositeScore}
                          <span className="text-xs font-normal text-zinc-400">/100</span>
                        </div>

                        <div className="col-span-2 text-right">
                          {cand.offerSent ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="w-4 h-4" />
                              Offer Sent
                            </span>
                          ) : row.recommendedForOffer && canHire ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSendOffer(cand.id);
                              }}
                              className="px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Send Job Offer
                            </button>
                          ) : (
                            <span className="text-xs text-zinc-400">Waitlist / Reserve</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Evidence-Linked Scorecard Detail for Selected Finalist */}
          {activeCandidate && activeDisplay && activeCandidate.interview.scorecard && (
            <section className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-zinc-100 pb-5">
                <div>
                  <h2 className="font-display text-xl font-bold text-zinc-950">
                    {activeDisplay.displayName} — Evidence Scorecard
                  </h2>
                  <p className="text-sm text-zinc-600 mt-1 max-w-2xl leading-relaxed">
                    {activeCandidate.interview.scorecard.executiveSummary}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onExportCandidateData(activeCandidate.id)}
                    className="inline-flex items-center gap-1.5 px-3 h-9 text-xs font-medium text-zinc-700 border border-zinc-200 hover:bg-zinc-50 rounded-xl cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Data
                  </button>
                  {canHire &&
                    (deleteConfirmId === activeCandidate.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteCandidateData(activeCandidate.id);
                          setDeleteConfirmId(null);
                        }}
                        className="px-3 h-9 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl cursor-pointer"
                      >
                        Confirm Erase
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(activeCandidate.id)}
                        className="inline-flex items-center gap-1 px-3 h-9 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-xl cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    ))}
                </div>
              </div>

              {/* Timestamped Quotes + Resume Verification Summary */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Timestamped Interview Evidence
                  </div>
                  {activeCandidate.interview.scorecard.dimensions.map((dim) => (
                    <div
                      key={dim.qualityId}
                      className="space-y-1 pb-3 border-b border-zinc-100 last:border-0"
                    >
                      <div className="flex items-center justify-between text-sm font-semibold text-zinc-900">
                        <span>{dim.qualityName}</span>
                        <span className="font-mono text-[#4F46E5] tabular-nums">{dim.score}/5</span>
                      </div>
                      <p className="text-xs text-zinc-600 italic">
                        [{dim.evidenceTimestamp}] "{dim.evidenceQuote}"
                      </p>
                    </div>
                  ))}
                </div>

                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Resume Claims Confirmed on Teams
                  </div>
                  <ul className="space-y-2.5">
                    {activeCandidate.resumeClaims.map((cl) => (
                      <li key={cl.id} className="flex items-start gap-2 text-xs text-zinc-700">
                        <FileCheck2
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            cl.status === 'verified' ? 'text-emerald-600' : 'text-zinc-400'
                          }`}
                        />
                        <div>
                          <div className="font-medium text-zinc-900">{cl.claimText}</div>
                          {cl.verificationNote && (
                            <div className="text-zinc-500 mt-0.5">{cl.verificationNote}</div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {subTab === 'audit' && (
        <section className="bg-white rounded-2xl border border-zinc-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-100 flex items-center gap-2 text-sm font-semibold text-zinc-900">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Immutable Hiring & Consent Audit Log
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No hiring events logged in this workspace yet.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-zinc-400 tabular-nums">{log.timestamp}</span>
                    <span className="font-medium text-zinc-900">{log.action}</span>
                  </div>
                  <span className="text-zinc-500">{log.target}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
