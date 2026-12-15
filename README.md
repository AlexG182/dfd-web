# DFD web

Reescritura moderna de **FreeDFD 1.1**, el editor e intérprete de diagramas de flujo para
aprender a programar. Funciona en cualquier navegador (Windows, Mac, Linux, Chromebook,
tabletas) y abre y guarda los mismos archivos `.dfd` del programa original.

## Usarlo

En línea: **https://alexg182.github.io/dfd-web/**

Sin internet: abra **`DFD web.html`** con doble clic. Es un único archivo, sin instalación.

- Editor visual: insertar, editar, cortar, copiar, pegar, deshacer y rehacer.
- Ejecución con consola, lecturas en línea y mensajes de error que señalan el objeto.
- Depurador: paso a paso (F8), ejecutar hasta (F4), puntos de parada (F9), variables y
  evaluación de expresiones.
- Revisión de sintaxis en vivo, subprogramas con recursión, ángulos en radianes o grados.
- Cuatro temas: clásico, oscuro, infantil rosa y «a mano alzada» (trazos a pulso, relleno rayado, letra manuscrita y papel de cuaderno).
- Exporta el diagrama como imagen SVG. Incluye los 21 ejemplos de FreeDFD.
- Ayuda integrada (F1).

En Chrome y Edge, Guardar escribe directamente sobre el archivo abierto. En otros
navegadores, Guardar descarga el archivo.

## Desarrollo

Requiere Node.js 20 o superior.

```
npm install
npm run dev        # servidor de desarrollo (abre /app.html)
npm test           # pruebas del formato y del intérprete
npm run build      # compila y actualiza index.html y DFD web.html
```

`index.html` y `DFD web.html` son la app compilada en un solo archivo: no se editan a mano.
El código fuente de la página está en `app.html` y `src/`. GitHub Pages publica `index.html`
desde la rama `main`, así que después de `npm run build` basta con hacer commit y push.

Estructura:

- `src/core/format.ts`: lectura y escritura de `.dfd` (ver `docs/formato-dfd.md`).
- `src/core/expr.ts`: analizador de expresiones.
- `src/core/interp.ts`: intérprete y depurador.
- `src/ui/`: dibujo del diagrama, diálogos y ayuda. `src/App.tsx`: la aplicación.
- `ejemplos/`: los ejemplos originales; `node gen-ejemplos.mjs` los embebe en la app.

## Licencia

GPL v2 o posterior, igual que FreeDFD. FreeDFD es obra de Nelson Castillo Izquierdo,
Eduardo Daza Castillo y Fabián Cárdenas Varela.
