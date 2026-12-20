import { useState } from 'react';

export const CHART_PALETTE = [
  '#38bdf8',
  '#22c55e',
  '#f59e0b',
  '#f43f5e',
  '#a855f7',
  '#14b8a6',
] as const;

export function formatCompactInr(paise: number): string {
  const rupees = paise / 100;
  const abs = Math.abs(rupees);
  const sign = rupees < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)} K`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function shortLabel(text: string, maxLen = 14): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export interface LineSeries {
  name: string;
  values: number[];
  color?: string;
}

interface LineChartProps {
  title: string;
  subtitle?: string;
  labels: string[];
  series: LineSeries[];
  valueFormatter?: (v: number) => string;
  height?: number;
  smooth?: boolean;
}

export function InteractiveLineChart({
  title,
  subtitle,
  labels,
  series,
  valueFormatter = formatCompactInr,
  height = 210,
  smooth = false,
}: LineChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const allValues = series.flatMap((s) => s.values);
  if (labels.length === 0 || allValues.length === 0) {
    return (
      <article className="lbi-card" data-chart-title={title}>
        <h4 style={{ margin: '0 0 0.25rem' }}>{title}</h4>
        {subtitle && <p className="lbi-muted" style={{ margin: '0 0 0.5rem', fontSize: '0.8rem' }}>{subtitle}</p>}
        <p className="lbi-muted">No records available for the selected filter range.</p>
      </article>
    );
  }

  const width = 560;
  const padL = 62;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minVal = Math.min(0, ...allValues);
  const maxVal = Math.max(1, ...allValues);
  const range = Math.max(1, maxVal - minVal);

  const xAt = (i: number) =>
    labels.length <= 1 ? padL + plotW / 2 : padL + (i / (labels.length - 1)) * plotW;
  const yAt = (v: number) => padT + plotH - ((v - minVal) / range) * plotH;
  const zeroY = yAt(0);

  return (
    <article className="lbi-card" data-chart-title={title} style={{ position: 'relative' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap' }}>
        <h4 style={{ margin: 0, fontSize: '0.95rem' }}>{title}</h4>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', fontSize: '0.75rem' }}>
          {series.map((s, idx) => (
            <span key={s.name} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: s.color ?? CHART_PALETTE[idx % CHART_PALETTE.length],
                  display: 'inline-block',
                }}
              />
              {s.name}
            </span>
          ))}
        </div>
      </div>
      {subtitle && <p className="lbi-muted" style={{ margin: '0.2rem 0 0.4rem', fontSize: '0.78rem' }}>{subtitle}</p>}

      <svg
        role="img"
        aria-label={title}
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const val = minVal + t * range;
          const y = yAt(val);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="currentColor" strokeOpacity={0.12} />
              <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9.5" fill="currentColor" opacity={0.7}>
                {valueFormatter(val)}
              </text>
            </g>
          );
        })}

        {minVal < 0 && maxVal > 0 && (
          <line x1={padL} y1={zeroY} x2={width - padR} y2={zeroY} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="3 3" />
        )}

        {series.map((s, sIdx) => {
          const color = s.color ?? CHART_PALETTE[sIdx % CHART_PALETTE.length];
          const points = s.values.map((value, index) => ({ x: xAt(index), y: yAt(value) }));
          const path = smooth && points.length > 2
            ? points.reduce((pathData, point, index) => {
                if (index === 0) return `M ${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
                const previous = points[index - 1]!;
                const beforePrevious = points[index - 2] ?? previous;
                const next = points[index + 1] ?? point;
                const control1X = previous.x + (point.x - beforePrevious.x) / 6;
                const control1Y = previous.y + (point.y - beforePrevious.y) / 6;
                const control2X = point.x - (next.x - previous.x) / 6;
                const control2Y = point.y - (next.y - previous.y) / 6;
                return `${pathData} C ${control1X.toFixed(1)} ${control1Y.toFixed(1)}, ${control2X.toFixed(1)} ${control2Y.toFixed(1)}, ${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
              }, '')
            : points
                .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
                .join(' ');
          return (
            <g key={s.name}>
              <path d={path} fill="none" stroke={color} strokeWidth={2.2} />
              {hoverIdx !== null && s.values[hoverIdx] !== undefined && (
                <circle cx={xAt(hoverIdx)} cy={yAt(s.values[hoverIdx])} r={4.2} fill={color} stroke="#fff" strokeWidth={1.2} />
              )}
            </g>
          );
        })}

        {hoverIdx !== null && (
          <line x1={xAt(hoverIdx)} y1={padT} x2={xAt(hoverIdx)} y2={padT + plotH} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="2 2" />
        )}

        {labels.map((lbl, i) => {
          const step = Math.max(1, Math.ceil(labels.length / 6));
          const colW = plotW / Math.max(1, labels.length);
          return (
            <g key={`${lbl}-${i}`}>
              {i % step === 0 && (
                <text x={xAt(i)} y={height - 8} textAnchor="middle" fontSize="9" fill="currentColor" opacity={0.72}>
                  {shortLabel(lbl, 9)}
                </text>
              )}
              <rect
                x={xAt(i) - colW / 2}
                y={padT}
                width={Math.max(10, colW)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}
      </svg>

      {hoverIdx !== null && (
        <div
          style={{
            marginTop: '0.35rem',
            padding: '0.4rem 0.6rem',
            borderRadius: '6px',
            border: '1px solid var(--lbi-border)',
            fontSize: '0.78rem',
            display: 'flex',
            gap: '0.85rem',
            flexWrap: 'wrap',
          }}
        >
          <strong>{labels[hoverIdx]}</strong>
          {series.map((s, idx) => (
            <span key={s.name} style={{ color: s.color ?? CHART_PALETTE[idx % CHART_PALETTE.length] }}>
              {s.name}: <strong>{valueFormatter(s.values[hoverIdx] ?? 0)}</strong>
            </span>
          ))}
        </div>
      )}
    </article>
  );
}

export interface BarSeries {
  name: string;
  values: number[];
  color?: string;
}

interface BarChartProps {
  title: string;
  subtitle?: string;
  labels: string[];
  series: BarSeries[];
  valueFormatter?: (v: number) => string;
  height?: number;
}

export function InteractiveBarChart({
  title,
  subtitle,
  labels,
  series,
  valueFormatter = formatCompactInr,
  height = 215,
}: BarChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const allValues = series.flatMap((s) => s.values);

  if (labels.length === 0 || allValues.length === 0) {
    return (
      <article className="lbi-card" data-chart-title={title}>
        <h4 style={{ margin: '0 0 0.25rem' }}>{title}</h4>
        {subtitle && <p className="lbi-muted" style={{ margin: '0 0 0.5rem', fontSize: '0.8rem' }}>{subtitle}</p>}
        <p className="lbi-muted">No records available for the selected filter range.</p>
      </article>
    );
  }

  const width = 560;
  const padL = 62;
  const padR = 14;
  const padT = 16;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minVal = Math.min(0, ...allValues);
  const maxVal = Math.max(1, ...allValues);
  const range = Math.max(1, maxVal - minVal);
  const yAt = (v: number) => padT + plotH - ((v - minVal) / range) * plotH;
  const zeroY = yAt(0);

  const groupW = plotW / labels.length;
  const barGap = 2;
  const usableW = Math.max(6, groupW * 0.78);
  const singleBarW = Math.max(3, (usableW - barGap * (series.length - 1)) / Math.max(1, series.length));

  return (
    <article className="lbi-card" data-chart-title={title}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap' }}>
        <h4 style={{ margin: 0, fontSize: '0.95rem' }}>{title}</h4>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', fontSize: '0.75rem' }}>
          {series.map((s, idx) => (
            <span key={s.name} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: '2px',
                  background: s.color ?? CHART_PALETTE[idx % CHART_PALETTE.length],
                  display: 'inline-block',
                }}
              />
              {s.name}
            </span>
          ))}
        </div>
      </div>
      {subtitle && <p className="lbi-muted" style={{ margin: '0.2rem 0 0.4rem', fontSize: '0.78rem' }}>{subtitle}</p>}

      <svg
        role="img"
        aria-label={title}
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.5, 1].map((t) => {
          const val = minVal + t * range;
          const y = yAt(val);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="currentColor" strokeOpacity={0.12} />
              <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9.5" fill="currentColor" opacity={0.7}>
                {valueFormatter(val)}
              </text>
            </g>
          );
        })}

        <line x1={padL} y1={zeroY} x2={width - padR} y2={zeroY} stroke="currentColor" strokeOpacity={0.3} />

        {labels.map((lbl, i) => {
          const gX = padL + i * groupW + (groupW - usableW) / 2;
          const showLbl = labels.length <= 10 || i % Math.ceil(labels.length / 8) === 0;
          return (
            <g key={`${lbl}-${i}`} onMouseEnter={() => setHoverIdx(i)} style={{ cursor: 'pointer' }}>
              {hoverIdx === i && (
                <rect x={padL + i * groupW} y={padT} width={groupW} height={plotH} fill="currentColor" fillOpacity={0.07} />
              )}
              {series.map((s, sIdx) => {
                const v = s.values[i] ?? 0;
                const y = v >= 0 ? yAt(v) : zeroY;
                const h = Math.max(1.5, Math.abs(yAt(v) - zeroY));
                const color =
                  series.length === 1 && v < 0
                    ? '#f43f5e'
                    : s.color ?? CHART_PALETTE[sIdx % CHART_PALETTE.length];
                return (
                  <rect
                    key={s.name}
                    x={gX + sIdx * (singleBarW + barGap)}
                    y={y}
                    width={singleBarW}
                    height={h}
                    rx={2}
                    fill={color}
                    fillOpacity={hoverIdx === null || hoverIdx === i ? 0.92 : 0.45}
                  />
                );
              })}
              {showLbl && (
                <text
                  x={padL + i * groupW + groupW / 2}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="8.8"
                  fill="currentColor"
                  opacity={0.75}
                >
                  {shortLabel(lbl, labels.length > 8 ? 8 : 13)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hoverIdx !== null && (
        <div
          style={{
            marginTop: '0.35rem',
            padding: '0.4rem 0.6rem',
            borderRadius: '6px',
            border: '1px solid var(--lbi-border)',
            fontSize: '0.78rem',
            display: 'flex',
            gap: '0.85rem',
            flexWrap: 'wrap',
          }}
        >
          <strong>{labels[hoverIdx]}</strong>
          {series.map((s, idx) => (
            <span key={s.name} style={{ color: s.color ?? CHART_PALETTE[idx % CHART_PALETTE.length] }}>
              {s.name}: <strong>{valueFormatter(s.values[hoverIdx] ?? 0)}</strong>
            </span>
          ))}
        </div>
      )}
    </article>
  );
}

interface DonutSlice {
  label: string;
  value: number;
  color?: string;
}

export function InteractiveDonutChart({
  title,
  subtitle,
  slices,
  valueFormatter = formatCompactInr,
}: {
  title: string;
  subtitle?: string;
  slices: DonutSlice[];
  valueFormatter?: (v: number) => string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const positive = slices.filter((s) => s.value > 0);
  const total = positive.reduce((s, d) => s + d.value, 0);

  if (positive.length === 0 || total <= 0) {
    return (
      <article className="lbi-card" data-chart-title={title}>
        <h4 style={{ margin: '0 0 0.25rem' }}>{title}</h4>
        <p className="lbi-muted">No distribution data available for the current filter.</p>
      </article>
    );
  }

  const r = 56;
  const circ = 2 * Math.PI * r;
  let acc = 0;

  return (
    <article className="lbi-card" data-chart-title={title}>
      <h4 style={{ margin: 0, fontSize: '0.95rem' }}>{title}</h4>
      {subtitle && <p className="lbi-muted" style={{ margin: '0.2rem 0 0.5rem', fontSize: '0.78rem' }}>{subtitle}</p>}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <svg role="img" aria-label={title} width="150" height="150" viewBox="0 0 150 150">
          {positive.map((slice, idx) => {
            const frac = slice.value / total;
            const dash = frac * circ;
            const offset = -acc * circ;
            acc += frac;
            const color = slice.color ?? CHART_PALETTE[idx % CHART_PALETTE.length];
            return (
              <circle
                key={slice.label}
                cx={75}
                cy={75}
                r={r}
                fill="none"
                stroke={color}
                strokeWidth={hoverIdx === idx ? 22 : 18}
                strokeDasharray={`${dash} ${circ - dash}`}
                strokeDashoffset={offset}
                transform="rotate(-90 75 75)"
                style={{ cursor: 'pointer', transition: 'stroke-width 0.15s' }}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            );
          })}
          <text x="75" y="72" textAnchor="middle" fontSize="11" fontWeight="bold" fill="currentColor">
            {hoverIdx !== null ? shortLabel(positive[hoverIdx].label, 12) : 'Total'}
          </text>
          <text x="75" y="88" textAnchor="middle" fontSize="10.5" fill="currentColor" opacity={0.85}>
            {hoverIdx !== null ? valueFormatter(positive[hoverIdx].value) : valueFormatter(total)}
          </text>
        </svg>

        <div style={{ flex: 1, minWidth: 160, display: 'grid', gap: '0.3rem', fontSize: '0.8rem' }}>
          {positive.map((slice, idx) => {
            const pct = ((slice.value / total) * 100).toFixed(1);
            const color = slice.color ?? CHART_PALETTE[idx % CHART_PALETTE.length];
            return (
              <div
                key={slice.label}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  padding: '0.15rem 0.3rem',
                  borderRadius: '4px',
                  background: hoverIdx === idx ? 'rgba(148,163,184,0.12)' : 'transparent',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ width: 9, height: 9, borderRadius: '2px', background: color, display: 'inline-block' }} />
                  {slice.label}
                </span>
                <span>
                  <strong>{valueFormatter(slice.value)}</strong> ({pct}%)
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </article>
  );
}

export interface ScatterPoint {
  id: string;
  label: string;
  subtitle: string;
  x: number;
  y: number;
  color: string;
  extra?: string;
}

export function InteractiveScatterChart({
  title,
  subtitle,
  xLabel,
  yLabel,
  points,
}: {
  title: string;
  subtitle?: string;
  xLabel: string;
  yLabel: string;
  points: ScatterPoint[];
}) {
  const [hoverPoint, setHoverPoint] = useState<ScatterPoint | null>(null);
  if (points.length === 0) {
    return (
      <article className="lbi-card" data-chart-title={title}>
        <h4 style={{ margin: '0 0 0.25rem' }}>{title}</h4>
        <p className="lbi-muted">No matching businesses to plot.</p>
      </article>
    );
  }

  const width = 560;
  const height = 225;
  const padL = 52;
  const padR = 20;
  const padT = 18;
  const padB = 36;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minY = Math.min(-10, ...points.map((p) => p.y)) - 5;
  const maxY = Math.max(25, ...points.map((p) => p.y)) + 5;
  const xAt = (x: number) => padL + (Math.max(0, Math.min(100, x)) / 100) * plotW;
  const yAt = (y: number) => padT + plotH - ((y - minY) / Math.max(1, maxY - minY)) * plotH;

  return (
    <article className="lbi-card" data-chart-title={title}>
      <h4 style={{ margin: 0, fontSize: '0.95rem' }}>{title}</h4>
      {subtitle && <p className="lbi-muted" style={{ margin: '0.2rem 0 0.4rem', fontSize: '0.78rem' }}>{subtitle}</p>}
      <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        {[0, 25, 50, 75, 100].map((tick) => (
          <g key={tick}>
            <line x1={xAt(tick)} y1={padT} x2={xAt(tick)} y2={padT + plotH} stroke="currentColor" strokeOpacity={0.12} />
            <text x={xAt(tick)} y={height - 18} textAnchor="middle" fontSize="9" fill="currentColor" opacity={0.7}>
              {tick}
            </text>
          </g>
        ))}
        <line x1={padL} y1={yAt(0)} x2={width - padR} y2={yAt(0)} stroke="currentColor" strokeOpacity={0.3} strokeDasharray="3 3" />
        <text x={padL + plotW / 2} y={height - 4} textAnchor="middle" fontSize="9.5" fill="currentColor" opacity={0.8}>
          {xLabel}
        </text>
        <text x={14} y={padT + plotH / 2} textAnchor="middle" fontSize="9.5" fill="currentColor" opacity={0.8} transform={`rotate(-90 14 ${padT + plotH / 2})`}>
          {yLabel}
        </text>

        {points.map((pt) => (
          <circle
            key={pt.id}
            cx={xAt(pt.x)}
            cy={yAt(pt.y)}
            r={hoverPoint?.id === pt.id ? 8 : 6}
            fill={pt.color}
            fillOpacity={0.88}
            stroke="#fff"
            strokeWidth={1.3}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoverPoint(pt)}
            onMouseLeave={() => setHoverPoint(null)}
          />
        ))}
      </svg>
      {hoverPoint ? (
        <div style={{ marginTop: '0.35rem', padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid var(--lbi-border)', fontSize: '0.8rem' }}>
          <strong>{hoverPoint.label}</strong> ({hoverPoint.subtitle}) — Risk: <strong>{hoverPoint.x}/100</strong> | Growth: <strong>{hoverPoint.y}%</strong> {hoverPoint.extra ? `| ${hoverPoint.extra}` : ''}
        </div>
      ) : (
        <p className="lbi-muted" style={{ margin: '0.3rem 0 0', fontSize: '0.76rem' }}>
          Hover any point to inspect business risk score vs two-year revenue growth.
        </p>
      )}
    </article>
  );
}
