import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DfdNode, Subprogram } from '../core/model';
import { KIND_LABEL } from '../core/model';
import { checkNode } from './edit';

function Modal({ title, children, onOk, onCancel, error }: {
  title: string; children: ReactNode; onOk(): void; onCancel(): void; error?: string | null;
}) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>('input, textarea')?.focus();
    ref.current?.querySelector<HTMLInputElement>('input, textarea')?.select();
  }, []);
  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <form ref={ref} className="modal" onMouseDown={e => e.stopPropagation()}
        onSubmit={e => { e.preventDefault(); onOk(); }}
        onKeyDown={e => { if (e.key === 'Escape') onCancel(); }}>
        <h2>{title}</h2>
        {children}
        {error && <p className="form-error">{error}</p>}
        <div className="modal-buttons">
          <button type="button" onClick={onCancel}>Cancelar</button>
          <button type="submit" className="primary">Aceptar</button>
        </div>
      </form>
    </div>
  );
}

const HINTS: Partial<Record<DfdNode['kind'], string>> = {
  output: "Expresiones separadas por comas. Ejemplo: 'El resultado es ', X",
  input: 'Variables separadas por comas. Ejemplo: N, Nombre, V(i)',
  if: 'Condición lógica. Ejemplo: (X > 0) AND (X MOD 2 = 0)',
  while: 'El ciclo se repite mientras la condición sea verdadera.',
  call: 'Nombre del subprograma y argumentos separados por comas.',
};

export function NodeDialog({ node, subNames, onSave, onCancel }: {
  node: DfdNode; subNames: string[]; onSave(n: DfdNode): void; onCancel(): void;
}) {
  const [draft, setDraft] = useState<DfdNode>(() => structuredClone(node));
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<DfdNode>) => setDraft(d => ({ ...d, ...patch }) as DfdNode);

  const ok = () => {
    const clean = structuredClone(draft);
    if (clean.kind === 'assign') {
      clean.pairs = clean.pairs.filter(([a, b]) => a.trim() || b.trim());
      if (clean.pairs.length === 0) clean.pairs = [['', '']];
    }
    const err = checkNode(clean);
    if (err) { setError(err); return; }
    onSave(clean);
  };

  let body: ReactNode;
  switch (draft.kind) {
    case 'output': case 'input':
      body = <label>{draft.kind === 'output' ? 'Expresiones a mostrar' : 'Variables a leer'}
        <input value={draft.text} onChange={e => set({ text: e.target.value })} /></label>;
      break;
    case 'assign':
      body = <>
        {draft.pairs.map(([a, b], i) => (
          <div className="assign-row" key={i}>
            <input placeholder="Variable" value={a} aria-label={`Variable ${i + 1}`}
              onChange={e => { const pairs = draft.pairs.map(p => [...p] as [string, string]); pairs[i][0] = e.target.value; set({ pairs }); }} />
            <span>←</span>
            <input placeholder="Expresión" value={b} aria-label={`Expresión ${i + 1}`}
              onChange={e => { const pairs = draft.pairs.map(p => [...p] as [string, string]); pairs[i][1] = e.target.value; set({ pairs }); }} />
            {draft.pairs.length > 1 && <button type="button" className="icon" title="Quitar"
              onClick={() => set({ pairs: draft.pairs.filter((_, j) => j !== i) })}>✕</button>}
          </div>
        ))}
        <button type="button" onClick={() => set({ pairs: [...draft.pairs, ['', '']] })}>+ Otra asignación</button>
      </>;
      break;
    case 'if':
      body = <>
        <label>Condición<input value={draft.cond} onChange={e => set({ cond: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={draft.yesFirst}
          onChange={e => set({ yesFirst: e.target.checked })} /> Dibujar la rama «Sí» a la izquierda</label>
      </>;
      break;
    case 'while':
      body = <label>Condición<input value={draft.cond} onChange={e => set({ cond: e.target.value })} /></label>;
      break;
    case 'for':
      body = <div className="for-grid">
        <label>Variable<input value={draft.variable} onChange={e => set({ variable: e.target.value })} /></label>
        <label>Valor inicial<input value={draft.from} onChange={e => set({ from: e.target.value })} /></label>
        <label>Valor final<input value={draft.to} onChange={e => set({ to: e.target.value })} /></label>
        <label>Incremento<input value={draft.step} onChange={e => set({ step: e.target.value })} /></label>
      </div>;
      break;
    case 'call':
      body = <>
        <label>Subprograma
          <input list="sub-names" value={draft.name} onChange={e => set({ name: e.target.value })} />
          <datalist id="sub-names">{subNames.map(n => <option key={n} value={n} />)}</datalist>
        </label>
        <label>Argumentos<input value={draft.args} onChange={e => set({ args: e.target.value })} /></label>
      </>;
      break;
  }
  return (
    <Modal title={KIND_LABEL[draft.kind]} onOk={ok} onCancel={onCancel} error={error}>
      {body}
      {HINTS[draft.kind] && <p className="hint">{HINTS[draft.kind]}</p>}
    </Modal>
  );
}

export function SubDialog({ sub, isMain, onSave, onCancel }: {
  sub: Subprogram; isMain: boolean; onSave(patch: Pick<Subprogram, 'name' | 'params' | 'comment'>): void; onCancel(): void;
}) {
  const [name, setName] = useState(sub.name);
  const [params, setParams] = useState(sub.params);
  const [comment, setComment] = useState(sub.comment);
  const [error, setError] = useState<string | null>(null);
  const ok = () => {
    if (!isMain && !/^[A-Za-z_À-ɏ][A-Za-z0-9_À-ɏ]*$/.test(name.trim())) {
      setError('Nombre ilegal para un subprograma: use letras, números y _ (sin espacios).');
      return;
    }
    onSave({ name: name.trim(), params, comment });
  };
  return (
    <Modal title={isMain ? 'Programa principal' : 'Subprograma'} onOk={ok} onCancel={onCancel} error={error}>
      {!isMain && <>
        <label>Nombre<input value={name} onChange={e => setName(e.target.value)} /></label>
        <label>Parámetros (separados por comas)<input value={params} onChange={e => setParams(e.target.value)} /></label>
        <p className="hint">Si el argumento es una variable, se pasa por referencia: los cambios vuelven al llamador.</p>
      </>}
      <label>Descripción<textarea rows={4} value={comment} onChange={e => setComment(e.target.value)} /></label>
    </Modal>
  );
}
