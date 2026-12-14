import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateUniqueCandidateExam,
  gradeGeneratedExam,
  stripExamAnswerKeys,
} from './examGenerator';

test('generateUniqueCandidateExam produces exact 50 MCQs across 4 unique sections + 2 five-mark long answers + 60 min duration', () => {
  const exam = generateUniqueCandidateExam({
    jobSlug: 'job-staff-platform-01',
    jobTitle: 'Staff Distributed Systems Engineer',
    candidateSeed: 'CAND-101',
  });

  assert.equal(exam.durationMinutes, 60);
  assert.equal(exam.totalMcqs, 50);
  assert.equal(exam.mcqs.length, 50);
  assert.equal(exam.totalLongAnswers, 2);
  assert.equal(exam.longAnswerQuestions.length, 2);
  assert.equal(exam.maxMarks, 60);

  const counts = {
    technical: exam.mcqs.filter((q) => q.section === 'technical').length,
    numerical: exam.mcqs.filter((q) => q.section === 'numerical').length,
    logical: exam.mcqs.filter((q) => q.section === 'logical').length,
    applied: exam.mcqs.filter((q) => q.section === 'applied').length,
  };
  assert.deepEqual(counts, {
    technical: 15,
    numerical: 10,
    logical: 13,
    applied: 12,
  });

  for (const la of exam.longAnswerQuestions) {
    assert.equal(la.maxMarks, 5);
  }
});

test('generateUniqueCandidateExam creates genuinely different exams for different candidates', () => {
  const examA = generateUniqueCandidateExam({
    jobSlug: 'job-staff-platform-01',
    jobTitle: 'Backend Engineer',
    candidateSeed: 'CAND-ALPHA',
  });
  const examB = generateUniqueCandidateExam({
    jobSlug: 'job-staff-platform-01',
    jobTitle: 'Backend Engineer',
    candidateSeed: 'CAND-BETA',
  });

  assert.notEqual(examA.variantCode, examB.variantCode);

  // Verify numerical questions have distinct values/order
  const numA = examA.mcqs.filter((q) => q.section === 'numerical').map((q) => q.question);
  const numB = examB.mcqs.filter((q) => q.section === 'numerical').map((q) => q.question);
  assert.notDeepEqual(numA, numB);

  // Verify overall question/option sequence differs
  const sigA = examA.mcqs.map((q) => `${q.question}|${q.options.join('^')}`).join('\n');
  const sigB = examB.mcqs.map((q) => `${q.question}|${q.options.join('^')}`).join('\n');
  assert.notEqual(sigA, sigB);
});

test('generateUniqueCandidateExam is deterministic for the same candidate seed and strips keys for client', () => {
  const first = generateUniqueCandidateExam({
    jobSlug: 'job-1',
    jobTitle: 'Data Engineer',
    candidateSeed: 'CAND-SAME',
  });
  const second = generateUniqueCandidateExam({
    jobSlug: 'job-1',
    jobTitle: 'Data Engineer',
    candidateSeed: 'CAND-SAME',
  });
  assert.equal(first.variantCode, second.variantCode);
  assert.deepEqual(first.mcqs, second.mcqs);

  const pub = stripExamAnswerKeys(first);
  assert.equal('correctIndex' in pub.mcqs[0], false);
});

test('gradeGeneratedExam scores 50 MCQs + 2 five-mark long answers out of 60 accurately', () => {
  const exam = generateUniqueCandidateExam({
    jobSlug: 'job-grade',
    jobTitle: 'Full Stack Engineer',
    candidateSeed: 'CAND-GRADE',
  });

  // Answer first 40 MCQs correctly, last 10 wrongly
  const answers: Record<string, number> = {};
  exam.mcqs.forEach((q, idx) => {
    answers[q.id] = idx < 40 ? q.correctIndex : (q.correctIndex + 1) % 4;
  });

  const graded = gradeGeneratedExam(exam, answers, [4.5, 3.5]);
  assert.equal(graded.mcqCorrect, 40);
  assert.equal(graded.mcqTotal, 50);
  assert.equal(graded.longAnswerScore, 8);
  assert.equal(graded.totalMarks, 48);
  assert.equal(graded.maxMarks, 60);
  assert.equal(graded.normalizedScoreOutOf100, 80);
});
