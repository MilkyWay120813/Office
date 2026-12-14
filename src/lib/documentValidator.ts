export interface DocumentValidationResult {
  valid: boolean;
  detectedType: string;
  reason: string;
  confidence: 'high' | 'medium';
}

const RESUME_SECTION_PATTERNS: RegExp[] = [
  /\b(work\s+experience|professional\s+experience|employment\s+history|career\s+history|experience)\b/i,
  /\b(education|academic\s+background|qualifications|certifications?)\b/i,
  /\b(technical\s+skills|core\s+skills|skills|competencies|technologies|tech\s+stack)\b/i,
  /\b(projects?|portfolio|publications?|achievements?|awards?|internships?)\b/i,
  /\b(professional\s+summary|career\s+summary|executive\s+summary|objective|profile|curriculum\s+vitae|resume)\b/i,
];

const RESUME_IDENTITY_PATTERNS: RegExp[] = [
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/,
  /\b(linkedin\.com\/in\/|github\.com\/|gitlab\.com\/|portfolio)\b/i,
];

const RESUME_CAREER_PATTERNS: RegExp[] = [
  /\b(b\.?s\.?|b\.?a\.?|b\.?tech|b\.?e\.?|m\.?s\.?|m\.?tech|m\.?b\.?a\.?|ph\.?d\.?|bachelor|master|university|institute\s+of\s+technology|college)\b/i,
  /\b(software|engineer|developer|architect|manager|analyst|designer|consultant|scientist|director|specialist|intern|coordinator|associate|administrator|accountant|nurse|teacher|recruiter|product\s+manager|full[- ]?stack|backend|frontend|devops)\b/i,
  /\b(19|20)\d{2}\s*(?:[-–—to]+)\s*(?:(19|20)\d{2}|present|current|now)\b/i,
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(19|20)\d{2}\b/i,
  /\b(developed|engineered|architected|implemented|led|managed|built|designed|deployed|optimized|reduced|increased|launched|collaborated|mentored|delivered)\b/i,
];

const UNRELATED_PATTERNS: Array<{ type: string; patterns: RegExp[]; minHits: number }> = [
  {
    type: 'Invoice / Receipt / Billing Document',
    minHits: 2,
    patterns: [
      /\b(invoice\s*(?:no|number|#|:)|tax\s+invoice|bill\s+to|ship\s+to)\b/i,
      /\b(subtotal|grand\s+total|amount\s+due|balance\s+due|total\s+paid|payment\s+due)\b/i,
      /\b(qty|quantity|unit\s+price|line\s+total|sales\s+tax|gst|vat|receipt\s*#?)\b/i,
      /\b(purchase\s+order|order\s+summary|cashier|change\s+due|visa\s+\*{2,}|mastercard)\b/i,
    ],
  },
  {
    type: 'Recipe / Grocery / Food Document',
    minHits: 2,
    patterns: [
      /\b(ingredients|preheat\s+oven|prep\s+time|cook\s+time|servings?)\b/i,
      /\b(tablespoons?|teaspoons?|tbsp|tsp|cups?\s+of|simmer|whisk|saute|bake\s+at|degrees?\s*[fc])\b/i,
      /\b(grocery\s+list|shopping\s+list|flour|sugar|butter|olive\s+oil|garlic|onions?)\b/i,
    ],
  },
  {
    type: 'Financial / Bank / Tax Statement',
    minHits: 2,
    patterns: [
      /\b(account\s+number|routing\s+number|iban|swift\s+code|statement\s+period)\b/i,
      /\b(beginning\s+balance|ending\s+balance|minimum\s+payment|apr|deposits?\s+and\s+credits?)\b/i,
      /\b(form\s+1040|form\s+w-?2|taxable\s+income|withholding|irs|social\s+security\s+tax)\b/i,
    ],
  },
  {
    type: 'Legal Contract / Policy Document',
    minHits: 2,
    patterns: [
      /\b(hereinafter|whereas|witnesseth|indemnif(?:y|ication)|governing\s+law|jurisdiction)\b/i,
      /\b(non[- ]disclosure\s+agreement|terms\s+of\s+service|privacy\s+policy|force\s+majeure|severability)\b/i,
      /\b(party\s+of\s+the\s+first\s+part|binding\s+agreement|liquidated\s+damages|arbitration\s+clause)\b/i,
    ],
  },
  {
    type: 'Placeholder / Dummy Text',
    minHits: 1,
    patterns: [
      /\blorem\s+ipsum\b/i,
      /\bconsectetur\s+adipiscing\s+elit\b/i,
      /\bthe\s+quick\s+brown\s+fox\s+jumps\s+over\s+the\s+lazy\s+dog\b/i,
    ],
  },
];

const JOB_DESCRIPTION_PATTERNS: RegExp[] = [
  /\b(we\s+are\s+(?:hiring|looking\s+for|seeking)|join\s+our\s+team|about\s+the\s+role|role\s+overview|position\s+summary)\b/i,
  /\b(responsibilities|what\s+you(?:'ll|\s+will)\s+do|day[- ]to[- ]day|key\s+duties)\b/i,
  /\b(requirements|qualifications|what\s+we(?:'re|\s+are)\s+looking\s+for|must[- ]have|nice[- ]to[- ]have|preferred\s+skills)\b/i,
  /\b(benefits|compensation|salary\s+range|equal\s+opportunity\s+employer|apply\s+now|how\s+to\s+apply)\b/i,
  /\b(job\s+description|job\s+title|reports\s+to|work\s+arrangement|hybrid|remote|full[- ]time)\b/i,
];

function countPatternHits(text: string, patterns: RegExp[]): number {
  let hits = 0;
  for (const p of patterns) {
    if (p.test(text)) hits++;
  }
  return hits;
}

function isGibberishOrCorrupt(text: string): boolean {
  const cleaned = text.trim();
  if (cleaned.length < 30) return true;
  const alphaChars = (cleaned.match(/[a-zA-Z]/g) || []).length;
  const alphaRatio = alphaChars / cleaned.length;
  if (alphaRatio < 0.35) return true;

  const words = cleaned.split(/\s+/).filter((w) => /[a-zA-Z]{2,}/.test(w));
  if (words.length < 8) return true;

  // Check if text is mostly repeated single word or random keyboard smash
  const uniqueLower = new Set(words.map((w) => w.toLowerCase()));
  if (words.length >= 12 && uniqueLower.size / words.length < 0.22) return true;

  return false;
}

/**
 * Deterministic fast relevance check to disregard and auto-delete unrelated files
 * (invoices, receipts, recipes, random photos/notes, gibberish, or mismatched docs)
 * before they can ever be added to the candidate pool or given any rating.
 */
export function validateDocumentRelevance(
  rawText: string,
  kind: 'resume' | 'job_description',
  fileName?: string
): DocumentValidationResult {
  const text = (rawText || '').trim();
  const label = fileName ? `"${fileName}"` : 'This file';

  if (!text || text.length < 30) {
    return {
      valid: false,
      detectedType: 'Empty or Unreadable Document',
      reason: `${label} does not contain enough readable text to be a ${kind === 'resume' ? 'resume' : 'job description'}.`,
      confidence: 'high',
    };
  }

  if (isGibberishOrCorrupt(text)) {
    return {
      valid: false,
      detectedType: 'Unreadable / Random Text',
      reason: `${label} appears to contain random, corrupted, or non-document text and was disregarded.`,
      confidence: 'high',
    };
  }

  const sectionHits = countPatternHits(text, RESUME_SECTION_PATTERNS);
  const identityHits = countPatternHits(text, RESUME_IDENTITY_PATTERNS);
  const careerHits = countPatternHits(text, RESUME_CAREER_PATTERNS);
  const jdHits = countPatternHits(text, JOB_DESCRIPTION_PATTERNS);

  // Check explicitly unrelated document categories first
  for (const cat of UNRELATED_PATTERNS) {
    const hits = countPatternHits(text, cat.patterns);
    if (hits >= cat.minHits) {
      // Allow override ONLY if strong multi-signal resume/JD structure is clearly present
      const strongResume = kind === 'resume' && sectionHits >= 3 && careerHits >= 3;
      const strongJd = kind === 'job_description' && jdHits >= 3;
      if (!strongResume && !strongJd) {
        return {
          valid: false,
          detectedType: cat.type,
          reason: `${label} looks like a ${cat.type} rather than a ${kind === 'resume' ? 'candidate resume' : 'job description'}.`,
          confidence: 'high',
        };
      }
    }
  }

  if (kind === 'resume') {
    // Catch Job Descriptions mistakenly uploaded into the Resume uploader
    if (jdHits >= 3 && identityHits === 0 && sectionHits <= 1) {
      return {
        valid: false,
        detectedType: 'Job Description (Not a Resume)',
        reason: `${label} looks like a Job Description rather than a candidate resume. Upload it under Job Description instead.`,
        confidence: 'high',
      };
    }

    const totalResumeSignals = sectionHits * 2 + identityHits * 2 + careerHits;
    const words = text.split(/\s+/).filter(Boolean).length;

    // Require genuine resume evidence (at least 1 section/identity/career combo)
    if (
      totalResumeSignals < 3 ||
      (sectionHits === 0 && identityHits === 0 && careerHits < 3) ||
      (words < 15 && totalResumeSignals < 4)
    ) {
      return {
        valid: false,
        detectedType: 'Unrelated Document (Not a Resume)',
        reason: `${label} does not appear to be a candidate resume or CV (missing work history, skills, or education details).`,
        confidence: 'high',
      };
    }

    return {
      valid: true,
      detectedType: 'Candidate Resume / CV',
      reason: 'Valid resume structure detected.',
      confidence: totalResumeSignals >= 6 ? 'high' : 'medium',
    };
  }

  // kind === 'job_description'
  const roleSkillSignals = countPatternHits(text, [
    /\b(years?\s+of\s+experience|\d+\+?\s*yrs?|experience\s+(?:with|in)|proficient\s+in|familiarity\s+with)\b/i,
    /\b(engineer|developer|manager|designer|analyst|director|specialist|architect|lead|coordinator|consultant|scientist|officer|nurse|accountant|sales|marketing)\b/i,
    /\b(skills?|degree|bachelor|master|python|typescript|javascript|java|sql|excel|aws|react|figma|salesforce|kubernetes|leadership|communication)\b/i,
  ]);

  const totalJdSignals = jdHits * 2 + roleSkillSignals;
  if (totalJdSignals < 2) {
    return {
      valid: false,
      detectedType: 'Unrelated Document (Not a Job Description)',
      reason: `${label} does not appear to be a job description or hiring role specification.`,
      confidence: 'high',
    };
  }

  return {
    valid: true,
    detectedType: 'Job Description',
    reason: 'Valid job description detected.',
    confidence: totalJdSignals >= 4 ? 'high' : 'medium',
  };
}
