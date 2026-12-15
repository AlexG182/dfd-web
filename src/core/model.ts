// Modelo de un diagrama DFD. Los diagramas son estructurados: cada subprograma
// es una lista de objetos y los objetos compuestos (decisión, ciclos) contienen
// sus propias listas.

export type NodeKind = 'output' | 'input' | 'assign' | 'if' | 'while' | 'for' | 'call';

let nextId = 1;
export const newId = (): string => `n${nextId++}`;

export interface OutputNode { id: string; kind: 'output'; text: string }
export interface InputNode { id: string; kind: 'input'; text: string }
export interface AssignNode { id: string; kind: 'assign'; pairs: [string, string][] }
export interface IfNode {
  id: string; kind: 'if'; cond: string;
  /** En el archivo original: 0 = la primera rama es la del "No", 1 = la primera es la del "Sí". */
  yesFirst: boolean;
  yes: DfdNode[]; no: DfdNode[];
}
export interface WhileNode { id: string; kind: 'while'; cond: string; body: DfdNode[] }
export interface ForNode {
  id: string; kind: 'for'; variable: string; from: string; to: string; step: string; body: DfdNode[];
}
export interface CallNode { id: string; kind: 'call'; name: string; args: string }

export type DfdNode = OutputNode | InputNode | AssignNode | IfNode | WhileNode | ForNode | CallNode;

export interface Subprogram {
  id: string;
  /** Vacío para el programa principal. */
  name: string;
  params: string;
  comment: string;
  body: DfdNode[];
}

export interface Program {
  /** El primero es siempre el programa principal. */
  subs: Subprogram[];
}

export function emptyProgram(): Program {
  return { subs: [{ id: newId(), name: '', params: '', comment: '', body: [] }] };
}

export function newNode(kind: NodeKind): DfdNode {
  const id = newId();
  switch (kind) {
    case 'output': return { id, kind, text: '' };
    case 'input': return { id, kind, text: '' };
    case 'assign': return { id, kind, pairs: [['', '']] };
    case 'if': return { id, kind, cond: '', yesFirst: false, yes: [], no: [] };
    case 'while': return { id, kind, cond: '', body: [] };
    case 'for': return { id, kind, variable: '', from: '', to: '', step: '1', body: [] };
    case 'call': return { id, kind, name: '', args: '' };
  }
}

/** Copia profunda con identificadores nuevos (para pegar). */
export function cloneNode(n: DfdNode): DfdNode {
  const c = structuredClone(n) as DfdNode;
  const renew = (x: DfdNode) => {
    x.id = newId();
    if (x.kind === 'if') { x.yes.forEach(renew); x.no.forEach(renew); }
    if (x.kind === 'while' || x.kind === 'for') x.body.forEach(renew);
  };
  renew(c);
  return c;
}

export const KIND_LABEL: Record<NodeKind, string> = {
  output: 'Salida',
  input: 'Lectura',
  assign: 'Asignación',
  if: 'Decisión',
  while: 'Ciclo Mientras',
  for: 'Ciclo Para',
  call: 'Llamada',
};

/** Listas hijas de un nodo compuesto. */
export function childLists(n: DfdNode): DfdNode[][] {
  if (n.kind === 'if') return [n.yes, n.no];
  if (n.kind === 'while' || n.kind === 'for') return [n.body];
  return [];
}

export function findNode(list: DfdNode[], id: string): DfdNode | undefined {
  for (const n of list) {
    if (n.id === id) return n;
    for (const l of childLists(n)) {
      const f = findNode(l, id);
      if (f) return f;
    }
  }
  return undefined;
}
