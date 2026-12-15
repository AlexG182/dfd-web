import { describe, expect, it } from 'vitest';
import { EJEMPLOS } from '../ejemplos';
import { parseDfd, serializeDfd } from '../format';
import { Interpreter } from '../interp';
import { formatValue, parseExpr } from '../expr';
import type { Program } from '../model';

const bytesOf = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const load = (nombre: string): Program => {
  const e = EJEMPLOS.find(x => x.nombre === nombre);
  if (!e) throw new Error('no existe ' + nombre);
  return parseDfd(bytesOf(e.base64));
};

async function run(p: Program, inputs: string[] = [], opts = {}) {
  const out: string[] = [];
  const it = new Interpreter(p, {
    output: t => out.push(t),
    input: async () => {
      if (!inputs.length) throw new Error('faltan entradas');
      return inputs.shift()!;
    },
  }, opts);
  const r = await it.run();
  return { out, r };
}

describe('formato .dfd', () => {
  for (const e of EJEMPLOS) {
    it(`lee y vuelve a escribir idéntico: ${e.categoria}/${e.nombre}`, () => {
      const original = bytesOf(e.base64);
      const p = parseDfd(original);
      expect(Buffer.from(serializeDfd(p)).toString('hex')).toBe(Buffer.from(original).toString('hex'));
    });
  }
});

describe('expresiones', () => {
  const ev = async (src: string) => {
    const p: Program = { subs: [{ id: 'm', name: '', params: '', comment: '', body: [{ id: 'o', kind: 'output', text: src }] }] };
    return (await run(p)).out[0];
  };
  it('aritmética y precedencia', async () => {
    expect(await ev('1+2*3')).toBe('7');
    expect(await ev('2^3^2')).toBe('512');
    expect(await ev('-2^2')).toBe('-4');
    expect(await ev('10 MOD 3')).toBe('1');
    expect(await ev('TRUNC(7/2)')).toBe('3');
    expect(await ev('1/3')).toBe('0.3333333333');
  });
  it('cadenas, lógicos y funciones', async () => {
    expect(await ev("'0'+'1'")).toBe('01');
    expect(await ev("Substring('Algoritmo',1,4)")).toBe('Algo');
    expect(await ev("LEN('hola')")).toBe('4');
    expect(await ev('(1<2) AND NOT .F.')).toBe('.V.');
    expect(await ev('.v. XOR .V.')).toBe('.F.');
    expect(await ev("'a', 1, ' ', .F.")).toBe('a1 .F.');
  });
  it('errores comprensibles', async () => {
    await expect(ev('1/0')).rejects.toThrow('División por cero');
    await expect(ev('X+1')).rejects.toThrow('Variable no existe: X');
    await expect(ev("1+'a'")).rejects.toThrow('requiere valores reales');
    expect(() => parseExpr('(1+2')).toThrow('paréntesis');
  });
  it('formato de números', () => {
    expect(formatValue(0.1 + 0.2)).toBe('0.3');
    expect(formatValue(1548 * 12547)).toBe('19422756');
  });
});

describe('ejemplos originales', () => {
  it('Decimal-Binario', async () => {
    expect((await run(load('Decimal-Binario'), ['10'])).out).toEqual(['1010']);
    expect((await run(load('Decimal-Binario'), ['0'])).out).toEqual(['0']);
    expect((await run(load('Decimal-Binario'), ['-3'])).out).toEqual(['No se convierten numeros negativos']);
  });
  it('substring', async () => {
    expect((await run(load('substring'))).out).toEqual(['Algo']);
  });
  it('Factorial y Sumatoria (recursión con parámetros por referencia)', async () => {
    expect((await run(load('Factorial'), ['5'])).out).toEqual(['120']);
    expect((await run(load('Sumatoria'), ['10'])).out).toEqual(['55']);
  });
  it('Fibonacci', async () => {
    expect((await run(load('Fibonacci2'), ['7'])).out.slice(2)).toEqual(['0', '1', '1', '2', '3', '5', '8']);
    expect((await run(load('Fibonacci1'), ['5'])).out.at(-1)).toContain('7');
  });
  it('Torres de Hanoi', async () => {
    const { out } = await run(load('Torres_de Hanoi'), ['3']);
    expect(out.length).toBe(1 + 7);
    expect(out[1]).toBe('Mover disco de 1 hasta 3');
  });
  it('Burbuja', async () => {
    const { out } = await run(load('Burbuja'), ['4', '3', '1', '4', '2']);
    expect(out.slice(-4)).toEqual(['1', '2', '3', '4']);
  });
  it('Factores primos', async () => {
    const { out } = await run(load('Factores_Primos'), ['360']);
    expect(out.join('|')).toBe('Factor 2   ,   3 veces|Factor 3   ,   2 veces|Factor 5   ,   1 veces');
  });
  it('Determinante', async () => {
    const { out } = await run(load('Determinante'), ['3', '2', '0', '1', '1', '3', '2', '1', '1', '1']);
    // det([[2,0,1],[1,3,2],[1,1,1]]) = 2*(3-2) - 0 + 1*(1-3) = 0
    expect(out.at(-1)).toBe('Determinante = 0');
  });
  it('Multiplicación de matrices', async () => {
    const { out } = await run(load('Multiplicacion_de_matrices'), ['2', '2', '1', '1', '2', '3', '4', '5', '6']);
    expect(out.slice(-2)).toEqual(['Posición (1) (1)  :  17', 'Posición (2) (1)  :  39']);
  });
  it('Suma de filas y columnas', async () => {
    const { out } = await run(load('SumaFilasColumnas'), ['2', '2', '1', '2', '3', '4']);
    expect(out.slice(1)).toEqual(['3', '7', '4', '6']);
  });
  it('Ordenar matriz', async () => {
    const { out } = await run(load('OrdenarMatriz'), ['2', '2', '4', '1', '3', '2']);
    // El ejemplo original recorre la columna 0 (que vale 0) y por eso pierde un valor.
    expect(out.slice(-4).map(s => s.split(':  ')[1])).toEqual(['0', '1', '2', '3']);
  });
  it('8 reinas', async () => {
    const { out } = await run(load('8_Reinas'));
    expect(out.length).toBe(8);
    expect(out[0]).toMatch(/^Reina 1/);
  });
  it('Recorrido del caballo', async () => {
    const { out } = await run(load('Caballo'), ['1', '1']);
    expect(out).toContain('La solución fue hallada.');
    expect(out.filter(l => l.startsWith('Paso')).length).toBe(64);
  });
  it('Número mágico', async () => {
    const p = load('Numero_magico');
    const out: string[] = [];
    const guesses = ['50', '42'];
    const it2 = new Interpreter(p, { output: t => out.push(t), input: async () => guesses.shift()! });
    it2.random = () => 0.42;
    await it2.run();
    expect(out.at(-1)).toBe('Perfecto!, lo adivinó en 2 intentos');
  });
  it('Multiplicación de polinomios', async () => {
    // (x+1)*(x+1) = x^2 + 2x + 1
    const { out } = await run(load('MultiplicacionDePolinomios'), ['1', '1', '1', '1', '1', '1']);
    expect(out.slice(-3)).toEqual(['1X^2', '2X^1', '1X^0']);
  });
  it('Unión de vectores', async () => {
    const { out } = await run(load('Union'), ['3', '3', '1', '3', '5', '2', '3', '6']);
    // El ejemplo original empieza en la posición 0 y lee los dos vectores en Vector1.
    expect(out.slice(-3)).toEqual(['1', '2', '3']);
  });
  it('Pila', async () => {
    const { out } = await run(load('Pila'), ['2', '.V.', "'hola'", '.V.', "'SALIR'"]);
    expect(out).toContain('Apilando la cadena hola.');
  });
  it('Cola', async () => {
    const { out } = await run(load('cola'), ['2', '.V.', 'uno', '.F.', '.V.', 'SALIR']);
    expect(out).toContain('Encolando la cadena uno.');
    expect(out).toContain('Desencolando la cadena: uno.');
  });
});

describe('depurador', () => {
  it('se detiene paso a paso y permite evaluar', async () => {
    const p = load('Factorial');
    const pauses: string[] = [];
    let interp!: Interpreter;
    interp = new Interpreter(p, { output: () => {}, input: async () => '3' }, {
      onPause: info => {
        pauses.push(info.nodeId);
        if (pauses.length === 2) expect(interp.evaluate('N*2')).toBe(6);
        if (pauses.length < 3) setTimeout(() => interp.step()); else setTimeout(() => interp.continue());
      },
    });
    await interp.run('step');
    expect(pauses.length).toBe(3);
  });
  it('detener termina la ejecución', async () => {
    const p: Program = { subs: [{ id: 'm', name: '', params: '', comment: '', body: [
      { id: 'w', kind: 'while', cond: '.V.', body: [] },
    ] }] };
    const interp = new Interpreter(p, { output: () => {}, input: async () => '' });
    setTimeout(() => interp.stop(), 20);
    expect(await interp.run()).toBe('detenido');
  });
});
