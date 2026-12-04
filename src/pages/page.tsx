// Step 4: the INTERFACE, laid out like the WorldPop portal.
// Full-screen map shaded by a layer · floating controls on top · legend card · AI Assistant panel on the left.

import {memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties} from 'react';
import {HStack, VStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {ChatComposer, ChatLayout, ChatMessage, ChatMessageBubble, ChatMessageList, ChatToolCalls} from '@astryxdesign/core/Chat';
import {Avatar} from '@astryxdesign/core/Avatar';
import {Card} from '@astryxdesign/core/Card';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Markdown} from '@astryxdesign/core/Markdown';
import {Toolbar} from '@astryxdesign/core/Toolbar';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {useResizable, ResizeHandle} from '@astryxdesign/core/Resizable';
import {
  ChatBubbleLeftRightIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ExclamationTriangleIcon,
  LightBulbIcon,
  PlusIcon,
  XMarkIcon,
  ArrowUturnLeftIcon,
} from '@heroicons/react/24/outline';
import MapPanel, {breaksFor, fmt, RAMP, type Focus, type Layer} from './MapPanel';
import {AnswerCharts, Bars, type Chart} from './Charts';

type Step = {name: string; target: string; ms?: number; error?: string};
type Message = {
  role: 'user' | 'assistant';
  content: string;
  plan?: string | null;
  steps?: Step[];
  charts?: Chart[];
  status?: string | null; // what the agent is doing right now (null when finished)
};

// ---------- map layers the user can switch between ----------
const LAYERS = [
  {type: 'section' as const, title: 'Population (WorldPop 2026)', options: [
    {value: 'population', label: 'People'},
    {value: 'under5', label: 'Children under 5'},
    {value: 'women15_49', label: 'Women 15-49'},
    {value: 'population_sources_differ_pct', label: 'GeoPoDe vs WorldPop difference (%)'},
  ]},
  {type: 'section' as const, title: 'Health access (GRID3)', options: [
    {value: 'functional_facilities_per_100k', label: 'Functional facilities per 100k'},
    {value: 'facilities_per_100k', label: 'All facilities per 100k'},
    {value: 'pct_beyond_5km_functional', label: '% beyond 5 km of a functional facility'},
    {value: 'pct_beyond_5km_any', label: '% beyond 5 km of any facility'},
    {value: 'status_not_recorded_pct', label: '% facilities with no status recorded'},
  ]},
  {type: 'section' as const, title: 'Disease, attack rate per 100k (NCDC)', options: [
    {value: 'attack_rate:lassa', label: 'Lassa fever attack rate per 100k'},
    {value: 'attack_rate:cholera', label: 'Cholera attack rate per 100k'},
    {value: 'attack_rate:csm', label: 'Meningitis (CSM) attack rate per 100k'},
    {value: 'attack_rate:measles', label: 'Measles attack rate per 100k'},
    {value: 'attack_rate:diphtheria', label: 'Diphtheria attack rate per 100k'},
    {value: 'attack_rate:yellow_fever', label: 'Yellow fever attack rate per 100k'},
    {value: 'attack_rate:mpox', label: 'Mpox attack rate per 100k'},
  ]},
  {type: 'section' as const, title: 'Survey indicators (DHS, states)', options: [
    {value: 'dhs:measles', label: 'Measles vaccination (%)'},
    {value: 'dhs:dpt3', label: 'DPT3 vaccination (%)'},
    {value: 'dhs:zero-dose', label: 'Zero-dose children (%)'},
    {value: 'dhs:stunted', label: 'Stunting under 5 (%)'},
    {value: 'dhs:under-five mortality', label: 'Under-5 mortality (per 1,000)'},
    {value: 'dhs:water', label: 'Improved water (%)'},
    {value: 'dhs:sanitation', label: 'Improved sanitation (%)'},
  ]},
];
const LAYER_LABEL: Record<string, string> = Object.fromEntries(LAYERS.flatMap((s) => s.options.map((o) => [o.value, o.label])));

const STEP_LABEL: Record<string, string> = {
  list_datasets: 'Reading data catalog',
  describe_dataset: 'Checking dataset',
  find_place: 'Finding place',
  get_place_profile: 'Profiling place',
  get_disease_situation: 'Reading NCDC surveillance',
  rank_places: 'Ranking & comparing',
  people_beyond_km: 'Measuring access',
  list_facilities: 'Listing facilities',
};

// Starter questions: 3 concise defaults, with 3 more behind a toggle so the welcome panel stays uncluttered
const SUGGESTIONS = [
  'How many health facilities are in Bauchi State, and how many are functional?',
  'Rank Kano LGAs by functional facilities per 100,000 people.',
  'Which states with the highest Lassa fever attack rate have the poorest access?',
];
const MORE_SUGGESTIONS = [
  'Does measles burden line up with measles vaccination coverage by state?',
  'Which Bayelsa LGAs had the most cholera, and what are their water, sanitation and facility access like?',
  'How many people in Bauchi live more than 5 km from a facility? How sensitive is that to functional status?',
];

// One chat message. memo: while an answer streams, only the message being written re-renders.
const MessageView = memo(function MessageView({m}: {m: Message}) {
  if (m.role === 'user')
    return (
      <ChatMessage sender="user">
        <ChatMessageBubble>{m.content}</ChatMessageBubble>
      </ChatMessage>
    );
  return (
    <ChatMessage sender="assistant" avatar={<Avatar name="Geo" size="sm" />}>
      {m.plan && (
        <ChatMessageBubble variant="ghost">
          <Text type="supporting" weight="semibold">Plan</Text>
          <MarkdownBlock text={m.plan} />
        </ChatMessageBubble>
      )}
      {((m.steps?.length ?? 0) > 0 || m.status) && (
        <ChatToolCalls calls={[
          ...(m.steps ?? []).map((s) => ({
            name: STEP_LABEL[s.name] ?? s.name,
            target: s.target,
            status: s.error ? ('error' as const) : ('complete' as const),
            duration: s.ms != null ? `${s.ms}ms` : undefined,
          })),
          ...(m.status ? [{name: m.status, target: '', status: 'running' as const}] : []),
        ]} />
      )}
      {m.charts && m.charts.length > 0 && <AnswerCharts charts={m.charts} />}
      {m.content && (
        <ChatMessageBubble variant="ghost">
          <MarkdownBlock text={m.content} />
        </ChatMessageBubble>
      )}
    </ChatMessage>
  );
});
const MarkdownBlock = memo(function MarkdownBlock({text}: {text: string}) {
  return <Markdown density="compact">{text}</Markdown>;
});

// ---------- layout styles (positions only; colours come from tokens) ----------
const root: CSSProperties = {height: '100dvh', width: '100%'};
const mapArea: CSSProperties = {position: 'relative', flex: 1, minWidth: 0, height: '100%'};
const floating = (pos: CSSProperties): CSSProperties => ({position: 'absolute', zIndex: 1000, ...pos});
const swatch = (token: string): CSSProperties => ({flex: 1, height: 'var(--spacing-2)', background: `var(${token})`});

export default function GeoAssistant() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isChatOpen, setIsChatOpen] = useState(true);
  const [focus, setFocus] = useState<Focus>(null);
  const [metric, setMetric] = useState('population');
  const [layer, setLayer] = useState<Layer | null>(null);
  const [mapStyle, setMapStyle] = useState<'dark' | 'light'>('dark');
  const [showFacilities, setShowFacilities] = useState(false);
  const [showMoreSuggestions, setShowMoreSuggestions] = useState(false);
  const [isLegendOpen, setIsLegendOpen] = useState(true);
  const [legendOffset, setLegendOffset] = useState({x: 0, y: 0});
  const mapAreaRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{startX: number; startY: number; origX: number; origY: number} | null>(null);
  // phones: chat and map take turns full-screen instead of sitting side by side
  const [isNarrow, setIsNarrow] = useState(() => window.matchMedia('(max-width: 720px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 720px)');
    const onChange = () => setIsNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const resize = useResizable({defaultSize: 420, minSize: 340, maxSize: 720, autoSaveId: 'geo-chat-panel'});

  // load a layer whenever the metric or the focused state changes
  const scopeState = focus?.state ?? null;
  const layerFromChat = useRef(false); // the assistant just set the layer: don't overwrite it
  useEffect(() => {
    if (layerFromChat.current) {
      layerFromChat.current = false;
      return;
    }
    const q = new URLSearchParams({metric, ...(scopeState ? {state: scopeState} : {})});
    fetch(`/api/layer?${q}`).then((r) => r.json()).then(setLayer).catch(() => {});
  }, [metric, scopeState]);

  const legend = useMemo(() => breaksFor(Object.values(layer?.values ?? {})), [layer]);
  // a layer the assistant made that isn't in the list (e.g. named-LGA attack rates) gets its own entry
  const layerOptions = useMemo(
    () => layer && !LAYER_LABEL[layer.metric]
      ? [{type: 'section' as const, title: "Assistant's layer", options: [{value: layer.metric, label: layer.label ?? layer.metric}]}, ...LAYERS]
      : LAYERS,
    [layer],
  );
  // quick analytics for whatever the map shows: regions sorted by value
  const [rankEnd, setRankEnd] = useState<'high' | 'low'>('high');
  const ranked = useMemo(
    () => Object.entries(layer?.values ?? {})
      .filter((e): e is [string, number] => e[1] != null)
      .sort((a, b) => b[1] - a[1])
      .map(([label, value]) => ({label, value})),
    [layer],
  );

  // The answer streams in (NDJSON, one event per line), so the map, charts and text update while the agent works.
  async function ask(question: string) {
    if (!question.trim() || isThinking) return;
    const history: Message[] = [...messages, {role: 'user', content: question}];
    let live: Message = {role: 'assistant', content: '', plan: null, steps: [], charts: [], status: 'Starting'};
    // Tokens arrive ~50 a second; redraw at most every 100 ms so the page stays smooth.
    let timer: number | null = null;
    const flush = () => {
      if (timer) window.clearTimeout(timer);
      timer = null;
      setMessages([...history, live]);
    };
    const show = (patch: Partial<Message>, now = false) => {
      live = {...live, ...patch};
      if (now) flush();
      else timer ??= window.setTimeout(flush, 100);
    };
    show({}, true);
    setIsThinking(true);
    setError(null);

    const applyMap = (f: Focus | null, l: Layer | null) => {
      if (l) {
        layerFromChat.current = true;
        setLayer(l);
        if (LAYER_LABEL[l.metric]) setMetric(l.metric);
      }
      if (f) {
        setFocus(f);
        setShowFacilities(!!f.lga); // dots by default only at LGA level
      }
    };

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({messages: history.map(({role, content}) => ({role, content}))}),
      });
      if (!res.body) throw new Error('No response from the server.');
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines.filter(Boolean)) {
          const e = JSON.parse(line);
          if (e.type === 'status') show({status: e.text});
          else if (e.type === 'plan_text') show({plan: (live.plan ?? '') + e.text});
          else if (e.type === 'plan') show({plan: e.text});
          else if (e.type === 'text') show({content: live.content + e.text, status: 'Writing the answer'});
          else if (e.type === 'text_reset') show({content: ''});
          else if (e.type === 'step') {
            show({steps: [...(live.steps ?? []), e.step], charts: e.charts}, true);
            applyMap(e.focus, e.layer);
          } else if (e.type === 'done') {
            show({content: e.answer, plan: e.plan, steps: e.steps, charts: e.charts, status: null}, true);
            applyMap(e.focus, e.layer);
          } else if (e.type === 'error') throw new Error(e.message);
        }
      }
      if (live.status) throw new Error('The connection closed before the answer finished. Try again.');
    } catch (err) {
      if (timer) window.clearTimeout(timer);
      setError((err as Error).message);
      setMessages(live.content || live.steps?.length ? [...history, {...live, status: null}] : history);
    } finally {
      setIsThinking(false);
    }
  }

  // clicking a region on the map: zoom in and ask for a profile
  // (kept stable with a ref so the memoised map doesn't redraw on every streamed word)
  const askRef = useRef(ask);
  askRef.current = ask;
  const pickRegion = useCallback((state: string, lga: string | null) => {
    setIsChatOpen(true);
    askRef.current(lga ? `Give me a quick profile of ${lga} LGA in ${state}.` : `Give me a quick profile of ${state} State.`);
  }, []);

  const welcome = (
    <VStack gap={3} hAlign="center" padding={4}>
      <Icon icon={LightBulbIcon} size="lg" color="accent" />
      <Heading level={3}>Nigeria Health Geo-Assistant</Heading>
      <Text color="secondary" justify="center">
        Ask about population, health facilities, access and disease outbreaks, for any state or LGA.
      </Text>
      <VStack gap={2} width="100%">
        {(showMoreSuggestions ? [...SUGGESTIONS, ...MORE_SUGGESTIONS] : SUGGESTIONS).map((s) => (
          <ClickableCard key={s} label={s} onClick={() => ask(s)} variant="muted" padding={3}>
            <Text type="supporting" color="primary">{s}</Text>
          </ClickableCard>
        ))}
        <Button
          label={showMoreSuggestions ? 'Show fewer examples' : 'More examples'}
          variant="ghost"
          size="sm"
          onClick={() => setShowMoreSuggestions((v) => !v)}
        />
      </VStack>
      <Card variant="yellow" padding={3}>
        <HStack gap={2}>
          <Icon icon={ExclamationTriangleIcon} size="sm" />
          <Text type="supporting" color="primary">
            This assistant answers from WorldPop, GeoPoDe, GRID3, DHS and NCDC data only. Answers are AI-generated and
            may contain errors. Check figures before relying on them.
          </Text>
        </HStack>
      </Card>
    </VStack>
  );

  const chatPanel = (
    <VStack style={{width: isNarrow ? '100%' : resize.size, height: '100%', flexShrink: 0}}>
      <Toolbar
        label="AI Assistant"
        dividers={['bottom']}
        startContent={
          <HStack gap={2} vAlign="center">
            <Icon icon={LightBulbIcon} size="sm" color="accent" />
            <Text type="label" weight="semibold">AI Assistant</Text>
          </HStack>
        }
        endContent={
          <>
            <Button label="New chat" variant="ghost" size="sm" icon={<Icon icon={PlusIcon} size="sm" />}
              onClick={() => { setMessages([]); setFocus(null); setError(null); }} />
            <Button label="Close assistant" variant="ghost" size="sm" isIconOnly icon={<Icon icon={XMarkIcon} size="sm" />}
              onClick={() => setIsChatOpen(false)} />
          </>
        }
      />
      <ChatLayout
        density="compact"
        style={{flex: 1, minHeight: 0}}
        emptyState={welcome}
        composer={
          <ChatComposer onSubmit={ask} isDisabled={isThinking} placeholder="Ask about population, access or a disease..."
            status={error ? {type: 'error', message: error} : undefined} />
        }>
        {messages.length > 0 && (
          <ChatMessageList>
            {messages.map((m, i) => <MessageView key={i} m={m} />)}
          </ChatMessageList>
        )}
      </ChatLayout>
    </VStack>
  );

  const clampLegend = useCallback((x: number, y: number) => {
    const area = mapAreaRef.current;
    const card = legendRef.current;
    if (!area || !card) return {x, y};
    const pad = 12;
    const maxRight = Math.max(0, area.clientWidth - card.offsetWidth - pad * 2);
    const maxUp = Math.max(0, area.clientHeight - card.offsetHeight - 84);
    return {
      x: Math.min(Math.max(x, 0), maxRight),
      y: Math.max(Math.min(y, 0), -maxUp),
    };
  }, []);

  useEffect(() => {
    const area = mapAreaRef.current;
    if (!area) return;
    const ro = new ResizeObserver(() => setLegendOffset((o) => clampLegend(o.x, o.y)));
    ro.observe(area);
    return () => ro.disconnect();
  }, [clampLegend, isLegendOpen]);

  const onLegendPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {startX: e.clientX, startY: e.clientY, origX: legendOffset.x, origY: legendOffset.y};
  };
  const onLegendPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setLegendOffset(clampLegend(dragRef.current.origX + dx, dragRef.current.origY + dy));
  };
  const onLegendPointerUp = () => {
    dragRef.current = null;
  };

  return (
    <HStack style={root}>
      {isChatOpen && (
        <>
          {chatPanel}
          {!isNarrow && <ResizeHandle direction="horizontal" resizable={resize.props} hasDivider label="Resize assistant panel" />}
        </>
      )}

      {/* on a phone the chat fills the screen; close it to see the map */}
      <VStack ref={mapAreaRef} style={isNarrow && isChatOpen ? {display: 'none'} : mapArea}>
        <MapPanel focus={focus} layer={layer} mapStyle={mapStyle} showFacilities={showFacilities} onPick={pickRegion} />

        {/* Floating control bar (top) */}
        <StackItem style={floating({top: 'var(--spacing-3)', left: 'var(--spacing-3)', right: 'var(--spacing-3)'})}>
          <Card elevation="med" padding={2}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <StackItem style={{flex: '1 1 220px', minWidth: 180, maxWidth: 340}}>
                <Selector label="Map layer" isLabelHidden size="sm" variant="secondary"
                  value={layer && !LAYER_LABEL[layer.metric] ? layer.metric : metric} onChange={(v) => LAYER_LABEL[v] && setMetric(v)}
                  options={layerOptions} hasSearch />
              </StackItem>
              <SegmentedControl label="Map style" size="sm" value={mapStyle} onChange={(v) => setMapStyle(v as 'dark' | 'light')}>
                <SegmentedControlItem value="dark" label="Dark" />
                <SegmentedControlItem value="light" label="Light" />
              </SegmentedControl>
              {focus && (
                <Switch label="Health facilities" size="sm" value={showFacilities} onChange={setShowFacilities} />
              )}
              {focus && (
                <Button label="Back to Nigeria" variant="secondary" size="sm" icon={<Icon icon={ArrowUturnLeftIcon} size="sm" />}
                  onClick={() => setFocus(null)} />
              )}
              <StackItem size="fill" />
              {!isChatOpen && (
                <Button label="AI Assistant" variant="primary" size="sm" icon={<Icon icon={ChatBubbleLeftRightIcon} size="sm" />}
                  onClick={() => setIsChatOpen(true)} />
              )}
            </HStack>
          </Card>
        </StackItem>

        {/* Legend card (bottom), movable & collapsible */}
        <StackItem
          ref={legendRef}
          style={{
            ...floating({
              bottom: 'var(--spacing-4)',
              left: 'var(--spacing-3)',
              width: isLegendOpen ? 300 : 'auto',
              maxWidth: 'calc(100% - 24px)',
              maxHeight: 'calc(100% - 88px)',
              overflowY: 'auto',
              transform: `translate3d(${legendOffset.x}px, ${legendOffset.y}px, 0)`,
            }),
          }}>
          <Card elevation="med" padding={isLegendOpen ? 3 : 2}>
            <VStack gap={2}>
              <HStack
                gap={2}
                vAlign="center"
                onPointerDown={onLegendPointerDown}
                onPointerMove={onLegendPointerMove}
                onPointerUp={onLegendPointerUp}
                style={{cursor: 'grab', userSelect: 'none', touchAction: 'none'}}>
                <StackItem size="fill">
                  <Text type="supporting" weight="semibold">
                    {isLegendOpen ? 'MAP SHOWS' : `MAP SHOWS · ${LAYER_LABEL[layer?.metric ?? ''] ?? layer?.label ?? '—'}`}
                  </Text>
                </StackItem>
                <Button
                  label={isLegendOpen ? 'Collapse map legend' : 'Expand map legend'}
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  icon={<Icon icon={isLegendOpen ? ChevronDownIcon : ChevronUpIcon} size="sm" />}
                  onClick={() => setIsLegendOpen((v) => !v)}
                />
              </HStack>
              {isLegendOpen && (
                <>
                  <HStack gap={2} vAlign="center">
                    <StackItem size="fill">
                      <Text type="label" weight="semibold">{LAYER_LABEL[layer?.metric ?? ''] ?? layer?.label ?? '—'}</Text>
                    </StackItem>
                  </HStack>
                  {layer?.note && <Text type="supporting">Period: {layer.note}</Text>}
                  <Text type="supporting">
                    {layer?.level === 'lga' ? `LGAs of ${layer.state}` : 'States of Nigeria'}
                    {focus?.lga ? ` · ${focus.lga} outlined` : ''} · click a region to explore
                  </Text>
                  <HStack gap={0.5}>
                    {RAMP.map((t) => <StackItem key={t} style={swatch(t)} />)}
                  </HStack>
                  <HStack>
                    <Text type="supporting">{fmt(legend.min)}</Text>
                    <StackItem size="fill" />
                    <Text type="supporting">{fmt(legend.max)}</Text>
                  </HStack>
                  {ranked.length > 1 && (
                    <VStack gap={2}>
                      <HStack gap={2} vAlign="center">
                        <StackItem size="fill">
                          <Text type="supporting" weight="semibold">
                            {rankEnd === 'high' ? 'HIGHEST' : 'LOWEST'} {Math.min(5, ranked.length)} OF {ranked.length}
                          </Text>
                        </StackItem>
                        <SegmentedControl label="Show highest or lowest" size="sm" value={rankEnd} onChange={(v) => setRankEnd(v as 'high' | 'low')}>
                          <SegmentedControlItem value="high" label="Highest" />
                          <SegmentedControlItem value="low" label="Lowest" />
                        </SegmentedControl>
                      </HStack>
                      <Bars compact items={(rankEnd === 'high' ? ranked : [...ranked].reverse()).slice(0, 5)} />
                    </VStack>
                  )}
                </>
              )}
            </VStack>
          </Card>
        </StackItem>
      </VStack>
    </HStack>
  );
}
