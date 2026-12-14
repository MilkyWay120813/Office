import type {
  AssessmentQuizQuestion,
  ExamLongAnswerQuestion,
  ExamSectionKey,
} from '../types/recruiting';

export type McqSectionKey = Exclude<ExamSectionKey, 'long_answer'>;

export interface ExamSectionMeta {
  key: ExamSectionKey;
  label: string;
  shortLabel: string;
  description: string;
  questionCount: number;
  totalMarks: number;
}

export interface GeneratedExamMcq {
  id: string;
  number: number; // 1..50
  section: McqSectionKey;
  question: string;
  options: string[];
  correctIndex: number;
  marks: 1;
}

export interface PublicExamMcq {
  id: string;
  number: number;
  section: McqSectionKey;
  question: string;
  options: string[];
  marks: 1;
}

export interface GeneratedExamPaper {
  variantCode: string;
  seedKey: string;
  durationMinutes: 60;
  totalMcqs: 50;
  totalLongAnswers: 2;
  maxMarks: 60; // 50 MCQ (1 mark each) + 2 Long Answer (5 marks each)
  sections: ExamSectionMeta[];
  mcqs: GeneratedExamMcq[];
  longAnswerQuestions: ExamLongAnswerQuestion[];
}

export interface PublicExamPaper extends Omit<GeneratedExamPaper, 'mcqs'> {
  mcqs: PublicExamMcq[];
}

export const EXAM_SECTIONS_META: ExamSectionMeta[] = [
  {
    key: 'technical',
    label: 'Section 1 · Technical Core',
    shortLabel: 'Technical',
    description: 'Core engineering, architecture, data, security, and systems fundamentals.',
    questionCount: 15,
    totalMarks: 15,
  },
  {
    key: 'numerical',
    label: 'Section 2 · Quantitative & Numerical',
    shortLabel: 'Numerical',
    description: 'Applied math, latency budgets, throughput sizing, SLA uptime, and probability.',
    questionCount: 10,
    totalMarks: 10,
  },
  {
    key: 'logical',
    label: 'Section 3 · Logical & Analytical',
    shortLabel: 'Logical',
    description: 'Deductive logic, sequences, invariants, constraints, and root-cause reasoning.',
    questionCount: 13,
    totalMarks: 13,
  },
  {
    key: 'applied',
    label: 'Section 4 · Applied & Practical',
    shortLabel: 'Applied',
    description: 'Real-world workplace scenarios, incident triage, trade-offs, and decision-making.',
    questionCount: 12,
    totalMarks: 12,
  },
  {
    key: 'long_answer',
    label: 'Section 5 · Long-Answer Written (5 Marks Each)',
    shortLabel: 'Long Answer',
    description: 'Two in-depth written responses evaluated on structure, trade-offs, and metrics.',
    questionCount: 2,
    totalMarks: 10,
  },
];

// --- Deterministic Seeded PRNG (FNV-1a + Mulberry32) ---

function hashStringToUint32(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seedStr: string): () => number {
  let a = hashStringToUint32(seedStr) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pickOne<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

function shuffleWithRng<T>(rng: () => number, items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface RawMcqTemplate {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
}

function shuffleMcqOptions(
  rng: () => number,
  raw: RawMcqTemplate
): { options: string[]; correctIndex: number } {
  const tagged = raw.options.map((text, idx) => ({
    text,
    isCorrect: idx === raw.correctIndex,
  }));
  const mixed = shuffleWithRng(rng, tagged);
  return {
    options: mixed.map((m) => m.text),
    correctIndex: Math.max(
      0,
      mixed.findIndex((m) => m.isCorrect)
    ),
  };
}

// --- Section 1: Technical Core Bank (26 unique questions -> 15 chosen per candidate) ---

function buildTechnicalBank(jobTitle: string): RawMcqTemplate[] {
  const role = jobTitle.trim() || 'this role';
  return [
    {
      question: `For a high-throughput API built for ${role}, why is an idempotency key essential on write endpoints?`,
      options: [
        'It compresses JSON payloads automatically',
        'It ensures safe client retries without creating duplicate side effects',
        'It replaces TLS encryption on HTTP requests',
        'It disables database transactions to boost speed',
      ],
      correctIndex: 1,
    },
    {
      question: 'Which database index structure is best suited for range queries (e.g., created_at BETWEEN t1 AND t2)?',
      options: ['Hash index', 'B-Tree index', 'Bloom filter only', 'Unindexed heap scan'],
      correctIndex: 1,
    },
    {
      question: 'What is the primary cause of a "thundering herd" problem when a hot cache entry expires?',
      options: [
        'Too many idle database connections timing out at once',
        'Hundreds of concurrent requests missing cache simultaneously and hammering the backing database',
        'DNS TTL values being set too high',
        'Clients sending malformed UTF-8 headers',
      ],
      correctIndex: 1,
    },
    {
      question: 'In distributed systems, what does the "transactional outbox" pattern reliably solve?',
      options: [
        'Atomic persistence of a database state change alongside publishing a corresponding domain event',
        'Compressing cold logs into object storage',
        'Load-balancing static CSS files across CDNs',
        'Eliminating the need for schema migrations',
      ],
      correctIndex: 0,
    },
    {
      question: 'What HTTP status code should an API return when a client exceeds its rate limit?',
      options: ['401 Unauthorized', '403 Forbidden', '429 Too Many Requests', '502 Bad Gateway'],
      correctIndex: 2,
    },
    {
      question: 'Why does parameterized SQL (prepared statements) prevent SQL injection?',
      options: [
        'It encrypts the entire database file on disk',
        'It separates SQL command structure from user-supplied literal data values',
        'It strips all spaces from user inputs',
        'It blocks all SELECT statements from running',
      ],
      correctIndex: 1,
    },
    {
      question: 'In a multi-region system, what is the main trade-off of synchronous cross-region replication?',
      options: [
        'Higher write latency in exchange for stronger durability and consistency guarantees',
        'Zero network overhead with eventual consistency',
        'Lower storage cost because only one replica is stored',
        'Automatic schema-free migrations',
      ],
      correctIndex: 0,
    },
    {
      question: 'What is the worst-case time complexity of looking up a key in a balanced binary search tree (e.g., Red-Black Tree)?',
      options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
      correctIndex: 1,
    },
    {
      question: 'Which HTTP cookie flag prevents client-side JavaScript (document.cookie) from reading a session token?',
      options: ['Secure', 'HttpOnly', 'Path=/', 'Max-Age'],
      correctIndex: 1,
    },
    {
      question: 'When diagnosing high tail latency (p99) while median latency (p50) remains low, what is the most likely culprit?',
      options: [
        'Static HTML syntax errors',
        'Lock contention, GC pauses, slow downstream dependencies, or cold caches on a subset of requests',
        'Too few comments in source files',
        'The frontend font file size',
      ],
      correctIndex: 1,
    },
    {
      question: 'What is the main advantage of cursor-based pagination over OFFSET/LIMIT pagination on large, rapidly changing tables?',
      options: [
        'It allows jumping straight to page 9,000 in constant time',
        'It avoids scanning skipped rows and prevents duplicate/missing items when new rows are inserted',
        'It requires no indexes at all',
        'It automatically sorts columns alphabetically',
      ],
      correctIndex: 1,
    },
    {
      question: 'In a microservice architecture, what is the role of a circuit breaker?',
      options: [
        'Encrypting payloads between services',
        'Failing fast when a downstream dependency is unhealthy to prevent cascading resource exhaustion',
        'Automatically upgrading container OS kernels',
        'Combining multiple databases into one table',
      ],
      correctIndex: 1,
    },
    {
      question: 'Why should password hashes use a slow, salted key derivation function like Argon2id or scrypt rather than plain SHA-256?',
      options: [
        'SHA-256 produces hashes that are too long to store',
        'Slow, memory-hard salted functions resist GPU brute-force cracking and rainbow tables',
        'scrypt allows passwords to be decrypted back to plaintext for support agents',
        'SHA-256 cannot hash ASCII characters',
      ],
      correctIndex: 1,
    },
    {
      question: 'Which isolation anomaly occurs when a transaction reads rows matching a condition, another transaction inserts a new matching row and commits, and the first transaction re-runs the query seeing the new row?',
      options: ['Dirty read', 'Phantom read', 'Deadlock', 'Buffer overflow'],
      correctIndex: 1,
    },
    {
      question: 'What does "backpressure" mean in a streaming data pipeline?',
      options: [
        'Dropping all telemetry logs silently when traffic drops',
        'Signaling upstream producers to slow down or buffer when downstream consumers are saturated',
        'Compressing TCP packets at the router layer',
        'Running background cron jobs only at midnight',
      ],
      correctIndex: 1,
    },
    {
      question: 'Which approach best reduces cold-start latency in latency-sensitive API services?',
      options: [
        'Bundling unused dev dependencies into production artifacts',
        'Lazy-loading heavy optional modules and keeping minimal warm instances',
        'Opening a brand-new database TCP connection per HTTP request',
        'Disabling HTTP keep-alive headers',
      ],
      correctIndex: 1,
    },
    {
      question: 'In observability, what uniquely distinguishes distributed tracing from isolated application logs?',
      options: [
        'Traces correlate latency and causal spans across multiple services using a shared trace ID',
        'Traces replace all metrics dashboards',
        'Logs cannot record timestamps',
        'Traces only work inside frontend browsers',
      ],
      correctIndex: 0,
    },
    {
      question: 'When designing a message queue consumer for at-least-once delivery, what must the consumer guarantee?',
      options: [
        'Messages are never retried on transient failures',
        'Processing logic is idempotent so duplicate deliveries produce the same final state',
        'Only one message is processed per hour',
        'All messages are stored exclusively in browser localStorage',
      ],
      correctIndex: 1,
    },
    {
      question: 'Why is exponential backoff with jitter preferred over fixed-interval retries?',
      options: [
        'It guarantees zero network errors',
        'It spreads retry bursts across time so recovering servers are not overwhelmed by synchronized retry waves',
        'It reduces payload byte length by 50%',
        'It bypasses TLS handshakes',
      ],
      correctIndex: 1,
    },
    {
      question: 'What is the primary purpose of Content Security Policy (CSP) headers in web applications?',
      options: [
        'Speeding up image rendering',
        'Restricting allowed script, frame, and resource origins to mitigate XSS and clickjacking',
        'Compressing JSON API responses',
        'Managing SQL database connection pools',
      ],
      correctIndex: 1,
    },
    {
      question: 'In relational database design, when is selective denormalization justified?',
      options: [
        'Whenever you want to avoid writing primary keys',
        'When read-heavy hot paths suffer from expensive multi-table joins and write consistency can be controlled',
        'On every table by default before measuring query plans',
        'Only when storing boolean flags',
      ],
      correctIndex: 1,
    },
    {
      question: 'What happens during a TCP 3-way handshake?',
      options: [
        'GET -> POST -> OK',
        'SYN -> SYN-ACK -> ACK',
        'ACK -> FIN -> RST',
        'HELLO -> AUTH -> DATA',
      ],
      correctIndex: 1,
    },
    {
      question: 'Which caching strategy writes to the cache and database synchronously before acknowledging the client?',
      options: ['Write-through', 'Write-behind (write-back)', 'Cache-aside (read-only)', 'Evict-on-read'],
      correctIndex: 0,
    },
    {
      question: 'In CI/CD, what does a canary deployment accomplish?',
      options: [
        'Deploying directly to 100% of users without monitoring',
        'Routing a small slice of live traffic to the new release first to catch regressions before full rollout',
        'Deleting staging environments permanently',
        'Skipping unit tests during peak hours',
      ],
      correctIndex: 1,
    },
    {
      question: 'Why should structured JSON logging be favored over unstructured plain-text logs in production?',
      options: [
        'Structured fields enable fast indexed querying, alerting, and correlation without fragile regex parsing',
        'JSON logs use zero disk space',
        'Plain-text logs cannot be printed to stdout',
        'JSON automatically redacts all secrets without configuration',
      ],
      correctIndex: 0,
    },
    {
      question: 'What does a composite index on (tenant_id, created_at) accelerate most effectively?',
      options: [
        'Queries filtering on created_at alone without tenant_id',
        'Queries filtering by tenant_id and sorting or ranging by created_at',
        'Full-text wildcard searches like LIKE "%abc%"',
        'Dropping unrelated tables faster',
      ],
      correctIndex: 1,
    },
  ];
}

// --- Section 2: Parameterized Quantitative & Numerical Generators (12 generators -> 10 unique numericals per candidate!) ---

function makeNumericOptions(
  rng: () => number,
  correctVal: number,
  format: (n: number) => string,
  wrongVals: number[]
): RawMcqTemplate['options'] {
  const uniqueWrong: number[] = [];
  for (const w of wrongVals) {
    if (w !== correctVal && !uniqueWrong.includes(w) && w > 0) {
      uniqueWrong.push(w);
    }
  }
  while (uniqueWrong.length < 3) {
    const delta = randInt(rng, 2, 18);
    const candidate = Math.max(1, Math.round((correctVal + delta) * 100) / 100);
    if (candidate !== correctVal && !uniqueWrong.includes(candidate)) {
      uniqueWrong.push(candidate);
    }
  }
  return [
    format(correctVal),
    format(uniqueWrong[0]),
    format(uniqueWrong[1]),
    format(uniqueWrong[2]),
  ];
}

function buildNumericalQuestions(rng: () => number): RawMcqTemplate[] {
  const generators: Array<() => RawMcqTemplate> = [
    // 1. Throughput & Bandwidth Sizing
    () => {
      const qps = pickOne(rng, [1500, 2000, 2500, 3000, 4000, 5000]);
      const kb = pickOne(rng, [4, 8, 12, 16, 20]);
      const mbPerSec = (qps * kb) / 1000; // decimal MB/s (1000 KB = 1 MB)
      const opts = makeNumericOptions(
        rng,
        mbPerSec,
        (n) => `${n} MB/s`,
        [mbPerSec / 2, mbPerSec * 2, mbPerSec * 1.5, mbPerSec / 4]
      );
      return {
        question: `An API serves ${qps.toLocaleString()} requests/second with an average response payload of ${kb} KB (using 1 MB = 1,000 KB). What is the outbound bandwidth required?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 2. Cache Hit Ratio -> Effective Average Latency
    () => {
      const hitPct = pickOne(rng, [75, 80, 85, 90, 95]);
      const cacheMs = pickOne(rng, [4, 6, 8, 10]);
      const dbMs = pickOne(rng, [80, 100, 120, 140, 160]);
      const avg = Math.round(((hitPct / 100) * cacheMs + ((100 - hitPct) / 100) * dbMs) * 10) / 10;
      const opts = makeNumericOptions(
        rng,
        avg,
        (n) => `${n} ms`,
        [
          Math.round(((cacheMs + dbMs) / 2) * 10) / 10,
          Math.round((avg + 12) * 10) / 10,
          Math.max(1, Math.round((avg - 8) * 10) / 10),
        ]
      );
      return {
        question: `A lookup service has a ${hitPct}% cache hit rate. Cache hits take ${cacheMs} ms and cache misses query the database in ${dbMs} ms. What is the effective average latency per request?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 3. SLA Uptime Downtime Budget (30-day month = 43,200 minutes)
    () => {
      const slaOptions = [
        { sla: '99.9%', downMin: 43.2 },
        { sla: '99.95%', downMin: 21.6 },
        { sla: '99.5%', downMin: 216 },
        { sla: '99.8%', downMin: 86.4 },
      ];
      const chosen = pickOne(rng, slaOptions);
      const opts = makeNumericOptions(
        rng,
        chosen.downMin,
        (n) => `${n} minutes`,
        [
          Math.round(chosen.downMin * 2 * 10) / 10,
          Math.round((chosen.downMin / 2) * 10) / 10,
          Math.round(chosen.downMin * 10 * 10) / 10,
        ]
      );
      return {
        question: `A service commits to a ${chosen.sla} monthly availability SLA across a 30-day month (43,200 minutes). What is the maximum allowed downtime?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 4. Autoscaling Node Capacity with Safety Headroom
    () => {
      const peakRps = pickOne(rng, [4200, 5600, 6300, 7200, 8400, 9600]);
      const perNode = pickOne(rng, [300, 400, 600, 700, 800]);
      const targetUtil = pickOne(rng, [70, 75, 80]);
      const effectivePerNode = (perNode * targetUtil) / 100;
      const nodes = Math.ceil(peakRps / effectivePerNode);
      const opts = makeNumericOptions(rng, nodes, (n) => `${n} servers`, [
        Math.ceil(peakRps / perNode),
        nodes + 3,
        Math.max(1, nodes - 2),
      ]);
      return {
        question: `Peak traffic reaches ${peakRps.toLocaleString()} req/sec. Each server handles ${perNode} req/sec at 100% capacity, but policy caps steady utilization at ${targetUtil}%. What is the minimum number of servers required?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 5. Parallel Independent Node Failure Probability
    () => {
      const failPct = pickOne(rng, [2, 3, 4, 5, 10]);
      const bothFailPct = Math.round((failPct / 100) * (failPct / 100) * 10000) / 100; // e.g., 5% -> 0.25%
      const opts = makeNumericOptions(
        rng,
        bothFailPct,
        (n) => `${n}%`,
        [
          Math.round(failPct * 2 * 100) / 100,
          Math.round((failPct / 2) * 100) / 100,
          Math.round(bothFailPct * 10 * 100) / 100,
        ]
      );
      return {
        question: `Two independent failover servers each have a ${failPct}% probability of going down during a peak window. What is the probability that BOTH servers fail simultaneously?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 6. Compound Percentage Change (Traffic Surge & Drop)
    () => {
      const base = pickOne(rng, [200, 400, 500, 800, 1000]);
      const up = pickOne(rng, [20, 25, 40, 50]);
      const down = pickOne(rng, [10, 20, 25]);
      const finalVal = Math.round(base * (1 + up / 100) * (1 - down / 100));
      const naive = Math.round(base * (1 + (up - down) / 100));
      const opts = makeNumericOptions(rng, finalVal, (n) => `${n.toLocaleString()} users`, [
        naive,
        finalVal + Math.round(base * 0.05),
        Math.max(10, finalVal - Math.round(base * 0.1)),
      ]);
      return {
        question: `A product starts with ${base.toLocaleString()} daily active users, grows by ${up}% in Month 1, and then declines by ${down}% in Month 2. How many daily active users remain at the end of Month 2?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 7. Database Storage Sizing with Replication Factor
    () => {
      const millionsPerDay = pickOne(rng, [2, 4, 5, 8, 10]);
      const bytesPerRow = pickOne(rng, [250, 500, 800, 1000]);
      const replicas = pickOne(rng, [2, 3]);
      // GB = millions * 1e6 * bytes * replicas / 1e9 = millions * bytes * replicas / 1000
      const gbPerDay = Math.round((millionsPerDay * bytesPerRow * replicas) / 100) / 10;
      const opts = makeNumericOptions(rng, gbPerDay, (n) => `${n} GB/day`, [
        Math.round((gbPerDay / replicas) * 10) / 10,
        Math.round(gbPerDay * 2 * 10) / 10,
        Math.round(gbPerDay * 1.5 * 10) / 10,
      ]);
      return {
        question: `An event store ingests ${millionsPerDay} million rows/day. Each row consumes ${bytesPerRow} bytes and is stored with a replication factor of ${replicas} (using 1 GB = 10^9 bytes). How much raw storage is added per day?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 8. Conversion Funnel & Revenue Impact
    () => {
      const visits = pickOne(rng, [40000, 50000, 60000, 80000, 100000]);
      const ctrPct = pickOne(rng, [5, 8, 10, 12]);
      const buyPct = pickOne(rng, [5, 10, 15, 20]);
      const orders = Math.round(visits * (ctrPct / 100) * (buyPct / 100));
      const opts = makeNumericOptions(rng, orders, (n) => `${n.toLocaleString()} conversions`, [
        orders * 2,
        Math.round(orders / 2),
        Math.round(visits * ((ctrPct + buyPct) / 1000)),
      ]);
      return {
        question: `A campaign gets ${visits.toLocaleString()} landing-page visits. ${ctrPct}% click "Apply", and ${buyPct}% of those clicks complete checkout. How many completed conversions result?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 9. Work Rate / Parallel Batch Jobs
    () => {
      const pairs: Array<[number, number, number]> = [
        [6, 12, 4],
        [4, 12, 3],
        [10, 15, 6],
        [12, 24, 8],
        [8, 24, 6],
        [15, 30, 10],
      ];
      const [h1, h2, together] = pickOne(rng, pairs);
      const opts = makeNumericOptions(rng, together, (n) => `${n} hours`, [
        Math.round((h1 + h2) / 2),
        together + 2,
        Math.max(1, together - 1),
      ]);
      return {
        question: `Worker Cluster A alone finishes a data backfill in ${h1} hours, while Worker Cluster B alone finishes the same backfill in ${h2} hours. Running together in parallel with no contention, how long will they take?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 10. Annual Cloud Cost Savings Calculation
    () => {
      const monthly = pickOne(rng, [12000, 15000, 18000, 20000, 25000, 30000]);
      const cutPct = pickOne(rng, [15, 20, 25, 30, 35]);
      const annualSavings = Math.round(monthly * (cutPct / 100) * 12);
      const opts = makeNumericOptions(rng, annualSavings, (n) => `$${n.toLocaleString()}/year`, [
        Math.round(monthly * (cutPct / 100)),
        Math.round(annualSavings * 1.25),
        Math.round(monthly * (1 - cutPct / 100) * 12),
      ]);
      return {
        question: `Right-sizing compute clusters reduces a $${monthly.toLocaleString()}/month cloud bill by ${cutPct}%. What is the total annual dollar savings?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 11. End-to-End Serial Pipeline Latency Budget
    () => {
      const vad = pickOne(rng, [60, 80, 90, 110]);
      const stt = pickOne(rng, [120, 140, 160, 180]);
      const llm = pickOne(rng, [210, 240, 270, 300]);
      const tts = pickOne(rng, [95, 115, 130, 150]);
      const limit = 800;
      const used = vad + stt + llm + tts;
      const headroom = limit - used;
      const opts = makeNumericOptions(rng, headroom, (n) => `${n} ms`, [
        used,
        headroom + 50,
        Math.max(10, headroom - 45),
      ]);
      return {
        question: `A voice pipeline must stay within an ${limit} ms budget. Sequential stages consume ${vad} ms (VAD), ${stt} ms (STT), ${llm} ms (LLM first token), and ${tts} ms (TTS first audio). How much latency headroom remains?`,
        options: opts,
        correctIndex: 0,
      };
    },
    // 12. Weighted Average Rubric Score Calculation
    () => {
      const s1 = pickOne(rng, [80, 85, 90]);
      const s2 = pickOne(rng, [70, 75, 80]);
      const s3 = pickOne(rng, [60, 70, 85, 95]);
      // Weights: 50%, 30%, 20%
      const weighted = Math.round((s1 * 0.5 + s2 * 0.3 + s3 * 0.2) * 10) / 10;
      const simpleAvg = Math.round(((s1 + s2 + s3) / 3) * 10) / 10;
      const opts = makeNumericOptions(rng, weighted, (n) => `${n}/100`, [
        simpleAvg,
        Math.round((weighted + 4.5) * 10) / 10,
        Math.round((weighted - 5) * 10) / 10,
      ]);
      return {
        question: `A candidate scores ${s1} on Technical (50% weight), ${s2} on Logical (30% weight), and ${s3} on Applied (20% weight). What is their exact weighted composite score?`,
        options: opts,
        correctIndex: 0,
      };
    },
  ];

  // Pick 10 distinct numerical generators via seeded shuffle
  const chosen = shuffleWithRng(rng, generators).slice(0, 10);
  return chosen.map((gen) => gen());
}

// --- Section 3: Logical & Analytical Reasoning Bank (18+ items including parameterized sequences -> 13 chosen) ---

function buildLogicalBank(rng: () => number): RawMcqTemplate[] {
  // Dynamic Sequence 1: Increasing difference sequence (a, a+d, a+3d, a+6d, a+10d, ?)
  const seqStart = randInt(rng, 3, 14);
  const seqStep = randInt(rng, 2, 5);
  const s1 = seqStart;
  const s2 = s1 + seqStep;
  const s3 = s2 + 2 * seqStep;
  const s4 = s3 + 3 * seqStep;
  const s5 = s4 + 4 * seqStep;
  const sNext = s5 + 5 * seqStep;

  // Dynamic Sequence 2: Multiply by 2 then add k
  const mStart = randInt(rng, 2, 7);
  const mAdd = randInt(rng, 1, 4);
  const m1 = mStart;
  const m2 = m1 * 2 + mAdd;
  const m3 = m2 * 2 + mAdd;
  const m4 = m3 * 2 + mAdd;
  const mNext = m4 * 2 + mAdd;

  // Dynamic Set / Venn Overlap
  const totalDevs = pickOne(rng, [60, 80, 100]);
  const setA = Math.round(totalDevs * 0.65);
  const setB = Math.round(totalDevs * 0.55);
  const neither = Math.round(totalDevs * 0.1);
  const both = setA + setB - (totalDevs - neither);

  return [
    {
      question: `Find the next number in the sequence: ${s1}, ${s2}, ${s3}, ${s4}, ${s5}, ?`,
      options: makeNumericOptions(rng, sNext, (n) => `${n}`, [
        sNext - seqStep,
        sNext + seqStep,
        s5 + 4 * seqStep,
      ]),
      correctIndex: 0,
    },
    {
      question: `Find the next number in the sequence: ${m1}, ${m2}, ${m3}, ${m4}, ?`,
      options: makeNumericOptions(rng, mNext, (n) => `${n}`, [
        m4 * 2,
        mNext + mAdd,
        mNext - 2,
      ]),
      correctIndex: 0,
    },
    {
      question: `In an engineering org of ${totalDevs} people, ${setA} know Python, ${setB} know SQL, and ${neither} know neither language. How many know BOTH Python and SQL?`,
      options: makeNumericOptions(rng, both, (n) => `${n}`, [
        both + neither,
        Math.max(1, both - neither),
        setA - setB,
      ]),
      correctIndex: 0,
    },
    {
      question: 'Statement: "If a release passes all automated tests, it is deployed to staging." Which statement is logically equivalent (the contrapositive)?',
      options: [
        'If a release is deployed to staging, it passed all automated tests',
        'If a release is NOT deployed to staging, it did NOT pass all automated tests',
        'If a release fails automated tests, it is deployed to production',
        'Some releases deployed to staging skipped automated tests',
      ],
      correctIndex: 1,
    },
    {
      question: 'Premises: (1) All senior architects review RFCs. (2) Some security engineers are senior architects. Which conclusion MUST be true?',
      options: [
        'All security engineers review RFCs',
        'At least some security engineers review RFCs',
        'No one outside security reviews RFCs',
        'Every RFC reviewer is a security engineer',
      ],
      correctIndex: 1,
    },
    {
      question: 'Five tasks (A, B, C, D, E) run sequentially. A must run before B; C must run after D; B must run before D; E runs immediately after C. What is the exact execution order?',
      options: [
        'A -> B -> D -> C -> E',
        'A -> D -> B -> C -> E',
        'D -> C -> E -> A -> B',
        'A -> B -> C -> D -> E',
      ],
      correctIndex: 0,
    },
    {
      question: 'A server farm has 3 labeled boxes: "Healthy", "Faulty", and "Mixed". ALL three labels are guaranteed to be WRONG. What is the minimum number of servers you must inspect from a single box to correctly relabel all three boxes?',
      options: [
        '1 server from the box labeled "Mixed"',
        '1 server from the box labeled "Healthy"',
        '2 servers, one each from "Healthy" and "Faulty"',
        '3 servers, one from every box',
      ],
      correctIndex: 0,
    },
    {
      question: 'In a room of 13 distributed systems engineers, what is guaranteed by the Pigeonhole Principle?',
      options: [
        'Every engineer was born in a different month',
        'At least two engineers were born in the same calendar month',
        'Exactly three engineers share a birthday',
        'At least one engineer was born in January',
      ],
      correctIndex: 1,
    },
    {
      question: 'Three services X, Y, Z fail together whenever X fails. Y fails only if Z fails. Today, Y is healthy and Z has failed. What can we deduce with certainty about X?',
      options: [
        'X must have failed',
        'X did NOT fail',
        'X is running at double latency',
        'Nothing can be deduced about X',
      ],
      correctIndex: 1,
    },
    {
      question: 'A bug occurs ONLY when Feature Flag P is ON AND Cache Mode Q is OFF. We observe the bug is NOT occurring. Which statement must be true?',
      options: [
        'Both P is OFF and Q is ON',
        'Either P is OFF, or Q is ON (or both)',
        'P must be ON',
        'Q must be OFF',
      ],
      correctIndex: 1,
    },
    {
      question: 'You have 8 identical-looking hardware drives, 1 of which is slightly heavier due to a faulty casing. Using a classic two-pan balance scale, what is the minimum number of weighings required to guarantee finding the heavier drive?',
      options: ['1 weighing', '2 weighings', '3 weighings', '4 weighings'],
      correctIndex: 1,
    },
    {
      question: 'A clock loses 5 minutes every real hour. If it is set accurately at 12:00 PM, what time will the faulty clock display when the real time is 4:00 PM?',
      options: ['3:40 PM', '3:45 PM', '3:35 PM', '4:20 PM'],
      correctIndex: 0,
    },
    {
      question: 'Which logical fallacy occurs when someone concludes that "Deploy B caused the outage simply because the outage happened 10 minutes after Deploy B"?',
      options: [
        'Post hoc ergo propter hoc (false cause from sequence alone)',
        'Proof by contradiction',
        'Mathematical induction',
        'Modus tollens',
      ],
      correctIndex: 0,
    },
    {
      question: 'If every microservice in Group A depends on Service M, and Service N depends on at least one microservice in Group A, which dependency is guaranteed?',
      options: [
        'Service M depends on Service N',
        'Service N transitively depends on Service M',
        'Group A depends on Service N',
        'Service M has no dependents',
      ],
      correctIndex: 1,
    },
    {
      question: 'Four candidates (P, Q, R, S) finished in 1st–4th place with no ties. P beat Q; R finished right behind S; Q beat S. Who finished 1st?',
      options: ['P', 'Q', 'R', 'S'],
      correctIndex: 0,
    },
    {
      question: 'A binary decision tree has 4 levels of yes/no questions (excluding leaves). What is the maximum number of distinct leaf outcomes it can classify?',
      options: ['8', '12', '16', '32'],
      correctIndex: 2,
    },
    {
      question: 'In an A/B test, Variant B outperforms Variant A in both Mobile and Desktop cohorts individually, yet Variant A shows a higher combined average overall. What statistical phenomenon is this?',
      options: [
        'Simpson’s Paradox',
        'Selection bias elimination',
        'Overfitting regularization',
        'Central Limit Convergence',
      ],
      correctIndex: 0,
    },
    {
      question: 'A team has 5 developers and must assign 2 distinct developers to pair-program on an urgent fix (order does not matter). How many unique pairs are possible?',
      options: ['8', '10', '20', '25'],
      correctIndex: 1,
    },
  ];
}

// --- Section 4: Applied & Practical Scenarios Bank (20 unique scenarios -> 12 chosen) ---

function buildAppliedBank(jobTitle: string): RawMcqTemplate[] {
  const role = jobTitle.trim() || 'this role';
  return [
    {
      question: `In ${role}, a production deploy causes checkout errors to spike from 0.1% to 4.5% within 3 minutes. What is your FIRST priority?`,
      options: [
        'Spend 2 hours writing a thorough root-cause report before touching production',
        'Immediately roll back or disable the feature flag to restore user service, then investigate root cause',
        'Ask users on social media to clear their browser cache',
        'Restart unrelated analytics jobs',
      ],
      correctIndex: 1,
    },
    {
      question: 'A key stakeholder demands 3 major features by Friday, but engineering capacity allows only 1 feature to ship with proper testing. What is the best applied response?',
      options: [
        'Promise all 3 and skip automated testing and code review',
        'Present clear scope/risk trade-offs, align on the highest-impact deliverable for Friday, and sequence the other two transparently',
        'Quietly drop two features without telling the stakeholder until Monday',
        'Work in isolation without updating the sprint board',
      ],
      correctIndex: 1,
    },
    {
      question: 'You notice a subtle data-loss edge case in a colleague’s pull request right before a scheduled release. What should you do?',
      options: [
        'Approve the PR anyway to avoid awkward feedback',
        'Leave a constructive, specific comment with a reproducible test case and collaborate to fix it before merge',
        'Rewrite their entire branch privately without explanation',
        'Ignore it unless a customer files a ticket',
      ],
      correctIndex: 1,
    },
    {
      question: 'Your team must migrate a live 500M-row table to a new schema with zero downtime. Which phased rollout strategy is safest?',
      options: [
        'Lock the table for 6 hours during peak business traffic',
        'Expand-and-contract: add new columns, dual-write, backfill in throttled batches, switch reads, then remove old columns',
        'Drop the production table and recreate it from backups',
        'Ask customers to pause usage for a day',
      ],
      correctIndex: 1,
    },
    {
      question: 'An AI scoring model shows 96% overall accuracy in offline benchmarks, but 35% error rate on non-traditional resumes. How should you evaluate readiness?',
      options: [
        'Ship immediately since 96% overall accuracy looks great in slides',
        'Block full launch, audit subgroup/cohort recall & calibration, and fix slice-level bias before release',
        'Hide subgroup metrics from the dashboard',
        'Remove all non-traditional resumes from the test set',
      ],
      correctIndex: 1,
    },
    {
      question: 'Customer support reports "the app feels slow every Monday at 9 AM." Monitoring shows database CPU spikes to 98% at 9:00 AM sharp. What is the most pragmatic first diagnostic step?',
      options: [
        'Double the frontend JavaScript bundle cache TTL',
        'Inspect slow query logs, scheduled Monday cron/reporting jobs, and query execution plans around 9:00 AM',
        'Rewrite the backend in a new programming language immediately',
        'Increase client-side timeout limits to 5 minutes',
      ],
      correctIndex: 1,
    },
    {
      question: 'During a live customer demo, a third-party external API starts timing out intermittently. What architectural habit prevents this from breaking core user flows?',
      options: [
        'Tightly coupling every page load to synchronous third-party API calls with no timeout',
        'Enforcing strict request timeouts, graceful fallback responses, and isolating non-critical calls asynchronously',
        'Retrying infinitely in a blocking while-loop',
        'Exposing raw third-party stack traces directly to users',
      ],
      correctIndex: 1,
    },
    {
      question: 'Two senior teammates strongly disagree on Architecture A (faster to build) vs. Architecture B (more extensible long-term). How should you break the deadlock productively?',
      options: [
        'Let whoever talks loudest decide',
        'Write a brief 1-page RFC comparing reversibility, 6-month scale requirements, and failure modes, then make a time-boxed decision',
        'Delay the project indefinitely until unanimous agreement emerges',
        'Build both architectures simultaneously in production',
      ],
      correctIndex: 1,
    },
    {
      question: 'A monthly cloud invoice jumps 3x unexpectedly after a new release. What is the fastest way to isolate the root cause?',
      options: [
        'Shut down production servers until next month',
        'Break down cost attribution by service/SKU and correlate daily spend deltas against recent deploys and traffic logs',
        'Wait for the next billing cycle to see if it normalizes',
        'Switch cloud providers immediately',
      ],
      correctIndex: 1,
    },
    {
      question: 'After resolving a major Sev-1 production outage, what makes a postmortem genuinely effective?',
      options: [
        'Identifying which individual engineer to blame publicly',
        'Conducting a blameless timeline review focused on systemic gaps, concrete action items with owners, and automated safeguards',
        'Filing a one-line note saying "fixed by restart"',
        'Preventing junior engineers from ever deploying again',
      ],
      correctIndex: 1,
    },
    {
      question: 'You discover an API key was accidentally committed to a public repository 5 minutes ago. What is the correct immediate response?',
      options: [
        'Just push a second commit deleting the line and keep using the same key',
        'Immediately revoke and rotate the leaked key, audit access logs for unauthorized usage, and add secret-scanning hooks',
        'Rename the repository and hope nobody saw it',
        'Wait until the quarterly security audit',
      ],
      correctIndex: 1,
    },
    {
      question: 'Your team is optimizing an onboarding funnel. Metric A (signup clicks) rose 25%, but Metric B (7-day retained active users) dropped 15%. What should you conclude?',
      options: [
        'Celebrate the win based solely on signup clicks',
        'Treat signup clicks as a vanity metric here and investigate why lower-intent or confused users are churning after signup',
        'Stop tracking 7-day retention',
        'Force users to click twice to sign up',
      ],
      correctIndex: 1,
    },
    {
      question: 'When inheriting a legacy codebase with sparse tests and a required feature change, what is the safest engineering workflow?',
      options: [
        'Rewrite the entire codebase from scratch before touching the feature',
        'Add characterization tests around the affected behavior first, then refactor and implement the change incrementally',
        'Edit production directly via SSH to verify quickly',
        'Delete all legacy functions that look unfamiliar',
      ],
      correctIndex: 1,
    },
    {
      question: 'A product manager asks for an "accurate delivery estimate" for an ambiguous project with unfamiliar third-party integrations. What is the best practice?',
      options: [
        'Give a single aggressive date with zero caveats',
        'Run a short time-boxed discovery spike to retire top unknowns, then provide a range with explicit assumptions and milestones',
        'Refuse to estimate anything ever',
        'Multiply a random guess by 10 without explaining risks',
      ],
      correctIndex: 1,
    },
    {
      question: 'Which approach best maintains high code quality on a fast-moving team without creating review bottlenecks?',
      options: [
        'Opening 3,000-line pull requests once a month',
        'Shipping small, focused pull requests backed by automated linting, CI tests, and clear review checklists',
        'Removing all peer code reviews',
        'Requiring 6 separate approvals on every typo fix',
      ],
      correctIndex: 1,
    },
    {
      question: 'A machine-learning feature adds 4 seconds of latency to a synchronous search bar. How can you deliver the best practical UX?',
      options: [
        'Freeze the browser UI until all 4 seconds finish',
        'Return instant deterministic search results in <100ms while streaming or progressively enriching AI insights asynchronously',
        'Remove the search bar completely',
        'Display a blank white screen with no indicator',
      ],
      correctIndex: 1,
    },
    {
      question: 'When designing alert thresholds for an on-call rotation, what is the biggest danger of alerting on every minor CPU blip?',
      options: [
        'Logs become too small',
        'Alert fatigue causes responders to miss or delay action on genuine user-impacting incidents',
        'Servers automatically upgrade themselves',
        'Latency decreases unexpectedly',
      ],
      correctIndex: 1,
    },
    {
      question: 'A user uploads a corrupted file that causes an unhandled server exception and crashes the worker process. How should you harden the endpoint?',
      options: [
        'Trust all uploaded bytes without validation',
        'Validate file size/magic bytes, wrap parsing in strict try/catch timeouts, and return a clear 400 error without crashing the process',
        'Disable file uploads permanently for all users',
        'Restart the whole cluster every 5 minutes',
      ],
      correctIndex: 1,
    },
    {
      question: 'Before launching a pricing or scoring algorithm change that impacts existing customers, what is the strongest verification step?',
      options: [
        'Shadow-run the new logic on historical production records to compare score distributions and catch unintended outliers first',
        'Flip the switch on Friday night without comparing outputs',
        'Test only with a single synthetic record',
        'Email customers after complaints arrive',
      ],
      correctIndex: 0,
    },
    {
      question: 'How should you handle a critical technical dependency owned by another team that is slipping behind your launch schedule?',
      options: [
        'Wait silently until launch day and then escalate',
        'Sync early to align on an API contract, mock/stub the interface to unblock parallel work, and jointly escalate scope or timeline risks early',
        'Duplicate their entire service without informing them',
        'Cancel all integration testing',
      ],
      correctIndex: 1,
    },
  ];
}

// --- Section 5: Long-Answer Written Pool (5 Marks Each -> 2 unique questions per candidate) ---

function buildLongAnswerPool(
  jobTitle: string,
  customScenarioPrompt?: string,
  customDeliverables?: string[]
): { technicalLongPool: ExamLongAnswerQuestion[]; appliedLongPool: ExamLongAnswerQuestion[] } {
  const role = jobTitle.trim() || 'this role';

  const technicalLongPool: ExamLongAnswerQuestion[] = [
    ...(customScenarioPrompt && customScenarioPrompt.trim().length > 40
      ? [
          {
            id: 'la-custom-employer',
            title: 'Question 1 (5 Marks) · Role Architecture & Trade-Off Design',
            prompt: customScenarioPrompt.trim(),
            rubricPoints:
              Array.isArray(customDeliverables) && customDeliverables.length > 0
                ? customDeliverables.slice(0, 4)
                : [
                    'Concrete end-to-end architecture & numerical latency/capacity breakdown (2 marks)',
                    'Failure recovery, edge cases, and reliability safeguards (2 marks)',
                    'Measurable KPIs and verification strategy (1 mark)',
                  ],
            maxMarks: 5,
          },
        ]
      : []),
    {
      id: 'la-tech-scale',
      title: 'Question 1 (5 Marks) · High-Scale System & Numerical Capacity Design',
      prompt: `For ${role}, design a production ingestion and evaluation workflow handling 10,000 requests/minute with a strict p95 latency target under 400ms and 99.95% availability. Include concrete capacity/latency math, bottleneck mitigation, data consistency guarantees, and your fallback plan when a downstream AI or database dependency degrades.`,
      rubricPoints: [
        'Explicit latency/throughput math and bottleneck analysis (2 marks)',
        'Data consistency, idempotency, and graceful degradation design (2 marks)',
        'Concrete observability metrics and rollout verification (1 mark)',
      ],
      maxMarks: 5,
    },
    {
      id: 'la-tech-reliability',
      title: 'Question 1 (5 Marks) · Zero-Downtime Migration & Cost/Latency Optimization',
      prompt: `A core service for ${role} has seen p99 latency climb from 180ms to 1,900ms and monthly infrastructure costs double as traffic grew 4x. Walk through your step-by-step diagnostic methodology, database/caching redesign, zero-downtime migration plan, and how you quantify both latency and cost reductions.`,
      rubricPoints: [
        'Structured root-cause diagnosis across query plans, caching, and contention (2 marks)',
        'Safe zero-downtime migration & rollback strategy (2 marks)',
        'Quantified before/after performance and cost metrics (1 mark)',
      ],
      maxMarks: 5,
    },
    {
      id: 'la-tech-security',
      title: 'Question 1 (5 Marks) · Secure Multi-Tenant API & Audit Architecture',
      prompt: `Architect a multi-tenant platform capability for ${role} where strict tenant data isolation, abuse/rate-limit protection, and immutable audit trails are mandatory. Explain your auth/RBAC boundary, query isolation controls, numerical rate-limiting budget, and how you prevent privilege escalation or injection attacks.`,
      rubricPoints: [
        'Clear tenant isolation, authentication, and authorization boundaries (2 marks)',
        'Abuse mitigation, rate-limiting math, and security hardening (2 marks)',
        'Auditable logging and automated security verification (1 mark)',
      ],
      maxMarks: 5,
    },
  ];

  const appliedLongPool: ExamLongAnswerQuestion[] = [
    {
      id: 'la-app-incident',
      title: 'Question 2 (5 Marks) · Production Incident Triage & Postmortem Plan',
      prompt: `Ten minutes after a Friday afternoon release for ${role}, error rates jump to 8% for 20% of customers while internal health checks stay green. Detail your exact first 15 minutes of triage, stakeholder communication, mitigation decision, and the concrete systemic fixes you would implement afterward so this class of failure cannot recur.`,
      rubricPoints: [
        'Immediate customer-first mitigation & diagnostic prioritization (2 marks)',
        'Clear cross-functional communication and escalation discipline (1 mark)',
        'Blameless systemic root-cause fixes & automated guardrails (2 marks)',
      ],
      maxMarks: 5,
    },
    {
      id: 'la-app-tradeoff',
      title: 'Question 2 (5 Marks) · Ambiguous Product Trade-Off & Execution Plan',
      prompt: `Leadership wants to ship an AI-assisted automation workflow for ${role} in 3 weeks, but early evaluation shows 12% false-negative errors on edge-case inputs and 2.5s response times. Explain how you would scope an MVP that ships safely on time, align stakeholders on trade-offs, design human-in-the-loop guardrails, and measure success post-launch.`,
      rubricPoints: [
        'Pragmatic scoping & risk-mitigated phased delivery plan (2 marks)',
        'Quality/fairness guardrails and latency UX improvements (2 marks)',
        'Concrete launch KPIs and rollback thresholds (1 mark)',
      ],
      maxMarks: 5,
    },
    {
      id: 'la-app-quality',
      title: 'Question 2 (5 Marks) · Data Integrity & Metric Discrepancy Investigation',
      prompt: `Executive dashboards for ${role} show a sudden 18% drop in weekly conversions, yet raw backend logs suggest traffic is unchanged. Explain how you would systematically investigate data pipeline bugs vs. real user friction, validate your hypothesis with numerical checks, and prevent silent analytics regressions going forward.`,
      rubricPoints: [
        'Hypothesis-driven isolation between instrumentation vs. user behavior (2 marks)',
        'Quantitative sanity checks and cohort/funnel validation (2 marks)',
        'Long-term schema contracts, monitoring, and alerting safeguards (1 mark)',
      ],
      maxMarks: 5,
    },
    {
      id: 'la-app-prioritization',
      title: 'Question 2 (5 Marks) · Cross-Team Prioritization Under Tight Constraints',
      prompt: `You inherit a critical roadmap for ${role} with three competing demands: a top enterprise client’s custom feature, a severe security/reliability tech-debt item, and a high-upside growth experiment. Only one engineer-month is available this sprint. Detail your decision framework, numerical impact/risk scoring, stakeholder alignment, and delivery plan.`,
      rubricPoints: [
        'Structured risk-vs-impact prioritization framework with clear rationale (2 marks)',
        'Proactive stakeholder alignment and expectation management (1.5 marks)',
        'Concrete execution milestones and measurable outcomes (1.5 marks)',
      ],
      maxMarks: 5,
    },
  ];

  return { technicalLongPool, appliedLongPool };
}

/**
 * Generates a unique, deterministic 60-minute exam paper per candidate:
 * - 50 MCQs (15 Technical + 10 Parameterized Numerical + 13 Logical + 12 Applied) = 50 marks
 * - 2 Long-Answer Questions (5 marks each) = 10 marks
 * - Total = 60 marks (normalized to 0-100 for ranking)
 */
export function generateUniqueCandidateExam(params: {
  jobSlug: string;
  jobTitle: string;
  candidateSeed: string;
  customMcqs?: AssessmentQuizQuestion[];
  customScenarioPrompt?: string;
  customDeliverables?: string[];
  customLongAnswers?: ExamLongAnswerQuestion[];
}): GeneratedExamPaper {
  const seedKey = `${params.jobSlug.toLowerCase()}::${params.candidateSeed.toLowerCase()}`;
  const rng = createSeededRng(seedKey);
  const variantHex = hashStringToUint32(seedKey).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
  const variantCode = `EX-${variantHex}`;

  // 1. Technical Core (15 MCQs) — incorporate custom employer MCQs first if provided
  const techBank = buildTechnicalBank(params.jobTitle);
  const customValid: RawMcqTemplate[] = (params.customMcqs ?? [])
    .filter((q) => q && q.question?.trim() && Array.isArray(q.options) && q.options.length >= 4)
    .map((q) => ({
      question: q.question.trim(),
      options: [q.options[0], q.options[1], q.options[2], q.options[3]],
      correctIndex: Math.max(0, Math.min(3, Number(q.correctIndex) || 0)),
    }));

  const shuffledTech = shuffleWithRng(rng, techBank);
  const techSelected: RawMcqTemplate[] = [
    ...customValid.slice(0, 5),
    ...shuffledTech,
  ].slice(0, 15);

  // 2. Quantitative & Numerical (10 unique parameterized MCQs)
  const numSelected = buildNumericalQuestions(rng).slice(0, 10);

  // 3. Logical & Analytical (13 MCQs)
  const logicalSelected = shuffleWithRng(rng, buildLogicalBank(rng)).slice(0, 13);

  // 4. Applied & Practical (12 MCQs)
  const appliedSelected = shuffleWithRng(rng, buildAppliedBank(params.jobTitle)).slice(0, 12);

  // Combine into 50 numbered MCQs with shuffled options per candidate
  const mcqs: GeneratedExamMcq[] = [];
  let qNum = 1;

  const pushSection = (section: McqSectionKey, list: RawMcqTemplate[]) => {
    for (const raw of list) {
      const { options, correctIndex } = shuffleMcqOptions(rng, raw);
      mcqs.push({
        id: `${variantCode.toLowerCase()}-${section}-${qNum}`,
        number: qNum,
        section,
        question: raw.question,
        options,
        correctIndex,
        marks: 1,
      });
      qNum++;
    }
  };

  pushSection('technical', techSelected);
  pushSection('numerical', numSelected);
  pushSection('logical', logicalSelected);
  pushSection('applied', appliedSelected);

  // 5. Two 5-mark Long-Answer Questions (unique per candidate)
  let longAnswerQuestions: ExamLongAnswerQuestion[];
  if (Array.isArray(params.customLongAnswers) && params.customLongAnswers.length >= 2) {
    longAnswerQuestions = params.customLongAnswers.slice(0, 2).map((q, i) => ({
      ...q,
      id: q.id || `${variantCode.toLowerCase()}-la-${i + 1}`,
      maxMarks: 5,
    }));
  } else {
    const { technicalLongPool, appliedLongPool } = buildLongAnswerPool(
      params.jobTitle,
      params.customScenarioPrompt,
      params.customDeliverables
    );
    const q1 = shuffleWithRng(rng, technicalLongPool)[0];
    const q2 = shuffleWithRng(rng, appliedLongPool)[0];
    longAnswerQuestions = [
      { ...q1, id: `${variantCode.toLowerCase()}-la-1`, title: q1.title.replace(/^Question \d+/, 'Question 1'), maxMarks: 5 },
      { ...q2, id: `${variantCode.toLowerCase()}-la-2`, title: q2.title.replace(/^Question \d+/, 'Question 2'), maxMarks: 5 },
    ];
  }

  return {
    variantCode,
    seedKey,
    durationMinutes: 60,
    totalMcqs: 50,
    totalLongAnswers: 2,
    maxMarks: 60,
    sections: EXAM_SECTIONS_META,
    mcqs,
    longAnswerQuestions,
  };
}

/**
 * Strips correctIndex from MCQs before sending the paper to the candidate browser.
 */
export function stripExamAnswerKeys(paper: GeneratedExamPaper): PublicExamPaper {
  return {
    variantCode: paper.variantCode,
    seedKey: paper.seedKey,
    durationMinutes: paper.durationMinutes,
    totalMcqs: paper.totalMcqs,
    totalLongAnswers: paper.totalLongAnswers,
    maxMarks: paper.maxMarks,
    sections: paper.sections,
    mcqs: paper.mcqs.map(({ correctIndex: _omit, ...pub }) => pub),
    longAnswerQuestions: paper.longAnswerQuestions,
  };
}

/**
 * Deterministically grades all 50 MCQs per section + combines with the two 5-mark long-answer scores.
 */
export function gradeGeneratedExam(
  paper: GeneratedExamPaper,
  selectedMcqAnswers: Record<string, number>,
  longAnswerMarks: [number, number]
): {
  mcqCorrect: number;
  mcqTotal: number;
  sectionScores: Record<McqSectionKey, { correct: number; total: number }>;
  longAnswerScore: number; // out of 10
  totalMarks: number; // out of 60
  maxMarks: number; // 60
  normalizedScoreOutOf100: number;
} {
  const sectionScores: Record<McqSectionKey, { correct: number; total: number }> = {
    technical: { correct: 0, total: 0 },
    numerical: { correct: 0, total: 0 },
    logical: { correct: 0, total: 0 },
    applied: { correct: 0, total: 0 },
  };

  let mcqCorrect = 0;
  for (const q of paper.mcqs) {
    sectionScores[q.section].total += 1;
    if (typeof selectedMcqAnswers[q.id] === 'number' && selectedMcqAnswers[q.id] === q.correctIndex) {
      mcqCorrect += 1;
      sectionScores[q.section].correct += 1;
    }
  }

  const q1 = Math.max(0, Math.min(5, Math.round(longAnswerMarks[0] * 2) / 2));
  const q2 = Math.max(0, Math.min(5, Math.round(longAnswerMarks[1] * 2) / 2));
  const longAnswerScore = Math.round((q1 + q2) * 10) / 10;
  const totalMarks = Math.round((mcqCorrect + longAnswerScore) * 10) / 10;
  const normalizedScoreOutOf100 = Math.max(0, Math.min(100, Math.round((totalMarks / paper.maxMarks) * 100)));

  return {
    mcqCorrect,
    mcqTotal: paper.mcqs.length,
    sectionScores,
    longAnswerScore,
    totalMarks,
    maxMarks: paper.maxMarks,
    normalizedScoreOutOf100,
  };
}
