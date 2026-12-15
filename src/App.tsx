import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EJEMPLOS } from './core/ejemplos';
import { DfdError, formatValue } from './core/expr';
import { DfdFormatError, parseDfd, serializeDfd } from './core/format';
import { describeFrame, Interpreter, type Frame } from './core/interp';
import { cloneNode, emptyProgram, findNode, KIND_LABEL, newId, newNode, type DfdNode, type NodeKind, type Program } from './core/model';
import { Diagram, type InsertPoint, type Theme } from './ui/Diagram';
import { NodeDialog, SubDialog } from './ui/Dialogs';
import { checkProgram, getList, locate } from './ui/edit';
import { Help } from './ui/Help';
import './App.css';

type Line = { kind: 'out' | 'in' | 'err' | 'info'; text: string };
type RunStatus = 'idle' | 'running' | 'paused';
type Editing = { type: 'node'; id: string; isNew: boolean } | { type: 'sub' } | null;

const TOOLS: { kind: NodeKind; icon: string; key: string }[] = [
  { kind: 'assign', icon: '←', key: '1' },
  { kind: 'input', icon: '⌨', key: '2' },
  { kind: 'output', icon: '▤', key: '3' },
  { kind: 'if', icon: '◇', key: '4' },
  { kind: 'while', icon: '⟳', key: '5' },
  { kind: 'for', icon: '#', key: '6' },
  { kind: 'call', icon: '⇥', key: '7' },
];

const STORAGE_KEY = 'dfd-web:autosave';

function loadAutosave(): { program: Program; fileName: string } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function bytesFromBase64(b64: string) {
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

const DFD_TYPES = [{ description: 'Diagramas DFD', accept: { 'application/octet-stream': ['.dfd'] as `.${string}`[] } }];

export default function App() {
  const saved = useMemo(loadAutosave, []);
  const [program, setProgramRaw] = useState<Program>(() => saved?.program ?? emptyProgram());
  const [fileName, setFileName] = useState(saved?.fileName ?? 'Sin título.dfd');
  const [dirty, setDirty] = useState(false);
  const undoStack = useRef<Program[]>([]);
  const redoStack = useRef<Program[]>([]);
  const fileHandle = useRef<FileSystemFileHandle | null>(null);

  const [activeSubId, setActiveSubId] = useState(program.subs[0].id);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedInsert, setSelectedInsert] = useState<InsertPoint | null>(null);
  const [armed, setArmed] = useState<NodeKind | null>(null);
  const [clipboard, setClipboard] = useState<DfdNode | null>(null);
  const [zoom, setZoom] = useState(1);
  const [editing, setEditing] = useState<Editing>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [degrees, setDegrees] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => {
    const t = localStorage.getItem('dfd-web:tema');
    if (t === 'mano' || t === 'oscuro' || t === 'rosa') return t;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'clasico';
  });
  useEffect(() => { localStorage.setItem('dfd-web:tema', theme); }, [theme]);

  const [status, setStatus] = useState<RunStatus>('idle');
  const [lines, setLines] = useState<Line[]>([]);
  const [pendingInput, setPendingInput] = useState<{ label: string; resolve(v: string): void } | null>(null);
  const [inputText, setInputText] = useState('');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [frameIndex, setFrameIndex] = useState(0);
  const [breakpoints, setBreakpoints] = useState<Set<string>>(new Set());
  const [evalText, setEvalText] = useState('');
  const interp = useRef<Interpreter | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const consoleRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const running = status !== 'idle';
  const activeSub = program.subs.find(s => s.id === activeSubId) ?? program.subs[0];
  const isMain = activeSub === program.subs[0];
  const problems = useMemo(() => checkProgram(program), [program]);
  const problemMap = useMemo(() => new Map(problems.filter(p => p.nodeId).map(p => [p.nodeId!, p.message])), [problems]);

  // ------------------------------------------------------------ historial
  const update = useCallback((fn: (draft: Program) => void) => {
    setProgramRaw(prev => {
      const draft = structuredClone(prev);
      fn(draft);
      undoStack.current.push(prev);
      if (undoStack.current.length > 200) undoStack.current.shift();
      redoStack.current = [];
      return draft;
    });
    setDirty(true);
    setErrorId(null);
  }, []);
  const undo = () => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(program);
    setProgramRaw(prev);
    setDirty(true);
  };
  const redo = () => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(program);
    setProgramRaw(next);
    setDirty(true);
  };

  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(STORAGE_KEY, JSON.stringify({ program, fileName })), 400);
    return () => clearTimeout(t);
  }, [program, fileName]);

  useEffect(() => {
    if (!program.subs.some(s => s.id === activeSubId)) setActiveSubId(program.subs[0].id);
  }, [program, activeSubId]);

  useEffect(() => { consoleRef.current?.scrollTo(0, consoleRef.current.scrollHeight); }, [lines, pendingInput]);
  useEffect(() => { if (pendingInput) inputRef.current?.focus(); }, [pendingInput]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // ------------------------------------------------------------ archivos
  const loadProgram = (p: Program, name: string) => {
    if (running) stop();
    undoStack.current = []; redoStack.current = [];
    setProgramRaw(p);
    setFileName(name);
    setActiveSubId(p.subs[0].id);
    setSelectedId(null); setSelectedInsert(null);
    setBreakpoints(new Set());
    setErrorId(null); setCurrentId(null);
    setDirty(false);
  };
  const confirmDiscard = () => !dirty || confirm('Hay cambios sin guardar. ¿Desea descartarlos?');

  const openBytes = (bytes: Uint8Array, name: string) => {
    try {
      loadProgram(parseDfd(bytes), name);
      return true;
    } catch (e) {
      alert(e instanceof DfdFormatError ? `No fue posible abrir el archivo: ${e.message}` : String(e));
      return false;
    }
  };
  const openFile = async () => {
    if (!confirmDiscard()) return;
    if (window.showOpenFilePicker) {
      try {
        const [h] = await window.showOpenFilePicker({ types: DFD_TYPES });
        const file = await h.getFile();
        if (openBytes(new Uint8Array(await file.arrayBuffer()), file.name)) fileHandle.current = h;
      } catch { /* cancelado */ }
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.dfd';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (f) { fileHandle.current = null; openBytes(new Uint8Array(await f.arrayBuffer()), f.name); }
    };
    input.click();
  };
  const save = async (as = false) => {
    const general = problems.filter(p => !p.nodeId);
    if (general.length) { alert(`No se puede guardar: ${general[0].message}`); return; }
    const bytes = serializeDfd(program);
    if (window.showSaveFilePicker) {
      try {
        if (as || !fileHandle.current) {
          fileHandle.current = await window.showSaveFilePicker({ suggestedName: fileName, types: DFD_TYPES });
        }
        const w = await fileHandle.current.createWritable();
        await w.write(bytes as BlobPart);
        await w.close();
        setFileName(fileHandle.current.name);
        setDirty(false);
      } catch { /* cancelado */ }
      return;
    }
    downloadBlob(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), fileName);
    setDirty(false);
  };
  const newFile = () => {
    if (!confirmDiscard()) return;
    fileHandle.current = null;
    loadProgram(emptyProgram(), 'Sin título.dfd');
  };
  const exportSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.querySelectorAll('.insert').forEach(n => n.remove());
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = EXPORT_CSS + (theme === 'oscuro' ? DARK_EXPORT_CSS : theme === 'rosa' ? PINK_EXPORT_CSS : '');
    clone.prepend(style);
    if (theme !== 'clasico') {
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%'); bg.setAttribute('fill', theme === 'mano' ? '#fdfaf1' : theme === 'rosa' ? '#fff5fa' : '#111827');
      clone.insertBefore(bg, clone.querySelector('g'));
    }
    const name = fileName.replace(/\.dfd$/i, '') + (isMain ? '' : '-' + activeSub.name) + '.svg';
    downloadBlob(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }), name);
  };

  // ------------------------------------------------------------ edición
  const insertAt = (point: InsertPoint, node: DfdNode, edit: boolean) => {
    update(d => { getList(d, point.ref)?.splice(point.index, 0, node); });
    setSelectedId(node.id);
    setSelectedInsert(null);
    if (edit) setEditing({ type: 'node', id: node.id, isNew: true });
  };
  const pointAfterSelected = (): InsertPoint | null => {
    if (!selectedId) return null;
    const loc = locate(program, selectedId);
    const ref = findOwner(program, selectedId);
    return loc && ref ? { ref, index: loc.index + 1 } : null;
  };
  const chooseTool = (kind: NodeKind) => {
    if (running) return;
    const point = selectedInsert ?? pointAfterSelected();
    if (point) { insertAt(point, newNode(kind), true); setArmed(null); return; }
    setArmed(a => a === kind ? null : kind);
  };
  const onInsertPoint = (p: InsertPoint) => {
    if (running) return;
    if (armed) { insertAt(p, newNode(armed), true); setArmed(null); return; }
    setSelectedInsert(p);
    setSelectedId(null);
  };
  const deleteSelected = () => {
    if (!selectedId || running) return;
    const n = findNode(activeSub.body, selectedId);
    if (n && childCount(n) > 0 &&
      !confirm('Si elimina este objeto eliminará también los objetos que contiene. ¿Continuar?')) return;
    const id = selectedId;
    update(d => { const loc = locate(d, id); loc?.list.splice(loc.index, 1); });
    setSelectedId(null);
  };
  const copySelected = (cut: boolean) => {
    if (!selectedId) return;
    const n = findNode(activeSub.body, selectedId);
    if (!n) return;
    setClipboard(structuredClone(n));
    if (cut) deleteSelected();
  };
  const paste = () => {
    if (!clipboard || running) return;
    const point = selectedInsert ?? pointAfterSelected();
    if (!point) { alert('Seleccione primero un punto de inserción (+) o un objeto.'); return; }
    insertAt(point, cloneNode(clipboard), false);
  };
  const addSub = () => {
    let i = program.subs.length;
    while (program.subs.some(s => s.name.toLowerCase() === `subprograma${i}`)) i++;
    const sub = { id: newId(), name: `Subprograma${i}`, params: '', comment: '', body: [] };
    update(d => { d.subs.push(sub); });
    setActiveSubId(sub.id);
    setEditing({ type: 'sub' });
  };
  const deleteSub = () => {
    if (isMain || running) return;
    if (!confirm(`¿Eliminar el subprograma "${activeSub.name}" completo?`)) return;
    const id = activeSub.id;
    update(d => { d.subs = d.subs.filter(s => s.id !== id); });
    setActiveSubId(program.subs[0].id);
  };
  const toggleBreakpoint = (id: string) => {
    setBreakpoints(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      if (interp.current) interp.current.breakpoints = next;
      return next;
    });
  };

  // ------------------------------------------------------------ ejecución
  const print = (l: Line) => setLines(ls => [...ls.slice(-2000), l]);

  const start = async (mode: 'run' | 'step', until: string | null = null) => {
    if (running) {
      if (status === 'paused') {
        setCurrentId(null);
        setStatus('running');
        if (mode === 'step') interp.current?.step();
        else if (until) interp.current?.runTo(until);
        else interp.current?.continue();
      }
      return;
    }
    const first = problems[0];
    if (first) {
      setActiveSubId(first.subId);
      if (first.nodeId) { setSelectedId(first.nodeId); setErrorId(first.nodeId); }
      setLines([{ kind: 'err', text: `Error de sintaxis: ${first.message}` }]);
      return;
    }
    setErrorId(null);
    setLines([{ kind: 'info', text: `Ejecutando ${fileName}…` }]);
    setStatus('running');
    const it = new Interpreter(program, {
      output: text => print({ kind: 'out', text }),
      input: label => new Promise(resolve => setPendingInput({ label, resolve })),
    }, {
      degrees,
      onPause: info => {
        setStatus('paused');
        setCurrentId(info.nodeId);
        setFrames(info.frames);
        setFrameIndex(info.frames.length - 1);
        const loc = locate(program, info.nodeId);
        if (loc) setActiveSubId(loc.sub.id);
      },
    });
    it.breakpoints = breakpoints;
    interp.current = it;
    try {
      const r = await it.run(mode, until);
      print({ kind: 'info', text: r === 'fin' ? 'La ejecución ha terminado con normalidad.' : 'Ejecución detenida.' });
    } catch (e) {
      if (e instanceof DfdError) {
        print({ kind: 'err', text: `Error en ejecución: ${e.message}` });
        if (e.nodeId) {
          setErrorId(e.nodeId);
          setSelectedId(e.nodeId);
          const loc = locate(program, e.nodeId);
          if (loc) setActiveSubId(loc.sub.id);
        }
      } else {
        print({ kind: 'err', text: `Error interno: ${String(e)}` });
        console.error(e);
      }
    } finally {
      interp.current = null;
      setStatus('idle');
      setCurrentId(null);
      setFrames([]);
      setPendingInput(null);
    }
  };
  function stop() {
    interp.current?.stop();
    pendingInput?.resolve('');
    setPendingInput(null);
  }
  const pause = () => interp.current?.pause();
  const submitInput = () => {
    if (!pendingInput) return;
    print({ kind: 'in', text: `${pendingInput.label} = ${inputText}` });
    pendingInput.resolve(inputText);
    setPendingInput(null);
    setInputText('');
  };
  const evaluate = () => {
    if (!interp.current || !evalText.trim()) return;
    try {
      print({ kind: 'info', text: `${evalText} = ${formatValue(interp.current.evaluate(evalText))}` });
    } catch (e) {
      print({ kind: 'err', text: `${evalText}: ${(e as Error).message}` });
    }
  };

  // ------------------------------------------------------------ teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
      if (editing || showHelp) return;
      if (e.key === 'F5') { e.preventDefault(); start('run'); return; }
      if (e.key === 'F8' || e.key === 'F10') { e.preventDefault(); start('step'); return; }
      if (e.key === 'F4') { e.preventDefault(); if (selectedId) start('run', selectedId); return; }
      if (e.key === 'F9') { e.preventDefault(); if (selectedId) toggleBreakpoint(selectedId); return; }
      if (e.key === 'F1') { e.preventDefault(); setShowHelp(true); return; }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); return; }
      if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); openFile(); return; }
      if (typing || running) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === 'c') { copySelected(false); return; }
      if (mod && e.key.toLowerCase() === 'x') { copySelected(true); return; }
      if (mod && e.key.toLowerCase() === 'v') { paste(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { deleteSelected(); return; }
      if (e.key === 'Enter' && selectedId) { setEditing({ type: 'node', id: selectedId, isNew: false }); return; }
      if (e.key === 'Escape') { setArmed(null); setSelectedId(null); setSelectedInsert(null); return; }
      const tool = TOOLS.find(t => t.key === e.key);
      if (tool && !mod) chooseTool(tool.kind);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Arrastrar y soltar un archivo .dfd sobre la ventana.
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f && confirmDiscard()) { fileHandle.current = null; openBytes(new Uint8Array(await f.arrayBuffer()), f.name); }
  };

  const editingNode = editing?.type === 'node' ? findNode(activeSub.body, editing.id) : undefined;
  const shownFrame = frames[frameIndex];
  const selectedNode = selectedId ? findNode(activeSub.body, selectedId) : undefined;

  return (
    <div className={`app tema-${theme}`} onDragOver={e => e.preventDefault()} onDrop={onDrop}>
      <header className="toolbar">
        <div className="brand">DFD<span>web</span></div>
        <div className="group">
          <button onClick={newFile} title="Nuevo diagrama">Nuevo</button>
          <button onClick={openFile} title="Abrir (Ctrl+O)">Abrir</button>
          <button onClick={() => save(false)} title="Guardar (Ctrl+S)">Guardar</button>
          <button onClick={() => save(true)} title="Guardar como (Ctrl+Shift+S)">Guardar como</button>
          <select className="examples" value="" onChange={e => {
            const ej = EJEMPLOS[Number(e.target.value)];
            if (ej && confirmDiscard()) { fileHandle.current = null; openBytes(bytesFromBase64(ej.base64), ej.nombre + '.dfd'); }
          }} title="Abrir un ejemplo">
            <option value="">Ejemplos…</option>
            {[...new Set(EJEMPLOS.map(e => e.categoria))].map(cat => (
              <optgroup key={cat} label={cat}>
                {EJEMPLOS.map((e, i) => e.categoria === cat && <option key={i} value={i}>{e.nombre.replace(/_/g, ' ')}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="group">
          <button onClick={undo} disabled={running || !undoStack.current.length} title="Deshacer (Ctrl+Z)">↶</button>
          <button onClick={redo} disabled={running || !redoStack.current.length} title="Rehacer (Ctrl+Y)">↷</button>
          <button onClick={() => copySelected(true)} disabled={running || !selectedId} title="Cortar (Ctrl+X)">Cortar</button>
          <button onClick={() => copySelected(false)} disabled={!selectedId} title="Copiar (Ctrl+C)">Copiar</button>
          <button onClick={paste} disabled={running || !clipboard} title="Pegar (Ctrl+V)">Pegar</button>
          <button onClick={deleteSelected} disabled={running || !selectedId} title="Eliminar (Supr)">Eliminar</button>
        </div>
        <div className="group run">
          <button className="primary" onClick={() => start('run')} disabled={status === 'running'} title="Ejecutar (F5)">▶ {status === 'paused' ? 'Continuar' : 'Ejecutar'}</button>
          <button onClick={() => start('step')} disabled={status === 'running'} title="Paso a paso (F8)">⤵ Paso</button>
          <button onClick={() => selectedId && start('run', selectedId)} disabled={status === 'running' || !selectedId} title="Ejecutar hasta el objeto seleccionado (F4)">⇣ Hasta aquí</button>
          <button onClick={pause} disabled={status !== 'running'} title="Pausar">Pausa</button>
          <button onClick={stop} disabled={!running} title="Detener">Detener</button>
        </div>
        <div className="group right">
          <label className="angles" title="Unidad de los ángulos para SIN, COS, TAN, ASIN, ACOS y ATAN">
            Ángulos
            <select value={degrees ? 'g' : 'r'} onChange={e => setDegrees(e.target.value === 'g')} disabled={running}>
              <option value="r">Radianes</option>
              <option value="g">Grados</option>
            </select>
          </label>
          <label className="angles" title="Aspecto del diagrama">
            Tema
            <select value={theme} onChange={e => setTheme(e.target.value as Theme)}>
              <option value="clasico">Clásico</option>
              <option value="mano">A mano alzada</option>
              <option value="oscuro">Oscuro</option>
              <option value="rosa">Infantil rosa</option>
            </select>
          </label>
          <button onClick={() => setZoom(z => Math.max(0.3, +(z - 0.1).toFixed(1)))} title="Alejar">−</button>
          <button className="zoom" onClick={() => setZoom(1)} title="Restablecer zoom">{Math.round(zoom * 100)}%</button>
          <button onClick={() => setZoom(z => Math.min(2.5, +(z + 0.1).toFixed(1)))} title="Acercar">+</button>
          <button onClick={exportSvg} title="Exportar el diagrama como imagen SVG">Imagen</button>
          <button onClick={() => setShowHelp(true)} title="Ayuda (F1)">Ayuda</button>
        </div>
      </header>

      <div className="main">
        <aside className="palette">
          {TOOLS.map(t => (
            <button key={t.kind} className={armed === t.kind ? 'armed' : ''} disabled={running}
              onClick={() => chooseTool(t.kind)} title={`${KIND_LABEL[t.kind]} (tecla ${t.key})`}>
              <span className={`tool-icon kind-${t.kind}`}>{t.icon}</span>
              <span>{KIND_LABEL[t.kind]}</span>
            </button>
          ))}
          <p className="palette-hint">
            {armed ? `Haga clic en un + del diagrama para insertar: ${KIND_LABEL[armed]}.` : 'Elija un objeto y haga clic en un + del diagrama. Doble clic en un objeto para editarlo.'}
          </p>
        </aside>

        <section className="editor">
          <nav className="tabs">
            {program.subs.map((s, i) => (
              <button key={s.id} className={s.id === activeSub.id ? 'active' : ''} onClick={() => setActiveSubId(s.id)}
                onDoubleClick={() => !running && setEditing({ type: 'sub' })}>
                {i === 0 ? 'Principal' : s.name || 'Sin nombre'}
                {problems.some(p => p.subId === s.id) && <span className="tab-warn" title="Tiene errores">•</span>}
              </button>
            ))}
            <button className="add" onClick={addSub} disabled={running} title="Nuevo subprograma">+ Subprograma</button>
            {!isMain && <button className="del" onClick={deleteSub} disabled={running} title="Eliminar este subprograma">Eliminar subprograma</button>}
          </nav>
          {activeSub.comment && <div className="comment">{activeSub.comment}</div>}
          <div className={`canvas ${theme}`} onClick={() => { setSelectedId(null); setSelectedInsert(null); }}>
            <Diagram ref={svgRef} theme={theme} sub={activeSub} isMain={isMain} zoom={zoom}
              selectedId={selectedId} selectedInsert={selectedInsert} currentId={currentId} errorId={errorId}
              breakpoints={breakpoints} problems={problemMap} armed={!!armed}
              onSelectNode={id => { setSelectedId(id); setSelectedInsert(null); }}
              onEditNode={id => !running && setEditing({ type: 'node', id, isNew: false })}
              onEditSub={() => !running && setEditing({ type: 'sub' })}
              onInsert={onInsertPoint}
              onToggleBreakpoint={toggleBreakpoint} />
          </div>
          <footer className="status">
            <span>{fileName}{dirty ? ' •' : ''}</span>
            {selectedNode && <span>{KIND_LABEL[selectedNode.kind]} seleccionado · Enter editar · Supr eliminar · F9 punto de parada</span>}
            <span className={problems.length ? 'warn' : 'ok'}>
              {problems.length ? `${problems.length} error${problems.length > 1 ? 'es' : ''} de sintaxis` : 'Sin errores de sintaxis'}
            </span>
          </footer>
        </section>

        <aside className="side">
          <div className="console-head">
            <h3>Consola</h3>
            <button onClick={() => setLines([])} disabled={running}>Limpiar</button>
          </div>
          <div className="console" ref={consoleRef}>
            {lines.length === 0 && <p className="placeholder">Pulse ▶ Ejecutar (F5) para correr el diagrama.</p>}
            {lines.map((l, i) => <div key={i} className={`line ${l.kind}`}>{l.text || ' '}</div>)}
            {pendingInput && (
              <form className="input-line" onSubmit={e => { e.preventDefault(); submitInput(); }}>
                <label htmlFor="dfd-input">{pendingInput.label} =</label>
                <input id="dfd-input" ref={inputRef} autoComplete="off" value={inputText} onChange={e => setInputText(e.target.value)} />
                <button type="submit" className="primary">Aceptar</button>
              </form>
            )}
          </div>
          {pendingInput && <p className="hint small">Números: 12.5 · Lógicos: .V. o .F. · Cadenas: con o sin comillas</p>}

          {status === 'paused' && shownFrame && (
            <div className="debugger">
              <h3>Depurador</h3>
              <label>Subprograma
                <select value={frameIndex} onChange={e => setFrameIndex(Number(e.target.value))}>
                  {frames.map((f, i) => <option key={i} value={i}>{i === 0 ? 'Principal' : f.sub.name} (nivel {i})</option>)}
                </select>
              </label>
              <table>
                <thead><tr><th>Variable</th><th>Valor</th><th>Tipo</th></tr></thead>
                <tbody>
                  {describeFrame(shownFrame).map((v, i) => <tr key={i}><td>{v.name}</td><td>{v.value}</td><td>{v.type}</td></tr>)}
                </tbody>
              </table>
              <form className="eval" onSubmit={e => { e.preventDefault(); evaluate(); }}>
                <input placeholder="Evaluar expresión…" value={evalText} onChange={e => setEvalText(e.target.value)} />
                <button type="submit">Evaluar</button>
              </form>
            </div>
          )}
        </aside>
      </div>

      {editingNode && editing?.type === 'node' && (
        <NodeDialog node={editingNode} subNames={program.subs.slice(1).map(s => s.name)}
          onCancel={() => {
            if (editing.isNew) update(d => { const loc = locate(d, editing.id); loc?.list.splice(loc.index, 1); });
            setEditing(null);
          }}
          onSave={n => {
            update(d => { const loc = locate(d, n.id); if (loc) loc.list[loc.index] = n; });
            setEditing(null);
          }} />
      )}
      {editing?.type === 'sub' && (
        <SubDialog sub={activeSub} isMain={isMain} onCancel={() => setEditing(null)}
          onSave={patch => {
            const id = activeSub.id;
            update(d => { Object.assign(d.subs.find(s => s.id === id)!, patch); });
            setEditing(null);
          }} />
      )}
      {showHelp && <Help onClose={() => setShowHelp(false)} />}
    </div>
  );
}

function childCount(n: DfdNode): number {
  if (n.kind === 'if') return n.yes.length + n.no.length;
  if (n.kind === 'while' || n.kind === 'for') return n.body.length;
  return 0;
}

function findOwner(p: Program, id: string): InsertPoint['ref'] | null {
  for (const sub of p.subs) {
    const r = ownerIn(sub.body, id, { owner: sub.id, slot: 'body' });
    if (r) return r;
  }
  return null;
}
function ownerIn(list: DfdNode[], id: string, ref: InsertPoint['ref']): InsertPoint['ref'] | null {
  for (const n of list) {
    if (n.id === id) return ref;
    if (n.kind === 'if') {
      const r = ownerIn(n.yes, id, { owner: n.id, slot: 'yes' }) ?? ownerIn(n.no, id, { owner: n.id, slot: 'no' });
      if (r) return r;
    }
    if (n.kind === 'while' || n.kind === 'for') {
      const r = ownerIn(n.body, id, { owner: n.id, slot: 'body' });
      if (r) return r;
    }
  }
  return null;
}

function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const EXPORT_CSS = `
text { font: 12px Consolas, ui-monospace, monospace; fill: #1f2933; }
.conn { fill: none; stroke: #52606d; stroke-width: 1.5; }
.arrowhead, .joint { fill: #52606d; }
.branch-label { font-weight: bold; fill: #52606d; }
.node path, .terminal rect, .loop-end path { stroke: #3e4c59; stroke-width: 1.5; fill: #fff; }
.terminal rect { fill: #e4e7eb; }
.kind-assign path { fill: #e3f2fd; } .kind-input path { fill: #e8f5e9; } .kind-output path { fill: #fff8e1; }
.kind-if path { fill: #fce4ec; } .kind-while path, .kind-for path { fill: #ede7f6; } .kind-call path { fill: #e0f7fa; }
.node .bars { fill: none; } .bp { fill: #d64545; }
`;

const DARK_EXPORT_CSS = `
text { fill: #e5e7eb; }
.conn { stroke: #94a3b8; } .arrowhead, .joint { fill: #94a3b8; } .branch-label { fill: #94a3b8; }
.node path, .terminal rect, .loop-end path { stroke: #94a3b8; }
.terminal rect { fill: #1f2937; } .loop-end path { fill: #1e293b; }
.kind-assign path { fill: #0c2a47; } .kind-input path { fill: #12331c; } .kind-output path { fill: #3a2f0b; }
.kind-if path { fill: #3d1426; } .kind-while path, .kind-for path { fill: #261a45; } .kind-call path { fill: #083640; }
`;

const PINK_EXPORT_CSS = `
text { font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', 'Segoe UI', sans-serif; font-size: 13px; font-weight: 600; fill: #6b2c5f; }
.conn { stroke: #e879b9; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; } .arrowhead, .joint { fill: #e879b9; }
.branch-label { fill: #c026d3; }
.node path, .terminal rect, .loop-end path { stroke: #d6589f; stroke-width: 2.4; stroke-linejoin: round; }
.terminal rect { fill: #f9a8d4; } .loop-end path { fill: #f5d0fe; }
.kind-assign path { fill: #fce7f3; } .kind-input path { fill: #d1fae5; } .kind-output path { fill: #fef3c7; }
.kind-if path { fill: #e9d5ff; } .kind-while path, .kind-for path { fill: #ddd6fe; } .kind-call path { fill: #cffafe; }
`;
