import type { AssessmentQuizQuestion } from '../types/recruiting';

export interface ParsedAssessmentParams {
  assessmentId: string;
  candidateCode: string;
}

export function sanitizeSlug(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9-]/g, '')
    .toLowerCase();
  return cleaned || fallback;
}

/**
 * Parses ?assessment=<jobId>&candidate=<code> (or ?quiz=<jobId>) from a URL query string.
 * Returns null if no assessment/quiz link parameter is present.
 */
export function parseAssessmentUrlParams(search: string): ParsedAssessmentParams | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const rawAssessment = (params.get('assessment') || params.get('quiz') || '').trim();
  if (!rawAssessment) return null;
  const rawCandidate = (params.get('candidate') || 'open-invite').trim();
  return {
    assessmentId: sanitizeSlug(rawAssessment, 'open-role'),
    candidateCode: sanitizeSlug(rawCandidate, 'open-invite'),
  };
}

/**
 * Builds a shareable assessment URL using the live app origin (never a hardcoded placeholder host).
 */
export function normalizeAssessmentLink(
  existingLink: string | undefined,
  jobId: string,
  candidateCode: string,
  originOverride?: string
): string {
  const safeJob = sanitizeSlug(jobId, 'open-role');
  const safeCode = sanitizeSlug(candidateCode, 'open-invite');
  const resolvedOrigin =
    originOverride ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000');

  if (existingLink) {
    try {
      const parsed = new URL(existingLink);
      const qAssessment = parsed.searchParams.get('assessment') || parsed.searchParams.get('quiz');
      const qCandidate = parsed.searchParams.get('candidate');
      if (qAssessment) {
        return `${resolvedOrigin}/?assessment=${sanitizeSlug(qAssessment, safeJob)}&candidate=${sanitizeSlug(
          qCandidate || safeCode,
          safeCode
        )}`;
      }
    } catch {
      // Fall through to freshly constructed link
    }
  }

  return `${resolvedOrigin}/?assessment=${safeJob}&candidate=${safeCode}`;
}

/**
 * Deterministically grades multiple-choice quiz responses.
 */
export function gradeQuizResponses(
  questions: AssessmentQuizQuestion[],
  selectedAnswers: Record<string, number>
): {
  correctCount: number;
  totalQuestions: number;
  quizScorePercent: number;
} {
  if (!Array.isArray(questions) || questions.length === 0) {
    return { correctCount: 0, totalQuestions: 0, quizScorePercent: 0 };
  }
  let correctCount = 0;
  for (const q of questions) {
    if (typeof selectedAnswers[q.id] === 'number' && selectedAnswers[q.id] === q.correctIndex) {
      correctCount++;
    }
  }
  return {
    correctCount,
    totalQuestions: questions.length,
    quizScorePercent: Math.round((correctCount / questions.length) * 100),
  };
}
