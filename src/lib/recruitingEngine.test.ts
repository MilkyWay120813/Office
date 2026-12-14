import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RESUME_FORMAT,
  REQUIRED_CRITERIA_CATEGORIES,
  auditJobDescriptionBias,
  buildAssignmentShareLink,
  buildMultiAgentBaseline,
  canAdvanceToInterview,
  computeWeightedCandidateScore,
  createRubricVersionEntry,
  detectAgentConflict,
  ensureAllFiveCriteriaTypes,
  evaluateResumeFormat,
  evaluateSemanticMatch,
  formatSecondsAsTimestamp,
  maskCandidateForBlindMode,
  nextInterviewStage,
  normalizeQualityWeights,
  rankFinalCandidatesForOffers,
  rebalanceDimensionWeights,
  recalculateCandidateFromRubric,
  runCandidateSelection,
  selectResumesWithLeniency,
  selectTopPercentAssignmentQualifiers,
} from './recruitingEngine.ts';
import { INITIAL_CANDIDATES, INITIAL_JOB } from '../data/seedData.ts';

test('normalizeQualityWeights always sums to 100%', () => {
  const normalized = normalizeQualityWeights(INITIAL_JOB.qualities);
  const sum = normalized.reduce((acc, q) => acc + q.weightPercent, 0);
  assert.equal(sum, 100);
});

test('ensureAllFiveCriteriaTypes guarantees all 5 PRD rubric dimensions and 100% sum', () => {
  const partial = INITIAL_JOB.qualities.slice(0, 2);
  const repaired = ensureAllFiveCriteriaTypes(partial);
  const cats = new Set(repaired.map((q) => q.category));
  for (const reqCat of REQUIRED_CRITERIA_CATEGORIES) {
    assert.equal(cats.has(reqCat), true);
  }
  const sum = repaired.reduce((acc, q) => acc + q.weightPercent, 0);
  assert.equal(sum, 100);
});

test('rebalanceDimensionWeights keeps total weight strictly at 100% on live slider edits', () => {
  const rebalanced = rebalanceDimensionWeights(INITIAL_JOB.qualities, 'dim-experience', 45);
  const sum = rebalanced.reduce((acc, q) => acc + q.weightPercent, 0);
  assert.equal(sum, 100);
  const exp = rebalanced.find((q) => q.id === 'dim-experience');
  assert.equal(exp?.weightPercent, 45);
});

test('createRubricVersionEntry increments version and snapshots all 5 dimensions', () => {
  const v2 = createRubricVersionEntry(
    INITIAL_JOB.qualities,
    INITIAL_JOB.rubricVersions,
    'Alex HM',
    'Increased Experience weight to 40%'
  );
  assert.equal(v2.version, 2);
  assert.equal(v2.author, 'Alex HM');
  assert.equal(Object.keys(v2.weightsSnapshot).length, 5);
});

test('detectAgentConflict flags high disagreement between Technical Verifier and Devils Advocate', () => {
  const conflict = detectAgentConflict([
    {
      agentId: 'technical_verifier',
      agentName: 'Domain & Technical Verifier',
      score: 92,
      confidence: 'High',
      verdict: 'Strong stack',
      citations: [],
    },
    {
      agentId: 'devils_advocate',
      agentName: "Devil's Advocate",
      score: 48,
      confidence: 'High',
      verdict: 'Major gap found',
      citations: [],
    },
  ]);
  assert.equal(conflict.detected, true);
  assert.equal(conflict.severity, 'high');
  assert.equal(conflict.spreadPoints, 44);
});

test('recalculateCandidateFromRubric updates composite fit score instantly from cached dimensionScores', () => {
  const base = INITIAL_CANDIDATES[0];
  const ma = buildMultiAgentBaseline(base, INITIAL_JOB);
  const customCand = {
    ...base,
    multiAgent: {
      ...ma,
      dimensionScores: {
        education: 100,
        experience: 40,
        hard_skills: 50,
        competencies: 50,
        contextual: 50,
      },
    },
  };
  const eduHeavyJob = {
    ...INITIAL_JOB,
    qualities: rebalanceDimensionWeights(INITIAL_JOB.qualities, 'dim-education', 60),
  };
  const updated = recalculateCandidateFromRubric(customCand, eduHeavyJob);
  assert.ok(updated.overallFitScore >= 75);
});

test('runCandidateSelection enforces knockout gates and ranks deterministically', () => {
  const strictJob = {
    ...INITIAL_JOB,
    resumeLeniencyPercent: 90,
    qualities: INITIAL_JOB.qualities.map((q) =>
      q.category === 'hard_skills' ? { ...q, isKnockout: true, knockoutMinScore: 85 } : q
    ),
  };
  const result = runCandidateSelection(INITIAL_CANDIDATES, strictJob);
  assert.equal(result.orderedIds.length, INITIAL_CANDIDATES.length);
  assert.ok(result.knockedOutIds.size >= 1);
  for (const koId of result.knockedOutIds) {
    assert.equal(result.decisionsById.get(koId)?.knockedOut, true);
    assert.equal(result.decisionsById.get(koId)?.selected, false);
  }
});

test('evaluateResumeFormat verifies Employer Resume Format sections and metrics', () => {
  const full = evaluateResumeFormat(
    'Experience: 2021-2025 Staff Engineer. Cut latency by 44% across 2M users. Built GraphQL platform. Skills: TypeScript, Go, Postgres. Education: B.S. Computer Science.',
    { skills: ['TypeScript', 'Go'], education: 'B.S. CS', yearsExperience: 5 },
    DEFAULT_RESUME_FORMAT
  );
  assert.equal(full.passed, true);
  assert.equal(full.complianceScore, 100);

  const sparse = evaluateResumeFormat(
    'Interested in joining your team soon.',
    { skills: [], projects: [], education: '', yearsExperience: 0 },
    DEFAULT_RESUME_FORMAT
  );
  assert.equal(sparse.passed, false);
  assert.ok(sparse.missingSections.length >= 3);
});

test('computeWeightedCandidateScore computes accurate 0-100 fit and /50 score', () => {
  const scores = computeWeightedCandidateScore(
    {},
    INITIAL_JOB.qualities,
    { education: 90, experience: 80, hard_skills: 100, competencies: 85, contextual: 75 }
  );
  assert.ok(scores.fitScore >= 85 && scores.fitScore <= 95);
  assert.equal(scores.scoreOutOf50, Math.round((scores.fitScore / 100) * 50));
});

test('selectResumesWithLeniency exercises 90% leniency on a 10-candidate pool', () => {
  const res = selectResumesWithLeniency(INITIAL_CANDIDATES, 90);
  assert.equal(res.selectedCount, 9);
});

test('selectTopPercentAssignmentQualifiers advances strictly the top 10%', () => {
  const res = selectTopPercentAssignmentQualifiers(INITIAL_CANDIDATES, 10);
  assert.equal(res.topSlots, 1);
});

test('rankFinalCandidatesForOffers selects top N highest-scoring interviewed candidates', () => {
  const ranked = rankFinalCandidatesForOffers(INITIAL_CANDIDATES, 1);
  assert.ok(ranked.length >= 1);
  assert.equal(ranked[0].recommendedForOffer, true);
});

test('buildAssignmentShareLink builds deterministic clean URL', () => {
  const url = buildAssignmentShareLink('job-staff-01', 'CAND-4821');
  assert.match(url, /\?assessment=job-staff-01&candidate=cand-4821$/);
});

test('evaluateSemanticMatch maps transferable skills like AWS ECS to Kubernetes', () => {
  const kenji = INITIAL_CANDIDATES.find((c) => c.fullName.includes('Kenji'))!;
  const res = evaluateSemanticMatch(kenji, 'Kubernetes');
  assert.equal(res.matched, true);
  assert.equal(res.matchType, 'semantic');
});

test('auditJobDescriptionBias detects exclusionary terms', () => {
  const warnings = auditJobDescriptionBias('Seeking a rockstar digital native ninja.');
  assert.ok(warnings.length >= 2);
});

test('canAdvanceToInterview enforces assignment threshold and HITL approval gate', () => {
  const cand = {
    assignment: { status: 'evaluated' as const, submissionText: 'ok', score: 88 },
    interview: {
      id: 'i1',
      status: 'locked' as const,
      approvedByRecruiter: false,
      mode: 'video' as const,
      consentCaptured: false,
      accommodationRequested: false,
      currentStage: 'greeting' as const,
      turns: [],
      integrityFlags: [],
    },
  };
  assert.equal(canAdvanceToInterview(cand, { assignmentPassThreshold: 75, autopilotMode: false }).interviewUnlocked, false);
  assert.equal(canAdvanceToInterview(cand, { assignmentPassThreshold: 75, autopilotMode: true }).interviewUnlocked, true);
});

test('maskCandidateForBlindMode strips PII for unbiased agent evaluation', () => {
  const masked = maskCandidateForBlindMode(INITIAL_CANDIDATES[0], true);
  assert.equal(masked.showAvatar, false);
  assert.match(masked.displayName, /^Candidate /);
  assert.match(masked.displayEducation, /anonymized/i);
});

test('interview stage state machine and timestamp formatting work deterministically', () => {
  assert.equal(nextInterviewStage('greeting'), 'resume_deep_dive');
  assert.equal(formatSecondsAsTimestamp(125), '02:05');
});
