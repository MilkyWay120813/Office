import React from 'react';
import type { QualityCriterion, RubricDimensionKey } from '../types/recruiting';
import { CRITERIA_TYPE_META, REQUIRED_CRITERIA_CATEGORIES } from '../lib/recruitingEngine';

interface RadarChartProps {
  dimensionScores: Record<RubricDimensionKey, number>;
  qualities: QualityCriterion[];
  size?: number;
}

const SHORT_AXIS_LABELS: Record<RubricDimensionKey, string> = {
  education: 'Education',
  experience: 'Experience',
  hard_skills: 'Skills',
  competencies: 'Team & Role',
  contextual: 'Extra',
};

export const RadarChart: React.FC<RadarChartProps> = ({
  dimensionScores,
  qualities,
  size = 248,
}) => {
  const cx = size / 2;
  const cy = size / 2 + 4;
  const radius = size * 0.34;
  const axes = REQUIRED_CRITERIA_CATEGORIES;
  const count = axes.length;

  const knockoutThresholdByDim = new Map<RubricDimensionKey, number>();
  for (const q of qualities) {
    knockoutThresholdByDim.set(
      q.category,
      q.isKnockout ? (q.knockoutMinScore ?? 65) : 72
    );
  }

  const pointFor = (axisIndex: number, value0to100: number): { x: number; y: number } => {
    const angle = (Math.PI * 2 * axisIndex) / count - Math.PI / 2;
    const r = (Math.max(0, Math.min(100, value0to100)) / 100) * radius;
    return {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    };
  };

  const toPath = (values: number[]): string =>
    values
      .map((val, i) => {
        const p = pointFor(i, val);
        return `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      })
      .join(' ') + ' Z';

  const candidateValues = axes.map((dim) => dimensionScores[dim] ?? 60);
  const benchmarkValues = axes.map((dim) => knockoutThresholdByDim.get(dim) ?? 72);

  const rings = [25, 50, 75, 100];

  return (
    <div className="flex flex-col items-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label="5-dimension candidate rubric radar chart"
        className="overflow-visible select-none"
      >
        {/* Concentric pentagon grid rings */}
        {rings.map((ring) => (
          <path
            key={ring}
            d={toPath(axes.map(() => ring))}
            fill="none"
            stroke="#E4E4E7"
            strokeWidth={ring === 100 ? 1.15 : 0.85}
          />
        ))}

        {/* Spokes */}
        {axes.map((dim, i) => {
          const outer = pointFor(i, 100);
          return (
            <line
              key={dim}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke="#E4E4E7"
              strokeWidth={0.85}
            />
          );
        })}

        {/* Target / Knockout benchmark dashed polygon */}
        <path
          d={toPath(benchmarkValues)}
          fill="rgba(161, 161, 170, 0.08)"
          stroke="#71717A"
          strokeWidth={1.25}
          strokeDasharray="4 3"
        />

        {/* Candidate score polygon */}
        <path
          d={toPath(candidateValues)}
          fill="rgba(79, 70, 229, 0.16)"
          stroke="#4F46E5"
          strokeWidth={2}
          strokeLinejoin="round"
        />

        {/* Candidate vertex points */}
        {candidateValues.map((val, i) => {
          const p = pointFor(i, val);
          const dim = axes[i];
          const q = qualities.find((item) => item.category === dim);
          const failedKnockout = Boolean(q?.isKnockout && val < (q.knockoutMinScore ?? 65));
          return (
            <circle
              key={dim}
              cx={p.x}
              cy={p.y}
              r={3.5}
              fill={failedKnockout ? '#DC2626' : '#4F46E5'}
              stroke="#FFFFFF"
              strokeWidth={1.5}
            >
              <title>{`${CRITERIA_TYPE_META[dim].short}: ${val}/100`}</title>
            </circle>
          );
        })}

        {/* Axis labels + numeric score */}
        {axes.map((dim, i) => {
          const isTop = i === 0;
          const labelPt = pointFor(i, isTop ? 132 : 128);
          const score = candidateValues[i];
          const anchor =
            Math.abs(labelPt.x - cx) < 10
              ? 'middle'
              : labelPt.x > cx
              ? 'start'
              : 'end';
          const yOffset = isTop ? -7 : 0;
          return (
            <g key={`lbl-${dim}`}>
              <text
                x={labelPt.x}
                y={labelPt.y + yOffset - 3}
                textAnchor={anchor}
                className="fill-zinc-600 text-[10.5px] font-medium"
              >
                {SHORT_AXIS_LABELS[dim]}
              </text>
              <text
                x={labelPt.x}
                y={labelPt.y + yOffset + 10}
                textAnchor={anchor}
                className="fill-zinc-950 text-[11px] font-mono font-bold tabular-nums"
              >
                {score}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="mt-1 flex items-center gap-4 text-[11px] text-zinc-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#4F46E5]/25 border border-[#4F46E5]" />
          Candidate
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 border-t border-dashed border-zinc-500" />
          Target / Minimum
        </span>
      </div>
    </div>
  );
};
