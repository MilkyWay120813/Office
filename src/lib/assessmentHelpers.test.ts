import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gradeQuizResponses,
  normalizeAssessmentLink,
  parseAssessmentUrlParams,
} from './assessmentHelpers';

test('parseAssessmentUrlParams extracts assessment and candidate codes cleanly', () => {
  const parsed = parseAssessmentUrlParams('?assessment=job-staff-platform-01&candidate=vh-401');
  assert.deepEqual(parsed, {
    assessmentId: 'job-staff-platform-01',
    candidateCode: 'vh-401',
  });

  const openInvite = parseAssessmentUrlParams('?quiz=My_Job_42');
  assert.deepEqual(openInvite, {
    assessmentId: 'myjob42',
    candidateCode: 'open-invite',
  });

  assert.equal(parseAssessmentUrlParams('?tab=setup'), null);
  assert.equal(parseAssessmentUrlParams(''), null);
});

test('normalizeAssessmentLink rewrites legacy idecide.app host to live origin', () => {
  const url = normalizeAssessmentLink(
    'https://idecide.app/?assessment=job-staff-platform-01&candidate=vh-402',
    'job-staff-platform-01',
    'VH-402',
    'https://demo.run.app'
  );
  assert.equal(url, 'https://demo.run.app/?assessment=job-staff-platform-01&candidate=vh-402');

  const fresh = normalizeAssessmentLink(undefined, 'job-99', 'CAND-1001', 'http://localhost:3000');
  assert.equal(fresh, 'http://localhost:3000/?assessment=job-99&candidate=cand-1001');
});

test('gradeQuizResponses computes exact quiz accuracy', () => {
  const questions = [
    { id: 'q1', question: 'Q1', options: ['A', 'B', 'C', 'D'], correctIndex: 1 },
    { id: 'q2', question: 'Q2', options: ['A', 'B', 'C', 'D'], correctIndex: 2 },
    { id: 'q3', question: 'Q3', options: ['A', 'B', 'C', 'D'], correctIndex: 0 },
    { id: 'q4', question: 'Q4', options: ['A', 'B', 'C', 'D'], correctIndex: 3 },
  ];

  const res = gradeQuizResponses(questions, { q1: 1, q2: 2, q3: 1, q4: 3 });
  assert.equal(res.correctCount, 3);
  assert.equal(res.totalQuestions, 4);
  assert.equal(res.quizScorePercent, 75);
});
