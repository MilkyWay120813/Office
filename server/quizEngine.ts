import crypto from 'crypto';

export type QuizQuestionType = 'mcq' | 'short_answer';

export interface ServerQuizQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  explanation?: string;
  rubricKeywords?: string[];
  points: number;
}

export interface ServerQuizSection {
  id: string;
  title: string;
  description: string;
  questions: ServerQuizQuestion[];
}

export interface ServerCandidateQuiz {
  token: string;
  jobId: string;
  jobTitle: string;
  fieldLabel: string;
  candidateId: string;
  candidateCode: string;
  candidateName: string;
  estimatedMinutes: number;
  passingScore: number;
  variantNumber: number;
  sections: ServerQuizSection[];
  generatedAt: string;
}

export interface ServerQuizSectionScore {
  sectionId: string;
  title: string;
  score: number;
  earnedPoints: number;
  maxPoints: number;
}

export interface ServerQuizGradeResult {
  score: number;
  passed: boolean;
  sectionScores: ServerQuizSectionScore[];
  reviewerSummary: string;
  submittedAt: string;
  questionFeedback: Array<{
    questionId: string;
    correct: boolean;
    earnedPoints: number;
    maxPoints: number;
    note: string;
  }>;
}

export type JobFieldKey =
  | 'software_engineering'
  | 'data_ai'
  | 'finance_accounting'
  | 'product_management'
  | 'design_ux'
  | 'marketing_growth'
  | 'healthcare_clinical'
  | 'general_domain';

interface McqTemplate {
  prompt: string;
  options: [string, string, string, string];
  correctOptionIndex: number;
  explanation: string;
}

interface ScenarioTemplate {
  prompt: string;
  rubricKeywords: string[];
  explanation: string;
}

interface FieldQuestionBank {
  fieldLabel: string;
  sections: Array<{
    key: string;
    title: string;
    description: string;
    mcqs: McqTemplate[];
  }>;
  appliedSection: {
    title: string;
    description: string;
    scenarios: ScenarioTemplate[];
  };
}

/** Stable deterministic hash -> unsigned 32-bit integer */
export function hashCandidateSeed(input: string): number {
  const digest = crypto.createHash('sha256').update(input).digest();
  return digest.readUInt32BE(0);
}

/** Deterministic unique URL-safe quiz token per candidate + job */
export function buildCandidateQuizToken(
  jobId: string,
  candidateId: string,
  candidateCode: string
): string {
  const safeJob = (jobId || 'role').replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 10) || 'role';
  const safeCode =
    (candidateCode || candidateId || 'cand').replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 10) ||
    'cand';
  const sig = crypto
    .createHash('sha256')
    .update(`${jobId}::${candidateId}::${candidateCode}`)
    .digest('hex')
    .slice(0, 8);
  return `qz-${safeJob}-${safeCode}-${sig}`;
}

export function detectJobField(
  jobTitle: string,
  jobDescription = '',
  skills: string[] = []
): JobFieldKey {
  const text = `${jobTitle} ${jobDescription} ${skills.join(' ')}`.toLowerCase();

  if (
    /\b(machine learning|data scien|deep learning|pytorch|tensorflow|nlp|mlops|analytics engineer|data analyst|llm research)\b/.test(
      text
    )
  ) {
    return 'data_ai';
  }
  if (
    /\b(finance|financial|accountant|accounting|cpa|cfa|valuation|equity research|investment bank|audit|fp&a|treasury|controller|tax)\b/.test(
      text
    )
  ) {
    return 'finance_accounting';
  }
  if (
    /\b(product manager|product owner|roadmap|prd|go-to-market|product strategy|pm\b)\b/.test(text)
  ) {
    return 'product_management';
  }
  if (
    /\b(ui\/ux|ux designer|product designer|figma|interaction design|visual design|design system|graphic designer)\b/.test(
      text
    )
  ) {
    return 'design_ux';
  }
  if (
    /\b(marketing|growth|seo|sem|paid media|brand manager|content strategy|demand gen|crm|digital marketing)\b/.test(
      text
    )
  ) {
    return 'marketing_growth';
  }
  if (
    /\b(nurse|clinical|physician|doctor|medical|pharmacist|healthcare|hospital|biomedical|patient care)\b/.test(
      text
    )
  ) {
    return 'healthcare_clinical';
  }
  if (
    /\b(engineer|developer|software|backend|frontend|full[- ]?stack|devops|sre|platform|architect|typescript|python|golang|kubernetes|react|node\.?js|java|cloud)\b/.test(
      text
    )
  ) {
    return 'software_engineering';
  }
  return 'general_domain';
}

const FIELD_BANKS: Record<JobFieldKey, FieldQuestionBank> = {
  software_engineering: {
    fieldLabel: 'Software & Systems Engineering',
    sections: [
      {
        key: 'core_fundamentals',
        title: 'Section 1: Core Engineering & Data Foundations',
        description: 'Tests practical command of databases, concurrency, APIs, and runtime behavior.',
        mcqs: [
          {
            prompt:
              'A PostgreSQL table with 40M rows runs `WHERE tenant_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT 20`. Which index minimizes latency and avoids an external sort?',
            options: [
              'Three separate single-column B-tree indexes on tenant_id, status, and created_at',
              'A composite B-tree index on (tenant_id, status, created_at DESC)',
              'A hash index on created_at combined with a GIN index on tenant_id',
              'A composite B-tree index on (created_at DESC, status, tenant_id)',
            ],
            correctOptionIndex: 1,
            explanation:
              'Equality predicates (tenant_id, status) first followed by the sort key (created_at DESC) lets Postgres scan the top 20 rows directly in index order.',
          },
          {
            prompt:
              'When an upstream payment gateway occasionally times out after charging a customer, which pattern guarantees safe retries without duplicate charges?',
            options: [
              'Retrying immediately in a tight loop with HTTP GET',
              'Sending a client-generated idempotency key persisted in a unique constraint on the server',
              'Disabling TCP keep-alive and increasing HTTP connection timeout to 120 seconds',
              'Caching the HTTP 504 error response in Redis for 5 minutes',
            ],
            correctOptionIndex: 1,
            explanation:
              'Idempotency keys stored atomically with the ledger transaction ensure retries return the original result instead of double-charging.',
          },
          {
            prompt:
              'In a high-traffic Node.js / TypeScript API service, which operation is most likely to stall all concurrent requests on the event loop?',
            options: [
              'Awaiting 20 parallel PostgreSQL queries with Promise.all',
              'Running synchronous regex backtracking or JSON.parse on a 50MB payload on the main thread',
              'Streaming a file to the response with fs.createReadStream().pipe(res)',
              'Using async/await inside an Express middleware handler',
            ],
            correctOptionIndex: 1,
            explanation:
              'CPU-bound synchronous work blocks the single JavaScript event loop thread, stalling all queued I/O callbacks.',
          },
          {
            prompt:
              'Which HTTP status code and header combination best instructs well-behaved API clients to back off when a rate limit is exceeded?',
            options: [
              '500 Internal Server Error with Cache-Control: no-store',
              '429 Too Many Requests with Retry-After header',
              '403 Forbidden with WWW-Authenticate header',
              '503 Service Unavailable with ETag header',
            ],
            correctOptionIndex: 1,
            explanation:
              'HTTP 429 explicitly communicates rate limiting, and Retry-After tells clients when to retry safely.',
          },
          {
            prompt:
              'A microservice reads from a primary database and writes to a Kafka topic after committing. If the process crashes right after the DB commit, events are lost. Which pattern eliminates this dual-write bug?',
            options: [
              'Increasing Kafka producer acks to 0',
              'Transactional Outbox pattern storing events in the same DB transaction with a relay publisher',
              'Wrapping the Kafka publish inside a setTimeout callback',
              'Switching the database isolation level to READ UNCOMMITTED',
            ],
            correctOptionIndex: 1,
            explanation:
              'Writing both the state mutation and outbox record in one ACID transaction guarantees at-least-once event publication.',
          },
          {
            prompt:
              'Why does adding a jitter component to exponential backoff improve distributed system recovery after a downstream outage?',
            options: [
              'It encrypts retry payloads against replay attacks',
              'It spreads out retry bursts so recovering servers are not crushed by synchronized thundering herds',
              'It guarantees every request finishes in under 50 milliseconds',
              'It eliminates the need for circuit breakers',
            ],
            correctOptionIndex: 1,
            explanation:
              'Without jitter, clients that failed together retry at the exact same intervals, causing repeated overload spikes.',
          },
        ],
      },
      {
        key: 'architecture_scale',
        title: 'Section 2: Architecture, Caching & Distributed Scale',
        description: 'Evaluates system design judgment, latency budgets, and fault isolation.',
        mcqs: [
          {
            prompt:
              'A popular cache key expires simultaneously under 10,000 req/sec, causing a database CPU spike (cache stampede). What is the most effective mitigation?',
            options: [
              'Disable caching for hot keys completely',
              'Request coalescing (single-flight lock) or probabilistic early refresh before TTL expiration',
              'Reduce the database connection pool size to 2',
              'Store cache entries in browser cookies instead of Redis',
            ],
            correctOptionIndex: 1,
            explanation:
              'Single-flight coalescing ensures only one worker recomputes the expired key while concurrent callers wait or receive stale-while-revalidate.',
          },
          {
            prompt:
              'You need to roll out a breaking database column rename with zero downtime across 30 running Kubernetes pods. What is the safest sequence?',
            options: [
              'Run ALTER TABLE RENAME COLUMN and immediately restart all 30 pods',
              'Expand-and-contract: add new column, dual-write & backfill, switch reads, then drop old column in a later deploy',
              'Lock the table in EXCLUSIVE mode for 10 minutes while deploying',
              'Drop the old column first so the ORM recreates it automatically',
            ],
            correctOptionIndex: 1,
            explanation:
              'Expand-and-contract maintains backward compatibility while old and new application versions coexist during rolling deployments.',
          },
          {
            prompt:
              'In a vector + keyword hybrid search service, selective metadata filtering (e.g., `country = "JP"`) causes an HNSW index to return fewer than k results. How should you fix recall?',
            options: [
              'Lower ef_search to 4 so the graph terminates faster',
              'Use iterative index scanning / over-fetching candidates with Reciprocal Rank Fusion over lexical + vector hits',
              'Delete the HNSW index and scan JSON blobs in memory on every request',
              'Store vectors as base64 strings inside a VARCHAR column',
            ],
            correctOptionIndex: 1,
            explanation:
              'Post-filtering starves small candidate sets; iterative HNSW scanning or filtered partitioning paired with BM25 RRF preserves recall.',
          },
          {
            prompt:
              'When designing a multi-tenant SaaS queue where one enterprise tenant suddenly enqueues 500,000 jobs, how do you prevent starving small tenants?',
            options: [
              'Use a single strict FIFO queue for all tenants',
              'Partition or apply fair queuing / per-tenant concurrency caps so no single tenant monopolizes workers',
              'Reject all jobs from tenants with fewer than 100 queued items',
              'Increase worker memory limits without changing scheduling',
            ],
            correctOptionIndex: 1,
            explanation:
              'Per-tenant concurrency quotas or weighted fair queues prevent noisy-neighbor starvation.',
          },
          {
            prompt:
              'Which metric best reveals tail latency degradation that impacts real users even when average latency looks healthy?',
            options: [
              'Mean (average) latency across 24 hours',
              'p95 and p99 latency segmented by endpoint and status code',
              'Minimum response time observed since server boot',
              'Total count of HTTP 200 responses',
            ],
            correctOptionIndex: 1,
            explanation:
              'Averages mask slow tail requests; p95/p99 per endpoint exposes real user bottlenecks.',
          },
          {
            prompt:
              'In a microservices call chain A -> B -> C where C starts hanging for 30s, what prevents thread/connection exhaustion in A?',
            options: [
              'Removing all timeouts so requests eventually complete',
              'Strict per-hop deadlines (timeout budgets) combined with a circuit breaker and bulkhead isolation',
              'Logging every request body at DEBUG level',
              'Doubling retry counts on both A and B simultaneously',
            ],
            correctOptionIndex: 1,
            explanation:
              'Bounded timeouts, bulkheads, and circuit breakers fail fast and stop cascading exhaustion.',
          },
        ],
      },
      {
        key: 'debugging_security',
        title: 'Section 3: Debugging, Reliability & Security',
        description: 'Assesses practical troubleshooting, vulnerability prevention, and safe deployments.',
        mcqs: [
          {
            prompt:
              'After a deployment, pod memory usage grows linearly over 6 hours until OOMKilled, while CPU stays flat. What is the best first diagnostic step?',
            options: [
              'Triple the container CPU request immediately',
              'Capture two heap snapshots 30 minutes apart and diff retained object allocations (caches, listeners, closures)',
              'Disable garbage collection in production',
              'Switch HTTP/1.1 to HTTP/2',
            ],
            correctOptionIndex: 1,
            explanation:
              'Comparing heap snapshots over time pinpoints unbounded maps, uncleaned event listeners, or retained references causing leaks.',
          },
          {
            prompt:
              'An endpoint builds a SQL query by concatenating `req.query.sortBy` directly into `ORDER BY ${sortBy}`. Why is parameterized binding alone not enough, and how do you secure it?',
            options: [
              'SQL parameters cannot bind identifiers like column names; validate sortBy against an explicit allowlist of column names',
              'Wrap sortBy in single quotes inside the SQL string',
              'Encode sortBy with Base64 before concatenating',
              'Only allow POST requests instead of GET requests',
            ],
            correctOptionIndex: 0,
            explanation:
              'Prepared statements bind values, not SQL identifiers; dynamic ORDER BY columns must be mapped through a strict allowlist.',
          },
          {
            prompt:
              'A React dashboard freezes for 1.5 seconds whenever a user types into a search box filtering 5,000 items. Which combination fixes responsiveness cleanly?',
            options: [
              'Calling window.location.reload() on every keystroke',
              'Memoizing filtered results, debouncing/deferring the search value (useDeferredValue), and virtualizing/paginating the list DOM',
              'Storing every character in localStorage inside render',
              'Moving the search input inside a setInterval loop',
            ],
            correctOptionIndex: 1,
            explanation:
              'Deferring expensive list filtering and bounding rendered DOM nodes keeps input typing at 60fps.',
          },
          {
            prompt:
              'Which authentication cookie configuration best protects a web session against both XSS token theft and CSRF attacks?',
            options: [
              'Storing the JWT in localStorage and reading it from document.cookie',
              'HttpOnly + Secure + SameSite cookie flags paired with CSRF origin/token verification on state-changing requests',
              'Passing the session token in the URL query string on every GET call',
              'Base64-encoding the user email into a non-HttpOnly cookie',
            ],
            correctOptionIndex: 1,
            explanation:
              'HttpOnly blocks JavaScript theft, Secure enforces HTTPS, and SameSite + origin checks defend against CSRF.',
          },
          {
            prompt:
              'A canary deployment shows a 4% error rate spike on checkout APIs within 3 minutes. What should an automated rollout controller do?',
            options: [
              'Proceed to 100% traffic to average out the error rate',
              'Halt promotion immediately, shift traffic back to the stable revision, and capture traces/logs for root-cause analysis',
              'Delete the database migrations manually',
              'Mute alerting rules for 15 minutes',
            ],
            correctOptionIndex: 1,
            explanation:
              'Automated canary rollback limits blast radius while preserving diagnostic telemetry.',
          },
          {
            prompt:
              'When processing user-uploaded files on a backend server, which safeguard is critical before parsing or storing them?',
            options: [
              'Trusting the file extension string alone and writing directly to the web root',
              'Enforcing strict size limits, validating magic bytes/MIME types, generating safe server-side filenames, and isolating execution',
              'Executing uploaded files with eval() to check syntax',
              'Returning the full server filesystem path in error responses',
            ],
            correctOptionIndex: 1,
            explanation:
              'Size caps, content validation, and path sanitization prevent DoS, path traversal, and code execution.',
          },
        ],
      },
    ],
    appliedSection: {
      title: 'Section 4: Applied Engineering Problem',
      description: 'Short practical design problem related to your field (concise technical answer, 4–8 sentences).',
      scenarios: [
        {
          prompt:
            'A real-time document ingestion pipeline must accept batches of 1,000 uploaded files and return ranked results in under 2 seconds without dropping failures. Outline your batching, concurrency limit, parsing fallback, and error-isolation design.',
          rubricKeywords: ['batch', 'parallel', 'concurren', 'queue', 'timeout', 'fallback', 'error', 'cache', 'chunk', 'latency'],
          explanation:
            'Strong answers detail bounded parallel chunking, fast local parsing with async OCR fallback, per-item error isolation, and latency budgeting.',
        },
        {
          prompt:
            'Your multi-tenant API p99 latency jumped from 180ms to 2.4s right after a high-volume customer imported 500k records. Walk through how you isolate the root cause (DB plans, locks, cache, or queue) and stabilize p99 without taking the service offline.',
          rubricKeywords: ['explain', 'index', 'p99', 'tenant', 'rate', 'cache', 'pool', 'lock', 'query', 'isolat'],
          explanation:
            'Strong answers cover EXPLAIN ANALYZE / slow-query telemetry, tenant rate-limiting/fairness, composite indexing concurrently, and connection pool protection.',
        },
        {
          prompt:
            'Design an idempotent webhook processor that receives bursts of 20,000 payment events/minute from an external provider that guarantees at-least-once delivery (meaning duplicates and out-of-order events happen). Explain storage schema, deduplication, and retry handling.',
          rubricKeywords: ['idempoten', 'unique', 'dedup', 'queue', 'version', 'timestamp', 'backoff', 'dead-letter', 'dlq', 'transaction'],
          explanation:
            'Strong answers specify unique event-ID constraints, monotonic state/version checks for out-of-order events, async queue ingestion, and backoff + DLQ.',
        },
      ],
    },
  },

  data_ai: {
    fieldLabel: 'Data Science, ML & Applied AI',
    sections: [
      {
        key: 'stats_foundations',
        title: 'Section 1: Statistics, Probability & Experimentation',
        description: 'Tests experimental rigor, bias/variance trade-offs, and statistical validity.',
        mcqs: [
          {
            prompt:
              'In a fraud classifier where only 0.4% of transactions are fraudulent, a model reports 99.6% accuracy. Which metric better evaluates real performance?',
            options: [
              'Training accuracy across 10 epochs',
              'Precision-Recall AUC (PR-AUC) and recall at fixed false-positive / precision operating thresholds',
              'R-squared (coefficient of determination)',
              'Mean Absolute Error on predicted class IDs',
            ],
            correctOptionIndex: 1,
            explanation:
              'With severe class imbalance, predicting all negatives gives 99.6% accuracy; PR-AUC and thresholded precision/recall expose true minority-class performance.',
          },
          {
            prompt:
              'During an online A/B test, peeking at p-values daily and stopping as soon as p < 0.05 causes which statistical error?',
            options: [
              'Eliminates Type I error completely',
              'Inflates the false-positive rate (Type I error) well above 5% unless sequential testing bounds are used',
              'Guarantees higher statistical power with fewer samples',
              'Prevents novelty effects automatically',
            ],
            correctOptionIndex: 1,
            explanation:
              'Repeated unadjusted peeking inflates false positives; use fixed horizons or sequential testing methods (e.g., mSPRT / alpha spending).',
          },
          {
            prompt:
              'When imputing missing numerical features using column means, why must the mean be fitted strictly on the training fold rather than the full dataset?',
            options: [
              'Full-dataset means use too much RAM',
              'Fitting on the full dataset causes data leakage from validation/test sets, artificially inflating offline metrics',
              'Mean imputation only works on categorical features',
              'Tree models cannot handle floats computed across datasets',
            ],
            correctOptionIndex: 1,
            explanation:
              'Computing statistics across train+test leaks test distribution information into preprocessing.',
          },
          {
            prompt:
              'A regression model shows very low training error but high validation error. Which change directly reduces variance?',
            options: [
              'Increasing polynomial degree from 2 to 9',
              'Adding L2 regularization, pruning tree depth, or collecting more diverse training samples',
              'Removing cross-validation',
              'Decreasing dropout to 0%',
            ],
            correctOptionIndex: 1,
            explanation:
              'High variance (overfitting) is mitigated via regularization, model simplification, or more representative training data.',
          },
        ],
      },
      {
        key: 'modeling_llm',
        title: 'Section 2: Modeling, Retrieval & Evaluation',
        description: 'Evaluates ML architecture choices, RAG/embedding quality, and evaluation harnesses.',
        mcqs: [
          {
            prompt:
              'In a Retrieval-Augmented Generation (RAG) system, users ask exact part-number queries (e.g., "SKU-9482-B") that dense vector search frequently misses. What improves retrieval accuracy most?',
            options: [
              'Increasing LLM output length to 4,000 tokens',
              'Hybrid retrieval combining lexical BM25 exact matching with dense embeddings fused via Reciprocal Rank Fusion (RRF)',
              'Lowering embedding chunk overlap to zero',
              'Replacing embeddings with random hashing',
            ],
            correctOptionIndex: 1,
            explanation:
              'Dense embeddings blur rare alphanumeric codes; pairing BM25 with vector search captures both exact codes and semantic meaning.',
          },
          {
            prompt:
              'Why is a time-based train/validation split essential for forecasting churn or demand instead of a random K-fold split?',
            options: [
              'Random K-fold is slower to compute',
              'Random splits leak future seasonality and user behavior into training folds, hiding temporal drift',
              'Time-based splits guarantee 100% precision',
              'SQL databases cannot sort by random numbers',
            ],
            correctOptionIndex: 1,
            explanation:
              'Temporal splits mirror real production deployment where models predict future periods from past data only.',
          },
          {
            prompt:
              'When building an LLM-based structured scoring pipeline for high-stakes decisions, what is the strongest safeguard against hallucinated rationales?',
            options: [
              'Using free-form markdown output without a schema',
              'Enforcing strict JSON response schemas plus verbatim source-citation verification and golden-set regression testing',
              'Setting prompt length under 20 words',
              'Running the same prompt without any ground-truth calibration set',
            ],
            correctOptionIndex: 1,
            explanation:
              'Schema enforcement, verbatim citation checks, and human-labeled calibration sets catch drift and hallucinations.',
          },
          {
            prompt:
              'Which diagnostic best detects covariate shift in a production ML model before ground-truth labels arrive 30 days later?',
            options: [
              'Waiting 30 days for accuracy reports',
              'Monitoring Population Stability Index (PSI) / KL divergence on live input feature distributions and prediction confidence histograms',
              'Checking the Git commit timestamp',
              'Measuring GPU fan speed',
            ],
            correctOptionIndex: 1,
            explanation:
              'Distribution drift metrics (PSI/KS/KL) detect upstream feature shifts immediately before delayed labels arrive.',
          },
        ],
      },
      {
        key: 'mlops_pipelines',
        title: 'Section 3: Data Pipelines & Production ML Systems',
        description: 'Focuses on feature consistency, latency optimization, and data quality.',
        mcqs: [
          {
            prompt:
              'Offline model AUC is 0.91, but live production AUC drops to 0.68 on day one. What is the most common engineering root cause?',
            options: [
              'The model weights file was stored on SSD instead of HDD',
              'Training-serving skew where online feature transformations differ from offline SQL/Spark pipelines',
              'The dashboard chart used a bar graph instead of a line graph',
              'The API returned JSON instead of XML',
            ],
            correctOptionIndex: 1,
            explanation:
              'Training-serving skew (different null handling, window aggregations, or timezone math) is the #1 cause of sudden online degradation.',
          },
          {
            prompt:
              'How can you cut LLM inference p95 latency and cost by >60% for a high-volume classification workload without losing accuracy?',
            options: [
              'Send entire raw 50-page documents with verbose chain-of-thought on every call',
              'Distill/route routine cases to a lightweight fast model or fine-tuned classifier, constrain output tokens via strict JSON, and cache repeated inputs',
              'Run 10 redundant calls per document and average strings',
              'Disable HTTP keep-alive connections',
            ],
            correctOptionIndex: 1,
            explanation:
              'Model routing, concise structured schemas, and semantic/exact caching dramatically lower both latency and token spend.',
          },
          {
            prompt:
              'An ETL job runs twice due to an orchestrator retry and doubles revenue counts in the warehouse table. How do you make the pipeline idempotent?',
            options: [
              'Ask analysts to divide every number by 2',
              'Use deterministic partition overwrite or MERGE/UPSERT keyed by natural event IDs',
              'Disable orchestrator retries permanently',
              'Run the pipeline only once per month',
            ],
            correctOptionIndex: 1,
            explanation:
              'Partition-scoped overwrites or idempotent MERGE operations ensure re-runs produce the exact same state.',
          },
          {
            prompt:
              'Which technique ensures reproducible ML experiments across a team of data scientists?',
            options: [
              'Saving notebooks with names like final_v3_really_final.ipynb',
              'Versioning code, immutable dataset snapshots, random seeds, hyperparameters, and evaluation metrics in an experiment registry',
              'Sharing pickled models over chat',
              'Training only on each engineer’s laptop without seeds',
            ],
            correctOptionIndex: 1,
            explanation:
              'Tracking code SHA, dataset snapshot hash, seeds, and hyperparameters makes any run reproducible and auditable.',
          },
        ],
      },
    ],
    appliedSection: {
      title: 'Section 4: Applied Data & AI Case Problem',
      description: 'Provide a concise technical solution covering metrics, data quality, and evaluation (4–8 sentences).',
      scenarios: [
        {
          prompt:
            'Design an evaluation and drift-monitoring plan for a production resume-ranking model that scores 50,000 applications per week. Specify your offline ranking metric, fairness/bias audit checks, and online alert triggers.',
          rubricKeywords: ['ndcg', 'precision', 'recall', 'bias', 'fair', 'drift', 'psi', 'calibration', 'golden', 'cohort'],
          explanation:
            'Strong answers specify ranking metrics (NDCG/MRR), demographic/cohort parity audits, human-labeled calibration sets, and feature/score drift alerts.',
        },
        {
          prompt:
            'Your RAG assistant answers policy questions accurately 72% of the time, failing mostly when answers span multiple tables or updated 2026 policy clauses. Explain how you diagnose retrieval vs. generation errors and lift accuracy above 92%.',
          rubricKeywords: ['retriev', 'recall', 'chunk', 'hybrid', 'bm25', 'rerank', 'metadata', 'eval', 'citation', 'ground'],
          explanation:
            'Strong answers separate retrieval recall from generation faithfulness, add structure-aware chunking + hybrid search + reranking, and filter by document recency metadata.',
        },
      ],
    },
  },

  finance_accounting: {
    fieldLabel: 'Finance, Valuation & Accounting',
    sections: [
      {
        key: 'valuation_modeling',
        title: 'Section 1: Financial Modeling & Valuation',
        description: 'Tests DCF mechanics, multiples, capital structure, and cash-flow linkage.',
        mcqs: [
          {
            prompt:
              'If a company increases Depreciation by $10M (tax rate = 25%), what is the immediate impact on Free Cash Flow to the Firm (FCFF)?',
            options: [
              'Decreases by $10.0M',
              'Increases by $2.5M (the tax shield)',
              'Decreases by $7.5M',
              'No impact on cash flow',
            ],
            correctOptionIndex: 1,
            explanation:
              'Depreciation is non-cash; EBIT drops $10M, taxes drop $2.5M, Net Income drops $7.5M, and adding back $10M D&A yields +$2.5M cash.',
          },
          {
            prompt:
              'Why is Enterprise Value / EBITDA generally preferred over P/E when comparing two companies with very different debt levels?',
            options: [
              'EBITDA includes interest expense and taxes',
              'EV/EBITDA is capital-structure neutral because both numerator and denominator reflect all capital providers (debt + equity)',
              'P/E cannot be computed for public companies',
              'Enterprise Value ignores cash on the balance sheet',
            ],
            correctOptionIndex: 1,
            explanation:
              'EV represents debt + equity minus cash, and EBITDA is pre-interest, making comparisons independent of leverage.',
          },
          {
            prompt:
              'In a DCF valuation, an increase in Net Working Capital (e.g., Accounts Receivable rises faster than Accounts Payable) has what effect on Free Cash Flow?',
            options: [
              'Increases Free Cash Flow',
              'Reduces Free Cash Flow because more cash is tied up in working capital',
              'Only affects Goodwill',
              'Increases WACC directly',
            ],
            correctOptionIndex: 1,
            explanation:
              'Rising operating assets like AR consume cash until collected, reducing Free Cash Flow.',
          },
          {
            prompt:
              'Which discount rate correctly matches Unlevered Free Cash Flow (FCFF) in a DCF model?',
            options: [
              'Cost of Equity (Ke)',
              'Weighted Average Cost of Capital (WACC)',
              'Risk-free Treasury rate alone',
              'Pre-tax Cost of Debt',
            ],
            correctOptionIndex: 1,
            explanation:
              'FCFF belongs to both debt and equity holders, so it must be discounted at WACC.',
          },
        ],
      },
      {
        key: 'accounting_controls',
        title: 'Section 2: Accounting Standards & Financial Analysis',
        description: 'Evaluates revenue recognition, three-statement integrity, and ratio diagnostics.',
        mcqs: [
          {
            prompt:
              'A SaaS business collects $120,000 upfront cash on Jan 1 for an annual subscription. Under accrual accounting (ASC 606 / IFRS 15), how is this recorded on Jan 1?',
            options: [
              'Debit Cash $120k, Credit Revenue $120k immediately',
              'Debit Cash $120k, Credit Deferred Revenue (liability) $120k, recognizing $10k/month as earned',
              'Debit Accounts Receivable $120k, Credit Retained Earnings $120k',
              'Record nothing until Dec 31',
            ],
            correctOptionIndex: 1,
            explanation:
              'Upfront cash for undelivered services creates a Deferred Revenue liability recognized ratably over the service period.',
          },
          {
            prompt:
              'A company’s Net Income rose 28% YoY while Operating Cash Flow fell 15% YoY. Which balance sheet line should an analyst investigate first?',
            options: [
              'Common Stock par value',
              'Surging Accounts Receivable or Inventory (potential aggressive revenue recognition or collection issues)',
              'Treasury Stock buybacks',
              'Paid-in Capital',
            ],
            correctOptionIndex: 1,
            explanation:
              'Divergence between rising Net Income and falling CFO frequently signals uncollected receivables or unsold inventory buildup.',
          },
          {
            prompt:
              'Which ratio directly measures how comfortably operating profit covers annual interest obligations?',
            options: [
              'Current Ratio (Current Assets / Current Liabilities)',
              'Interest Coverage Ratio (EBIT / Interest Expense)',
              'Asset Turnover Ratio',
              'Price-to-Book Ratio',
            ],
            correctOptionIndex: 1,
            explanation:
              'EBIT / Interest Expense measures debt-service safety from core operating earnings.',
          },
          {
            prompt:
              'When gross margin compresses by 400 bps despite flat pricing, which variance breakdown identifies the exact operational driver?',
            options: [
              'SG&A headcount variance only',
              'COGS price/rate variance, input mix shift, and volume/overhead absorption variance',
              'Effective tax rate variance',
              'Share count dilution variance',
            ],
            correctOptionIndex: 1,
            explanation:
              'Decomposing COGS into unit input cost, product mix, and fixed-overhead absorption pinpoints margin erosion.',
          },
        ],
      },
      {
        key: 'risk_forecasting',
        title: 'Section 3: FP&A, Risk & Capital Allocation',
        description: 'Tests budgeting discipline, unit economics, and sensitivity analysis.',
        mcqs: [
          {
            prompt:
              'A subscription unit has $400 monthly ARPU, 75% gross margin, and 2.5% monthly logo churn. What is the approximate Customer Lifetime Value (LTV)?',
            options: ['$4,000', '$12,000', '$16,000', '$3,000'],
            correctOptionIndex: 1,
            explanation:
              'Monthly gross profit = $400 × 0.75 = $300; average lifetime = 1 / 0.025 = 40 months; LTV = $300 × 40 = $12,000.',
          },
          {
            prompt:
              'Why is a two-way sensitivity table (e.g., WACC vs. Terminal Growth Rate) standard practice in valuation memos?',
            options: [
              'It hides model assumptions from stakeholders',
              'Terminal value often drives 60–75% of DCF value, so showing valuation ranges prevents false precision from single-point estimates',
              'It replaces the need for an Income Statement',
              'It lowers the company’s tax liability',
            ],
            correctOptionIndex: 1,
            explanation:
              'Sensitivity tables quantify valuation exposure to small changes in discount rate and terminal growth.',
          },
          {
            prompt:
              'Which capital budgeting metric accounts for the time value of money and directly measures dollar value added to shareholders?',
            options: [
              'Simple Payback Period',
              'Net Present Value (NPV)',
              'Accounting Rate of Return',
              'Gross Revenue Multiple',
            ],
            correctOptionIndex: 1,
            explanation:
              'NPV discounts all project cash flows at the hurdle rate to quantify exact net dollar value creation.',
          },
          {
            prompt:
              'When forecasting cash runway for a growth-stage business, which schedule catches liquidity crunches missed by an annual EBITDA budget?',
            options: [
              'Annual depreciation schedule only',
              'A rolling 13-week direct cash flow forecast tracking collections, payroll, capex, and debt covenants',
              'A 5-year terminal value sheet',
              'Historical share price chart',
            ],
            correctOptionIndex: 1,
            explanation:
              'A 13-week cash forecast exposes intra-quarter working capital timing gaps and covenant breaches.',
          },
        ],
      },
    ],
    appliedSection: {
      title: 'Section 4: Applied Financial Case',
      description: 'Provide a concise quantitative and analytical response (4–8 sentences).',
      scenarios: [
        {
          prompt:
            'A B2B software company grew ARR 35% to $40M, but Net Dollar Retention dropped from 118% to 98% and CAC payback stretched from 14 to 26 months. Diagnose the unit-economics risk and propose 3 concrete levers for next year’s operating plan.',
          rubricKeywords: ['churn', 'ndr', 'cac', 'payback', 'margin', 'cash', 'burn', 'retention', 'pricing', 'cohort'],
          explanation:
            'Strong answers diagnose contraction/churn dragging LTV/CAC, quantify cash burn impact of 26-month payback, and propose targeted retention, channel efficiency, and pricing/expansion fixes.',
        },
        {
          prompt:
            'Management is deciding between funding a $50M acquisition using 100% cash on hand (earning 4.5% interest) versus issuing debt at 7.5% interest (25% tax rate). Walk through the EPS accretion/dilution trade-offs, leverage risk, and liquidity criteria you would evaluate.',
          rubricKeywords: ['tax', 'interest', 'accret', 'dilut', 'leverage', 'ebitda', 'covenant', 'liquidity', 'wacc', 'synerg'],
          explanation:
            'Strong answers compare after-tax cost of debt (5.625%) vs. foregone after-tax cash yield (3.375%), check Debt/EBITDA covenants, minimum operating cash buffer, and integration risk.',
        },
      ],
    },
  },

  product_management: {
    fieldLabel: 'Product Management & Strategy',
    sections: [
      {
        key: 'product_metrics',
        title: 'Section 1: Product Metrics & Experimentation',
        description: 'Tests North Star metrics, funnel diagnosis, and guardrail design.',
        mcqs: [
          {
            prompt:
              'An onboarding redesign lifts Day-1 signup completion by +14%, but Day-30 retention drops by -6%. What is the right product decision?',
            options: [
              'Ship immediately because top-of-funnel signups rose',
              'Do not ship as-is; investigate whether friction removal admitted lower-intent users or skipped a critical activation step',
              'Stop measuring Day-30 retention',
              'Increase marketing spend by 50%',
            ],
            correctOptionIndex: 1,
            explanation:
              'Guardrail metrics like retention expose local optimizations that harm long-term user value.',
          },
          {
            prompt:
              'Which metric pairing best balances short-term conversion with long-term customer health for a marketplace product?',
            options: [
              'Total page views and total app downloads',
              'Completed transactions (liquidity) paired with repeat buyer/seller retention and dispute/refund rate guardrails',
              'Number of features shipped per sprint',
              'Average session length alone',
            ],
            correctOptionIndex: 1,
            explanation:
              'Marketplace health requires liquidity alongside quality/repeat-use guardrails.',
          },
          {
            prompt:
              'When prioritizing 12 competing roadmap bets with limited engineering capacity, which input is most critical before scoring?',
            options: [
              'Whoever spoke loudest in the last meeting',
              'Validated user problem severity, quantified impact hypothesis, engineering effort/risk, and strategic alignment',
              'Alphabetical order of feature names',
              'Copying every competitor announcement blindly',
            ],
            correctOptionIndex: 1,
            explanation:
              'Evidence-backed impact vs. effort/risk alignment ensures scarce capacity moves core outcomes.',
          },
          {
            prompt:
              'A feature shows 80% adoption in Week 1 after a banner launch, then drops to 4% repeat usage in Week 4. What does this indicate?',
            options: [
              'Strong product-market fit',
              'High curiosity/discovery from the banner, but weak recurring utility or workflow fit',
              'A server memory leak',
              'Too few push notifications',
            ],
            correctOptionIndex: 1,
            explanation:
              'High trial with steep decay signals the feature did not solve a recurring user pain point.',
          },
        ],
      },
      {
        key: 'discovery_execution',
        title: 'Section 2: Product Discovery, Scope & Trade-offs',
        description: 'Evaluates MVP scoping, stakeholder alignment, and technical feasibility.',
        mcqs: [
          {
            prompt:
              'Enterprise customers ask for 15 custom report filters, while SMB churn is rising due to a slow core workflow. How should a PM frame the trade-off?',
            options: [
              'Build all 15 filters silently without informing engineering',
              'Quantify revenue-at-risk from SMB churn vs. expansion ARR unlocked by a generalizable reporting primitive, then align leadership on a sequenced plan',
              'Freeze both tracks for 6 months',
              'Let sales promise custom one-off branches per customer',
            ],
            correctOptionIndex: 1,
            explanation:
              'Quantifying business impact and building reusable platform primitives avoids bespoke tech debt.',
          },
          {
            prompt:
              'What makes a Product Requirements Document (PRD) genuinely effective for engineering and design?',
            options: [
              '40 pages specifying every CSS pixel before engineers see it',
              'Clear user problem, explicit non-goals, success & guardrail metrics, edge cases, and testable acceptance criteria',
              'A single-sentence Slack message',
              'Copying user interview transcripts verbatim without synthesis',
            ],
            correctOptionIndex: 1,
            explanation:
              'Crisp problem framing, non-goals, metrics, and edge cases let design and engineering co-create optimal solutions.',
          },
          {
            prompt:
              'Before investing 3 months in an AI-assisted workflow, what is the fastest way to validate whether users actually trust and use the output?',
            options: [
              'Build custom model training infrastructure from scratch first',
              'Run a scoped prototype / Wizard-of-Oz or narrow beta measuring edit-distance, acceptance rate, and task completion time',
              'Send a 2-question multiple-choice survey asking "Would you like AI?"',
              'Launch globally without telemetry',
            ],
            correctOptionIndex: 1,
            explanation:
              'Behavioral validation with real user tasks tests trust and workflow fit far better than hypothetical surveys.',
          },
          {
            prompt:
              'Two weeks before launch, QA finds an edge case affecting 0.2% of accounts that takes 3 weeks to fix cleanly. What is the best launch strategy?',
            options: [
              'Hide the bug and launch to 100% anyway',
              'Evaluate severity/workaround; if non-destructive, gate affected accounts or ship behind a phased rollout while fixing the edge case immediately',
              'Cancel the entire product permanently',
              'Remove automated tests to speed up deployment',
            ],
            correctOptionIndex: 1,
            explanation:
              'Risk-segmented phased rollouts protect impacted accounts without blocking value for 99.8% of users.',
          },
        ],
      },
      {
        key: 'gtm_pricing',
        title: 'Section 3: Packaging, Go-To-Market & Lifecycle',
        description: 'Checks pricing logic, launch readiness, and post-launch iteration.',
        mcqs: [
          {
            prompt:
              'When choosing a value metric for B2B SaaS pricing (e.g., per seat vs. per usage unit), what is the primary criterion?',
            options: [
              'Picking whichever is hardest for customers to predict',
              'Aligning price scaling directly with the value customers receive as their adoption grows',
              'Charging a flat fee regardless of 5 or 50,000 users',
              'Matching hosting costs penny-for-penny',
            ],
            correctOptionIndex: 1,
            explanation:
              'Value-aligned pricing drives natural expansion revenue without penalizing collaboration.',
          },
          {
            prompt:
              'A major self-serve workflow change rolls out tomorrow. Which cross-functional launch readiness step prevents a support ticket surge?',
            options: [
              'Updating support macros, help docs, in-app migration guidance, and monitoring dashboards ahead of rollout',
              'Turning off customer support chat for 48 hours',
              'Sending an email 2 weeks after the change',
              'Avoiding feature flags',
            ],
            correctOptionIndex: 0,
            explanation:
              'Proactive enablement, docs, and staged rollout flags keep support volume low and feedback actionable.',
          },
          {
            prompt:
              'How do you distinguish a true feature gap from a discoverability problem when customers request something you already built?',
            options: [
              'Assume customers never read documentation',
              'Audit funnel analytics, session recordings, and entry-point placement where users naturally attempt that task',
              'Rebuild the same feature under a second menu item',
              'Ignore the requests',
            ],
            correctOptionIndex: 1,
            explanation:
              'Observing where users look in-flow shows whether the fix is IA/onboarding placement versus missing capability.',
          },
          {
            prompt:
              'Which signal best proves a B2B product has achieved durable Product-Market Fit?',
            options: [
              'High press mentions on launch day',
              'Flattening long-term cohort retention curves, strong organic/expansion pull, and low voluntary churn',
              'Large social media follower count',
              'Discounting 70% to close deals',
            ],
            correctOptionIndex: 1,
            explanation:
              'Asymptotic cohort retention and organic pull prove durable customer value.',
          },
        ],
      },
    ],
    appliedSection: {
      title: 'Section 4: Applied Product Strategy Case',
      description: 'Write a concise structured product plan (4–8 sentences).',
      scenarios: [
        {
          prompt:
            'Activation on a B2B workflow app dropped from 42% to 29% after adding a multi-step setup wizard. Outline how you diagnose the exact drop-off, define your primary & guardrail metrics, and design a 2-week experiment to recover activation.',
          rubricKeywords: ['funnel', 'drop', 'segment', 'activation', 'retention', 'guardrail', 'experiment', 'a/b', 'friction', 'hypothesis'],
          explanation:
            'Strong answers break down step-level funnel drop-off by cohort, state a falsifiable hypothesis, pair activation with retention guardrails, and propose a clean controlled rollout.',
        },
        {
          prompt:
            'You are launching a self-serve team tier for an individual productivity tool. Define your activation milestone, packaging/upgrade trigger, and the top 2 metrics you will review 30 days post-launch.',
          rubricKeywords: ['activation', 'team', 'trigger', 'pricing', 'conversion', 'retention', 'expansion', 'seat', 'metric', 'guardrail'],
          explanation:
            'Strong answers tie the upgrade trigger to collaborative value moments, define team activation clearly, and track paid conversion plus 30-day multi-user retention.',
        },
      ],
    },
  },

  design_ux: {
    fieldLabel: 'Product Design & UX',
    sections: [
      {
        key: 'ux_systems',
        title: 'Section 1: Interaction Design & Information Architecture',
        description: 'Tests usability principles, hierarchy, and workflow clarity.',
        mcqs: [
          {
            prompt:
              'When designing a complex data table with 12 columns and inline actions, what improves scanability most without hiding critical context?',
            options: [
              'Center-aligning all text and numbers with decorative badges on every cell',
              'Right-aligning tabular numerals, left-aligning text, establishing clear primary/secondary column hierarchy, and revealing secondary actions cleanly',
              'Using 6 different saturated font colors per row',
              'Placing every row inside a nested accordion',
            ],
            correctOptionIndex: 1,
            explanation:
              'Tabular numeric right-alignment, restrained color, and clear hierarchy make dense data fast to scan.',
          },
          {
            prompt:
              'A user submits a destructive action ("Delete Workspace"). Which UX pattern prevents accidental data loss while keeping the flow respectful?',
            options: [
              'Deleting silently with no feedback',
              'Clear confirmation explaining irreversible impact (or soft-delete with Undo) and a distinct destructive button label like "Delete Workspace"',
              'Using two identical buttons labeled "OK" and "Continue"',
              'Showing a generic browser alert with error code 500',
            ],
            correctOptionIndex: 1,
            explanation:
              'Specific verb labels, explicit consequence copy, or undo recovery prevent costly mistakes.',
          },
          {
            prompt:
              'In a multi-step checkout or application form, when should inline validation errors appear?',
            options: [
              'On every single keystroke before the user finishes typing an email address',
              'On field blur or submit (with immediate clearing as the user fixes the error)',
              'Only after wiping all form inputs clean',
              'Never show field-level hints',
            ],
            correctOptionIndex: 1,
            explanation:
              'Reward early, punish late: validate on blur/submit and clear errors immediately once valid.',
          },
          {
            prompt:
              'Which principle explains why grouping related form controls with tighter internal spacing than external section spacing speeds comprehension?',
            options: [
              'Gestalt Law of Proximity',
              'Moore’s Law',
              'Parkinson’s Law',
              'Conway’s Law',
            ],
            correctOptionIndex: 0,
            explanation:
              'Proximity visually communicates relationships without needing heavy boxes or borders around everything.',
          },
        ],
      },
      {
        key: 'accessibility_systems',
        title: 'Section 2: Accessibility & Design Systems',
        description: 'Evaluates WCAG compliance, token architecture, and responsive design.',
        mcqs: [
          {
            prompt:
              'Under WCAG 2.1 AA, what is the minimum color contrast ratio required for normal-sized body text?',
            options: ['2.0 : 1', '4.5 : 1', '1.5 : 1', '10.0 : 1'],
            correctOptionIndex: 1,
            explanation: 'WCAG AA requires at least 4.5:1 for normal text and 3:1 for large text/UI components.',
          },
          {
            prompt:
              'Why should status states (Error, Warning, Success) never rely solely on color?',
            options: [
              'Color uses more CSS bytes',
              'Color-blind users and screen-reader users need paired icons, clear text labels, or ARIA semantics to perceive status reliably',
              'Browsers ignore hex codes on mobile',
              'Icons are always bigger than text',
            ],
            correctOptionIndex: 1,
            explanation:
              'Pairing color with iconography and explicit text ensures accessible state perception for everyone.',
          },
          {
            prompt:
              'In a scalable design system, why are semantic tokens (e.g., `surface-primary`, `text-muted`, `accent-action`) preferred over raw palette tokens (`blue-600`) inside components?',
            options: [
              'Semantic tokens allow theming, dark mode, and brand updates centrally without hunting through every component',
              'Raw hex tokens do not render in Safari',
              'Semantic tokens remove the need for typography scales',
              'They increase bundle size intentionally',
            ],
            correctOptionIndex: 0,
            explanation:
              'Semantic tokens decouple design intent from raw palette values.',
          },
          {
            prompt:
              'What is the recommended minimum touch target size for interactive mobile controls to prevent mistaps?',
            options: ['16 × 16 px', '44 × 44 px (or 48 × 48 dp)', '20 × 20 px', '100 × 100 px'],
            correctOptionIndex: 1,
            explanation:
              '44px–48px touch targets follow Apple HIG, Material, and WCAG accessibility guidelines.',
          },
        ],
      },
      {
        key: 'research_craft',
        title: 'Section 3: User Research & Usability Testing',
        description: 'Checks unbiased research synthesis and iterative validation.',
        mcqs: [
          {
            prompt:
              'During a moderated usability test, a participant struggles to find the export button and asks "Did I click the right thing?" How should the facilitator respond?',
            options: [
              'Point directly to the button so they finish faster',
              'Stay neutral and ask "What did you expect to happen there?" to uncover their mental model',
              'End the session immediately',
              'Explain the backend architecture',
            ],
            correctOptionIndex: 1,
            explanation:
              'Neutral probing reveals true mental models without biasing participant behavior.',
          },
          {
            prompt:
              'Why are task-based usability tests with 5–8 representative users more diagnostic than asking users "Do you like this layout?"',
            options: [
              'Users often give polite opinions that contradict where they actually stumble during real tasks',
              '5 users give statistically significant revenue forecasts',
              'Opinion polls are illegal in UX',
              'Task tests require zero preparation',
            ],
            correctOptionIndex: 0,
            explanation:
              'Observed task behavior exposes real usability friction far more reliably than stated preference.',
          },
          {
            prompt:
              'Which state is most often forgotten in design handoff and causes broken engineering implementations?',
            options: [
              'The happy-path desktop mockup with ideal 10-character names',
              'Empty states, loading skeletons, long-text truncation, error recovery, and keyboard focus states',
              'The app logo SVG',
              'The marketing hero banner',
            ],
            correctOptionIndex: 1,
            explanation:
              'Designing edge states (empty, loading, error, overflow, focus) ensures production quality.',
          },
          {
            prompt:
              'When designing a responsive dashboard that moves from 1440px desktop to 390px mobile, what is the best approach for multi-column cards?',
            options: [
              'Shrink the desktop layout proportionally with horizontal scroll',
              'Reflow into a single prioritized vertical column with collapsible secondary filters and readable tap targets',
              'Hide 80% of core data on mobile',
              'Force landscape orientation',
            ],
            correctOptionIndex: 1,
            explanation:
              'Prioritized vertical reflow preserves task completion without horizontal scrolling or tiny text.',
          },
        ],
      },
    ],
    appliedSection: {
      title: 'Section 4: Applied UX Redesign Case',
      description: 'Write a concise design breakdown covering hierarchy, states, and validation (4–8 sentences).',
      scenarios: [
        {
          prompt:
            'Users uploading bulk files frequently abandon a dense 4-panel dashboard because they cannot tell which files succeeded, which failed, or what to click next. Describe how you simplify visual hierarchy, progress feedback, error recovery, and accessibility.',
          rubricKeywords: ['hierarchy', 'progress', 'error', 'empty', 'feedback', 'cta', 'contrast', 'retry', 'status', 'usab'],
          explanation:
            'Strong answers establish one primary CTA, inline per-file progress/retry recovery, clear contrast/accessible status text, and clean progressive disclosure.',
        },
      ],
    },
  },

  marketing_growth: {
    fieldLabel: 'Marketing & Growth Strategy',
    sections: [
      {
        key: 'acquisition_attribution',
        title: 'Section 1: Acquisition, Funnel & Attribution',
        description: 'Tests channel math, CAC/ROAS discipline, and attribution models.',
        mcqs: [
          {
            prompt:
              'A paid search campaign spends $20,000, generates 400 leads, and closes 20 customers at $4,000 LTV each. What are the CAC and LTV:CAC ratio?',
            options: [
              'CAC = $50, LTV:CAC = 80:1',
              'CAC = $1,000, LTV:CAC = 4:1',
              'CAC = $2,000, LTV:CAC = 2:1',
              'CAC = $400, LTV:CAC = 10:1',
            ],
            correctOptionIndex: 1,
            explanation: '$20,000 / 20 customers = $1,000 CAC; $4,000 / $1,000 = 4:1 LTV:CAC.',
          },
          {
            prompt:
              'Why can relying strictly on Last-Click attribution cause teams to under-invest in upper-funnel demand generation?',
            options: [
              'Last-Click ignores direct traffic',
              'It gives 100% credit to the final branded search click and 0% credit to the content/social touchpoints that created awareness',
              'Last-Click cannot track conversions',
              'It double-counts impressions',
            ],
            correctOptionIndex: 1,
            explanation:
              'Last-click systematically over-credits branded search/retargeting while starving awareness channels.',
          },
          {
            prompt:
              'Which experiment proves true incremental lift from a retargeting ad campaign rather than organic conversions that would have happened anyway?',
            options: [
              'Checking total click-through rate (CTR)',
              'A randomized geo or user-level holdout (lift) test comparing exposed vs. unexposed control groups',
              'Increasing daily ad budget by 20%',
              'Counting social likes',
            ],
            correctOptionIndex: 1,
            explanation:
              'Holdout incrementality tests isolate net-new conversions caused by ad exposure.',
          },
          {
            prompt:
              'If landing page conversion rate rises from 2.5% to 5.0% while CPC stays constant, what happens to Cost Per Lead (CPL)?',
            options: ['Doubles', 'Drops by 50%', 'Stays unchanged', 'Drops by 10%'],
            correctOptionIndex: 1,
            explanation: 'Doubling conversion rate halves acquisition cost at the same CPC.',
          },
        ],
      },
      {
        key: 'positioning_lifecycle',
        title: 'Section 2: Positioning, SEO & Lifecycle Retention',
        description: 'Evaluates messaging clarity, organic loops, and lifecycle optimization.',
        mcqs: [
          {
            prompt:
              'What makes a B2B landing page hero convert significantly better than generic feature lists?',
            options: [
              'Buzzword-heavy slogans with 4 competing CTAs',
              'A specific ICP value proposition tied to a measurable pain point, clear proof, and one unmistakable primary CTA',
              'Auto-playing background music',
              'Hiding pricing and product visuals behind a 12-field form',
            ],
            correctOptionIndex: 1,
            explanation:
              'Clear audience fit, tangible outcome, social proof, and a focused CTA reduce friction.',
          },
          {
            prompt:
              'In lifecycle email marketing, which trigger typically drives higher conversion than batch weekly newsletters?',
            options: [
              'Sending identical blasts to unengaged contacts daily',
              'Behavior-triggered flows tied to high-intent actions (e.g., incomplete onboarding step or usage threshold hit)',
              'Removing unsubscribe links',
              'Using image-only emails with no alt text',
            ],
            correctOptionIndex: 1,
            explanation:
              'Contextual behavioral triggers reach users at the exact moment of intent.',
          },
          {
            prompt:
              'Which SEO practice builds durable compounding organic traffic for a SaaS brand?',
            options: [
              'Stuffing hidden keywords in white text at the footer',
              'Mapping high-intent problem/comparison queries to authoritative, fast-loading pages with strong internal linking and clear conversion paths',
              'Buying 5,000 low-quality directory backlinks',
              'Publishing duplicate AI-rewritten articles',
            ],
            correctOptionIndex: 1,
            explanation:
              'Intent-aligned authoritative content paired with clean technical SEO compounds sustainably.',
          },
          {
            prompt:
              'When email open/click rates plummet and bounce rates rise above 5%, what should you audit first?',
            options: [
              'Font family on the logo',
              'SPF/DKIM/DMARC authentication, list hygiene/sunset policies, and spam-complaint rates',
              'Instagram bio links',
              'Print brochure colors',
            ],
            correctOptionIndex: 1,
            explanation:
              'Deliverability depends on DNS authentication and pruning unengaged/invalid addresses.',
          },
        ],
      },
      {
        key: 'experimentation_budget',
        title: 'Section 3: Growth Loops & Budget Allocation',
        description: 'Measures marginal ROI thinking and sustainable growth mechanics.',
        mcqs: [
          {
            prompt:
              'Channel A has $80 blended CAC but $260 marginal CAC on the next $10k spent. Channel B has $120 blended CAC and $130 marginal CAC. Where should the next $10k go?',
            options: [
              'Channel A because its historical blended CAC is lower',
              'Channel B because marginal CAC ($130) beats Channel A’s marginal CAC ($260)',
              'Split 90/10 toward Channel A',
              'Pause both channels',
            ],
            correctOptionIndex: 1,
            explanation:
              'Budget allocation must optimize marginal efficiency, not historical blended averages.',
          },
          {
            prompt:
              'What distinguishes a true Product-Led Growth loop from a linear paid funnel?',
            options: [
              'PLG loops require zero product engineering',
              'Output of one user cohort (e.g., shared artifacts, invites, public templates) directly acquires the next cohort with compounding efficiency',
              'PLG means turning off analytics',
              'Linear funnels have higher virality',
            ],
            correctOptionIndex: 1,
            explanation:
              'Self-reinforcing loops reinvest user output into new acquisition, lowering blended CAC over time.',
          },
          {
            prompt:
              'When A/B testing ad creatives, why should you test distinct messaging angles before micro-testing button colors?',
            options: [
              'Button colors cannot be tracked',
              'Core value propositions and audience hooks produce order-of-magnitude conversion swings compared to tiny visual tweaks',
              'Ad platforms prohibit color changes',
              'Messaging angles require smaller sample sizes only when traffic is zero',
            ],
            correctOptionIndex: 1,
            explanation:
              'High-leverage messaging hypotheses yield detectable lift far faster than micro-optimizations.',
          },
          {
            prompt:
              'A webinar generated 1,200 registrants at $8/lead, yet zero closed-won deals after 60 days. What is the key takeaway?',
            options: [
              'Double webinar budget because CPL is low',
              'Optimize toward pipeline/revenue quality (SQLs and pipeline $) rather than vanity CPL',
              'Stop using a CRM',
              'Shorten the webinar by 5 minutes only',
            ],
            correctOptionIndex: 1,
            explanation:
              'Cheap unqualified leads waste sales capacity; measure cost per qualified pipeline dollar.',
          },
        ],
      },
    ],
    appliedSection: {
      title: 'Section 4: Applied Growth Strategy Case',
      description: 'Outline a concise data-driven growth plan (4–8 sentences).',
      scenarios: [
        {
          prompt:
            'Paid search CAC doubled over 2 quarters as competitors bid up core keywords. Outline a 90-day plan covering conversion rate optimization, channel diversification, and incrementality measurement to restore target LTV:CAC.',
          rubricKeywords: ['cac', 'ltv', 'conversion', 'cro', 'seo', 'content', 'holdout', 'marginal', 'cohort', 'pipeline'],
          explanation:
            'Strong answers combine landing-page CRO, marginal channel reallocation, organic/referral loop investments, and pipeline-based incrementality tracking.',
        },
      ],
    },
  },

  healthcare_clinical: {
    fieldLabel: 'Clinical & Healthcare Operations',
    sections: [
      {
        key: 'clinical_safety',
        title: 'Section 1: Patient Safety & Clinical Protocols',
        description: 'Tests evidence-based triage, safety checklists, and risk escalation.',
        mcqs: [
          {
            prompt:
              'What is the primary purpose of a standardized handoff protocol (such as SBAR or I-PASS) during shift transitions?',
            options: [
              'Reducing documentation length by skipping allergies',
              'Preventing communication omissions on critical patient status, pending actions, and contingency plans',
              'Replacing electronic health records',
              'Delaying patient discharge',
            ],
            correctOptionIndex: 1,
            explanation:
              'Structured handoffs sharply reduce preventable adverse events caused by miscommunication.',
          },
          {
            prompt:
              'When an unexpected medication near-miss occurs on a unit, which organizational response improves long-term patient safety most?',
            options: [
              'Ignoring it since no harm reached the patient',
              'Non-punitive incident reporting followed by root-cause analysis of workflow/system barriers',
              'Punishing the clinician privately without reviewing the workflow',
              'Removing barcode scanning steps to move faster',
            ],
            correctOptionIndex: 1,
            explanation:
              'Just-culture reporting and system-level root-cause fixes prevent near-misses from becoming harm events.',
          },
          {
            prompt:
              'Which safeguard is mandatory before administering high-alert medications?',
            options: [
              'Verifying patient identity using at least two independent identifiers and confirming dose/route/timing checks',
              'Relying on room number alone',
              'Skipping allergy cross-check if the patient looks stable',
              'Verbal confirmation from another patient',
            ],
            correctOptionIndex: 0,
            explanation:
              'Two-identifier verification plus five-rights / barcode verification prevent wrong-patient and dosing errors.',
          },
          {
            prompt:
              'Under HIPAA / healthcare privacy regulations, what does the "Minimum Necessary" standard require?',
            options: [
              'Sharing full patient charts with all staff for convenience',
              'Limiting PHI access and disclosure strictly to the minimum information needed for the authorized clinical or operational task',
              'Deleting patient records after 24 hours',
              'Storing unencrypted notes on personal phones',
            ],
            correctOptionIndex: 1,
            explanation:
              'Minimum Necessary enforces role-scoped PHI access to safeguard patient confidentiality.',
          },
        ],
      },
      {
        key: 'triage_quality',
        title: 'Section 2: Triage, Quality Metrics & Care Coordination',
        description: 'Evaluates clinical workflow efficiency and outcome measurement.',
        mcqs: [
          {
            prompt:
              'A clinic sees 30-day hospital readmission rates climb among chronic heart-failure patients. Which intervention most directly addresses post-discharge gaps?',
            options: [
              'Waiting until patients return to the ED',
              'Structured 48–72 hour follow-up calls, medication reconciliation, and clear red-flag escalation plans',
              'Shortening discharge teaching to 1 minute',
              'Canceling outpatient appointments',
            ],
            correctOptionIndex: 1,
            explanation:
              'Timely transitional care and medication reconciliation catch early decompensation before readmission.',
          },
          {
            prompt:
              'When evaluating a clinical diagnostic screening test, why is high Sensitivity prioritized for initial triage of a life-threatening condition?',
            options: [
              'High sensitivity minimizes false negatives so serious cases are not missed',
              'High sensitivity eliminates the need for confirmatory tests',
              'High sensitivity guarantees zero false positives',
              'Sensitivity only measures cost',
            ],
            correctOptionIndex: 0,
            explanation:
              'High sensitivity ensures true positive cases are caught early during initial screening.',
          },
          {
            prompt:
              'Which operational metric best exposes bottlenecks between patient arrival and clinical evaluation?',
            options: [
              'Total annual hospital revenue',
              'Door-to-provider time segmented by acuity level and shift',
              'Number of brochures printed',
              'Parking lot capacity',
            ],
            correctOptionIndex: 1,
            explanation:
              'Acuity-segmented door-to-provider time pinpoints triage and staffing bottlenecks.',
          },
          {
            prompt:
              'What is the first priority when triaging multiple simultaneous patients?',
            options: [
              'Strict first-come, first-served order regardless of vital signs',
              'Immediate stabilization of airway, breathing, circulation (ABCs) and acute life-threatening acuity',
              'Insurance verification before assessment',
              'Alphabetical sorting',
            ],
            correctOptionIndex: 1,
            explanation:
              'Clinical acuity and ABC stabilization always take precedence over arrival order.',
          },
        ],
      },
      {
        key: 'evidence_compliance',
        title: 'Section 3: Evidence-Based Practice & Compliance',
        description: 'Tests clinical governance, documentation integrity, and ethics.',
        mcqs: [
          {
            prompt:
              'In clinical quality improvement (PDSA cycles), what does the "Study" phase accomplish?',
            options: [
              'Skipping measurement after deploying a change',
              'Comparing observed outcome and balancing metrics against baseline predictions before deciding to adopt, adapt, or abandon',
              'Writing policy manuals without testing',
              'Eliminating frontline feedback',
            ],
            correctOptionIndex: 1,
            explanation:
              'PDSA requires empirical verification of both target improvements and unintended balancing effects.',
          },
          {
            prompt:
              'Why must informed consent verify patient comprehension rather than merely collecting a signature?',
            options: [
              'Ethical and legal valid consent requires that the patient understands risks, benefits, and alternatives in plain language',
              'Signatures are optional for surgery',
              'Comprehension checks replace documentation',
              'Only family members need explanations',
            ],
            correctOptionIndex: 0,
            explanation:
              'Teach-back and plain-language communication ensure genuinely informed autonomous decisions.',
          },
          {
            prompt:
              'Which documentation error creates the highest medico-legal and patient-safety risk in an EHR?',
            options: [
              'Timely, objective charting with timestamps',
              'Copy-forwarding outdated exam notes without verifying current patient status',
              'Recording exact vital sign times',
              'Documenting medication reconciliation',
            ],
            correctOptionIndex: 1,
            explanation:
              'Note bloat and unverified copy-forward propagate stale or incorrect clinical facts.',
          },
          {
            prompt:
              'When implementing a new clinical decision-support alert in an EHR, what prevents "alert fatigue"?',
            options: [
              'Triggering pop-up alerts for every minor lab variation',
              'Tiering alerts by clinical severity, suppressing low-value noise, and auditing override rates regularly',
              'Turning off all drug-interaction alerts',
              'Using smaller fonts',
            ],
            correctOptionIndex: 1,
            explanation:
              'High-signal tiered alerts maintain clinician attention for truly critical warnings.',
          },
        ],
      },
    ],
    appliedSection: {
      title: 'Section 4: Applied Clinical Workflow Case',
      description: 'Write a concise structured operational/clinical response (4–8 sentences).',
      scenarios: [
        {
          prompt:
            'An outpatient clinic experiences a 22% lab follow-up delay rate where abnormal results sit unreviewed for >72 hours. Propose a closed-loop tracking workflow, escalation SLA, and quality metric to eliminate missed abnormal results.',
          rubricKeywords: ['closed-loop', 'escalat', 'sla', 'triage', 'alert', 'audit', 'ehr', 'patient', 'protocol', 'metric'],
          explanation:
            'Strong answers specify automated critical-result routing, clear time-bound escalation backup coverage, patient notification confirmation, and weekly audit metrics.',
        },
      ],
    },
  },

  general_domain: {
    fieldLabel: 'Role & Domain Assessment',
    sections: [
      {
        key: 'analytical_execution',
        title: 'Section 1: Analytical Problem Solving & Data Reasoning',
        description: 'Tests quantitative judgment, root-cause analysis, and decision quality.',
        mcqs: [
          {
            prompt:
              'A team’s average ticket resolution time improved by 20% this month, yet customer satisfaction (CSAT) dropped sharply. What is the most likely analytical explanation?',
            options: [
              'Faster responses always reduce satisfaction',
              'Agents may be closing tickets prematurely without resolving root causes, causing repeat contacts (reopen rate spike)',
              'The sample size was too large',
              'Average time and CSAT are mathematically identical',
            ],
            correctOptionIndex: 1,
            explanation:
              'Optimizing speed without a quality guardrail (first-contact resolution / reopen rate) degrades real outcomes.',
          },
          {
            prompt:
              'When diagnosing why a key operational KPI dropped 18% week-over-week, what is the strongest first step?',
            options: [
              'Change three workflows at once without checking data',
              'Segment the drop by region, customer tier, channel, and step in the workflow to isolate where the variance occurred',
              'Wait four weeks to see if it fixes itself',
              'Recalculate the KPI using a different formula',
            ],
            correctOptionIndex: 1,
            explanation:
              'Segmentation narrows a broad aggregate drop down to the exact affected cohort or process step.',
          },
          {
            prompt:
              'You have 3 high-priority deliverables due Friday and discover on Tuesday that a dependency will slip by 3 days. What is the best operational response?',
            options: [
              'Wait until Friday afternoon to mention the delay',
              'Escalate early on Tuesday with clear impact, propose a de-scoped Milestone 1 or workaround, and re-sequence unblocked work',
              'Drop quality checks on all 3 deliverables',
              'Ignore the dependency and hope it resolves',
            ],
            correctOptionIndex: 1,
            explanation:
              'Early transparent escalation paired with concrete options preserves trust and delivery momentum.',
          },
          {
            prompt:
              'Which metric structure best guards against unintended side effects when setting team targets?',
            options: [
              'A single volume target with no quality checks',
              'Pairing a primary output KPI with at least one quality/efficiency guardrail metric',
              'Tracking 45 unprioritized metrics equally',
              'Measuring hours logged instead of outcomes',
            ],
            correctOptionIndex: 1,
            explanation:
              'Paired output + guardrail metrics prevent gaming and protect customer/business quality.',
          },
        ],
      },
      {
        key: 'process_operations',
        title: 'Section 2: Process Design, Quality & Risk Management',
        description: 'Evaluates workflow scalability, error prevention, and resource prioritization.',
        mcqs: [
          {
            prompt:
              'A recurring manual process takes 12 hours/week and has a 9% error rate. Which improvement delivers the most durable reduction in errors?',
            options: [
              'Sending a reminder email asking staff to be more careful',
              'Standardizing input validation, automating repetitive transfers, and adding a quick pre-submission check',
              'Adding three extra manual approval signatures',
              'Doing the work only on weekends',
            ],
            correctOptionIndex: 1,
            explanation:
              'Mistake-proofing inputs and automating repetitive steps fix systemic error sources rather than relying on memory.',
          },
          {
            prompt:
              'When rolling out a new operational SOP across 50 team members, what ensures real adoption beyond day one?',
            options: [
              'Uploading a 30-page PDF with no training',
              'Piloting with a small group, incorporating friction feedback, embedding checklists into daily tools, and tracking compliance metrics',
              'Announcing it once in a busy chat channel',
              'Eliminating feedback channels',
            ],
            correctOptionIndex: 1,
            explanation:
              'Piloting, workflow integration, and measurable adoption tracking make process changes stick.',
          },
          {
            prompt:
              'If an initiative’s upside is moderate and failure is easily reversible ("two-way door"), how should decision speed be calibrated?',
            options: [
              'Require 6 weeks of committee sign-offs',
              'Decide quickly with clear success criteria and a rollback trigger so the team learns fast',
              'Avoid making any decision',
              'Treat it with the same governance as an irreversible legal contract',
            ],
            correctOptionIndex: 1,
            explanation:
              'Matching decision rigor to reversibility keeps execution fast without exposing the business to irreversible risk.',
          },
          {
            prompt:
              'What is the most effective output of a post-incident review after a major delivery miss?',
            options: [
              'Assigning personal blame to one team member',
              'Documenting timeline, root causes, and concrete time-bound preventive actions with named owners',
              'Deleting chat history',
              'Skipping follow-up once the issue is resolved',
            ],
            correctOptionIndex: 1,
            explanation:
              'Blameless root-cause reviews with owned corrective actions prevent repeat failures.',
          },
        ],
      },
      {
        key: 'stakeholder_domain',
        title: 'Section 3: Cross-Functional Execution & Domain Rigor',
        description: 'Checks structured decision framing, trade-off clarity, and execution standards.',
        mcqs: [
          {
            prompt:
              'Two senior stakeholders disagree on quarterly priorities. How do you drive a crisp resolution?',
            options: [
              'Agree separately with both stakeholders',
              'Frame a concise 1-page comparison quantifying business impact, cost, risks, and a clear recommendation for joint sign-off',
              'Delay the project indefinitely',
              'Escalate with zero data or proposed options',
            ],
            correctOptionIndex: 1,
            explanation:
              'Data-backed trade-off framing with an explicit recommendation accelerates alignment.',
          },
          {
            prompt:
              'When presenting a monthly business review to executives, which structure communicates status most clearly?',
            options: [
              'Chronological diary of every meeting attended',
              'Lead with headline KPI variance vs. target, top root causes, key risks, and concrete next actions with owners/dates',
              'Raw unformatted spreadsheet dumps',
              'Only reporting positive numbers and omitting misses',
            ],
            correctOptionIndex: 1,
            explanation:
              'Bottom-line-up-front (BLUF) reporting highlights variance, root cause, and owned next steps immediately.',
          },
          {
            prompt:
              'Before automating or outsourcing a core workflow, what must be established first?',
            options: [
              'A clear baseline of cycle time, error rate, edge cases, and clear SLA definitions',
              'Deleting existing documentation',
              'Signing the longest possible vendor lock-in',
              'Removing internal oversight',
            ],
            correctOptionIndex: 0,
            explanation:
              'Baseline metrics and explicit SLAs let you verify whether automation/outsourcing genuinely improves outcomes.',
          },
          {
            prompt:
              'When working with incomplete data under a tight deadline, what is the strongest analytical standard?',
            options: [
              'Fabricate missing numbers so the chart looks complete',
              'State explicit assumptions, run sensitivity ranges, and highlight what decision would change if assumptions shift',
              'Refuse to provide any recommendation',
              'Hide data limitations in a footnote',
            ],
            correctOptionIndex: 1,
            explanation:
              'Transparent assumptions and sensitivity bounds enable sound decisions even under uncertainty.',
          },
        ],
      },
    ],
    appliedSection: {
      title: 'Section 4: Applied Role Scenario',
      description: 'Provide a concise, structured operational plan related to this role (4–8 sentences).',
      scenarios: [
        {
          prompt:
            'You inherit a core workflow for this role where turnaround time has slipped 40% while error rework doubled. Outline how you diagnose the bottleneck in week 1, stabilize quality in week 2, and measure sustained improvement over 30 days.',
          rubricKeywords: ['bottleneck', 'metric', 'root', 'sla', 'quality', 'rework', 'process', 'owner', 'baseline', 'audit'],
          explanation:
            'Strong answers establish a baseline, segment bottlenecks, introduce standardized quality gates, and track both speed and rework guardrails.',
        },
        {
          prompt:
            'Leadership asks you to scale output by 3x next quarter without expanding headcount. Explain which bottlenecks you would measure first, what you would standardize or automate, and which guardrail metrics ensure quality does not degrade.',
          rubricKeywords: ['scale', 'automat', 'standard', 'bottleneck', 'guardrail', 'quality', 'kpi', 'priorit', 'capacity', 'error'],
          explanation:
            'Strong answers quantify capacity constraints, prioritize high-ROI automation/standardization, and enforce quality guardrails.',
        },
      ],
    },
  },
};

/** Pick K distinct items deterministically using candidateSeed so different candidates get different question sets */
function pickDistinctRotated<T>(items: T[], count: number, seed: number, salt: number): T[] {
  if (items.length <= count) return [...items];
  // Deterministic Fisher-Yates shuffle using LCG driven by seed + salt
  const copy = [...items];
  let state = (seed ^ Math.imul(salt + 1, 2654435761)) >>> 0;
  for (let i = copy.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

/** Deterministic option permutation per candidate so answer positions also vary cleanly */
function permuteMcqOptions(
  mcq: McqTemplate,
  seed: number,
  qIndex: number
): { options: string[]; correctOptionIndex: number } {
  const indexed = mcq.options.map((text, idx) => ({
    text,
    isCorrect: idx === mcq.correctOptionIndex,
  }));
  const rotated = pickDistinctRotated(indexed, indexed.length, seed, qIndex + 97);
  return {
    options: rotated.map((r) => r.text),
    correctOptionIndex: Math.max(
      0,
      rotated.findIndex((r) => r.isCorrect)
    ),
  };
}

export function generateDeterministicFieldQuiz(params: {
  token: string;
  jobId: string;
  jobTitle: string;
  jobDescription?: string;
  mustHaveSkills?: string[];
  candidateId: string;
  candidateCode: string;
  candidateName: string;
  passingScore?: number;
}): ServerCandidateQuiz {
  const fieldKey = detectJobField(
    params.jobTitle,
    params.jobDescription || '',
    params.mustHaveSkills || []
  );
  const bank = FIELD_BANKS[fieldKey];
  const seed = hashCandidateSeed(`${params.token}::${params.candidateId}::${params.candidateCode}`);
  const variantNumber = (seed % 900) + 100;

  const sections: ServerQuizSection[] = bank.sections.map((sec, sIdx) => {
    const picked = pickDistinctRotated(sec.mcqs, 2, seed, sIdx * 13 + 7);
    return {
      id: `sec-${sec.key}`,
      title: sec.title,
      description: sec.description,
      questions: picked.map((mcq, qIdx) => {
        const perm = permuteMcqOptions(mcq, seed, sIdx * 10 + qIdx);
        return {
          id: `q-${sIdx + 1}-${qIdx + 1}`,
          type: 'mcq',
          prompt: mcq.prompt,
          options: perm.options,
          correctOptionIndex: perm.correctOptionIndex,
          explanation: mcq.explanation,
          points: 12,
        };
      }),
    };
  });

  // Add Section 4: Applied Field Problem tailored to the role & varied per candidate
  const scenarioPool = bank.appliedSection.scenarios;
  const chosenScenario = scenarioPool[seed % scenarioPool.length];
  const roleContextPrefix = params.jobTitle?.trim()
    ? `[Role Context: ${params.jobTitle.trim()}] `
    : '';

  sections.push({
    id: 'sec-applied-case',
    title: bank.appliedSection.title,
    description: bank.appliedSection.description,
    questions: [
      {
        id: 'q-4-1',
        type: 'short_answer',
        prompt: `${roleContextPrefix}${chosenScenario.prompt}`,
        rubricKeywords: chosenScenario.rubricKeywords,
        explanation: chosenScenario.explanation,
        points: 28,
      },
    ],
  });

  return {
    token: params.token,
    jobId: params.jobId,
    jobTitle: params.jobTitle || 'Role Assessment',
    fieldLabel: bank.fieldLabel,
    candidateId: params.candidateId,
    candidateCode: params.candidateCode,
    candidateName: params.candidateName,
    estimatedMinutes: 25,
    passingScore: params.passingScore ?? 75,
    variantNumber,
    sections,
    generatedAt: new Date().toISOString(),
  };
}

/** Strips answer keys before sending an active quiz to the candidate browser */
export function sanitizeQuizForCandidate(quiz: ServerCandidateQuiz): ServerCandidateQuiz {
  return {
    ...quiz,
    sections: quiz.sections.map((sec) => ({
      ...sec,
      questions: sec.questions.map((q) => ({
        id: q.id,
        type: q.type,
        prompt: q.prompt,
        options: q.options,
        points: q.points,
      })),
    })),
  };
}

/** Grades a submitted multi-section candidate quiz deterministically across all sections */
export function gradeCandidateQuiz(
  quiz: ServerCandidateQuiz,
  answers: Record<string, number | string>
): ServerQuizGradeResult {
  let totalEarned = 0;
  let totalMax = 0;
  const sectionScores: ServerQuizSectionScore[] = [];
  const questionFeedback: ServerQuizGradeResult['questionFeedback'] = [];

  for (const sec of quiz.sections) {
    let secEarned = 0;
    let secMax = 0;

    for (const q of sec.questions) {
      secMax += q.points;
      totalMax += q.points;
      const ans = answers[q.id];

      if (q.type === 'mcq') {
        const selectedIdx = typeof ans === 'number' ? ans : Number(ans);
        const isCorrect =
          Number.isInteger(selectedIdx) && selectedIdx === q.correctOptionIndex;
        const pts = isCorrect ? q.points : 0;
        secEarned += pts;
        totalEarned += pts;
        questionFeedback.push({
          questionId: q.id,
          correct: isCorrect,
          earnedPoints: pts,
          maxPoints: q.points,
          note: isCorrect
            ? `Correct. ${q.explanation || ''}`.trim()
            : `Incorrect. ${q.explanation || 'Review core concept.'}`.trim(),
        });
      } else {
        // Short-answer applied field scenario graded strictly on depth + domain coverage + quantification
        const rawText = typeof ans === 'string' ? ans.trim() : '';
        const lower = rawText.toLowerCase();
        const words = rawText.split(/\s+/).filter(Boolean).length;
        const keywords = q.rubricKeywords && q.rubricKeywords.length > 0 ? q.rubricKeywords : [];
        const matchedKeywords = keywords.filter((kw) => lower.includes(kw.toLowerCase())).length;
        const hasSpecifics = /\d+%|\d+\s*(ms|s|min|hr|hrs|k|m|x|days|weeks)|p9[59]|\$\d+/i.test(rawText);

        let ratio = 0;
        if (words >= 8) {
          const depthRatio = Math.min(0.45, (words / 75) * 0.45);
          const kwRatio =
            keywords.length > 0
              ? Math.min(0.45, (matchedKeywords / Math.min(4, keywords.length)) * 0.45)
              : Math.min(0.45, (words / 60) * 0.45);
          const quantBonus = hasSpecifics ? 0.1 : 0;
          ratio = Math.min(1, depthRatio + kwRatio + quantBonus);
        }

        const pts = Math.round(q.points * ratio);
        secEarned += pts;
        totalEarned += pts;
        questionFeedback.push({
          questionId: q.id,
          correct: ratio >= 0.7,
          earnedPoints: pts,
          maxPoints: q.points,
          note:
            ratio >= 0.75
              ? `Strong applied answer (${pts}/${q.points} pts) with concrete domain reasoning.`
              : ratio >= 0.45
              ? `Partial credit (${pts}/${q.points} pts). Add more concrete trade-offs, metrics, or failure handling.`
              : `Insufficient detail (${pts}/${q.points} pts). ${q.explanation || 'Provide a concrete field solution.'}`,
        });
      }
    }

    sectionScores.push({
      sectionId: sec.id,
      title: sec.title,
      score: secMax > 0 ? Math.round((secEarned / secMax) * 100) : 0,
      earnedPoints: secEarned,
      maxPoints: secMax,
    });
  }

  const score = totalMax > 0 ? Math.round((totalEarned / totalMax) * 100) : 0;
  const passed = score >= (quiz.passingScore || 75);
  const strongest = [...sectionScores].sort((a, b) => b.score - a.score)[0];
  const weakest = [...sectionScores].sort((a, b) => a.score - b.score)[0];

  const reviewerSummary = passed
    ? `Passed field assessment (${score}/100 across ${sectionScores.length} sections). Strongest in ${strongest?.title || 'core concepts'} (${strongest?.score ?? score}%).`
    : `Scored ${score}/100 (below ${quiz.passingScore || 75}% bar). Weakest area: ${weakest?.title || 'applied scenarios'} (${weakest?.score ?? score}%).`;

  return {
    score,
    passed,
    sectionScores,
    reviewerSummary,
    submittedAt: new Date().toISOString(),
    questionFeedback,
  };
}
