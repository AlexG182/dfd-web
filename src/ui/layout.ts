// Calcula la posición de cada objeto del diagrama. Los diagramas DFD son
// estructurados, así que el dibujo se genera automáticamente a partir del árbol.

import type { DfdNode, Subprogram } from '../core/model';

export interface ListRef { owner: string; slot: 'body' | 'yes' | 'no' }

export type Shape =
  | { type: 'node'; node: DfdNode; x: number; y: number; w: number; h: number; lines: string[] }
  | { type: 'terminal'; label: string; x: number; y: number; w: number; h: number; role: 'start' | 'end' }
  | { type: 'loopEnd'; node: DfdNode; x: number; y: number; w: number; h: number; label: string }
  | { type: 'line'; pts: [number, number][]; arrow?: boolean }
  | { type: 'label'; x: number; y: number; text: string; anchor: 'start' | 'end' | 'middle' }
  | { type: 'insert'; x: number; y: number; ref: ListRef; index: number }
  | { type: 'joint'; x: number; y: number };

export const CHAR_W = 7.4;
/** Ancho de carácter en uso (el tema a mano alzada usa una letra más ancha). */
let charW = CHAR_W;
const LINE_H = 16;
const GAP = 30;          // separación vertical entre objetos
const MIN_W = 110;
const PAD_X = 34;

interface Measure { l: number; r: number; h: number }

export function nodeLines(n: DfdNode): string[] {
  switch (n.kind) {
    case 'output': return [n.text || ' '];
    case 'input': return [n.text || ' '];
    case 'assign': return n.pairs.map(([a, b]) => (a || b) ? `${a} ← ${b}` : ' ');
    case 'if': return [n.cond || ' '];
    case 'while': return ['Mientras ' + (n.cond || '')];
    case 'for': {
      const step = n.step.trim() && n.step.trim() !== '1' ? `, paso ${n.step.trim()}` : '';
      return [`Para ${n.variable || '?'} ← ${n.from || '?'} hasta ${n.to || '?'}${step}`];
    }
    case 'call': return [`${n.name || '?'}(${n.args.trim()})`];
  }
}

function textW(lines: string[]) {
  return Math.max(...lines.map(l => l.length)) * charW;
}

function boxSize(n: DfdNode) {
  const lines = nodeLines(n);
  if (n.kind === 'if') {
    const w = Math.max(130, textW(lines) * 1.5 + 50);
    return { w, h: 64, lines };
  }
  const extra = n.kind === 'input' || n.kind === 'output' ? 24 : n.kind === 'while' || n.kind === 'for' ? 30 : n.kind === 'call' ? 20 : 0;
  return { w: Math.max(MIN_W, textW(lines) + PAD_X + extra), h: Math.max(40, lines.length * LINE_H + 20), lines };
}

const BRANCH_MIN = 40;
const LOOP_SIDE = 26;
const LOOP_END_H = 26;

function measureList(list: DfdNode[]): Measure {
  let l = BRANCH_MIN / 2, r = BRANCH_MIN / 2, h = GAP;
  for (const n of list) {
    const m = measureNode(n);
    l = Math.max(l, m.l); r = Math.max(r, m.r);
    h += m.h + GAP;
  }
  return { l, r, h };
}

function decisionOffsets(n: Extract<DfdNode, { kind: 'if' }>) {
  const { w } = boxSize(n);
  const [left, right] = n.yesFirst ? [n.yes, n.no] : [n.no, n.yes];
  const ml = measureList(left), mr = measureList(right);
  const offL = Math.max(ml.r + 24, w / 2 + 10);
  const offR = Math.max(mr.l + 24, w / 2 + 10);
  return { ml, mr, offL, offR, left, right };
}

function measureNode(n: DfdNode): Measure {
  const { w, h } = boxSize(n);
  if (n.kind === 'if') {
    const { ml, mr, offL, offR } = decisionOffsets(n);
    return { l: offL + ml.l, r: offR + mr.r, h: h / 2 + Math.max(ml.h, mr.h) };
  }
  if (n.kind === 'while' || n.kind === 'for') {
    const mb = measureList(n.body);
    return { l: Math.max(w / 2, mb.l) + LOOP_SIDE, r: Math.max(w / 2, mb.r) + LOOP_SIDE, h: h + mb.h + LOOP_END_H };
  }
  return { l: w / 2, r: w / 2, h };
}

/** Dibuja una lista de objetos empezando en (cx, y). Devuelve la y final. */
function placeList(list: DfdNode[], ref: ListRef, cx: number, y: number, out: Shape[], arrowLast = true): number {
  out.push({ type: 'line', pts: [[cx, y], [cx, y + GAP]], arrow: list.length > 0 || arrowLast });
  out.push({ type: 'insert', x: cx, y: y + GAP / 2, ref, index: 0 });
  y += GAP;
  list.forEach((n, i) => {
    y = placeNode(n, cx, y, out);
    out.push({ type: 'line', pts: [[cx, y], [cx, y + GAP]], arrow: i < list.length - 1 || arrowLast });
    out.push({ type: 'insert', x: cx, y: y + GAP / 2, ref, index: i + 1 });
    y += GAP;
  });
  return y;
}

function placeNode(n: DfdNode, cx: number, y: number, out: Shape[]): number {
  const { w, h, lines } = boxSize(n);
  if (n.kind === 'if') {
    out.push({ type: 'node', node: n, x: cx - w / 2, y, w, h, lines });
    const { offL, offR, left, right, ml, mr } = decisionOffsets(n);
    const my = y + h / 2;
    const lx = cx - offL, rx = cx + offR;
    const leftRef: ListRef = { owner: n.id, slot: n.yesFirst ? 'yes' : 'no' };
    const rightRef: ListRef = { owner: n.id, slot: n.yesFirst ? 'no' : 'yes' };
    out.push({ type: 'line', pts: [[cx - w / 2, my], [lx, my]] });
    out.push({ type: 'line', pts: [[cx + w / 2, my], [rx, my]] });
    out.push({ type: 'label', x: cx - w / 2 - 6, y: my - 6, text: n.yesFirst ? 'Sí' : 'No', anchor: 'end' });
    out.push({ type: 'label', x: cx + w / 2 + 6, y: my - 6, text: n.yesFirst ? 'No' : 'Sí', anchor: 'start' });
    const endL = placeList(left, leftRef, lx, my, out, false);
    const endR = placeList(right, rightRef, rx, my, out, false);
    const join = my + Math.max(ml.h, mr.h);
    out.push({ type: 'line', pts: [[lx, endL], [lx, join], [cx, join]] });
    out.push({ type: 'line', pts: [[rx, endR], [rx, join], [cx, join]] });
    out.push({ type: 'joint', x: cx, y: join });
    return join;
  }
  if (n.kind === 'while' || n.kind === 'for') {
    out.push({ type: 'node', node: n, x: cx - w / 2, y, w, h, lines });
    const endBody = placeList(n.body, { owner: n.id, slot: 'body' }, cx, y + h, out);
    const ew = Math.min(w, 120), eh = LOOP_END_H;
    out.push({ type: 'loopEnd', node: n, x: cx - ew / 2, y: endBody, w: ew, h: eh, label: n.kind === 'while' ? 'Fin Mientras' : 'Fin Para' });
    const m = measureNode(n);
    const sx = cx - m.l + 6;
    out.push({ type: 'line', pts: [[cx - ew / 2, endBody + eh / 2], [sx, endBody + eh / 2], [sx, y + h / 2], [cx - w / 2, y + h / 2]], arrow: true });
    return endBody + eh;
  }
  out.push({ type: 'node', node: n, x: cx - w / 2, y, w, h, lines });
  return y + h;
}

export interface Layout { shapes: Shape[]; minX: number; maxX: number; height: number }

export function layoutSub(sub: Subprogram, isMain: boolean, cw = CHAR_W): Layout {
  charW = cw;
  const out: Shape[] = [];
  const startLabel = isMain ? 'Inicio' : `${sub.name || 'Sin nombre'}(${sub.params.trim()})`;
  const sw = Math.max(110, startLabel.length * charW + 40), th = 36;
  out.push({ type: 'terminal', label: startLabel, x: -sw / 2, y: 0, w: sw, h: th, role: 'start' });
  const end = placeList(sub.body, { owner: sub.id, slot: 'body' }, 0, th, out);
  const endLabel = isMain ? 'Fin' : 'Retornar';
  out.push({ type: 'terminal', label: endLabel, x: -55, y: end, w: 110, h: th, role: 'end' });
  const m = measureList(sub.body);
  const minX = Math.min(-m.l, -sw / 2), maxX = Math.max(m.r, sw / 2);
  return { shapes: out, minX, maxX, height: end + th };
}
