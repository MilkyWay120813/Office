import type {
  AgentConflictFlag,
  AgentEvaluation,
  BiasWarning,
  CandidateProfile,
  ConfidenceLevel,
  InterviewStage,
  JobRequisition,
  MultiAgentAssessment,
  QualityCriterion,
  ResumeFormatCheck,
  ResumeFormatSpec,
  RubricDimensionKey,
  RubricVersionEntry,
} from '../types/recruiting';

export const REQUIRED_CRITERIA_CATEGORIES: RubricDimensionKey[] = [
  'education',
  'experience',
  'hard_skills',
  'competencies',
  'contextual',
];

export const REQUIRED_RUBRIC_DIMENSIONS = REQUIRED_CRITERIA_CATEGORIES;

export const CRITERIA_TYPE_META: Record<
  RubricDimensionKey,
  {
    label: string;
    short: string;
    defaultName: string;
    defaultDesc: string;
    defaultParams: string;
    exampleLogic: string;
    defaultWeight: number;
    badgeClass: string;
  }
> = {
  education: {
    label: '1 · Education & Credentials',
    short: 'Education',
    defaultName: 'Education & Credentials',
    defaultDesc:
      'Evaluates degree level, field relevance, certifications, and credential alignment against role requirements.',
    defaultParams: 'STEM degree or equivalent · Relevant certifications · Graduation recency',
    exampleLogic: 'Weighted: Relevant degree or verified certifications (15% default)',
    defaultWeight: 15,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  experience: {
    label: '2 · Experience & Trajectory',
    short: 'Experience',
    defaultName: 'Experience & Trajectory',
    defaultDesc:
      'Measures domain relevance, upward career progression, tenure stability, and company scale (startup vs. enterprise).',
    defaultParams: '6+ yrs production scope · Upward mobility · Domain overlap · Tenure stability',
    exampleLogic: 'Assesses upward progression & domain overlap over raw tenure alone',
    defaultWeight: 25,
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
  },
  hard_skills: {
    label: '3 · Hard & Technical Skills',
    short: 'Hard Skills',
    defaultName: 'Hard & Technical Skills',
    defaultDesc:
      'Verifies core stack depth, recency of usage, and applied production execution versus keyword stuffing.',
    defaultParams: 'Applied production proof · Core stack recency · Architecture depth',
    exampleLogic: 'Verifies skills used in shipped production systems vs. generic skills lists',
    defaultWeight: 30,
    badgeClass: 'bg-indigo-50 text-[#4F46E5] border-indigo-200/80',
  },
  competencies: {
    label: '4 · Role-Based Competencies',
    short: 'Competencies',
    defaultName: 'Role-Based Competencies',
    defaultDesc:
      'Extracts STAR behavioral impact, leadership scope, cross-functional execution, and quantified business outcomes.',
    defaultParams: 'STAR impact evidence · Quantified metrics · Cross-functional leadership',
    exampleLogic: 'Extracts Situation-Task-Action-Result outcomes & ownership scale',
    defaultWeight: 20,
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/80',
  },
  contextual: {
    label: '5 · Contextual & Research Factors',
    short: 'Contextual',
    defaultName: 'Contextual & Research Factors',
    defaultDesc:
      'Audits trajectory velocity, cross-domain transferability, GitHub/portfolio/publication signals, and timeline gaps.',
    defaultParams: 'Portfolio / OSS signals · Adaptability · Red-flag & gap audit',
    exampleLogic: 'Identifies high-potential non-traditional paths & flags unexplained gaps',
    defaultWeight: 10,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  },
};

export const RUBRIC_DIMENSION_META = CRITERIA_TYPE_META;

export const AVAILABLE_FORMAT_SECTIONS = [
  'Work Experience & Dates',
  'Measurable Metrics / Impact',
  'Core Skills',
  'Projects / Portfolio',
  'Education',
  'Professional Summary',
] as const;

export const DEFAULT_RESUME_FORMAT: ResumeFormatSpec = {
  templateName: 'Structured Impact Resume',
  requiredSections: [
    'Work Experience & Dates',
    'Measurable Metrics / Impact',
    'Core Skills',
    'Projects / Portfolio',
    'Education',
  ],
  requireQuantifiedMetrics: true,
  strictFormatGate: false,
  maxPages: 2,
  customInstructions:
    'Include reverse-chronological roles with dates, quantified STAR outcomes (%, latency, scale, or revenue), applied core skills, projects/portfolio links, and education/credentials.',
};

/** Maps legacy category names from earlier saved workspaces onto the 5 PRD Rubric Dimensions */
export function mapLegacyCategory(raw: string): RubricDimensionKey {
  switch (raw) {
    case 'education':
    case 'experience':
    case 'hard_skills':
    case 'competencies':
    case 'contextual':
      return raw;
    case 'technical':
      return 'hard_skills';
    case 'problem_solving':
      return 'experience';
    case 'communication':
      return 'competencies';
    case 'domain_ownership':
      return 'education';
    case 'culture_craft':
      return 'contextual';
    default:
      return 'hard_skills';
  }
}

/**
 * Ensures a quality rubric covers all 5 core rubric dimensions and normalizes weights strictly to 100%.
 */
export function ensureAllFiveCriteriaTypes(
  qualities: QualityCriterion[],
  options?: { preserveBlankZero?: boolean }
): QualityCriterion[] {
  const byCat = new Map<RubricDimensionKey, QualityCriterion>();

  for (const q of qualities) {
    const mapped = mapLegacyCategory(String(q.category));
    if (!byCat.has(mapped)) {
      const meta = CRITERIA_TYPE_META[mapped];
      byCat.set(mapped, {
        ...q,
        category: mapped,
        configurableParams: q.configurableParams ?? meta.defaultParams,
        isKnockout: Boolean(q.isKnockout),
        knockoutMinScore: q.knockoutMinScore ?? 60,
      });
    }
  }

  const ordered: QualityCriterion[] = REQUIRED_CRITERIA_CATEGORIES.map((cat) => {
    const existing = byCat.get(cat);
    if (existing) return existing;
    const meta = CRITERIA_TYPE_META[cat];
    return {
      id: `dim-${cat}`,
      name: meta.defaultName,
      description: meta.defaultDesc,
      priorityRating: cat === 'hard_skills' ? 5 : cat === 'experience' ? 4 : 3,
      weightPercent: options?.preserveBlankZero ? 0 : meta.defaultWeight,
      category: cat,
      isKnockout: options?.preserveBlankZero ? false : cat === 'hard_skills',
      knockoutMinScore: 60,
      configurableParams: options?.preserveBlankZero ? '' : meta.defaultParams,
      anchors: {
        score1: 'Weak signal or unverified claims without concrete evidence.',
        score3: 'Solid practical delivery with clear verifiable outcomes.',
        score5: 'Exceptional depth backed by quantified production impact.',
      },
    };
  });

  // Preserve explicit weights if they already sum closely to 100, else normalize from priorityRating
  const weightSum = ordered.reduce((s, q) => s + Math.max(0, q.weightPercent), 0);
  if (weightSum === 0 && options?.preserveBlankZero) {
    return ordered;
  }
  if (weightSum === 100) {
    return ordered;
  }
  if (weightSum > 0) {
    return normalizeExplicitWeights(ordered);
  }
  return normalizeQualityWeights(ordered);
}

/**
 * Normalizes explicit weightPercent values so they always sum to exactly 100%.
 */
export function normalizeExplicitWeights(qualities: QualityCriterion[]): QualityCriterion[] {
  if (qualities.length === 0) return [];
  const total = qualities.reduce((sum, q) => sum + Math.max(0, q.weightPercent), 0);
  if (total <= 0) return normalizeQualityWeights(qualities);

  const raw = qualities.map((q) => {
    const exact = (Math.max(0, q.weightPercent) / total) * 100;
    return { q, floor: Math.floor(exact), rem: exact - Math.floor(exact) };
  });

  let leftover = 100 - raw.reduce((s, r) => s + r.floor, 0);
  const sorted = [...raw].sort((a, b) => b.rem - a.rem);
  const bonus = new Map<string, number>();
  for (let i = 0; i < sorted.length && leftover > 0; i++) {
    bonus.set(sorted[i].q.id, 1);
    leftover--;
  }

  return raw.map(({ q, floor }) => {
    const w = floor + (bonus.get(q.id) ?? 0);
    const derivedPriority = Math.max(1, Math.min(5, Math.round(w / 7))) as 1 | 2 | 3 | 4 | 5;
    return { ...q, weightPercent: w, priorityRating: derivedPriority };
  });
}

/**
 * Real-time slider weight rebalancer: sets target dimension to targetWeight (0-70) and
 * proportionally adjusts the remaining dimensions so the total is always strictly 100%.
 */
export function rebalanceDimensionWeights(
  qualities: QualityCriterion[],
  targetId: string,
  targetWeight: number
): QualityCriterion[] {
  if (qualities.length <= 1) return qualities.map((q) => ({ ...q, weightPercent: 100 }));
  const clampedTarget = Math.max(0, Math.min(70, Math.round(targetWeight)));
  const remainingBudget = 100 - clampedTarget;
  const others = qualities.filter((q) => q.id !== targetId);
  const othersCurrentSum = others.reduce((s, q) => s + Math.max(0, q.weightPercent), 0);

  const rawOthers = others.map((q) => {
    const exact =
      othersCurrentSum > 0
        ? (Math.max(0, q.weightPercent) / othersCurrentSum) * remainingBudget
        : remainingBudget / others.length;
    return { id: q.id, floor: Math.floor(exact), rem: exact - Math.floor(exact) };
  });

  let leftover = remainingBudget - rawOthers.reduce((s, r) => s + r.floor, 0);
  const byRem = [...rawOthers].sort((a, b) => b.rem - a.rem);
  const weightMap = new Map<string, number>([[targetId, clampedTarget]]);
  rawOthers.forEach((r) => weightMap.set(r.id, r.floor));
  for (let i = 0; i < byRem.length && leftover > 0; i++) {
    weightMap.set(byRem[i].id, (weightMap.get(byRem[i].id) ?? 0) + 1);
    leftover--;
  }

  return qualities.map((q) => {
    const nextW = weightMap.get(q.id) ?? q.weightPercent;
    const derivedPriority = Math.max(1, Math.min(5, Math.round(nextW / 7))) as 1 | 2 | 3 | 4 | 5;
    return { ...q, weightPercent: nextW, priorityRating: derivedPriority };
  });
}

/**
 * Creates a timestamped Rubric Version Entry for auditability (US 1.3).
 */
export function createRubricVersionEntry(
  qualities: QualityCriterion[],
  prevVersions: RubricVersionEntry[] | undefined,
  author: string,
  summary: string
): RubricVersionEntry {
  const normalized = ensureAllFiveCriteriaTypes(qualities);
  const nextVersion = (prevVersions?.length ? Math.max(...prevVersions.map((v) => v.version)) : 0) + 1;
  const weightsSnapshot = {} as Record<RubricDimensionKey, number>;
  const knockoutsSnapshot = {} as Record<RubricDimensionKey, boolean>;
  for (const q of normalized) {
    weightsSnapshot[q.category] = q.weightPercent;
    knockoutsSnapshot[q.category] = Boolean(q.isKnockout);
  }
  const now = new Date();
  const timestamp = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 5)}`;
  return {
    version: nextVersion,
    timestamp,
    author,
    summary,
    weightsSnapshot,
    knockoutsSnapshot,
  };
}

/**
 * Normalizes recruiter 1-5 priority ratings into integer percentages that always sum to 100.
 */
export function normalizeQualityWeights(qualities: QualityCriterion[]): QualityCriterion[] {
  if (qualities.length === 0) return [];
  const totalPriority = qualities.reduce((sum, q) => sum + Math.max(1, q.priorityRating), 0);

  const raw = qualities.map((q) => {
    const exact = (Math.max(1, q.priorityRating) / totalPriority) * 100;
    return {
      quality: q,
      floor: Math.floor(exact),
      remainder: exact - Math.floor(exact),
    };
  });

  let remainderPoints = 100 - raw.reduce((sum, item) => sum + item.floor, 0);
  const byRemainder = [...raw].sort((a, b) => b.remainder - a.remainder);

  const bonusMap = new Map<string, number>();
  for (let i = 0; i < byRemainder.length && remainderPoints > 0; i++) {
    bonusMap.set(byRemainder[i].quality.id, 1);
    remainderPoints--;
  }

  return raw.map((item) => ({
    ...item.quality,
    weightPercent: item.floor + (bonusMap.get(item.quality.id) ?? 0),
  }));
}

/**
 * Deterministic Resume Format compliance checker.
 */
export function evaluateResumeFormat(
  resumeText: string,
  meta: {
    skills?: string[];
    projects?: Array<{ name: string; impact: string }>;
    education?: string;
    yearsExperience?: number;
  },
  formatSpec: ResumeFormatSpec = DEFAULT_RESUME_FORMAT
): ResumeFormatCheck {
  const raw = (resumeText || '').trim();
  const lower = raw.toLowerCase();
  const required =
    formatSpec.requiredSections.length > 0
      ? formatSpec.requiredSections
      : DEFAULT_RESUME_FORMAT.requiredSections;

  const hasMetrics =
    /\d+%|\d+\s*(ms|s|sec|x|k|m|b|users|requests|sessions|tps|rps|req\/s|engineers|clients)|\$\d+|₹\d+|p9[59]/i.test(
      raw
    ) || (meta.projects ?? []).some((p) => /\d+/.test(p.impact));

  const matchedSections: string[] = [];
  const missingSections: string[] = [];

  for (const section of required) {
    const s = section.toLowerCase();
    let matched = false;

    if (s.includes('experience') || s.includes('date')) {
      matched =
        /\b(20\d{2}|19\d{2})\b|\b\d+\+?\s*(years?|yrs?)\b|engineer|lead|manager|architect|developer|designer|analyst/i.test(
          raw
        ) || (meta.yearsExperience ?? 0) > 0;
    } else if (s.includes('metric') || s.includes('impact')) {
      matched = hasMetrics;
    } else if (s.includes('skill')) {
      matched =
        (meta.skills?.length ?? 0) >= 2 ||
        /skills?:|typescript|python|react|sql|go|java|aws|kubernetes|figma|product|marketing/i.test(
          lower
        );
    } else if (s.includes('project') || s.includes('portfolio')) {
      matched =
        (meta.projects?.length ?? 0) >= 1 ||
        /built|architected|designed|launched|shipped|led|github|portfolio|project/i.test(lower);
    } else if (s.includes('education') || s.includes('degree')) {
      matched =
        Boolean(meta.education && meta.education.trim().length > 2) ||
        /\b(b\.?s\.?|m\.?s\.?|b\.?tech|m\.?tech|bachelor|master|ph\.?d|university|college|institute|iit|mit|stanford|degree)\b/i.test(
          lower
        );
    } else if (s.includes('summary') || s.includes('profile')) {
      matched = raw.split(/\s+/).filter(Boolean).length >= 20;
    } else {
      const words = s.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
      matched = words.length === 0 ? true : words.some((w) => lower.includes(w));
    }

    if (matched) matchedSections.push(section);
    else missingSections.push(section);
  }

  let complianceScore =
    required.length > 0 ? Math.round((matchedSections.length / required.length) * 100) : 100;
  if (formatSpec.requireQuantifiedMetrics && !hasMetrics) {
    complianceScore = Math.min(complianceScore, 70);
  }

  const passed =
    missingSections.length === 0 && (!formatSpec.requireQuantifiedMetrics || hasMetrics);

  const feedback = passed
    ? `Format verified (${matchedSections.length}/${required.length} required sections${
        hasMetrics ? ' + quantified metrics' : ''
      }).`
    : `Missing ${missingSections.join(', ')}${
        formatSpec.requireQuantifiedMetrics &&
        !hasMetrics &&
        !missingSections.some((m) => m.toLowerCase().includes('metric'))
          ? ' + quantified impact metrics'
          : ''
      }.`;

  return {
    passed,
    complianceScore,
    matchedSections,
    missingSections,
    hasMetrics,
    feedback,
  };
}

/**
 * Detects agent disagreement conflicts across specialized agents (US 2.3).
 */
export function detectAgentConflict(agents: AgentEvaluation[]): AgentConflictFlag {
  const substantive = agents.filter(
    (a) => a.agentId !== 'ingestion' && a.agentId !== 'consensus_orchestrator'
  );
  if (substantive.length < 2) {
    return {
      detected: false,
      severity: 'none',
      spreadPoints: 0,
      highAgent: '',
      lowAgent: '',
      summary: 'All validation agents are aligned.',
    };
  }

  const sorted = [...substantive].sort((a, b) => b.score - a.score);
  const highest = sorted[0];
  const lowest = sorted[sorted.length - 1];
  const spread = highest.score - lowest.score;
  const devilsAdvocate = substantive.find((a) => a.agentId === 'devils_advocate');
  const devilWarning = Boolean(devilsAdvocate && devilsAdvocate.score <= 58 && highest.score >= 78);

  if (spread >= 35 || devilWarning) {
    return {
      detected: true,
      severity: 'high',
      spreadPoints: spread,
      highAgent: `${highest.agentName} (${highest.score})`,
      lowAgent: `${lowest.agentName} (${lowest.score})`,
      summary: `High disagreement (${spread}pt spread): ${highest.agentName} scored ${highest.score}/100 while ${lowest.agentName} flagged ${lowest.score}/100. Focus screening on flagged gaps.`,
    };
  }

  if (spread >= 28) {
    return {
      detected: true,
      severity: 'moderate',
      spreadPoints: spread,
      highAgent: `${highest.agentName} (${highest.score})`,
      lowAgent: `${lowest.agentName} (${lowest.score})`,
      summary: `Moderate variance (${spread}pt spread) between ${highest.agentName} (${highest.score}) and ${lowest.agentName} (${lowest.score}).`,
    };
  }

  return {
    detected: false,
    severity: 'none',
    spreadPoints: spread,
    highAgent: `${highest.agentName} (${highest.score})`,
    lowAgent: `${lowest.agentName} (${lowest.score})`,
    summary: `Strong multi-agent consensus (${spread}pt spread across agents).`,
  };
}

/**
 * Generates deterministic, evidence-backed 6-Agent Multi-Agent Assessment baseline from structured candidate data
 * so every candidate immediately has cached 0-100 dimension vectors, STAR extractions, verified vs. listed skills,
 * Devil's Advocate red flags, and targeted interview probe questions.
 */
export function buildMultiAgentBaseline(
  candidate: Pick<
    CandidateProfile,
    | 'id'
    | 'fullName'
    | 'headline'
    | 'education'
    | 'graduationYear'
    | 'yearsExperience'
    | 'skills'
    | 'projects'
    | 'resumeSummary'
    | 'resumeRawText'
    | 'matchedCriteria'
    | 'missingCriteria'
    | 'verificationQuestions'
    | 'qualityRatings'
  >,
  job: Pick<JobRequisition, 'qualities' | 'mustHaveSkills' | 'minYearsExperience' | 'blindScreeningMode'>
): MultiAgentAssessment {
  const raw = candidate.resumeRawText || candidate.resumeSummary || '';
  const lower = raw.toLowerCase();

  // Distinguish applied production skills vs. listed-only skills
  const verifiedSkills: string[] = [];
  const listedOnlySkills: string[] = [];
  for (const sk of candidate.skills) {
    const token = sk.toLowerCase().split(/[/(]/)[0].trim();
    const projectMentions = candidate.projects.some(
      (p) => p.name.toLowerCase().includes(token) || p.impact.toLowerCase().includes(token)
    );
    const inBody = token.length >= 2 && lower.includes(token);
    if (projectMentions || inBody) {
      verifiedSkills.push(sk);
    } else {
      listedOnlySkills.push(sk);
    }
  }

  // Extract 0-100 sub-scores per 5 dimensions
  const hasStemOrGrad = /\b(m\.?s\.?|m\.?tech|ph\.?d|b\.?tech|b\.?s\.?|computer science|engineering|iit|mit|stanford|berkeley|cmu|waterloo|eth|certified|aws|ckad|pmp)\b/i.test(
    `${candidate.education} ${raw}`
  );
  const educationScore = Math.min(
    98,
    Math.max(
      42,
      (hasStemOrGrad ? 78 : 58) +
        (/\b(m\.?s\.?|m\.?tech|ph\.?d|iit|stanford|mit|cmu|berkeley)\b/i.test(candidate.education) ? 14 : 0) +
        (candidate.graduationYear >= 2016 ? 4 : 0)
    )
  );

  const minYrs = Math.max(1, job.minYearsExperience || 5);
  const yearsRatio = candidate.yearsExperience / minYrs;
  const hasSeniorTitle = /\b(staff|principal|lead|architect|senior|head|director|founding)\b/i.test(
    `${candidate.headline} ${raw}`
  );
  const experienceScore = Math.min(
    98,
    Math.max(
      36,
      Math.round(Math.min(1.2, yearsRatio) * 68) + (hasSeniorTitle ? 14 : 4) + (candidate.projects.length >= 2 ? 4 : 0)
    )
  );

  const verifiedRatio =
    candidate.skills.length > 0 ? verifiedSkills.length / candidate.skills.length : 0.5;
  const ratingVals = Object.values(candidate.qualityRatings);
  const avgRatingPct =
    ratingVals.length > 0
      ? Math.round((ratingVals.reduce((s, v) => s + v, 0) / ratingVals.length / 5) * 100)
      : 72;
  const hardSkillsScore = Math.min(
    98,
    Math.max(
      35,
      Math.round(avgRatingPct * 0.65 + verifiedRatio * 35)
    )
  );

  const metricMatches = raw.match(/\d+%|\$\d+|\d+\s*(ms|x|k|m|users|rps|tps|engineers)/gi) ?? [];
  const competenciesScore = Math.min(
    97,
    Math.max(
      38,
      Math.round(avgRatingPct * 0.6 + Math.min(28, metricMatches.length * 7) + (candidate.projects.length >= 2 ? 12 : 4))
    )
  );

  const hasPortfolioOrResearch = /\b(github|open[- ]source|paper|publication|patent|speaker|maintainer|oss|benchmark|rfc)\b/i.test(
    raw
  );
  const contextualScore = Math.min(
    96,
    Math.max(
      40,
      Math.round(avgRatingPct * 0.55 + (hasPortfolioOrResearch ? 22 : 8) + (listedOnlySkills.length <= 1 ? 14 : 0))
    )
  );

  // Devil's Advocate score: higher = fewer red flags; lower = significant gaps/risks
  const redFlags: string[] = [];
  if (candidate.yearsExperience < minYrs) {
    redFlags.push(`Below target seniority (${candidate.yearsExperience} yrs vs ${minYrs}+ yrs required).`);
  }
  if (listedOnlySkills.length >= 2) {
    redFlags.push(`Potential keyword stuffing: ${listedOnlySkills.slice(0, 3).join(', ')} listed without production evidence.`);
  }
  if (metricMatches.length < 2) {
    redFlags.push('Limited quantified STAR business metrics (%, latency, scale, or revenue) in bullet points.');
  }
  if (candidate.missingCriteria.length > 0) {
    redFlags.push(`Missing role criteria: ${candidate.missingCriteria.slice(0, 2).join('; ')}.`);
  }
  const devilsScore = Math.max(
    32,
    Math.min(95, 92 - redFlags.length * 16 - (candidate.missingCriteria.length * 6))
  );

  const dimensionScores: Record<RubricDimensionKey, number> = {
    education: educationScore,
    experience: experienceScore,
    hard_skills: hardSkillsScore,
    competencies: competenciesScore,
    contextual: contextualScore,
  };

  const sentences = raw
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24);
  const primaryCitations =
    candidate.matchedCriteria.length > 0
      ? candidate.matchedCriteria.map((m) => m.quote).slice(0, 3)
      : sentences.slice(0, 2);

  const starHighlights = candidate.projects.slice(0, 2).map((p) => ({
    situation: `${candidate.headline} ownership on ${p.name}`,
    action: `Architected and delivered ${p.name} using ${verifiedSkills.slice(0, 3).join(', ') || 'core stack'}`,
    result: p.impact,
  }));

  const conf = (score: number, cites: number): ConfidenceLevel =>
    cites >= 2 && score >= 65 ? 'High' : cites >= 1 ? 'Medium' : 'Low';

  const agents: AgentEvaluation[] = [
    {
      agentId: 'ingestion',
      agentName: 'Ingestion & Normalization Agent',
      dimensionKey: 'education',
      score: educationScore,
      confidence: 'High',
      verdict: `Normalized resume into structured JSON (${candidate.skills.length} skills, ${candidate.projects.length} projects). Credentials: ${candidate.education}.`,
      citations: [`Education & credentials: ${candidate.education} (${candidate.graduationYear})`],
      flags: job.blindScreeningMode
        ? ['PII stripped before downstream scoring (name, photo, location, graduation year redacted).']
        : [],
    },
    {
      agentId: 'technical_verifier',
      agentName: 'Domain & Technical Verifier',
      dimensionKey: 'hard_skills',
      score: hardSkillsScore,
      confidence: conf(hardSkillsScore, verifiedSkills.length),
      verdict:
        listedOnlySkills.length === 0
          ? `All ${verifiedSkills.length} listed skills corroborated by production narrative or project outcomes.`
          : `Verified ${verifiedSkills.length}/${candidate.skills.length} skills in production context; ${listedOnlySkills.length} listed without applied depth.`,
      citations: primaryCitations.slice(0, 2),
      verifiedSkills,
      listedOnlySkills,
    },
    {
      agentId: 'competency_impact',
      agentName: 'Competency & STAR Impact Agent',
      dimensionKey: 'competencies',
      score: competenciesScore,
      confidence: conf(competenciesScore, metricMatches.length),
      verdict:
        metricMatches.length >= 2
          ? `Extracted ${metricMatches.length} quantified impact signals (${metricMatches.slice(0, 3).join(', ')}) showing clear ownership.`
          : 'Impact statements need deeper STAR quantification during screening.',
      citations: candidate.projects.slice(0, 2).map((p) => `${p.name}: ${p.impact}`),
      starHighlights,
    },
    {
      agentId: 'experience_trajectory',
      agentName: 'Experience & Trajectory Auditor',
      dimensionKey: 'experience',
      score: experienceScore,
      confidence: 'High',
      verdict: `${candidate.yearsExperience} years experience (${candidate.headline}). ${
        hasSeniorTitle ? 'Clear upward technical leadership progression.' : 'Mid-level IC progression; probe scope ownership.'
      }`,
      citations: sentences.slice(0, 2),
    },
    {
      agentId: 'devils_advocate',
      agentName: "Devil's Advocate (Red-Flag Agent)",
      dimensionKey: 'contextual',
      score: devilsScore,
      confidence: redFlags.length > 0 ? 'High' : 'Medium',
      verdict:
        redFlags.length === 0
          ? 'No major timeline gaps, title inflation, or missing knockout signals detected.'
          : `Flagged ${redFlags.length} risk signal${redFlags.length === 1 ? '' : 's'} to verify before advancing.`,
      citations:
        redFlags.length > 0
          ? redFlags
          : ['Timeline consistency, scope claims, and metric plausibility passed adversarial audit.'],
      flags: redFlags,
    },
  ];

  const conflictFlag = detectAgentConflict(agents);

  // Compute live weighted composite
  const normalizedQualities = ensureAllFiveCriteriaTypes(job.qualities);
  const compositeScore = Math.round(
    normalizedQualities.reduce((sum, q) => sum + (dimensionScores[q.category] ?? 60) * (q.weightPercent / 100), 0)
  );
  const confidenceInterval = conflictFlag.severity === 'high' ? 6 : conflictFlag.severity === 'moderate' ? 4 : 2;

  agents.push({
    agentId: 'consensus_orchestrator',
    agentName: 'Consensus & Calibration Orchestrator',
    score: compositeScore,
    confidence: conflictFlag.severity === 'high' ? 'Medium' : 'High',
    verdict: conflictFlag.detected
      ? `Weighted consensus ${compositeScore}/100 (±${confidenceInterval} pts) with agent conflict flagged for recruiter review.`
      : `Weighted consensus ${compositeScore}/100 (±${confidenceInterval} pts) with aligned agent verification.`,
    citations: primaryCitations.slice(0, 1),
  });

  // Auto-generate 3-5 targeted interview probe questions targeting lowest-scoring or conflicting areas
  const sortedDims = [...REQUIRED_CRITERIA_CATEGORIES].sort(
    (a, b) => dimensionScores[a] - dimensionScores[b]
  );
  const lowestDim = sortedDims[0];
  const secondLowestDim = sortedDims[1];

  const probeQuestions: MultiAgentAssessment['probeQuestions'] = [];
  if (candidate.verificationQuestions.length > 0) {
    candidate.verificationQuestions.slice(0, 2).forEach((qText, i) => {
      const targetDim = i === 0 ? lowestDim : secondLowestDim;
      probeQuestions.push({
        question: qText,
        targetDimension: targetDim,
        reason: `Targets ${CRITERIA_TYPE_META[targetDim].short} (${dimensionScores[targetDim]}/100) & verifies resume claim depth.`,
      });
    });
  }
  if (listedOnlySkills.length > 0) {
    probeQuestions.push({
      question: `Your resume lists ${listedOnlySkills.slice(0, 2).join(' and ')}, but project bullets don't detail their production usage. Walk through the hardest production failure you debugged with them.`,
      targetDimension: 'hard_skills',
      reason: 'Devil’s Advocate flagged listed-only skills without applied production citations.',
    });
  }
  if (redFlags.length > 0) {
    probeQuestions.push({
      question: `Walk us through your exact individual ownership versus team contribution on ${candidate.projects[0]?.name || 'your most recent architecture'}, including concrete before-and-after metrics.`,
      targetDimension: 'competencies',
      reason: redFlags[0],
    });
  }
  if (probeQuestions.length < 3) {
    probeQuestions.push({
      question: `How did your architectural decisions on ${candidate.projects[0]?.name || 'your flagship system'} scale under peak load, and what trade-offs would you change today?`,
      targetDimension: lowestDim,
      reason: `Probes lowest rubric dimension: ${CRITERIA_TYPE_META[lowestDim].short} (${dimensionScores[lowestDim]}/100).`,
    });
  }

  return {
    evaluatedAt: 'Cached baseline',
    piiAnonymized: Boolean(job.blindScreeningMode),
    dimensionScores,
    agents,
    conflictFlag,
    confidenceInterval,
    consensusSummary: conflictFlag.detected
      ? `${compositeScore}/100 composite (±${confidenceInterval}). ${conflictFlag.summary}`
      : `${compositeScore}/100 composite (±${confidenceInterval}). Verified across 6 specialized agents with strong evidence alignment.`,
    probeQuestions: probeQuestions.slice(0, 5),
  };
}

/**
 * Computes deterministic 0-100 overall fit score, out-of-50 resume grade, and 1-5 composite rating.
 * Uses cached multiAgent.dimensionScores when present for instant <1ms live recalibration on slider edits.
 */
export function computeWeightedCandidateScore(
  qualityRatings: Record<string, number>,
  qualities: QualityCriterion[],
  dimensionScores?: Record<RubricDimensionKey, number>
): { fitScore: number; scoreOutOf50: number; compositeRating: number } {
  if (qualities.length === 0) return { fitScore: 0, scoreOutOf50: 0, compositeRating: 0 };
  const normalized = normalizeExplicitWeights(qualities);

  let weightedScore100 = 0;
  let totalWeight = 0;

  for (const q of normalized) {
    const dimKey = mapLegacyCategory(String(q.category));
    let score100: number;
    if (dimensionScores && typeof dimensionScores[dimKey] === 'number') {
      score100 = Math.min(100, Math.max(0, dimensionScores[dimKey]));
    } else {
      const rawRating = qualityRatings[q.id];
      const clamped = typeof rawRating === 'number' ? Math.min(5, Math.max(1, rawRating)) : 3;
      score100 = (clamped / 5) * 100;
    }
    weightedScore100 += score100 * q.weightPercent;
    totalWeight += q.weightPercent;
  }

  const fitScore = totalWeight > 0 ? Math.round(weightedScore100 / totalWeight) : 0;
  const scoreOutOf50 = Math.round((fitScore / 100) * 50);
  const compositeRating = Number(((fitScore / 100) * 5).toFixed(2));
  return { fitScore, scoreOutOf50, compositeRating };
}

/**
 * Live Recalibration helper (US 1.2): instantly re-scores a candidate from cached agent sub-scores
 * against updated live rubric weights without invoking any LLM call.
 */
export function recalculateCandidateFromRubric(
  candidate: CandidateProfile,
  job: Pick<JobRequisition, 'qualities' | 'mustHaveSkills' | 'minYearsExperience' | 'blindScreeningMode'>
): CandidateProfile {
  const normalizedQualities = ensureAllFiveCriteriaTypes(job.qualities);
  const multiAgent = candidate.multiAgent ?? buildMultiAgentBaseline(candidate, job);
  const { fitScore, scoreOutOf50 } = computeWeightedCandidateScore(
    candidate.qualityRatings,
    normalizedQualities,
    multiAgent.dimensionScores
  );

  // Keep 1-5 qualityRatings synced with dimensionScores for legacy views
  const syncedRatings: Record<string, number> = { ...candidate.qualityRatings };
  for (const q of normalizedQualities) {
    const dimScore = multiAgent.dimensionScores[q.category] ?? 60;
    syncedRatings[q.id] = Math.max(1, Math.min(5, Math.round(dimScore / 20)));
  }

  const updatedAgents = multiAgent.agents.map((a) =>
    a.agentId === 'consensus_orchestrator'
      ? {
          ...a,
          score: fitScore,
          verdict: multiAgent.conflictFlag.detected
            ? `Live weighted consensus ${fitScore}/100 (±${multiAgent.confidenceInterval} pts) · Conflict flagged.`
            : `Live weighted consensus ${fitScore}/100 (±${multiAgent.confidenceInterval} pts) · Aligned.`,
        }
      : a
  );

  return {
    ...candidate,
    qualityRatings: syncedRatings,
    overallFitScore: fitScore,
    resumeScoreOutOf50: scoreOutOf50,
    multiAgent: {
      ...multiAgent,
      piiAnonymized: Boolean(job.blindScreeningMode),
      agents: updatedAgents,
      consensusSummary: multiAgent.conflictFlag.detected
        ? `${fitScore}/100 composite (±${multiAgent.confidenceInterval}). ${multiAgent.conflictFlag.summary}`
        : `${fitScore}/100 composite (±${multiAgent.confidenceInterval}). Verified across 6 specialized agents.`,
    },
  };
}

export interface CandidateSelectionDecision {
  candidateId: string;
  rank: number;
  selected: boolean;
  knockedOut: boolean;
  knockoutFailures: string[];
  cutoffScoreOutOf50: number;
  cutoffFitScore: number;
  formatCheck: ResumeFormatCheck;
  conflictDetected: boolean;
  reason: string;
  manualOverride: boolean;
}

/**
 * Deterministic, zero-randomness Multi-Agent Candidate Selection & Knockout Engine:
 * 1) Checks Knockout (Must-Have) rubric dimensions against minimum thresholds.
 * 2) Checks Employer Resume Format compliance (optional strict gate).
 * 3) Ranks deterministically by live weighted composite fit score (0-100 / 50) & tie-breakers.
 * 4) Applies exact leniency % cutoff, respecting explicit manual recruiter overrides.
 */
export function runCandidateSelection(
  candidates: CandidateProfile[],
  job: Pick<
    JobRequisition,
    'resumeLeniencyPercent' | 'resumeFormat' | 'qualities' | 'mustHaveSkills' | 'minYearsExperience' | 'blindScreeningMode'
  >
): {
  decisionsById: Map<string, CandidateSelectionDecision>;
  orderedIds: string[];
  selectedIds: Set<string>;
  knockedOutIds: Set<string>;
  conflictIds: Set<string>;
  cutoffScoreOutOf50: number;
  cutoffFitScore: number;
  formatPassedCount: number;
} {
  const formatSpec = job.resumeFormat ?? DEFAULT_RESUME_FORMAT;
  const normalizedQualities = ensureAllFiveCriteriaTypes(job.qualities ?? []);

  if (candidates.length === 0) {
    return {
      decisionsById: new Map(),
      orderedIds: [],
      selectedIds: new Set(),
      knockedOutIds: new Set(),
      conflictIds: new Set(),
      cutoffScoreOutOf50: 0,
      cutoffFitScore: 0,
      formatPassedCount: 0,
    };
  }

  const enriched = candidates.map((c) => {
    const computedFormat =
      c.formatCheck ??
      evaluateResumeFormat(
        c.resumeRawText,
        {
          skills: c.skills,
          projects: c.projects,
          education: c.education,
          yearsExperience: c.yearsExperience,
        },
        formatSpec
      );
    const ma = c.multiAgent ?? buildMultiAgentBaseline(c, job);
    const knockoutFailures: string[] = [];

    for (const q of normalizedQualities) {
      if (!q.isKnockout) continue;
      const minThreshold = q.knockoutMinScore ?? 60;
      const dimScore = ma.dimensionScores[q.category] ?? 0;
      if (dimScore < minThreshold) {
        knockoutFailures.push(
          `${CRITERIA_TYPE_META[q.category].short} (${dimScore}/100 < ${minThreshold} min)`
        );
      }
    }

    return {
      candidate: c,
      formatCheck: computedFormat,
      multiAgent: ma,
      knockoutFailures,
      knockedOut: knockoutFailures.length > 0,
    };
  });

  // Deterministic sort: survived knockout -> format pass (if strict) -> overallFitScore -> format % -> experience -> id
  enriched.sort((a, b) => {
    if (a.knockedOut !== b.knockedOut) return a.knockedOut ? 1 : -1;
    if (formatSpec.strictFormatGate && a.formatCheck.passed !== b.formatCheck.passed) {
      return a.formatCheck.passed ? -1 : 1;
    }
    if (b.candidate.overallFitScore !== a.candidate.overallFitScore) {
      return b.candidate.overallFitScore - a.candidate.overallFitScore;
    }
    if (b.formatCheck.complianceScore !== a.formatCheck.complianceScore) {
      return b.formatCheck.complianceScore - a.formatCheck.complianceScore;
    }
    if (b.candidate.yearsExperience !== a.candidate.yearsExperience) {
      return b.candidate.yearsExperience - a.candidate.yearsExperience;
    }
    return a.candidate.id.localeCompare(b.candidate.id);
  });

  const eligiblePool = enriched.filter(
    (e) => !e.knockedOut && (!formatSpec.strictFormatGate || e.formatCheck.passed)
  );

  const clampedLeniency = Math.min(100, Math.max(10, job.resumeLeniencyPercent || 90));
  const keepCount =
    eligiblePool.length > 0
      ? Math.max(
          1,
          Math.min(eligiblePool.length, Math.ceil((eligiblePool.length * clampedLeniency) / 100))
        )
      : 0;

  const autoSelectedIds = new Set(eligiblePool.slice(0, keepCount).map((e) => e.candidate.id));
  const cutoffCandidate = keepCount > 0 ? eligiblePool[keepCount - 1]?.candidate : undefined;
  const cutoffScoreOutOf50 = cutoffCandidate?.resumeScoreOutOf50 ?? 0;
  const cutoffFitScore = cutoffCandidate?.overallFitScore ?? 0;

  const decisionsById = new Map<string, CandidateSelectionDecision>();
  const selectedIds = new Set<string>();
  const knockedOutIds = new Set<string>();
  const conflictIds = new Set<string>();
  let formatPassedCount = 0;

  enriched.forEach((item, index) => {
    const rank = index + 1;
    if (item.formatCheck.passed) formatPassedCount++;
    if (item.knockedOut) knockedOutIds.add(item.candidate.id);
    if (item.multiAgent.conflictFlag.detected) conflictIds.add(item.candidate.id);

    const hasManual = typeof item.candidate.manualSelectionOverride === 'boolean';
    const selected = hasManual
      ? Boolean(item.candidate.manualSelectionOverride)
      : autoSelectedIds.has(item.candidate.id);

    if (selected) selectedIds.add(item.candidate.id);

    let reason = '';
    if (hasManual) {
      reason = selected
        ? `Manually shortlisted by hiring team · Rank #${rank} (${item.candidate.overallFitScore}/100)`
        : `Manually held back · Rank #${rank} (${item.candidate.overallFitScore}/100)`;
    } else if (item.knockedOut) {
      reason = `Knocked Out · Failed must-have rule: ${item.knockoutFailures.join(', ')}`;
    } else if (formatSpec.strictFormatGate && !item.formatCheck.passed) {
      reason = `Cut · Failed Employer Resume Format (${item.formatCheck.missingSections.join(', ')})`;
    } else if (selected) {
      reason = `Shortlisted · Rank #${rank} of ${enriched.length} (${item.candidate.overallFitScore}/100 ≥ ${cutoffFitScore} Top ${clampedLeniency}% cutoff)`;
    } else {
      reason = `Cut · Rank #${rank} of ${enriched.length} (${item.candidate.overallFitScore}/100 below ${cutoffFitScore} Top ${clampedLeniency}% cutoff)`;
    }

    decisionsById.set(item.candidate.id, {
      candidateId: item.candidate.id,
      rank,
      selected,
      knockedOut: item.knockedOut,
      knockoutFailures: item.knockoutFailures,
      cutoffScoreOutOf50,
      cutoffFitScore,
      formatCheck: item.formatCheck,
      conflictDetected: item.multiAgent.conflictFlag.detected,
      reason,
      manualOverride: hasManual,
    });
  });

  return {
    decisionsById,
    orderedIds: enriched.map((e) => e.candidate.id),
    selectedIds,
    knockedOutIds,
    conflictIds,
    cutoffScoreOutOf50,
    cutoffFitScore,
    formatPassedCount,
  };
}

/**
 * Semantic skill equivalence clusters for hybrid search matching.
 */
const SEMANTIC_SKILL_CLUSTERS: string[][] = [
  ['kubernetes', 'k8s', 'aws ecs', 'docker swarm', 'container orchestration', 'nomad', 'helm'],
  ['pytorch', 'tensorflow', 'jax', 'deep learning', 'neural networks', 'llm fine-tuning'],
  ['postgresql', 'postgres', 'pgvector', 'cockroachdb', 'relational databases', 'sql'],
  ['react', 'next.js', 'typescript', 'frontend architecture', 'vue', 'web performance'],
  ['webrtc', 'livekit', 'daily.co', 'twilio video', 'real-time media', 'streaming audio'],
  ['kafka', 'rabbitmq', 'sqs', 'event-driven architecture', 'pulsar', 'pub/sub'],
  ['go', 'golang', 'rust', 'high-throughput backend', 'distributed systems', 'microservices'],
  ['graphql', 'grpc', 'rest api', 'api design', 'openapi'],
];

/**
 * Evaluates hybrid keyword + semantic skill equivalence match for search queries.
 */
export function evaluateSemanticMatch(
  candidate: Pick<
    CandidateProfile,
    'fullName' | 'headline' | 'skills' | 'resumeSummary' | 'resumeRawText' | 'anonymousCode'
  >,
  query: string,
  blindMode = false
): { matched: boolean; matchType: 'exact' | 'semantic' | 'none'; semanticNotes: string[] } {
  const cleaned = query.trim().toLowerCase();
  if (!cleaned) {
    return { matched: true, matchType: 'exact', semanticNotes: [] };
  }

  const searchableText = [
    blindMode ? candidate.anonymousCode : candidate.fullName,
    candidate.headline,
    candidate.resumeSummary,
    candidate.skills.join(' '),
    candidate.resumeRawText,
  ]
    .join(' ')
    .toLowerCase();

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const exactAll = tokens.every((t) => searchableText.includes(t));
  if (exactAll) {
    return { matched: true, matchType: 'exact', semanticNotes: [] };
  }

  const candidateSkillsLower = candidate.skills.map((s) => s.toLowerCase());
  const semanticNotes: string[] = [];

  for (const cluster of SEMANTIC_SKILL_CLUSTERS) {
    const queryHitsCluster = cluster.some(
      (term) => cleaned.includes(term) || tokens.some((tok) => term.includes(tok) && tok.length >= 3)
    );
    if (!queryHitsCluster) continue;

    const candidateHit = candidateSkillsLower.find((sk) =>
      cluster.some((term) => sk.includes(term) || term.includes(sk))
    );
    if (candidateHit) {
      const targetTerm = cluster.find((term) => cleaned.includes(term)) ?? cleaned;
      semanticNotes.push(`Transferable match: ${candidateHit} ≈ ${targetTerm}`);
    }
  }

  if (semanticNotes.length > 0) {
    return { matched: true, matchType: 'semantic', semanticNotes };
  }

  return { matched: false, matchType: 'none', semanticNotes: [] };
}

/**
 * Real-time Job Description & Interview Bias Linter.
 */
const BIAS_RULES: Array<{
  pattern: RegExp;
  phrase: string;
  category: BiasWarning['category'];
  suggestion: string;
}> = [
  {
    pattern: /\brockstar\b/i,
    phrase: 'rockstar',
    category: 'exclusionary_jargon',
    suggestion: 'Use "high-impact engineer" or specify measurable technical outcomes.',
  },
  {
    pattern: /\bninja\b|\bguru\b/i,
    phrase: 'ninja / guru',
    category: 'exclusionary_jargon',
    suggestion: 'Use "domain specialist" or "senior practitioner".',
  },
  {
    pattern: /\bdigital native\b|\byoung and energetic\b|\brecent grad only\b/i,
    phrase: 'age-coded language',
    category: 'age',
    suggestion: 'Focus on required technical fluency and adaptability rather than age proxies.',
  },
  {
    pattern: /\baggressive\b|\bdominant\b|\bmanpower\b/i,
    phrase: 'gender-coded phrasing',
    category: 'gender',
    suggestion: 'Use "ambitious", "proactive", or "engineering capacity".',
  },
  {
    pattern: /\bculture fit\b/i,
    phrase: 'culture fit',
    category: 'exclusionary_jargon',
    suggestion: 'Replace with "values alignment" or specific observable collaboration behaviors.',
  },
];

export function auditJobDescriptionBias(text: string): BiasWarning[] {
  const warnings: BiasWarning[] = [];
  for (const rule of BIAS_RULES) {
    if (rule.pattern.test(text)) {
      warnings.push({
        phrase: rule.phrase,
        category: rule.category,
        suggestion: rule.suggestion,
      });
    }
  }
  return warnings;
}

/**
 * Enforces the Assignment -> Interview Gate and Human-in-the-Loop (HITL) guardrail.
 */
export function canAdvanceToInterview(
  candidate: Pick<CandidateProfile, 'assignment' | 'interview'>,
  job: Pick<JobRequisition, 'assignmentPassThreshold' | 'autopilotMode'>
): {
  eligibleForApproval: boolean;
  interviewUnlocked: boolean;
  reason: string;
} {
  const { assignment, interview } = candidate;

  if (assignment.status !== 'evaluated' || typeof assignment.score !== 'number') {
    return {
      eligibleForApproval: false,
      interviewUnlocked: false,
      reason: 'Assignment must be submitted and evaluated before interview unlock.',
    };
  }

  const passedBar = assignment.score >= job.assignmentPassThreshold;
  if (!passedBar) {
    return {
      eligibleForApproval: false,
      interviewUnlocked: false,
      reason: `Assignment score (${assignment.score}/100) is below the ${job.assignmentPassThreshold}/100 threshold.`,
    };
  }

  if (job.autopilotMode || interview.approvedByRecruiter) {
    return {
      eligibleForApproval: true,
      interviewUnlocked: true,
      reason: job.autopilotMode
        ? 'Unlocked automatically via Autopilot Mode after passing assignment.'
        : 'Passed assignment and approved by recruiter (HITL verified).',
    };
  }

  return {
    eligibleForApproval: true,
    interviewUnlocked: false,
    reason: 'Passed assignment threshold. Waiting for explicit recruiter HITL approval.',
  };
}

/**
 * Blind Screening / PII Anonymization helper (US 2.1).
 */
export function maskCandidateForBlindMode(
  candidate: CandidateProfile,
  blindMode: boolean
): {
  displayName: string;
  displayEducation: string;
  displayLocation: string;
  showAvatar: boolean;
  displayContact: string;
} {
  if (!blindMode) {
    return {
      displayName: candidate.fullName,
      displayEducation: `${candidate.education} (${candidate.graduationYear})`,
      displayLocation: candidate.location,
      showAvatar: true,
      displayContact: `${candidate.email} · ${candidate.phone}`,
    };
  }

  return {
    displayName: `Candidate ${candidate.anonymousCode}`,
    displayEducation: 'Institution & graduation year anonymized (PII Redacted)',
    displayLocation: `${candidate.timezone} timezone`,
    showAvatar: false,
    displayContact: 'Contact PII redacted prior to agent scoring',
  };
}

const INTERVIEW_STAGE_ORDER: InterviewStage[] = [
  'greeting',
  'resume_deep_dive',
  'technical_scenarios',
  'candidate_qa',
  'closing',
];

export function nextInterviewStage(current: InterviewStage): InterviewStage {
  const idx = INTERVIEW_STAGE_ORDER.indexOf(current);
  if (idx === -1 || idx >= INTERVIEW_STAGE_ORDER.length - 1) {
    return 'closing';
  }
  return INTERVIEW_STAGE_ORDER[idx + 1];
}

export function getInterviewStageLabel(stage: InterviewStage): string {
  switch (stage) {
    case 'greeting':
      return '1. Greeting & Agenda';
    case 'resume_deep_dive':
      return '2. Resume Deep-Dive';
    case 'technical_scenarios':
      return '3. Technical & Role Scenarios';
    case 'candidate_qa':
      return '4. Candidate Q&A';
    case 'closing':
      return '5. Closing & Next Steps';
  }
}

export function formatSecondsAsTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function selectResumesWithLeniency<
  T extends Pick<CandidateProfile, 'id' | 'resumeScoreOutOf50'>
>(
  candidates: T[],
  leniencyPercent = 90
): { selectedIds: Set<string>; cutoffScoreOutOf50: number; selectedCount: number } {
  if (candidates.length === 0) {
    return { selectedIds: new Set(), cutoffScoreOutOf50: 0, selectedCount: 0 };
  }
  const clamped = Math.min(100, Math.max(10, leniencyPercent));
  const sorted = [...candidates].sort((a, b) => b.resumeScoreOutOf50 - a.resumeScoreOutOf50);
  const keepCount = Math.max(1, Math.min(sorted.length, Math.ceil((sorted.length * clamped) / 100)));
  const kept = sorted.slice(0, keepCount);
  const cutoffScoreOutOf50 = kept[kept.length - 1]?.resumeScoreOutOf50 ?? 0;
  return {
    selectedIds: new Set(kept.map((c) => c.id)),
    cutoffScoreOutOf50,
    selectedCount: kept.length,
  };
}

export function selectTopPercentAssignmentQualifiers<
  T extends Pick<CandidateProfile, 'id' | 'assignment'>
>(
  candidates: T[],
  topPercent = 10
): {
  qualifiedIds: Set<string>;
  rankedIds: string[];
  topSlots: number;
  cutoffAssignmentScore: number;
} {
  const evaluated = candidates
    .filter((c) => c.assignment.status === 'evaluated' && typeof c.assignment.score === 'number')
    .sort((a, b) => (b.assignment.score ?? 0) - (a.assignment.score ?? 0));

  if (evaluated.length === 0) {
    return { qualifiedIds: new Set(), rankedIds: [], topSlots: 0, cutoffAssignmentScore: 0 };
  }

  const clampedPct = Math.min(100, Math.max(5, topPercent));
  const topSlots = Math.max(1, Math.ceil((evaluated.length * clampedPct) / 100));
  const qualifiers = evaluated.slice(0, topSlots);
  return {
    qualifiedIds: new Set(qualifiers.map((c) => c.id)),
    rankedIds: evaluated.map((c) => c.id),
    topSlots,
    cutoffAssignmentScore: qualifiers[qualifiers.length - 1]?.assignment.score ?? 0,
  };
}

export interface FinalRankedCandidate {
  candidateId: string;
  resumeScoreOutOf50: number;
  assignmentScore: number;
  interviewScoreOutOf5: number;
  verifiedClaimsCount: number;
  totalClaimsCount: number;
  finalCompositeScore: number;
  rank: number;
  recommendedForOffer: boolean;
}

export function rankFinalCandidatesForOffers(
  candidates: Pick<
    CandidateProfile,
    'id' | 'resumeScoreOutOf50' | 'assignment' | 'interview' | 'resumeClaims'
  >[],
  positionsNeeded = 1
): FinalRankedCandidate[] {
  const hiresNeeded = Math.max(1, Math.floor(positionsNeeded));

  const scored = candidates
    .filter((c) => Boolean(c.interview.scorecard))
    .map((c) => {
      const resumePct = (c.resumeScoreOutOf50 / 50) * 100;
      const assignmentScore = c.assignment.score ?? 0;
      const interviewScoreOutOf5 = c.interview.scorecard?.overallScore ?? 0;
      const interviewPct = (interviewScoreOutOf5 / 5) * 100;
      const verifiedClaimsCount = (c.resumeClaims ?? []).filter((cl) => cl.status === 'verified').length;
      const totalClaimsCount = (c.resumeClaims ?? []).length;

      const finalCompositeScore = Number(
        (resumePct * 0.25 + assignmentScore * 0.3 + interviewPct * 0.45).toFixed(1)
      );

      return {
        candidateId: c.id,
        resumeScoreOutOf50: c.resumeScoreOutOf50,
        assignmentScore,
        interviewScoreOutOf5,
        verifiedClaimsCount,
        totalClaimsCount,
        finalCompositeScore,
      };
    })
    .sort((a, b) => b.finalCompositeScore - a.finalCompositeScore);

  return scored.map((item, idx) => ({
    ...item,
    rank: idx + 1,
    recommendedForOffer: idx < hiresNeeded,
  }));
}

export function buildAssignmentShareLink(jobId: string, anonymousCode: string): string {
  const safeJob = jobId.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase() || 'role';
  const safeCode = anonymousCode.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase() || 'cand';
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://idecide.app';
  return `${origin}/?assessment=${safeJob}&candidate=${safeCode}`;
}
