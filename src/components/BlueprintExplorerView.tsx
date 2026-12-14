import React, { useState } from 'react';
import { Copy, Check, Download } from 'lucide-react';
import {
  AI_PROMPTS_AND_SCHEMAS,
  ARCHITECTURE_ASCII,
  ARCHITECTURE_MERMAID,
  BLUEPRINT_TABS,
  FRONTEND_HIERARCHY_TEXT,
  INITIAL_SECURITY_CHECKLIST,
  POSTGRES_DDL_SQL,
  REST_AND_WEBRTC_SPEC,
  type BlueprintSectionMeta,
} from '../data/blueprintData';

export const BlueprintExplorerView: React.FC = () => {
  const [activeSection, setActiveSection] = useState<BlueprintSectionMeta['id']>('architecture');
  const [archFormat, setArchFormat] = useState<'diagram' | 'ascii' | 'mermaid'>('diagram');
  const [promptTab, setPromptTab] = useState<keyof typeof AI_PROMPTS_AND_SCHEMAS>('resumeScorer');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const item of INITIAL_SECURITY_CHECKLIST) {
      map[item.id] = item.checkedByDefault;
    }
    return map;
  });

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleDownloadSql = () => {
    const blob = new Blob([POSTGRES_DDL_SQL], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'idecide_schema_pgvector.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeMeta = BLUEPRINT_TABS.find((t) => t.id === activeSection) ?? BLUEPRINT_TABS[0];
  const checkedCount = Object.values(checkedItems).filter(Boolean).length;

  return (
    <div className="space-y-6">
      {/* Header & Section Tabs */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Production Technical Blueprint & System Specification
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Complete architecture diagrams, PostgreSQL + pgvector DDL, structured-output prompt schemas, REST/WebRTC contracts, component hierarchy, and compliance checklist.
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Technical blueprint deliverables"
          className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {BLUEPRINT_TABS.map((tab) => {
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveSection(tab.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.title}
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Deliverable Content */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">{activeMeta.title}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{activeMeta.subtitle}</p>
          </div>

          {activeSection === 'architecture' && (
            <div className="inline-flex p-1 bg-slate-100 rounded-md text-xs">
              {(['diagram', 'ascii', 'mermaid'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setArchFormat(fmt)}
                  className={`px-3 py-1 rounded font-medium capitalize ${
                    archFormat === fmt ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {fmt === 'diagram' ? 'Visual SVG' : fmt.toUpperCase()}
                </button>
              ))}
            </div>
          )}

          {activeSection === 'schema' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSql}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download .sql
              </button>
              <CopyButton
                copied={copiedKey === 'sql'}
                onClick={() => handleCopy(POSTGRES_DDL_SQL, 'sql')}
                label="Copy SQL DDL"
              />
            </div>
          )}

          {activeSection === 'api' && (
            <CopyButton
              copied={copiedKey === 'api'}
              onClick={() => handleCopy(REST_AND_WEBRTC_SPEC, 'api')}
              label="Copy API Spec"
            />
          )}

          {activeSection === 'frontend' && (
            <CopyButton
              copied={copiedKey === 'frontend'}
              onClick={() => handleCopy(FRONTEND_HIERARCHY_TEXT, 'frontend')}
              label="Copy Hierarchy"
            />
          )}

          {activeSection === 'security' && (
            <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
              {checkedCount} / {INITIAL_SECURITY_CHECKLIST.length} controls verified
            </span>
          )}
        </div>

        {/* 1. Architecture Diagram */}
        {activeSection === 'architecture' && (
          <div className="p-6 space-y-4">
            {archFormat === 'diagram' ? (
              <div className="overflow-x-auto">
                <ArchitectureSvgDiagram />
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <CopyButton
                    copied={copiedKey === archFormat}
                    onClick={() =>
                      handleCopy(
                        archFormat === 'ascii' ? ARCHITECTURE_ASCII : ARCHITECTURE_MERMAID,
                        archFormat
                      )
                    }
                    label={`Copy ${archFormat.toUpperCase()}`}
                  />
                </div>
                <pre className="bg-slate-950 text-slate-100 rounded-md p-5 text-xs font-mono overflow-x-auto leading-relaxed">
                  {archFormat === 'ascii' ? ARCHITECTURE_ASCII : ARCHITECTURE_MERMAID}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* 2. PostgreSQL + pgvector DDL */}
        {activeSection === 'schema' && (
          <div className="p-6">
            <pre className="bg-slate-950 text-slate-100 rounded-md p-5 text-xs font-mono overflow-x-auto leading-relaxed max-h-[600px]">
              {POSTGRES_DDL_SQL}
            </pre>
          </div>
        )}

        {/* 3. AI Prompts & JSON Schemas */}
        {activeSection === 'prompts' && (
          <div className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-100 rounded-md text-xs">
                {(
                  [
                    ['resumeScorer', 'Resume-to-JD Scorer'],
                    ['assignmentEvaluator', 'Assignment Gate Grader'],
                    ['adaptiveInterviewer', 'Adaptive Interviewer'],
                    ['scorecardGenerator', 'Evidence Scorecard'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPromptTab(key)}
                    className={`px-3 py-1.5 rounded font-medium whitespace-nowrap ${
                      promptTab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <CopyButton
                copied={copiedKey === promptTab}
                onClick={() => handleCopy(AI_PROMPTS_AND_SCHEMAS[promptTab], promptTab)}
                label="Copy Prompt & Schema"
              />
            </div>

            <pre className="bg-slate-950 text-slate-100 rounded-md p-5 text-xs font-mono overflow-x-auto leading-relaxed max-h-[580px]">
              {AI_PROMPTS_AND_SCHEMAS[promptTab]}
            </pre>
          </div>
        )}

        {/* 4. REST API & WebRTC/WS Spec */}
        {activeSection === 'api' && (
          <div className="p-6">
            <pre className="bg-slate-950 text-slate-100 rounded-md p-5 text-xs font-mono overflow-x-auto leading-relaxed max-h-[600px]">
              {REST_AND_WEBRTC_SPEC}
            </pre>
          </div>
        )}

        {/* 5. Frontend Component Hierarchy */}
        {activeSection === 'frontend' && (
          <div className="p-6 space-y-6">
            <pre className="bg-slate-950 text-slate-100 rounded-md p-5 text-xs font-mono overflow-x-auto leading-relaxed">
              {FRONTEND_HIERARCHY_TEXT}
            </pre>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
              <div className="border border-slate-200 rounded-md p-4 space-y-1.5">
                <div className="font-semibold text-slate-900">Flow 1 · Qualities to Shortlist</div>
                <p className="text-slate-600 leading-relaxed">
                  Enter target qualities on 1–5 priority scale → auto-normalize 100% weights → hybrid semantic search + Blind Screening → adjust candidate 1–5 ratings.
                </p>
              </div>
              <div className="border border-slate-200 rounded-md p-4 space-y-1.5">
                <div className="font-semibold text-slate-900">Flow 2 · Assignment Gate</div>
                <p className="text-slate-600 leading-relaxed">
                  Dispatch practical assignment → candidate submits write-up → AI/human rubric evaluation against pass threshold → explicit recruiter HITL approval unlocks video interview.
                </p>
              </div>
              <div className="border border-slate-200 rounded-md p-4 space-y-1.5">
                <div className="font-semibold text-slate-900">Flow 3 · Lobby to Scorecard</div>
                <p className="text-slate-600 leading-relaxed">
                  Device/network check + DPDP consent → 5-stage adaptive interview → automated timestamped scorecard → Hiring Manager calibration & reference trigger.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 6. Security, Privacy & Production Deployment Checklist */}
        {activeSection === 'security' && (
          <div className="divide-y divide-slate-200">
            {INITIAL_SECURITY_CHECKLIST.map((item) => {
              const checked = Boolean(checkedItems[item.id]);
              return (
                <label
                  key={item.id}
                  className="px-6 py-4 flex items-start gap-3.5 cursor-pointer hover:bg-slate-50/70"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setCheckedItems((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                    }
                    className="mt-1 rounded border-slate-300 text-blue-700"
                  />
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold text-slate-900">{item.title}</span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-xs text-slate-500">{item.category}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.specification}</p>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

const CopyButton: React.FC<{ copied: boolean; onClick: () => void; label: string }> = ({
  copied,
  onClick,
  label,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
  >
    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
    {copied ? 'Copied' : label}
  </button>
);

const ArchitectureSvgDiagram: React.FC = () => (
  <svg
    viewBox="0 0 1080 500"
    role="img"
    aria-label="iDecide Production System Architecture Diagram"
    className="w-full min-w-[780px] h-auto"
  >
    <defs>
      <marker
        id="arrow-slate"
        viewBox="0 0 10 10"
        refX="8"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
      </marker>
      <marker
        id="arrow-blue"
        viewBox="0 0 10 10"
        refX="8"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#1d4ed8" />
      </marker>
    </defs>

    {/* Layer 1: Clients */}
    <rect x="20" y="16" width="1040" height="72" rx="8" fill="#f8fafc" stroke="#cbd5e1" />
    <text x="40" y="38" fill="#475569" fontSize="11" fontWeight="600">
      CLIENTS &amp; RBAC PORTALS
    </text>
    {[
      { x: 40, label: 'Recruiter Command Center' },
      { x: 295, label: 'Hiring Manager Share Portal' },
      { x: 550, label: 'Candidate Video Lobby & Room' },
      { x: 805, label: 'Org Admin Compliance Console' },
    ].map((box) => (
      <g key={box.label}>
        <rect x={box.x} y="48" width="235" height="30" rx="5" fill="#ffffff" stroke="#94a3b8" />
        <text x={box.x + 117} y="67" textAnchor="middle" fill="#0f172a" fontSize="12" fontWeight="600">
          {box.label}
        </text>
      </g>
    ))}

    {/* Layer 2: API Gateway */}
    <rect x="20" y="114" width="1040" height="44" rx="6" fill="#eff6ff" stroke="#93c5fd" />
    <text x="540" y="140" textAnchor="middle" fill="#1e40af" fontSize="12.5" fontWeight="700">
      API Gateway · OAuth2 / JWT · Multi-Tenant RLS · Token-Bucket Rate Limiter · WebSocket Signaling
    </text>
    <line x1="158" y1="78" x2="158" y2="114" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow-slate)" />
    <line x1="412" y1="78" x2="412" y2="114" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow-slate)" />
    <line x1="668" y1="78" x2="668" y2="114" stroke="#1d4ed8" strokeWidth="1.5" markerEnd="url(#arrow-blue)" />
    <line x1="922" y1="78" x2="922" y2="114" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow-slate)" />

    {/* Layer 3: Core Services */}
    {[
      {
        x: 20,
        w: 245,
        title: 'Resume Ingestion & OCR',
        l1: 'PDF / DOCX / ZIP parser',
        l2: 'Blind Mode PII scrubber',
        l3: 'Dense embeddings worker',
        highlight: false,
      },
      {
        x: 285,
        w: 245,
        title: 'Assignment & HITL Gate',
        l1: 'Practical rubric grading',
        l2: 'Score >= threshold check',
        l3: 'Recruiter signoff lock',
        highlight: true,
      },
      {
        x: 550,
        w: 245,
        title: 'Outreach Drip Worker',
        l1: 'Day 0 -> Day 3 -> Day 7',
        l2: 'Gmail / WhatsApp / ATS',
        l3: 'Auto-halt on reply/opt-out',
        highlight: false,
      },
      {
        x: 815,
        w: 245,
        title: 'WebRTC SFU + AI Loop',
        l1: 'VAD (120ms) -> STT (160ms)',
        l2: 'Gemini State Machine (280ms)',
        l3: 'Streaming TTS (<800ms p95)',
        highlight: true,
      },
    ].map((svc) => (
      <g key={svc.title}>
        <line
          x1={svc.x + svc.w / 2}
          y1="158"
          x2={svc.x + svc.w / 2}
          y2="192"
          stroke={svc.highlight ? '#1d4ed8' : '#64748b'}
          strokeWidth="1.5"
          markerEnd={svc.highlight ? 'url(#arrow-blue)' : 'url(#arrow-slate)'}
        />
        <rect
          x={svc.x}
          y="194"
          width={svc.w}
          height="112"
          rx="7"
          fill="#ffffff"
          stroke={svc.highlight ? '#1d4ed8' : '#cbd5e1'}
          strokeWidth={svc.highlight ? '1.5' : '1'}
        />
        <text x={svc.x + 14} y="218" fill="#0f172a" fontSize="12.5" fontWeight="700">
          {svc.title}
        </text>
        <text x={svc.x + 14} y="242" fill="#475569" fontSize="11">
          • {svc.l1}
        </text>
        <text x={svc.x + 14} y="263" fill="#475569" fontSize="11">
          • {svc.l2}
        </text>
        <text x={svc.x + 14} y="284" fill="#475569" fontSize="11">
          • {svc.l3}
        </text>
      </g>
    ))}

    {/* Layer 4: Data, Media & Post-Processing */}
    <rect x="20" y="346" width="360" height="130" rx="8" fill="#0f172a" />
    <text x="40" y="374" fill="#ffffff" fontSize="13" fontWeight="700">
      PostgreSQL 16 + pgvector (HNSW)
    </text>
    <text x="40" y="398" fill="#cbd5e1" fontSize="11">
      • Hybrid BM25 (GIN TSVector) + Cosine HNSW Search
    </text>
    <text x="40" y="418" fill="#cbd5e1" fontSize="11">
      • 14 Core Tables (Jobs, Qualities, Assignments, Turns)
    </text>
    <text x="40" y="438" fill="#cbd5e1" fontSize="11">
      • Optimistic HITL Locks &amp; Append-Only Audit Logs
    </text>
    <text x="40" y="458" fill="#93c5fd" fontSize="11">
      • Multi-Tenant Row-Level Security (org_id)
    </text>

    <rect x="405" y="346" width="320" height="130" rx="8" fill="#ffffff" stroke="#1d4ed8" strokeWidth="1.5" />
    <text x="425" y="374" fill="#0f172a" fontSize="13" fontWeight="700">
      Post-Interview Scorecard Worker
    </text>
    <text x="425" y="398" fill="#475569" fontSize="11">
      • Runs within 60s SLA after interview completion
    </text>
    <text x="425" y="418" fill="#475569" fontSize="11">
      • Aligns diarized transcript to [MM:SS] chapters
    </text>
    <text x="425" y="438" fill="#475569" fontSize="11">
      • Validates every rating cites a verbatim quote
    </text>
    <text x="425" y="458" fill="#1d4ed8" fontSize="11" fontWeight="600">
      • Indexes finalists for Silver Medalist Rediscovery
    </text>

    <rect x="750" y="346" width="310" height="130" rx="8" fill="#f8fafc" stroke="#94a3b8" />
    <text x="770" y="374" fill="#0f172a" fontSize="13" fontWeight="700">
      Encrypted Media Vault (S3 / GCS)
    </text>
    <text x="770" y="398" fill="#475569" fontSize="11">
      • Per-tenant AES-256 KMS Envelope Encryption
    </text>
    <text x="770" y="418" fill="#475569" fontSize="11">
      • Private bucket · 15-min Signed Playback URLs
    </text>
    <text x="770" y="438" fill="#475569" fontSize="11">
      • Automated 90-Day DPDP / GDPR TTL Lifecycle
    </text>
    <text x="770" y="458" fill="#475569" fontSize="11">
      • One-Click Cryptographic Candidate Erasure
    </text>

    {/* Arrows to Layer 4 */}
    <line x1="142" y1="306" x2="142" y2="344" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow-slate)" />
    <line x1="340" y1="306" x2="290" y2="344" stroke="#1d4ed8" strokeWidth="1.5" markerEnd="url(#arrow-blue)" />
    <line x1="937" y1="306" x2="937" y2="344" stroke="#1d4ed8" strokeWidth="1.5" markerEnd="url(#arrow-blue)" />
    <line x1="875" y1="306" x2="640" y2="344" stroke="#1d4ed8" strokeWidth="1.5" markerEnd="url(#arrow-blue)" />
    <line x1="750" y1="411" x2="727" y2="411" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow-slate)" />
    <line x1="405" y1="411" x2="382" y2="411" stroke="#1d4ed8" strokeWidth="1.5" markerEnd="url(#arrow-blue)" />
  </svg>
);
