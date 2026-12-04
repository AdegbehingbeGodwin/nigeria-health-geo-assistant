// The map (like the WorldPop portal): regions shaded by the selected layer,
// zooms to the place the assistant talks about, and shows that place's health facilities.
import {memo, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {MapContainer, TileLayer, GeoJSON, useMap} from 'react-leaflet';
import L from 'leaflet';
import type {Feature} from 'geojson';

export type Focus = {state: string; lga: string | null; centre: [number, number]} | null;
export type Layer = {
  level: 'state' | 'lga';
  state: string | null;
  metric: string;
  label?: string;
  note?: string | null;
  values: Record<string, number | null>;
};
type Facility = {name: string; lat: number; lon: number; lga: string; ward: string; level: string; type: string; status: string};

const NIGERIA: [number, number] = [9.1, 8.4];
const TILES = {
  dark: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  light: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
};

// ---------- colours: Astryx theme tokens resolved to plain rgb() (Leaflet can't read CSS variables) ----------
export const RAMP = [1, 2, 3, 4, 5].map((n) => `--color-data-teal-${n}`);
const FACILITY_COLOUR: Record<string, string> = {
  Primary: '--color-icon-blue',
  Secondary: '--color-icon-orange',
  Tertiary: '--color-icon-red',
};
const resolved: Record<string, string> = {};
function tokenColour(el: HTMLElement, token: string) {
  if (!resolved[token]) {
    const probe = document.createElement('i');
    probe.style.color = `var(${token})`;
    el.appendChild(probe);
    resolved[token] = getComputedStyle(probe).color;
    probe.remove();
  }
  return resolved[token];
}

// ---------- classify values into 5 groups (quantiles) ----------
export function breaksFor(values: (number | null)[]) {
  const v = values.filter((x): x is number => x != null).sort((a, b) => a - b);
  if (!v.length) return {min: null, max: null, cuts: [] as number[]};
  const cuts = [0.2, 0.4, 0.6, 0.8].map((q) => v[Math.floor(q * (v.length - 1))]);
  return {min: v[0], max: v[v.length - 1], cuts};
}
const classOf = (x: number, cuts: number[]) => cuts.filter((c) => x > c).length; // 0..4

export const fmt = (n: number | null | undefined) =>
  n == null ? 'no data' : Math.abs(n) >= 1000 ? Math.round(n).toLocaleString() : String(Math.round(n * 10) / 10);

// Point the map at the focused place (or all Nigeria). Also watches the map's own size: it changes
// when the assistant panel opens, closes or is dragged, and Leaflet only measures itself on window
// resize, so without this it leaves a grey strip, or a map that was hidden loses its place.
function FlyTo({focus}: {focus: Focus}) {
  const map = useMap();
  const show = useCallback((f: Focus, animate: boolean) => {
    const size = map.getSize();
    if (!f) return void map.setView(NIGERIA, size.x < 500 ? 5 : 6);
    const zoom = f.lga ? 10 : 7.5;
    // the legend card covers the bottom-left, so put the place up and to the right of centre
    const shift = L.point(Math.min(size.x * 0.12, 120), Math.min(size.y * 0.15, 130));
    const target = size.x > 0 ? map.unproject(map.project(f.centre, zoom).add(L.point(-shift.x, shift.y)), zoom) : f.centre;
    if (animate && size.x > 0) map.flyTo(target, zoom, {duration: 1.2});
    else map.setView(target, zoom);
  }, [map]);

  useEffect(() => show(focus, true), [focus, show]);

  const focusRef = useRef(focus);
  focusRef.current = focus;
  useEffect(() => {
    let frame = 0;
    let wasHidden = map.getSize().x === 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        map.invalidateSize({pan: false});
        const hidden = map.getSize().x === 0;
        if (wasHidden && !hidden) show(focusRef.current, false); // just became visible
        wasHidden = hidden;
      });
    });
    observer.observe(map.getContainer());
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [map, show]);
  return null;
}

// Thousands of facilities: one canvas layer drawn by Leaflet, not one React component per dot
// (that froze the page for ~3 s in Kano). Tooltip text is built only when hovered.
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]!);
function FacilityDots({points, radius, colourOf}: {points: Facility[]; radius: number; colourOf: (f: Facility) => string}) {
  const map = useMap();
  useEffect(() => {
    const renderer = L.canvas({padding: 0.3});
    const group = L.layerGroup(points.map((f) =>
      // small borderless dots at state zoom, so the shaded LGAs stay readable underneath
      L.circleMarker([f.lat, f.lon], {renderer, radius, color: colourOf(f), weight: radius > 2 ? 1 : 0, fillOpacity: radius > 2 ? 0.9 : 0.75})
        .bindTooltip(() => `<strong>${esc(f.name)}</strong><br/>${esc(f.type)} · ${esc(f.level)}<br/>${esc(f.ward)}, ${esc(f.lga)} · ${esc(f.status)}`),
    )).addTo(map);
    return () => {
      group.remove();
    };
  }, [map, points, radius, colourOf]);
  return null;
}

type Props = {
  focus: Focus;
  layer: Layer | null;
  mapStyle: 'dark' | 'light';
  showFacilities: boolean;
  onPick: (state: string, lga: string | null) => void;
};

// memo: the chat streams text many times a second; the map should only redraw when its own props change
export default memo(function MapPanel({focus, layer, mapStyle, showFacilities, onPick}: Props) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [shapes, setShapes] = useState<{name: string; data: GeoJSON.FeatureCollection} | null>(null);
  const [points, setPoints] = useState<Facility[]>([]);

  // boundaries: all states, or the LGAs of one state
  const boundaryName = layer?.level === 'lga' && layer.state ? layer.state : 'states';
  useEffect(() => {
    fetch(`/api/boundaries/${encodeURIComponent(boundaryName)}`)
      .then((r) => r.json())
      .then((data) => setShapes({name: boundaryName, data}))
      .catch(() => setShapes(null));
  }, [boundaryName]);

  // facility points for the focused state / LGA, fetched only when they are switched on
  useEffect(() => {
    if (!focus || !showFacilities) return setPoints([]);
    const url = `/api/facilities/${encodeURIComponent(focus.state)}${focus.lga ? `?lga=${encodeURIComponent(focus.lga)}` : ''}`;
    fetch(url).then((r) => r.json()).then((rows: Facility[]) => setPoints(rows.filter((f) => f.lat != null))).catch(() => setPoints([]));
  }, [focus, showFacilities]);

  const {cuts} = useMemo(() => breaksFor(Object.values(layer?.values ?? {})), [layer]);
  const dotColour = useCallback(
    (f: Facility) => (container ? tokenColour(container, FACILITY_COLOUR[f.level] ?? '--color-icon-gray') : ''),
    [container],
  );
  const nameOf = (f: Feature) => (f.properties?.lga ?? f.properties?.state) as string;

  return (
    <MapContainer center={NIGERIA} zoom={6} zoomControl={false} style={{height: '100%', width: '100%'}} preferCanvas
      ref={(m) => setContainer(m?.getContainer() ?? null)}>
      <TileLayer key={mapStyle} attribution="Tiles &copy; Esri" url={TILES[mapStyle]} />
      <FlyTo focus={focus} />

      {container && shapes && (
        <GeoJSON
          // the key changes whenever the shapes or values change, so Leaflet redraws
          key={`${shapes.name}-${layer?.metric}-${JSON.stringify(layer?.values).length}-${focus?.lga}`}
          data={shapes.data}
          style={(f) => {
            const name = f ? nameOf(f) : '';
            const v = layer?.values[name];
            const isFocus = focus?.lga === name;
            return {
              color: tokenColour(container, isFocus ? '--color-icon-yellow' : '--color-border-emphasized'),
              weight: isFocus ? 3 : 1,
              fillColor: v == null ? 'transparent' : tokenColour(container, RAMP[classOf(v, cuts)]),
              fillOpacity: v == null ? 0 : 0.7,
            };
          }}
          onEachFeature={(f, l) => {
            const name = nameOf(f);
            l.bindTooltip(`<strong>${name}</strong><br/>${layer?.label ?? ''}: ${fmt(layer?.values[name])}`, {sticky: true});
            l.on('click', () => onPick(f.properties?.state, f.properties?.lga ?? null));
          }}
        />
      )}

      {container && showFacilities && points.length > 0 && (
        <FacilityDots points={points} radius={focus?.lga ? 4 : 1.6}
          colourOf={dotColour} />
      )}
    </MapContainer>
  );
});
