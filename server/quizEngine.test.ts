import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCandidateQuizToken,
  detectJobField,
  generateDeterministicFieldQuiz,
  gradeCandidateQuiz,
  sanitizeQuizForCandidate,
} from './quizEngine.ts';

test('buildCandidateQuizToken produces unique deterministic tokens per candidate', () => {
  const tA = buildCandidateQuizToken('job-101', 'cand-alice', 'CAND-1001');
  const tB = buildCandidateQuizToken('job-101', 'cand-bob', 'CAND-1002');
  const tA2 = buildCandidateQuizToken('job-101', 'cand-alice', 'CAND-1001');
  assert.notEqual(tA, tB);
  assert.equal(tA, tA2);
  assert.match(tA, /^qz-/);
});

test('detectJobField maps different job titles accurately to field banks', () => {
  assert.equal(detectJobField('Senior Backend Engineer', 'PostgreSQL Kubernetes Go'), 'software_engineering');
  assert.equal(detectJobField('Financial Analyst (FP&A)', 'DCF valuation modeling ASC 606'), 'finance_accounting');
  assert.equal(detectJobField('Machine Learning Scientist', 'PyTorch NLP evaluation'), 'data_ai');
  assert.equal(detectJobField('Product Designer (UI/UX)', 'Figma design systems accessibility'), 'design_ux');
  assert.equal(detectJobField('Growth Marketing Manager', 'CAC LTV SEO paid acquisition'), 'marketing_growth');
});

test('generateDeterministicFieldQuiz builds multi-section field quizzes with different questions per candidate and zero interview prompts', () => {
  const quizA = generateDeterministicFieldQuiz({
    token: buildCandidateQuizToken('job-eng', 'cand-1', 'CAND-101'),
    jobId: 'job-eng',
    jobTitle: 'Senior Backend Engineer',
    jobDescription: 'Build scalable PostgreSQL and TypeScript services on Kubernetes',
    candidateId: 'cand-1',
    candidateCode: 'CAND-101',
    candidateName: 'Alice Chen',
  });

  const quizB = generateDeterministicFieldQuiz({
    token: buildCandidateQuizToken('job-eng', 'cand-2', 'CAND-202'),
    jobId: 'job-eng',
    jobTitle: 'Senior Backend Engineer',
    jobDescription: 'Build scalable PostgreSQL and TypeScript services on Kubernetes',
    candidateId: 'cand-2',
    candidateCode: 'CAND-202',
    candidateName: 'Marcus Vance',
  });

  // Must have multiple sections (4 sections: 3 MCQ field sections + 1 applied field scenario)
  assert.equal(quizA.sections.length, 4);
  assert.equal(quizB.sections.length, 4);

  const promptsA = quizA.sections.flatMap((s) => s.questions.map((q) => q.prompt));
  const promptsB = quizB.sections.flatMap((s) => s.questions.map((q) => q.prompt));

  // Different candidates must receive genuinely different question sets
  assert.notDeepEqual(promptsA, promptsB);

  // Strictly field-based questions — no interview/behavioral prompts
  for (const prompt of [...promptsA, ...promptsB]) {
    assert.equal(/tell me about yourself|walk me through your resume|greatest weakness/i.test(prompt), false);
  }

  // Sanitized quiz hides answer keys
  const sanitized = sanitizeQuizForCandidate(quizA);
  for (const sec of sanitized.sections) {
    for (const q of sec.questions) {
      assert.equal(q.correctOptionIndex, undefined);
    }
  }
});

test('gradeCandidateQuiz computes accurate per-section and overall scores', () => {
  const quiz = generateDeterministicFieldQuiz({
    token: buildCandidateQuizToken('job-fin', 'cand-9', 'CAND-909'),
    jobId: 'job-fin',
    jobTitle: 'Financial Analyst',
    candidateId: 'cand-9',
    candidateCode: 'CAND-909',
    candidateName: 'Priya Nair',
    passingScore: 75,
  });

  // Answer all MCQs correctly + strong applied answer
  const perfectAnswers: Record<string, number | string> = {};
  for (const sec of quiz.sections) {
    for (const q of sec.questions) {
      if (q.type === 'mcq') {
        perfectAnswers[q.id] = q.correctOptionIndex ?? 0;
      } else {
        perfectAnswers[q.id] =
          'We must diagnose churn and NDR contraction across cohorts, cut CAC payback from 26 months to under 14 months by reallocating channel spend, protect gross margin and cash burn, and align pricing expansion with leverage and liquidity covenants.';
      }
    }
  }

  const perfectGrade = gradeCandidateQuiz(quiz, perfectAnswers);
  assert.ok(perfectGrade.score >= 90, `Expected >=90, got ${perfectGrade.score}`);
  assert.equal(perfectGrade.passed, true);
  assert.equal(perfectGrade.sectionScores.length, 4);

  // Empty answers fail strictly
  const emptyGrade = gradeCandidateQuiz(quiz, {});
  assert.equal(emptyGrade.score, 0);
  assert.equal(emptyGrade.passed, false);
});
