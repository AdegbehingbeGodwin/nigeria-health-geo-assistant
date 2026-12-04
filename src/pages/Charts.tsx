// Visual analytics shown with each answer. The server builds the chart data from tool
// results (server/charts.js); this file only draws it. Colours are theme tokens, so
// light and dark mode both work.
import {memo, type CSSProperties} from 'react';
import {HStack, VStack, StackItem} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import {fmt} from './MapPanel';

export type Chart =
  | {kind: 'bars'; key?: string; title: string; subtitle?: string; source?: string;
      items: {label: string; value: number | null; detail?: string}[]}
  | {kind: 'scatter'; title: string; subtitle?: string; x: string; y: string;
      points: {label: string; x: number; y: number}[]; highlight?: string[]}
  | {kind: 'stats'; title: string; subtitle?: string;
      items: {label: string; value: number | null | undefined; unit?: string; detail?: string; emphasis?: boolean}[]};

const BAR = 'var(--color-data-teal-4)';
const BAR_TRACK = 'var(--color-background-gray)';

// ---------- horizontal bars: one series, so one hue and no legend; the title names it ----------
export function Bars({items, compact = false}: {items: {label: string; value: number | null; detail?: string}[]; compact?: boolean}) {
  const max = Math.max(...items.map((i) => i.value ?? 0), 0) || 1;
  const labelCol: CSSProperties = {width: compact ? '38%' : '34%', minWidth: 0};
  const track: CSSProperties = {height: compact ? 'var(--spacing-2)' : 'var(--spacing-3)', background: BAR_TRACK, borderRadius: 'var(--radius-inner)'};
  return (
    <VStack gap={compact ? 1 : 1.5}>
      {items.map((i) => (
        <Tooltip key={i.label} content={`${i.label}: ${fmt(i.value)}${i.detail ? ` · ${i.detail}` : ''}`}>
          <HStack gap={2} vAlign="center">
            <StackItem style={labelCol}>
              <Text type="supporting" color="primary" maxLines={1}>{i.label}</Text>
            </StackItem>
            <StackItem size="fill" style={track}>
              <StackItem style={{
                width: `${Math.max(((i.value ?? 0) / max) * 100, i.value ? 1.5 : 0)}%`, height: '100%',
                background: BAR, borderRadius: 'var(--radius-inner)',
              }} />
            </StackItem>
            <StackItem style={{minWidth: '4.5em'}}>
              <Text type="supporting" weight="semibold" color="primary">{fmt(i.value)}</Text>
            </StackItem>
          </HStack>
        </Tooltip>
      ))}
    </VStack>
  );
}

// ---------- scatter: every place as a dot, the top of the ranking labelled ----------
function Scatter({points, x, y, highlight = []}: {points: {label: string; x: number; y: number}[]; x: string; y: string; highlight?: string[]}) {
  // a small viewBox, so text stays readable when the chat panel is narrow
  const W = 300, H = 200, L = 34, R = 8, T = 22, B = 30;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)], [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const sx = (v: number) => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R);
  const sy = (v: number) => H - B - ((v - y0) / (y1 - y0 || 1)) * (H - T - B);
  const ink = {fill: 'var(--color-text-secondary)', fontSize: 10} as const;
  const axis = {stroke: 'var(--color-border-gray)', strokeWidth: 1} as const;
  const isHi = (p: {label: string}) => highlight.includes(p.label);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${y} against ${x}, ${points.length} places`}>
      <text x={L} y={12} {...ink}>↑ {y}</text>
      <text x={W - R} y={H - 4} textAnchor="end" {...ink}>{x} →</text>
      <line x1={L} y1={H - B} x2={W - R} y2={H - B} {...axis} />
      <line x1={L} y1={T} x2={L} y2={H - B} {...axis} />
      <text x={L - 4} y={H - B} textAnchor="end" {...ink}>{fmt(y0)}</text>
      <text x={L - 4} y={T + 8} textAnchor="end" {...ink}>{fmt(y1)}</text>
      <text x={L} y={H - B + 14} {...ink}>{fmt(x0)}</text>
      <text x={W - R} y={H - B + 14} textAnchor="end" {...ink}>{fmt(x1)}</text>
      {[...points].sort((a, b) => Number(isHi(a)) - Number(isHi(b))).map((p) => (
        <g key={p.label}>
          <circle cx={sx(p.x)} cy={sy(p.y)} r={isHi(p) ? 5.5 : 4.5}
            fill={isHi(p) ? 'var(--color-data-teal-5)' : 'var(--color-data-teal-3)'}
            stroke="var(--color-background-card)" strokeWidth={1.5}>
            <title>{`${p.label}: ${y} ${fmt(p.y)}, ${x} ${fmt(p.x)}`}</title>
          </circle>
          {isHi(p) && (
            <text x={sx(p.x) > W - 70 ? sx(p.x) - 8 : sx(p.x) + 8} y={sy(p.y) + 4} textAnchor={sx(p.x) > W - 70 ? 'end' : 'start'}
              fill="var(--color-text-primary)" fontSize={11} fontWeight={600}>{p.label}</text>
          )}
        </g>
      ))}
    </svg>
  );
}

// ---------- stat tiles: a headline number is not a chart ----------
function Stats({items}: {items: Extract<Chart, {kind: 'stats'}>['items']}) {
  return (
    <Grid columns={{minWidth: 140}} gap={2}>
      {items.map((s) => (
        <Card key={s.label} variant={s.emphasis ? 'blue' : 'muted'} padding={3}>
          <VStack gap={0.5}>
            <Text type="supporting">{s.label}</Text>
            <Text type="large" weight="bold">{fmt(s.value)}{s.unit ?? ''}</Text>
            {s.detail && <Text type="supporting">{s.detail}</Text>}
          </VStack>
        </Card>
      ))}
    </Grid>
  );
}

export function ChartCard({chart}: {chart: Chart}) {
  return (
    <Card variant="muted" padding={3}>
      <VStack gap={2}>
        <VStack gap={0.5}>
          <Text type="label" weight="semibold">{chart.title}</Text>
          {chart.subtitle && <Text type="supporting">{chart.subtitle}</Text>}
        </VStack>
        {chart.kind === 'bars' && <Bars items={chart.items} />}
        {chart.kind === 'scatter' && <Scatter points={chart.points} x={chart.x} y={chart.y} highlight={chart.highlight} />}
        {chart.kind === 'stats' && <Stats items={chart.items} />}
        {'source' in chart && chart.source && <Text type="supporting">Source period: {chart.source}</Text>}
      </VStack>
    </Card>
  );
}

export const AnswerCharts = memo(function AnswerCharts({charts}: {charts: Chart[]}) {
  if (!charts.length) return null;
  return (
    <VStack gap={2}>
      {charts.map((c) => <ChartCard key={c.title} chart={c} />)}
    </VStack>
  );
});
