import type { GameState } from '../../../core';
import { gebietOf, heimatName, nachbarDef, STAAT, zahl, zoffName, type StaatData } from '../../../life/staat';
import { hash } from '../../../life/util';
import { WORLD, world } from '../../../world';
import { tr } from '../../../i18n';
import { FlaggeBild } from '../Flagge';
import { shapeFor, Sym } from '../../symbols/Sym';

/*
 * Karte des eigenen Staats. Das Land wächst wie eine Baumscheibe: ein Ring je drei Jahre, ein Punkt je Kopf.
 * Volle Punkte sind zufriedene Leute, hohle die anderen. In den Ecken liegen die Nachbarn. Je schlechter die
 * Laune, desto näher rückt ihre Küste. Frieden ist, wenn viel Wasser dazwischen liegt.
 */

const CX = 195;
const CY = 156;
const MAX_PUNKTE = 170;

/** Küstenlinie: Radius je Winkel, fest je Name. */
function kueste(key: string, land: string) {
  const h = hash(key);
  const p = [h % 7, (h >> 3) % 7, (h >> 6) % 7];
  return (a: number) => {
    if (land === 'garten' || land === 'festung') {
      // Superellipse: abgerundetes Rechteck
      const c = Math.abs(Math.cos(a));
      const s = Math.abs(Math.sin(a));
      const n = land === 'garten' ? 9 : 5;
      return 1 / Math.pow(Math.pow(c, n) + Math.pow(s, n), 1 / n);
    }
    return 1 + 0.07 * Math.sin(2 * a + p[0]) + 0.05 * Math.sin(3 * a + p[1]) + 0.03 * Math.sin(5 * a + p[2]);
  };
}
function umriss(r: (a: number) => number, cx: number, cy: number, rx: number, ry: number): string {
  const n = 56;
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const k = r(a);
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  });
  const mid = (a: number[], b: number[]) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  return `M${mid(pts[n - 1], pts[0])}${pts.map((q, i) => `Q${q[0].toFixed(1)} ${q[1].toFixed(1)} ${mid(q, pts[(i + 1) % n])}`).join('')}Z`;
}

const ECKEN = [
  { x: 0, y: 0, tx: 14, ty: 14, anchor: 'start' as const },
  { x: 390, y: 0, tx: 376, ty: 14, anchor: 'end' as const },
  { x: 390, y: 312, tx: 376, ty: 256, anchor: 'end' as const },
  { x: 0, y: 312, tx: 14, ty: 256, anchor: 'start' as const },
];

export function StateMap({ state, st, onPick }: { state: GameState; st: StaatData; onPick: () => void }) {
  const geb = gebietOf(st);
  const jahre = state.character.age - st.since;
  const bank = st.builds.sandbank ?? 0;
  const [rx, ry] = st.land === 'garten' ? [64, 50] : st.land === 'festung' ? [82, 44] : [96 + bank * 4, 68 + bank * 3];
  const r = kueste(st.name, st.land);
  const ringe = Math.min(8, 2 + Math.floor(jahre / 3));
  const n = Math.min(MAX_PUNKTE, Math.round(st.pop));
  const gut = Math.round(st.mood);
  const punkt = n > 90 ? 2.1 : n > 40 ? 2.6 : 3.4;
  const k = st.land === 'insel' ? 1 : st.land === 'festung' ? 0.62 : 0.52;
  const bauten = STAAT.bauten.filter((b) => st.builds[b.id] && b.x !== undefined && b.id !== 'sandbank');
  const flag = WORLD.countries.find((c) => c.id === world(state).countryId)?.emoji ?? '';
  const naehe = (rel: number, zoff: number) => Math.max(0, Math.min(1, (40 - rel) / 130 + zoff * 0.1));
  const ecken = [
    ...st.nb.map((x) => ({ id: x.id, name: nachbarDef(x.id).name, f: nachbarDef(x.id).flagge, rel: x.rel, zoff: x.zoff, handel: !!x.handel })),
    { id: 'heimat', name: heimatName(state), f: null, rel: st.heimat, zoff: 0, handel: false },
  ];
  const punkte = Array.from({ length: n }, (_, i) => {
    const a = i * 2.39996 + (hash(st.name) % 6);
    const d = 0.86 * Math.sqrt((i + 0.6) / Math.max(n, 6));
    return { x: CX + Math.cos(a) * rx * d * r(a), y: CY + Math.sin(a) * ry * d * r(a), ok: hash(`${i}${st.name}`) % 100 < gut };
  });

  return (
    <svg className={`staat-karte${st.land === 'garten' ? ' is-garten' : ''}`} viewBox="0 0 390 312" role="img" aria-label={tr`Karte von ${st.name}: ${zahl(st.pop)} Leute, ${geb.name}. ${ecken.slice(0, 3).map((e) => `${e.name}: ${zoffName(e.zoff)}`).join(', ')}.`}>
      <g className="wellen">
        {Array.from({ length: 20 }, (_, i) => {
          const h = hash(`${i}welle${st.name}`);
          const x = (i % 5) * 80 + (h % 46);
          const y = 22 + Math.floor(i / 5) * 76 + ((h >> 8) % 40);
          return st.land === 'garten' ? <path key={i} d={`M${x} ${y}l3-8M${x + 5} ${y}v-9M${x + 10} ${y}l-3-8`} /> : <path key={i} d={`M${x} ${y}q6-6 12 0t12 0`} />;
        })}
      </g>
      {ecken.map((e, i) => {
        const o = ECKEN[i];
        const nah = naehe(e.rel, e.zoff);
        const rad = 74 + nah * 44;
        const dx = CX - o.x;
        const dy = CY - o.y;
        const len = Math.hypot(dx, dy);
        const auf = (d: number, quer = 0) => [o.x + (dx / len) * d - (dy / len) * quer, o.y + (dy / len) * d + (dx / len) * quer];
        const schiffe = e.zoff >= 3 ? 3 : e.zoff === 2 ? 1 : 0;
        return (
          <g key={e.id} className={`kueste zoff-${e.zoff}`} onClick={onPick}>
            <path d={umriss(kueste(e.id, 'insel'), o.x, o.y, rad * 1.12, rad * 0.9)} />
            {e.handel && <path className="route" d={`M${auf(rad + 26).map((v) => v.toFixed(0)).join(' ')}L${auf(len - Math.min(rx, ry) - 10).map((v) => v.toFixed(0)).join(' ')}`} />}
            {Array.from({ length: schiffe }, (_, j) => {
              const [x, y] = auf(rad + 20, (j - (schiffe - 1) / 2) * 27);
              return <g key={j} transform={`translate(${x - 9} ${y - 9})`}><svg width="18" height="18"><Sym id={e.zoff === 4 && j === 1 ? 'boom' : 'boat'} /></svg></g>;
            })}
            {e.f
              ? <g transform={`translate(${o.anchor === 'start' ? o.tx : o.tx - 33} ${o.ty}) scale(.92)`}><FlaggeBild f={e.f} /></g>
              : <text className="landes-flagge" x={o.tx} y={o.ty + 21} textAnchor={o.anchor}>{flag}</text>}
            <text className="land-name" x={o.tx} y={o.ty + 39} textAnchor={o.anchor}>{e.name}</text>
          </g>
        );
      })}
      {st.land === 'festung' && <g className="beine"><circle cx={CX - 52} cy={CY} r="60" /><circle cx={CX + 52} cy={CY} r="60" /></g>}
      <g className="insel">
        {Array.from({ length: ringe }, (_, i) => {
          const s = 1.1 - (i / ringe) * 0.92;
          return <path key={i} className={`hoehe h${i % 2}${i === 0 ? ' ufer' : ''}`} style={{ animationDelay: `${i * 45}ms` }} d={umriss(r, CX, CY, rx * s, ry * s)} />;
        })}
        {st.land === 'garten' && <path className="zaun" d={umriss(r, CX, CY, rx * 1.12, ry * 1.14)} />}
      </g>
      <g className="leute">{punkte.map((p, i) => <circle key={i} className={p.ok ? 'froh' : 'sauer'} cx={p.x.toFixed(1)} cy={p.y.toFixed(1)} r={punkt} />)}</g>
      {bauten.map((b) => {
        const x = CX + (b.x! - 197) * k;
        const y = CY + (b.y! - 170) * k;
        const shape = shapeFor(b.emoji) ?? 'house';
        return (
          <g key={b.id} className="bau" transform={`translate(${x} ${y})`}>
            <circle r="13" />
            <g transform="translate(-9 -9)"><svg width="18" height="18"><Sym id={shape} /></svg></g>
            {st.builds[b.id] > 1 && <text x="13" y="-6">{st.builds[b.id]}</text>}
          </g>
        );
      })}
      <g className="mast" transform={`translate(${CX} ${CY - ry * 0.1})`}>
        <path d="M0 0v-52" />
        <g className="tuch" transform="translate(1.5 -51)"><FlaggeBild f={st.flag} /></g>
      </g>
    </svg>
  );
}
