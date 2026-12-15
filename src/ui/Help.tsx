export function Help({ onClose }: { onClose(): void }) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose} onKeyDown={e => e.key === 'Escape' && onClose()}>
      <div className="modal help" onMouseDown={e => e.stopPropagation()} tabIndex={-1} ref={el => el?.focus()}>
        <button className="close icon" onClick={onClose} aria-label="Cerrar">✕</button>
        <h2>Ayuda de DFD web</h2>

        <h3>Cómo se usa</h3>
        <ol>
          <li>Elija un objeto en la barra de la izquierda (o pulse las teclas 1 a 7).</li>
          <li>Haga clic en uno de los <b>+</b> del diagrama para insertarlo. Si hay un objeto seleccionado, el nuevo se inserta debajo.</li>
          <li>Escriba su contenido y pulse Aceptar. Doble clic (o Enter) para volver a editarlo.</li>
          <li>Pulse <b>▶ Ejecutar</b> (F5). Las lecturas se responden en la consola de la derecha.</li>
        </ol>
        <p>Los diagramas se guardan en el mismo formato <code>.dfd</code> de FreeDFD 1.1, así que puede abrir los archivos de siempre. También puede arrastrar un archivo a la ventana. El trabajo se guarda solo en el navegador por si se cierra la página.</p>

        <h3>Objetos</h3>
        <table>
          <tbody>
            <tr><td>Asignación</td><td><code>X ← X + 1</code>. Puede tener varias líneas.</td></tr>
            <tr><td>Lectura</td><td>Pide valores por teclado: <code>N, Nombre, V(i)</code></td></tr>
            <tr><td>Salida</td><td>Muestra expresiones separadas por comas: <code>'Total: ', T</code></td></tr>
            <tr><td>Decisión</td><td>Sigue la rama «Sí» o «No» según la condición.</td></tr>
            <tr><td>Ciclo Mientras</td><td>Repite mientras la condición sea verdadera.</td></tr>
            <tr><td>Ciclo Para</td><td>Variable, valor inicial, valor final e incremento.</td></tr>
            <tr><td>Llamada</td><td>Ejecuta un subprograma: <code>Factorial(R, N)</code></td></tr>
          </tbody>
        </table>

        <h3>Datos</h3>
        <ul>
          <li><b>Real</b>: <code>12</code>, <code>-3.5</code>, <code>1E6</code></li>
          <li><b>Cadena</b>: entre comillas simples, <code>'Hola'</code>. Se unen con <code>+</code>.</li>
          <li><b>Lógico</b>: <code>.V.</code> (verdadero) y <code>.F.</code> (falso).</li>
          <li><b>Arreglos</b>: se crean al asignar, <code>V(3) ← 10</code> o <code>M(i, j) ← 0</code>. Las posiciones sin asignar valen 0.</li>
          <li>Las variables no se declaran y no distinguen mayúsculas de minúsculas.</li>
        </ul>

        <h3>Operadores</h3>
        <p>De mayor a menor prioridad:</p>
        <ul>
          <li><code>^</code> potencia</li>
          <li><code>*</code> <code>/</code> <code>MOD</code></li>
          <li><code>+</code> <code>-</code></li>
          <li><code>=</code> <code>!=</code> <code>&lt;</code> <code>&gt;</code> <code>&lt;=</code> <code>&gt;=</code></li>
          <li><code>NOT</code>, luego <code>AND</code> <code>NAND</code>, luego <code>OR</code> <code>NOR</code> <code>XOR</code> <code>XNOR</code></li>
        </ul>

        <h3>Funciones</h3>
        <table>
          <tbody>
            <tr><td><code>SIN COS TAN ASIN ACOS ATAN</code></td><td>Trigonométricas (radianes o grados, según la opción Ángulos)</td></tr>
            <tr><td><code>SINH COSH TANH</code></td><td>Hiperbólicas</td></tr>
            <tr><td><code>LN(x)</code>, <code>LOG(x)</code>, <code>EXP(x)</code></td><td>Logaritmo natural, logaritmo en base 10, e<sup>x</sup></td></tr>
            <tr><td><code>SQRT(x)</code>, <code>ABS(x)</code></td><td>Raíz cuadrada, valor absoluto</td></tr>
            <tr><td><code>TRUNC(x)</code>, <code>ROUND(x)</code></td><td>Parte entera, redondeo</td></tr>
            <tr><td><code>RANDOM(n)</code></td><td>Entero al azar entre 0 y n−1</td></tr>
            <tr><td><code>LEN(c)</code></td><td>Longitud de una cadena</td></tr>
            <tr><td><code>SUBSTRING(c, i, n)</code></td><td>n caracteres de c desde la posición i (desde 1)</td></tr>
          </tbody>
        </table>

        <h3>Subprogramas</h3>
        <p>Use <b>+ Subprograma</b>, póngale nombre y parámetros. Cuando el argumento de una llamada es una variable (o un arreglo completo) se pasa por referencia: lo que el subprograma cambie se ve en quien lo llamó. Las expresiones se pasan por valor. La recursión está permitida.</p>

        <h3>Depuración</h3>
        <table>
          <tbody>
            <tr><td>F5</td><td>Ejecutar / continuar</td></tr>
            <tr><td>F8</td><td>Paso a paso: se detiene en cada objeto y muestra las variables</td></tr>
            <tr><td>F4</td><td>Ejecutar hasta el objeto seleccionado</td></tr>
            <tr><td>F9</td><td>Poner o quitar un punto de parada en el objeto seleccionado</td></tr>
            <tr><td>Evaluar</td><td>Mientras está en pausa, calcula cualquier expresión con los valores actuales</td></tr>
          </tbody>
        </table>

        <h3>Atajos de edición</h3>
        <p>Ctrl+Z deshacer · Ctrl+Y rehacer · Ctrl+C / Ctrl+X / Ctrl+V copiar, cortar y pegar · Supr eliminar · Ctrl+S guardar · Ctrl+O abrir · Esc cancelar.</p>

        <p className="credits">DFD web es una reescritura libre (GPL) de FreeDFD 1.1, de Nelson Castillo, Eduardo Daza y Fabián Cárdenas. Los ejemplos incluidos son los de FreeDFD.</p>
      </div>
    </div>
  );
}
