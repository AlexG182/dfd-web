// Operaciones de edición sobre el programa (se aplican a una copia).

import { parseExpr, parseList, parseTarget, parseTargets } from '../core/expr';
import { splitParams } from '../core/interp';
import type { DfdNode, Program, Subprogram } from '../core/model';
import { childLists } from '../core/model';
import type { ListRef } from './layout';

export function getList(p: Program, ref: ListRef): DfdNode[] | undefined {
  for (const sub of p.subs) {
    if (sub.id === ref.owner) return sub.body;
    const found = findInList(sub.body, ref);
    if (found) return found;
  }
  return undefined;
}

function findInList(list: DfdNode[], ref: ListRef): DfdNode[] | undefined {
  for (const n of list) {
    if (n.id === ref.owner) {
      if (n.kind === 'if') return ref.slot === 'yes' ? n.yes : n.no;
      if (n.kind === 'while' || n.kind === 'for') return n.body;
    }
    for (const l of childLists(n)) {
      const f = findInList(l, ref);
      if (f) return f;
    }
  }
  return undefined;
}

export interface Location { sub: Subprogram; list: DfdNode[]; index: number }

export function locate(p: Program, id: string): Location | undefined {
  for (const sub of p.subs) {
    const r = locateIn(sub.body, id);
    if (r) return { sub, ...r };
  }
  return undefined;
}

function locateIn(list: DfdNode[], id: string): { list: DfdNode[]; index: number } | undefined {
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === id) return { list, index: i };
    for (const l of childLists(list[i])) {
      const r = locateIn(l, id);
      if (r) return r;
    }
  }
  return undefined;
}

/** Devuelve el mensaje de error de sintaxis de un objeto, o null si está bien. */
export function checkNode(n: DfdNode): string | null {
  try {
    switch (n.kind) {
      case 'output': parseList(n.text); break;
      case 'input': if (!n.text.trim()) return 'Falta indicar qué variables leer.'; parseTargets(n.text); break;
      case 'assign':
        for (const [a, b] of n.pairs) {
          if (!a.trim() && !b.trim()) continue;
          parseTarget(a); parseExpr(b);
        }
        break;
      case 'if': case 'while': parseExpr(n.cond); break;
      case 'for':
        parseTarget(n.variable);
        if (!n.from.trim()) return 'Se necesita un valor inicial para el contador.';
        if (!n.to.trim()) return 'Se necesita un valor final para el contador.';
        parseExpr(n.from); parseExpr(n.to); if (n.step.trim()) parseExpr(n.step);
        break;
      case 'call':
        if (!/^[A-Za-z_À-ɏ][A-Za-z0-9_À-ɏ]*$/.test(n.name.trim())) return 'Nombre de subprograma inválido.';
        parseList(n.args);
        break;
    }
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export interface Problem { subId: string; nodeId?: string; message: string }

export function checkProgram(p: Program): Problem[] {
  const out: Problem[] = [];
  const names = new Map<string, number>();
  p.subs.forEach((s, i) => {
    if (i > 0) {
      const key = s.name.trim().toLowerCase();
      if (!/^[A-Za-z_À-ɏ][A-Za-z0-9_À-ɏ]*$/.test(s.name.trim())) {
        out.push({ subId: s.id, message: `Nombre ilegal para un subprograma: "${s.name}".` });
      }
      names.set(key, (names.get(key) ?? 0) + 1);
      try { splitParams(s.params); } catch (e) { out.push({ subId: s.id, message: (e as Error).message }); }
    }
    const walk = (list: DfdNode[]) => list.forEach(n => {
      const err = checkNode(n);
      if (err) out.push({ subId: s.id, nodeId: n.id, message: err });
      if (n.kind === 'call' && !p.subs.some((x, j) => j > 0 && x.name.trim().toLowerCase() === n.name.trim().toLowerCase())) {
        out.push({ subId: s.id, nodeId: n.id, message: `No existe el subprograma "${n.name.trim()}".` });
      }
      childLists(n).forEach(walk);
    });
    walk(s.body);
  });
  for (const [name, count] of names) {
    if (count > 1 && name) {
      const s = p.subs.find((x, i) => i > 0 && x.name.trim().toLowerCase() === name)!;
      out.push({ subId: s.id, message: `Subprograma repetido: "${s.name}".` });
    }
  }
  return out;
}
