// Intérprete de diagramas DFD con soporte para depuración paso a paso.

import {
  DfdError, formatValue, parseExpr, parseInputValue, parseList, parseTarget, parseTargets, typeName,
  type Expr, type Value,
} from './expr';
import type { DfdNode, Program, Subprogram } from './model';

/** Una variable. Los parámetros por referencia comparten la misma celda. */
export class Cell {
  value: Value | undefined = undefined;
  arr: Map<string, Value> | undefined = undefined;
}

export interface Frame {
  sub: Subprogram;
  scope: Map<string, Cell>;
  /** Nombres tal como se escribieron por primera vez (para mostrarlos). */
  names: Map<string, string>;
}

export interface IO {
  output(text: string): void;
  input(prompt: string): Promise<string>;
}

export interface PauseInfo { nodeId: string; frames: Frame[] }

export interface InterpOptions {
  degrees?: boolean;
  /** Se llama cuando la ejecución se detiene en un objeto (paso a paso o punto de parada). */
  onPause?: (info: PauseInfo) => void;
  maxDepth?: number;
}

class StopSignal extends Error {}

type Mode = 'run' | 'step';

export class Interpreter {
  private frames: Frame[] = [];
  private steps = 0;
  private mode: Mode = 'run';
  private stopRequested = false;
  private pauseRequested = false;
  private runUntil: string | null = null;
  private resume: (() => void) | null = null;
  breakpoints = new Set<string>();
  random: () => number = Math.random;

  private program: Program;
  private io: IO;
  private opts: InterpOptions;
  constructor(program: Program, io: IO, opts: InterpOptions = {}) {
    this.program = program; this.io = io; this.opts = opts;
  }

  // ------------------------------------------------------------ control
  /** Ejecuta el programa. Resuelve al terminar; rechaza con DfdError si hay un error. */
  async run(mode: Mode = 'run', until: string | null = null): Promise<'fin' | 'detenido'> {
    this.mode = mode;
    this.runUntil = until;
    const main = this.program.subs[0];
    try {
      await this.execList(main.body, this.pushFrame(main));
      return 'fin';
    } catch (e) {
      if (e instanceof StopSignal) return 'detenido';
      throw e;
    } finally {
      this.frames = [];
    }
  }
  continue() { this.mode = 'run'; this.runUntil = null; this.wake(); }
  step() { this.mode = 'step'; this.wake(); }
  runTo(nodeId: string) { this.mode = 'run'; this.runUntil = nodeId; this.wake(); }
  pause() { this.pauseRequested = true; }
  stop() { this.stopRequested = true; this.wake(); }
  get paused() { return this.resume !== null; }
  private wake() { const r = this.resume; this.resume = null; r?.(); }

  /** Evalúa una expresión en el subprograma actual (depurador). */
  evaluate(src: string): Value {
    const f = this.frames[this.frames.length - 1];
    if (!f) throw new DfdError('No hay un programa en ejecución.');
    return this.eval(parseExpr(src), f);
  }
  get callStack(): readonly Frame[] { return this.frames; }

  private async checkpoint(node: DfdNode) {
    if (this.stopRequested) throw new StopSignal();
    const hit = this.mode === 'step' || this.pauseRequested || this.breakpoints.has(node.id) || this.runUntil === node.id;
    if (hit) {
      this.pauseRequested = false;
      if (this.runUntil === node.id) this.runUntil = null;
      await new Promise<void>(res => {
        this.resume = res;
        this.opts.onPause?.({ nodeId: node.id, frames: [...this.frames] });
      });
      if (this.stopRequested) throw new StopSignal();
    } else if (++this.steps % 4000 === 0) {
      // Cede el control para que la interfaz siga respondiendo.
      await new Promise(res => setTimeout(res, 0));
      if (this.stopRequested) throw new StopSignal();
    }
  }

  // ------------------------------------------------------------ ejecución
  private pushFrame(sub: Subprogram): Frame {
    if (this.frames.length >= (this.opts.maxDepth ?? 5000)) {
      throw new DfdError('Desbordamiento de pila: demasiadas llamadas anidadas (¿recursión infinita?).');
    }
    const f: Frame = { sub, scope: new Map(), names: new Map() };
    this.frames.push(f);
    return f;
  }

  private async execList(list: DfdNode[], f: Frame) {
    for (const n of list) {
      try {
        await this.execNode(n, f);
      } catch (e) {
        if (e instanceof DfdError && !e.nodeId) e.nodeId = n.id;
        throw e;
      }
    }
  }

  private async execNode(n: DfdNode, f: Frame): Promise<void> {
    switch (n.kind) {
      case 'output': {
        await this.checkpoint(n);
        const items = parseList(n.text).map(e => formatValue(this.eval(e, f)));
        this.io.output(items.join(''));
        return;
      }
      case 'input': {
        await this.checkpoint(n);
        for (const t of parseTargets(n.text)) {
          const label = this.targetLabel(t, f);
          const text = await this.io.input(label);
          if (this.stopRequested) throw new StopSignal();
          this.assign(t, parseInputValue(text), f);
        }
        return;
      }
      case 'assign': {
        await this.checkpoint(n);
        for (const [lhs, rhs] of n.pairs) {
          if (lhs.trim() === '' && rhs.trim() === '') continue;
          this.assign(parseTarget(lhs), this.eval(parseExpr(rhs), f), f);
        }
        return;
      }
      case 'if': {
        await this.checkpoint(n);
        const c = this.eval(parseExpr(n.cond), f);
        if (typeof c !== 'boolean') throw new DfdError('La condición debe ser de tipo lógico.');
        await this.execList(c ? n.yes : n.no, f);
        return;
      }
      case 'while': {
        for (;;) {
          await this.checkpoint(n);
          const c = this.eval(parseExpr(n.cond), f);
          if (typeof c !== 'boolean') throw new DfdError('La condición del ciclo debe ser de tipo lógico.');
          if (!c) return;
          await this.execList(n.body, f);
        }
      }
      case 'for': {
        await this.checkpoint(n);
        const target = parseTarget(n.variable);
        if (n.from.trim() === '') throw new DfdError('Se necesita un valor inicial para el contador.');
        if (n.to.trim() === '') throw new DfdError('Se necesita un valor final para el contador.');
        const from = this.eval(parseExpr(n.from), f);
        const to = this.eval(parseExpr(n.to), f);
        const step = n.step.trim() === '' ? 1 : this.eval(parseExpr(n.step), f);
        if (typeof from !== 'number') throw new DfdError('El valor del contador debe ser de tipo real.');
        if (typeof to !== 'number') throw new DfdError('El valor límite para el contador debe ser de tipo real.');
        if (typeof step !== 'number' || step === 0) throw new DfdError('El incremento debe ser un real distinto de cero.');
        this.assign(target, from, f);
        for (;;) {
          const v = this.eval(target, f);
          if (typeof v !== 'number') throw new DfdError('El valor del contador debe ser de tipo real.');
          if (step > 0 ? v > to : v < to) return;
          await this.execList(n.body, f);
          const cur = this.eval(target, f) as number;
          this.assign(target, cur + step, f);
          await this.checkpoint(n);
        }
      }
      case 'call': {
        await this.checkpoint(n);
        await this.call(n.name, n.args, f);
        return;
      }
    }
  }

  private async call(name: string, argsSrc: string, f: Frame) {
    const key = name.trim().toLowerCase();
    const sub = this.program.subs.find((s, i) => i > 0 && s.name.trim().toLowerCase() === key);
    if (!sub) throw new DfdError(`No se encontró el subprograma "${name.trim()}".`);
    const params = splitParams(sub.params);
    const args = parseList(argsSrc);
    if (args.length < params.length) throw new DfdError(`${sub.name}: muy pocos argumentos.`);
    if (args.length > params.length) throw new DfdError(`${sub.name}: demasiados argumentos.`);

    // Prepara las celdas antes de crear el nuevo marco (se evalúan en el llamador).
    const writeBacks: (() => void)[] = [];
    const cells: Cell[] = args.map(a => {
      if (a.k === 'var' && a.index === null) return this.cellFor(a.name, f, true)!;
      const c = new Cell();
      if (a.k === 'var') {
        const idx = this.indexKey(a.index!, f);
        const owner = this.cellFor(a.name, f, true)!;
        const cur = owner.arr?.get(idx);
        c.value = cur;
        writeBacks.push(() => { if (c.value !== undefined) { owner.arr ??= new Map(); owner.arr.set(idx, c.value); } });
      } else {
        c.value = this.eval(a, f);
      }
      return c;
    });

    const nf = this.pushFrame(sub);
    params.forEach((p, i) => { nf.scope.set(p.toLowerCase(), cells[i]); nf.names.set(p.toLowerCase(), p); });
    try {
      await this.execList(sub.body, nf);
    } finally {
      this.frames.pop();
    }
    writeBacks.forEach(w => w());
  }

  // ------------------------------------------------------------ variables
  private cellFor(name: string, f: Frame, create: boolean): Cell | undefined {
    const key = name.toLowerCase();
    let c = f.scope.get(key);
    if (!c && create) {
      c = new Cell();
      f.scope.set(key, c);
      f.names.set(key, name);
    }
    return c;
  }

  private indexKey(index: Expr[], f: Frame): string {
    return index.map(e => {
      const v = this.eval(e, f);
      if (typeof v !== 'number') throw new DfdError('Los índices de un arreglo deben ser de tipo real.');
      const i = Math.trunc(v);
      if (i < 0 || i > 65535) throw new DfdError('Los índices deben ser enteros no negativos menores o iguales a 65535.');
      return i;
    }).join(',');
  }

  private targetLabel(t: Extract<Expr, { k: 'var' }>, f: Frame): string {
    if (!t.index) return t.name;
    return `${t.name}(${this.indexKey(t.index, f)})`;
  }

  private assign(t: Extract<Expr, { k: 'var' }>, v: Value, f: Frame) {
    if (t.index) {
      const key = this.indexKey(t.index, f);
      const c = this.cellFor(t.name, f, true)!;
      if (c.value !== undefined) throw new DfdError(`"${t.name}" es una variable simple, no un arreglo.`);
      c.arr ??= new Map();
      c.arr.set(key, v);
    } else {
      const c = this.cellFor(t.name, f, true)!;
      if (c.arr && c.arr.size > 0) throw new DfdError(`"${t.name}" es un arreglo: falta indicar la posición.`);
      c.value = v;
    }
  }

  // ------------------------------------------------------------ evaluación
  private eval(e: Expr, f: Frame): Value {
    switch (e.k) {
      case 'const': return e.v;
      case 'var': {
        const c = this.cellFor(e.name, f, false);
        if (!c) throw new DfdError(`Variable no existe: ${e.name}`);
        if (e.index) {
          const key = this.indexKey(e.index, f);
          if (!c.arr) throw new DfdError(`Variable no inicializada: ${e.name}(${key})`);
          // Como en DFD, las posiciones de un arreglo que aún no se asignaron valen 0.
          return c.arr.get(key) ?? 0;
        }
        if (c.value === undefined) {
          if (c.arr) throw new DfdError(`"${e.name}" es un arreglo: falta indicar la posición.`);
          throw new DfdError(`Variable no inicializada: ${e.name}`);
        }
        return c.value;
      }
      case 'un': {
        const v = this.eval(e.e, f);
        if (e.op === '-') return -num(v, '-');
        if (typeof v !== 'boolean') throw new DfdError('NOT requiere un valor lógico.');
        return !v;
      }
      case 'bin': return this.binary(e.op, e.a, e.b, f);
      case 'call': return this.func(e.name, e.args.map(a => this.eval(a, f)));
    }
  }

  private binary(op: string, ea: Expr, eb: Expr, f: Frame): Value {
    const a = this.eval(ea, f);
    const b = this.eval(eb, f);
    switch (op) {
      case '+':
        if (typeof a === 'string' && typeof b === 'string') return a + b;
        return num(a, op) + num(b, op);
      case '-': return num(a, op) - num(b, op);
      case '*': return num(a, op) * num(b, op);
      case '/': {
        const d = num(b, op);
        if (d === 0) throw new DfdError('División por cero.');
        return num(a, op) / d;
      }
      case 'MOD': {
        const d = num(b, op);
        if (d === 0) throw new DfdError('División por cero (MOD).');
        return num(a, op) % d;
      }
      case '^': {
        const r = Math.pow(num(a, op), num(b, op));
        if (Number.isNaN(r)) throw new DfdError('Potencia no definida (base negativa con exponente fraccionario).');
        return r;
      }
      case '=': case '!=': case '<': case '>': case '<=': case '>=': {
        if (typeof a !== typeof b) {
          throw new DfdError(`No se puede comparar un valor ${typeName(a)} con uno ${typeName(b)}.`);
        }
        if (typeof a === 'boolean' && op !== '=' && op !== '!=') throw new DfdError('Los valores lógicos solo se comparan con = y !=.');
        switch (op) {
          case '=': return a === b;
          case '!=': return a !== b;
          case '<': return a < b;
          case '>': return a > b;
          case '<=': return a <= b;
          default: return a >= b;
        }
      }
      default: {
        const x = bool(a, op), y = bool(b, op);
        switch (op) {
          case 'AND': return x && y;
          case 'OR': return x || y;
          case 'NAND': return !(x && y);
          case 'NOR': return !(x || y);
          case 'XOR': return x !== y;
          case 'XNOR': return x === y;
        }
        throw new DfdError(`Operador ilegal: ${op}`);
      }
    }
  }

  private func(name: string, args: Value[]): Value {
    const deg = this.opts.degrees ?? false;
    const toRad = (x: number) => deg ? x * Math.PI / 180 : x;
    const fromRad = (x: number) => deg ? x * 180 / Math.PI : x;
    const check = (r: number) => {
      if (!Number.isFinite(r)) throw new DfdError(`${name}: argumento fuera de dominio.`);
      return r;
    };
    if (name === 'LEN') {
      if (typeof args[0] !== 'string') throw new DfdError('LEN requiere una cadena.');
      return args[0].length;
    }
    if (name === 'SUBSTRING') {
      const [s, start, len] = args;
      if (typeof s !== 'string') throw new DfdError('SUBSTRING requiere una cadena como primer argumento.');
      const i = Math.trunc(num(start, name)), l = Math.trunc(num(len, name));
      if (i < 1 || l < 0) throw new DfdError('SUBSTRING: posición o longitud inválida.');
      return s.substr(i - 1, l);
    }
    const x = num(args[0], name);
    switch (name) {
      case 'SIN': return Math.sin(toRad(x));
      case 'COS': return Math.cos(toRad(x));
      case 'TAN': return check(Math.tan(toRad(x)));
      case 'SINH': return check(Math.sinh(x));
      case 'COSH': return check(Math.cosh(x));
      case 'TANH': return Math.tanh(x);
      case 'ASIN': return fromRad(check(Math.asin(x)));
      case 'ACOS': return fromRad(check(Math.acos(x)));
      case 'ATAN': return fromRad(Math.atan(x));
      case 'LOG': if (x <= 0) throw new DfdError('LOG: el argumento debe ser mayor que cero.'); return Math.log10(x);
      case 'LN': if (x <= 0) throw new DfdError('LN: el argumento debe ser mayor que cero.'); return Math.log(x);
      case 'EXP': return check(Math.exp(x));
      case 'SQRT': if (x < 0) throw new DfdError('SQRT: el argumento no puede ser negativo.'); return Math.sqrt(x);
      case 'ABS': return Math.abs(x);
      case 'TRUNC': return Math.trunc(x);
      case 'ROUND': return Math.sign(x) * Math.round(Math.abs(x));
      case 'RANDOM': return Math.floor(this.random() * Math.trunc(x));
    }
    throw new DfdError(`Función desconocida: ${name}`);
  }
}

function num(v: Value, op: string): number {
  if (typeof v !== 'number') throw new DfdError(`El operador ${op} requiere valores reales y recibió un valor ${typeName(v)}.`);
  return v;
}
function bool(v: Value, op: string): boolean {
  if (typeof v !== 'boolean') throw new DfdError(`El operador ${op} requiere valores lógicos y recibió un valor ${typeName(v)}.`);
  return v;
}

export function splitParams(src: string): string[] {
  const ps = src.split(',').map(s => s.trim()).filter(s => s !== '');
  for (const p of ps) {
    if (!/^[A-Za-z_À-ɏ][A-Za-z0-9_À-ɏ]*$/.test(p)) {
      throw new DfdError(`Los parámetros deben ser campos variables: "${p}".`);
    }
  }
  return ps;
}

/** Variables visibles de un marco, para el panel del depurador. */
export function describeFrame(f: Frame): { name: string; value: string; type: string }[] {
  const out: { name: string; value: string; type: string }[] = [];
  for (const [key, cell] of f.scope) {
    const name = f.names.get(key) ?? key;
    if (cell.value !== undefined) out.push({ name, value: formatValue(cell.value), type: typeName(cell.value) });
    else if (cell.arr && cell.arr.size) {
      const keys = [...cell.arr.keys()].sort((a, b) => {
        const pa = a.split(',').map(Number), pb = b.split(',').map(Number);
        for (let i = 0; i < Math.min(pa.length, pb.length); i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
        return pa.length - pb.length;
      });
      for (const k of keys) {
        const v = cell.arr.get(k)!;
        out.push({ name: `${name}(${k})`, value: formatValue(v), type: typeName(v) });
      }
    } else out.push({ name, value: '—', type: 'sin valor' });
  }
  return out;
}
