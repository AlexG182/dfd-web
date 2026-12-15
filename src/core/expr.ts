// Analizador de expresiones del lenguaje de DFD.
//
// Tipos de datos: real (number), cadena (string) y lógico (boolean).
// Constantes: 12, 3.5, 1E3, 'texto', .V., .F.
// Operadores (de mayor a menor precedencia):
//   ^                       potencia
//   - (unario)
//   *  /  MOD
//   +  -                    (+ también concatena cadenas)
//   =  !=  <>  <  >  <=  >=
//   NOT
//   AND  NAND
//   OR  NOR  XOR  XNOR
// Funciones: SIN COS TAN SINH COSH TANH ASIN ACOS ATAN LOG LN EXP SQRT ABS
//            TRUNC ROUND RANDOM LEN SUBSTRING
// Los nombres no distinguen mayúsculas de minúsculas.

export type Value = number | string | boolean;

export class DfdError extends Error {
  nodeId?: string;
  constructor(message: string, nodeId?: string) { super(message); this.nodeId = nodeId; }
}

type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: 'eof' };

const WORD_OPS = new Set(['AND', 'OR', 'NOT', 'XOR', 'NAND', 'NOR', 'XNOR', 'MOD']);
const ID_START = /[A-Za-z_À-ɏ]/;
const ID_PART = /[A-Za-z0-9_À-ɏ]/;

export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ t: 'num', v: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }
    if (c === "'") {
      let j = i + 1, s = '';
      for (;;) {
        if (j >= src.length) throw new DfdError("Falta ' para delimitar la cadena.");
        if (src[j] === "'") {
          if (src[j + 1] === "'") { s += "'"; j += 2; continue; }
          break;
        }
        s += src[j++];
      }
      out.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    if (c === '.') {
      const m = /^\.(V|F|T)\./i.exec(src.slice(i));
      if (m) {
        out.push({ t: 'bool', v: m[1].toUpperCase() !== 'F' });
        i += 3;
        continue;
      }
      throw new DfdError(`Constante lógica ilegal en "${src.slice(i, i + 4)}".`);
    }
    if (ID_START.test(c)) {
      let j = i;
      while (j < src.length && ID_PART.test(src[j])) j++;
      const word = src.slice(i, j);
      const up = word.toUpperCase();
      out.push(WORD_OPS.has(up) ? { t: 'op', v: up } : { t: 'id', v: word });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['!=', '<>', '<=', '>=', '=='].includes(two)) {
      out.push({ t: 'op', v: two === '<>' ? '!=' : two === '==' ? '=' : two });
      i += 2;
      continue;
    }
    if ('+-*/^()=<>,'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new DfdError(`Carácter ilegal: "${c}".`);
  }
  out.push({ t: 'eof' });
  return out;
}

// ------------------------------------------------------------------- AST

export type Expr =
  | { k: 'const'; v: Value }
  | { k: 'var'; name: string; index: Expr[] | null }
  | { k: 'call'; name: string; args: Expr[] }
  | { k: 'un'; op: string; e: Expr }
  | { k: 'bin'; op: string; a: Expr; b: Expr };

export const FUNCTIONS: Record<string, number> = {
  SIN: 1, COS: 1, TAN: 1, SINH: 1, COSH: 1, TANH: 1, ASIN: 1, ACOS: 1, ATAN: 1,
  LOG: 1, LN: 1, EXP: 1, SQRT: 1, ABS: 1, TRUNC: 1, ROUND: 1, RANDOM: 1, LEN: 1, SUBSTRING: 3,
};

class Parser {
  i = 0;
  private toks: Tok[];
  constructor(toks: Tok[]) { this.toks = toks; }
  peek() { return this.toks[this.i]; }
  next() { return this.toks[this.i++]; }
  isOp(v: string) { const t = this.peek(); return t.t === 'op' && t.v === v; }
  expectOp(v: string) {
    if (!this.isOp(v)) {
      if (v === ')') throw new DfdError('Falta cerrar paréntesis.');
      throw new DfdError(`Se esperaba "${v}".`);
    }
    this.i++;
  }

  binLevel(ops: string[], sub: () => Expr): Expr {
    let a = sub();
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && ops.includes(t.v)) {
        this.i++;
        a = { k: 'bin', op: t.v, a, b: sub() };
      } else return a;
    }
  }
  expr(): Expr { return this.or(); }
  or(): Expr { return this.binLevel(['OR', 'NOR', 'XOR', 'XNOR'], () => this.and()); }
  and(): Expr { return this.binLevel(['AND', 'NAND'], () => this.not()); }
  not(): Expr {
    if (this.isOp('NOT')) { this.i++; return { k: 'un', op: 'NOT', e: this.not() }; }
    return this.rel();
  }
  rel(): Expr { return this.binLevel(['=', '!=', '<', '>', '<=', '>='], () => this.add()); }
  add(): Expr { return this.binLevel(['+', '-'], () => this.mul()); }
  mul(): Expr { return this.binLevel(['*', '/', 'MOD'], () => this.unary()); }
  unary(): Expr {
    if (this.isOp('-')) { this.i++; return { k: 'un', op: '-', e: this.unary() }; }
    if (this.isOp('+')) { this.i++; return this.unary(); }
    return this.pow();
  }
  pow(): Expr {
    const a = this.primary();
    if (this.isOp('^')) { this.i++; return { k: 'bin', op: '^', a, b: this.unary() }; }
    return a;
  }
  primary(): Expr {
    const t = this.next();
    switch (t.t) {
      case 'num': case 'str': case 'bool': return { k: 'const', v: t.v };
      case 'op':
        if (t.v === '(') { const e = this.expr(); this.expectOp(')'); return e; }
        throw new DfdError(t.v === ')' ? 'Paréntesis cerrado sin abrir.' : `Operador ilegal: "${t.v}".`);
      case 'eof': throw new DfdError('Falta expresión.');
      case 'id': {
        const up = t.v.toUpperCase();
        if (this.isOp('(')) {
          this.i++;
          const args: Expr[] = [this.expr()];
          while (this.isOp(',')) { this.i++; args.push(this.expr()); }
          this.expectOp(')');
          if (up in FUNCTIONS) {
            if (args.length < FUNCTIONS[up]) throw new DfdError(`${up}: muy pocos argumentos.`);
            if (args.length > FUNCTIONS[up]) throw new DfdError(`${up}: demasiados argumentos.`);
            return { k: 'call', name: up, args };
          }
          return { k: 'var', name: t.v, index: args };
        }
        if (up in FUNCTIONS) throw new DfdError(`La función ${up} requiere argumentos.`);
        return { k: 'var', name: t.v, index: null };
      }
    }
  }
}

const cache = new Map<string, Expr[]>();

/** Lista de expresiones separadas por comas (salida, argumentos). */
export function parseList(src: string): Expr[] {
  const hit = cache.get(src);
  if (hit) return hit;
  const p = new Parser(tokenize(src));
  if (p.peek().t === 'eof') { cache.set(src, []); return []; }
  const out = [p.expr()];
  while (p.isOp(',')) { p.i++; out.push(p.expr()); }
  if (p.peek().t !== 'eof') throw new DfdError('Error de sintaxis: sobra texto al final de la expresión.');
  cache.set(src, out);
  return out;
}

export function parseExpr(src: string): Expr {
  const l = parseList(src);
  if (l.length === 0) throw new DfdError('Falta expresión.');
  if (l.length > 1) throw new DfdError('Se esperaba una sola expresión.');
  return l[0];
}

/** Destino de una asignación o lectura: variable o elemento de arreglo. */
export function parseTarget(src: string): Extract<Expr, { k: 'var' }> {
  const e = parseExpr(src);
  if (e.k !== 'var') throw new DfdError('La asignación de valores solo se realiza en campos variables.');
  return e;
}

export function parseTargets(src: string): Extract<Expr, { k: 'var' }>[] {
  return parseList(src).map(e => {
    if (e.k !== 'var') throw new DfdError('La lectura solo se realiza en campos variables.');
    return e;
  });
}

// --------------------------------------------------------------- formato

export function formatValue(v: Value): string {
  if (typeof v === 'boolean') return v ? '.V.' : '.F.';
  if (typeof v === 'number') {
    if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
    return String(parseFloat(v.toPrecision(10)));
  }
  return v;
}

export function typeName(v: Value): string {
  return typeof v === 'number' ? 'Real' : typeof v === 'string' ? 'Cadena' : 'Lógico';
}

/** Interpreta lo que el usuario escribe en una lectura. */
export function parseInputValue(text: string): Value {
  const t = text.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return parseFloat(t);
  if (/^\.(V|F|T)\.$/i.test(t)) return t.toUpperCase() !== '.F.';
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
  return text; // se acepta texto sin comillas como cadena
}
