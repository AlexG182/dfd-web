import { forwardRef, useMemo } from 'react';
import type { DfdNode, Subprogram } from '../core/model';
import { KIND_LABEL } from '../core/model';
import { layoutSub, type ListRef, type Shape } from './layout';

export interface InsertPoint { ref: ListRef; index: number }

export type Theme = 'clasico' | 'mano' | 'oscuro' | 'rosa';

interface Props {
  theme: Theme;
  sub: Subprogram;
  isMain: boolean;
  zoom: number;
  selectedId: string | null;
  selectedInsert: InsertPoint | null;
  currentId: string | null;
  errorId: string | null;
  breakpoints: Set<string>;
  problems: Map<string, string>;
  armed: boolean;
  onSelectNode(id: string | null): void;
  onEditNode(id: string): void;
  onEditSub(): void;
  onInsert(p: InsertPoint): void;
  onToggleBreakpoint(id: string): void;
}

const MARGIN = 40;

/** Número pseudoaleatorio estable a partir de coordenadas (el dibujo no cambia al redibujar). */
function noise(x: number, y: number) {
  const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return v - Math.floor(v) - 0.5;
}

/** Convierte una línea quebrada en trazos ligeramente curvos, como hechos a pulso. */
function wobblyPath(pts: [number, number][]): string {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    const bend = Math.min(3, len / 25) * noise(x0 + x1, y0 + y1) * 2;
    const t = 0.35 + 0.3 * (noise(x1, y0) + 0.5);
    const cx = x0 + (x1 - x0) * t + nx * bend, cy = y0 + (y1 - y0) * t + ny * bend;
    const ex = x1 + noise(x1, y1) * 1.2, ey = y1 + noise(y1, x1) * 1.2;
    d += ` Q${cx.toFixed(1)},${cy.toFixed(1)} ${k === pts.length - 1 ? `${x1},${y1}` : `${ex.toFixed(1)},${ey.toFixed(1)}`}`;
  }
  return d;
}
const HAND_CHAR_W = 8.6;
const HATCH: Record<string, string> = {
  assign: '#1e88e5', input: '#43a047', output: '#f9a825', if: '#d81b60', while: '#7e57c2', for: '#7e57c2', call: '#00acc1', terminal: '#78909c',
};

function shapePath(n: DfdNode, x: number, y: number, w: number, h: number): string {
  switch (n.kind) {
    case 'if':
      return `M${x + w / 2},${y} L${x + w},${y + h / 2} L${x + w / 2},${y + h} L${x},${y + h / 2} Z`;
    case 'input': {
      const s = 14;
      return `M${x + s},${y} L${x + w},${y} L${x + w - s},${y + h} L${x},${y + h} Z`;
    }
    case 'output': {
      // Forma de "pantalla/documento" con borde inferior ondulado.
      const b = y + h - 6;
      return `M${x},${y} L${x + w},${y} L${x + w},${b} C${x + w * 0.75},${b - 10} ${x + w * 0.6},${b + 12} ${x + w / 2},${b + 2} C${x + w * 0.35},${b - 8} ${x + w * 0.2},${b + 12} ${x},${b + 2} Z`;
    }
    case 'while': case 'for': {
      const s = 14;
      return `M${x + s},${y} L${x + w - s},${y} L${x + w},${y + h / 2} L${x + w - s},${y + h} L${x + s},${y + h} L${x},${y + h / 2} Z`;
    }
    default:
      return `M${x},${y} h${w} v${h} h${-w} Z`;
  }
}

export const Diagram = forwardRef<SVGSVGElement, Props>(function Diagram(props, ref) {
  const { sub, isMain, zoom } = props;
  const hand = props.theme === 'mano';
  const layout = useMemo(() => layoutSub(sub, isMain, hand ? HAND_CHAR_W : undefined), [sub, isMain, hand]);
  const width = layout.maxX - layout.minX + MARGIN * 2;
  const height = layout.height + MARGIN * 2;
  const ox = -layout.minX + MARGIN, oy = MARGIN;

  const renderShape = (s: Shape, i: string) => {
    switch (s.type) {
      case 'line':
        if (hand) return <path key={i} className="conn" d={wobblyPath(s.pts)} markerEnd={s.arrow ? 'url(#arrow)' : undefined} />;
        return <polyline key={i} className="conn" points={s.pts.map(p => p.join(',')).join(' ')}
          markerEnd={s.arrow ? 'url(#arrow)' : undefined} />;
      case 'label':
        return <text key={i} className="branch-label" x={s.x} y={s.y} textAnchor={s.anchor}>{s.text}</text>;
      case 'joint':
        return <circle key={i} className="joint" cx={s.x} cy={s.y} r={4} />;
      case 'insert': {
        const sel = props.selectedInsert && props.selectedInsert.ref.owner === s.ref.owner &&
          props.selectedInsert.ref.slot === s.ref.slot && props.selectedInsert.index === s.index;
        return (
          <g key={i} className={`insert${props.armed ? ' armed' : ''}${sel ? ' selected' : ''}`}
            onClick={e => { e.stopPropagation(); props.onInsert({ ref: s.ref, index: s.index }); }}>
            <circle cx={s.x} cy={s.y} r={9} className="hit" />
            <circle cx={s.x} cy={s.y} r={6} className="dot" />
            <path d={`M${s.x - 3},${s.y} h6 M${s.x},${s.y - 3} v6`} className="plus" />
            <title>Insertar un objeto aquí</title>
          </g>
        );
      }
      case 'terminal':
        return (
          <g key={i} className={`terminal ${s.role}`} onDoubleClick={() => s.role === 'start' && props.onEditSub()}>
            <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={s.h / 2} />
            {hand && <rect className="ghost" x={s.x} y={s.y} width={s.w} height={s.h} rx={s.h / 2} />}
            <text x={s.x + s.w / 2} y={s.y + s.h / 2 + 4} textAnchor="middle">{s.label}</text>
            {s.role === 'start' && <title>Doble clic para editar {isMain ? 'el comentario' : 'nombre, parámetros y comentario'}</title>}
          </g>
        );
      case 'loopEnd': {
        const p = shapePath(s.node, s.x, s.y, s.w, s.h);
        return (
          <g key={i} className={`loop-end kind-${s.node.kind}`}>
            <path d={p} />
            {hand && <path className="ghost" d={p} />}
            <text x={s.x + s.w / 2} y={s.y + s.h / 2 + 4} textAnchor="middle">{s.label}</text>
          </g>
        );
      }
      case 'node': {
        const n = s.node;
        const problem = props.problems.get(n.id);
        const cls = ['node', `kind-${n.kind}`,
          props.selectedId === n.id && 'selected',
          props.currentId === n.id && 'current',
          (props.errorId === n.id || problem) && 'error'].filter(Boolean).join(' ');
        const lineY0 = s.y + s.h / 2 - ((s.lines.length - 1) * 16) / 2 + 4;
        return (
          <g key={i} className={cls} data-node={n.id}
            onClick={e => { e.stopPropagation(); props.onSelectNode(n.id); }}
            onDoubleClick={e => { e.stopPropagation(); props.onEditNode(n.id); }}>
            <path d={shapePath(n, s.x, s.y, s.w, s.h)} />
            {hand && <path className="ghost" d={shapePath(n, s.x, s.y, s.w, s.h)} />}
            {n.kind === 'call' && <path className="bars" d={`M${s.x + 9},${s.y} v${s.h} M${s.x + s.w - 9},${s.y} v${s.h}`} />}
            {s.lines.map((l, k) => (
              <text key={k} x={s.x + s.w / 2} y={lineY0 + k * 16} textAnchor="middle">{l}</text>
            ))}
            {props.breakpoints.has(n.id) && (
              <circle className="bp" cx={s.x - 4} cy={s.y + 4} r={6} onClick={e => { e.stopPropagation(); props.onToggleBreakpoint(n.id); }} />
            )}
            <title>{KIND_LABEL[n.kind]}{problem ? ` — ${problem}` : ''}</title>
          </g>
        );
      }
    }
  };

  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" className={`diagram theme-${props.theme}`}
      width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`}
      onClick={() => props.onSelectNode(null)}>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" className="arrowhead" />
        </marker>
        {hand && <style>{HAND_CSS}</style>}
        {hand && <>
          {/* Deforma los trazos para que parezcan hechos a pulso. */}
          <filter id="sketch" x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" />
            <feDisplacementMap in="SourceGraphic" scale="3.2" />
          </filter>
          <filter id="sketch2" x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="11" />
            <feDisplacementMap in="SourceGraphic" scale="4.5" />
          </filter>
          {Object.entries(HATCH).map(([k, c]) => (
            <pattern key={k} id={`hatch-${k}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)">
              <line x1="0" y1="0" x2="0" y2="7" stroke={c} strokeWidth="1.3" strokeOpacity="0.45" />
            </pattern>
          ))}
        </>}
      </defs>
      <g transform={`translate(${ox},${oy})`}>
        {layout.shapes.filter(s => s.type === 'line' || s.type === 'label' || s.type === 'joint').map((s, i) => renderShape(s, 'l' + i))}
        {layout.shapes.filter(s => s.type === 'node' || s.type === 'terminal' || s.type === 'loopEnd').map((s, i) => renderShape(s, 'n' + i))}
        {layout.shapes.filter(s => s.type === 'insert').map((s, i) => renderShape(s, 'i' + i))}
      </g>
    </svg>
  );
});

/** Estilo «a mano alzada». Va dentro del SVG para que también se exporte. */
const HAND_CSS = `
.theme-mano text { font-family: 'Segoe Print', 'Ink Free', 'Comic Sans MS', 'Bradley Hand', 'Chalkboard SE', 'Comic Neue', cursive; font-size: 12.5px; fill: #1c2b4a; }
.theme-mano .branch-label { font-size: 13px; font-weight: bold; fill: #1c2b4a; }
.theme-mano .conn { stroke: #1c2b4a; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.theme-mano .arrowhead, .theme-mano .joint { fill: #1c2b4a; }
.theme-mano .node path, .theme-mano .terminal rect, .theme-mano .loop-end path {
  stroke: #1c2b4a; stroke-width: 1.7; stroke-linejoin: round; filter: url(#sketch);
}
.theme-mano .ghost { fill: none !important; stroke: #1c2b4a; stroke-width: 0.9; stroke-opacity: 0.55; filter: url(#sketch2) !important; pointer-events: none; }
.theme-mano .node .bars { fill: none; }
.theme-mano .kind-assign path:first-child { fill: url(#hatch-assign); }
.theme-mano .kind-input path:first-child { fill: url(#hatch-input); }
.theme-mano .kind-output path:first-child { fill: url(#hatch-output); }
.theme-mano .kind-if path:first-child { fill: url(#hatch-if); }
.theme-mano .kind-while path:first-child, .theme-mano .kind-for path:first-child { fill: url(#hatch-while); }
.theme-mano .kind-call path:first-child { fill: url(#hatch-call); }
.theme-mano .terminal rect:first-child { fill: url(#hatch-terminal); }
.theme-mano .node:hover path { filter: url(#sketch); }
.theme-mano .node.selected path:first-child { stroke: #2563eb; stroke-width: 2.8; }
.theme-mano .node.error path:first-child { stroke: #d64545; stroke-width: 2.6; stroke-dasharray: 6 4; }
.theme-mano .node.current path:first-child { stroke: #f59e0b; stroke-width: 3.6; }
`;
