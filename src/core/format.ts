// Lectura y escritura del formato de archivo .dfd de FreeDFD 1.1.
//
// El archivo es texto Windows-1252 con líneas terminadas en CRLF. Tras una
// cabecera binaria fija vienen números (códigos de objeto y contadores) y
// cadenas precedidas por su longitud. Ver docs/formato-dfd.md.

import { newId, type DfdNode, type Program, type Subprogram } from './model';

const HEADER = [0x04, 0x20, 0x44, 0x66, 0x64, 0x20, 0x02, 0x08];
const CRLF = '\r\n';

// Códigos de objeto.
const C = {
  START: 0, END: 1, SUB_START: 2, RETURN: 3, OUTPUT: 4, INPUT: 5, ASSIGN: 6,
  IF: 7, FOR: 8, WHILE: 9, END_FOR: 10, END_WHILE: 11, CALL: 12, END_BRANCH: 13,
} as const;

// Windows-1252: caracteres de 0x80-0x9F que difieren de Latin-1.
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ';

function decodeByte(b: number): string {
  return b >= 0x80 && b <= 0x9f ? CP1252[b - 0x80] : String.fromCharCode(b);
}
function encodeChar(ch: string): number {
  const code = ch.charCodeAt(0);
  if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) return code;
  const i = CP1252.indexOf(ch);
  return i >= 0 ? 0x80 + i : 0x3f; // '?'
}

export class DfdFormatError extends Error {}

class Reader {
  pos = 0;
  private bytes: Uint8Array;
  constructor(bytes: Uint8Array) { this.bytes = bytes; }
  skipLine() { this.line(); }
  private line(): string {
    let s = '';
    while (this.pos < this.bytes.length && this.bytes[this.pos] !== 0x0d && this.bytes[this.pos] !== 0x0a) {
      s += decodeByte(this.bytes[this.pos++]);
    }
    if (this.pos >= this.bytes.length) throw new DfdFormatError('Fin de archivo inesperado.');
    this.eol();
    return s;
  }
  private eol() {
    if (this.bytes[this.pos] === 0x0d) this.pos++;
    if (this.bytes[this.pos] === 0x0a) this.pos++;
  }
  int(): number {
    const s = this.line().trim();
    if (!/^-?\d+$/.test(s)) throw new DfdFormatError(`Se esperaba un número y se encontró "${s}" (byte ${this.pos}).`);
    return parseInt(s, 10);
  }
  str(): string {
    const len = this.int();
    if (this.pos + len > this.bytes.length) throw new DfdFormatError('Cadena más larga que el archivo.');
    let s = '';
    for (let i = 0; i < len; i++) s += decodeByte(this.bytes[this.pos++]);
    this.eol();
    return s;
  }
  strList(): string {
    const n = this.int();
    const parts: string[] = [];
    for (let i = 0; i < n; i++) parts.push(this.str());
    return parts.join('');
  }
  get done() { return this.pos >= this.bytes.length; }
}

export function parseDfd(bytes: Uint8Array): Program {
  for (let i = 0; i < HEADER.length; i++) {
    if (bytes[i] !== HEADER[i]) throw new DfdFormatError('El archivo no es un diagrama de DFD.');
  }
  const r = new Reader(bytes);
  r.pos = HEADER.length;
  r.skipLine(); // "(c)"
  r.int(); // 1 (versión del formato)
  r.int(); // 1
  const count = r.int();
  if (r.int() !== C.START) throw new DfdFormatError('No se encontró el objeto Inicio.');
  const main: Subprogram = { id: newId(), name: '', params: '', comment: r.strList(), body: readBody(r, C.END) };
  const subs: Subprogram[] = [main];
  for (let i = 1; i < count; i++) {
    if (r.int() !== C.SUB_START) throw new DfdFormatError('Se esperaba el inicio de un subprograma.');
    const name = r.strList().trim();
    const params = r.strList();
    const comment = r.strList();
    subs.push({ id: newId(), name, params, comment, body: readBody(r, C.RETURN) });
  }
  return { subs };
}

function readBody(r: Reader, terminator: number): DfdNode[] {
  const out: DfdNode[] = [];
  for (;;) {
    const code = r.int();
    if (code === terminator) return out;
    switch (code) {
      case C.OUTPUT: out.push({ id: newId(), kind: 'output', text: r.strList() }); break;
      case C.INPUT: out.push({ id: newId(), kind: 'input', text: r.strList() }); break;
      case C.ASSIGN: {
        const n = r.int();
        const pairs: [string, string][] = [];
        for (let i = 0; i < n; i++) pairs.push([r.str(), r.str()]);
        out.push({ id: newId(), kind: 'assign', pairs });
        break;
      }
      case C.IF: {
        const yesFirst = r.int() === 1;
        const cond = r.strList();
        const first = readBody(r, C.END_BRANCH);
        const second = readBody(r, C.END_BRANCH);
        out.push({
          id: newId(), kind: 'if', cond, yesFirst,
          yes: yesFirst ? first : second, no: yesFirst ? second : first,
        });
        break;
      }
      case C.WHILE: {
        const cond = r.strList();
        out.push({ id: newId(), kind: 'while', cond, body: readBody(r, C.END_WHILE) });
        break;
      }
      case C.FOR: {
        const variable = r.strList(), from = r.strList(), to = r.strList(), step = r.strList();
        out.push({ id: newId(), kind: 'for', variable, from, to, step, body: readBody(r, C.END_FOR) });
        break;
      }
      case C.CALL: {
        const name = r.strList().trim();
        out.push({ id: newId(), kind: 'call', name, args: r.strList() });
        break;
      }
      default:
        throw new DfdFormatError(`Código de objeto desconocido: ${code}.`);
    }
  }
}

// ---------------------------------------------------------------- escritura

export function serializeDfd(p: Program): Uint8Array {
  let s = '';
  const int = (n: number) => { s += n + CRLF; };
  const str = (t: string) => { s += t.length + CRLF + t + CRLF; };
  const strList = (t: string) => { if (t === '') int(0); else { int(1); str(t); } };
  const body = (list: DfdNode[], terminator: number) => {
    for (const n of list) {
      switch (n.kind) {
        case 'output': int(C.OUTPUT); strList(n.text); break;
        case 'input': int(C.INPUT); strList(n.text); break;
        case 'assign': int(C.ASSIGN); int(n.pairs.length); n.pairs.forEach(([a, b]) => { str(a); str(b); }); break;
        case 'if':
          int(C.IF); int(n.yesFirst ? 1 : 0); strList(n.cond);
          body(n.yesFirst ? n.yes : n.no, C.END_BRANCH);
          body(n.yesFirst ? n.no : n.yes, C.END_BRANCH);
          break;
        case 'while': int(C.WHILE); strList(n.cond); body(n.body, C.END_WHILE); break;
        case 'for':
          int(C.FOR); strList(n.variable); strList(n.from); strList(n.to); strList(n.step);
          body(n.body, C.END_FOR);
          break;
        case 'call': int(C.CALL); strList(n.name); strList(n.args); break;
      }
    }
    int(terminator);
  };
  s += '(c)' + CRLF;
  int(1); int(1); int(p.subs.length);
  const [main, ...rest] = p.subs;
  int(C.START); strList(main.comment); body(main.body, C.END);
  for (const sub of rest) {
    int(C.SUB_START); strList(sub.name); strList(sub.params); strList(sub.comment);
    body(sub.body, C.RETURN);
  }
  const out = new Uint8Array(HEADER.length + s.length);
  out.set(HEADER);
  for (let i = 0; i < s.length; i++) out[HEADER.length + i] = encodeChar(s[i]);
  return out;
}
