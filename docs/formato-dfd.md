# Formato de archivo `.dfd` (FreeDFD 1.1)

Documentado a partir de los 21 ejemplos que trae FreeDFD 1.1 RC4. DFD web lee y vuelve
a escribir los 21 byte por byte idénticos (ver `src/core/__tests__/core.test.ts`).

## Codificación

- Texto en Windows-1252, líneas terminadas en CRLF.
- Empieza con 8 bytes fijos: `04 20 44 66 64 20 02 08` (" Dfd" con prefijos binarios),
  seguidos de la línea `(c)`.
- Después todo son **números** (una línea cada uno) y **cadenas**.
- Una **cadena** es una línea con su longitud en bytes y luego el texto (que puede contener
  cualquier carácter), seguido de CRLF.
- Una **lista de cadenas** es un número `n` seguido de `n` cadenas. En la práctica `n` es 0
  (texto vacío) o 1.

## Estructura

```
(c)
1                      versión (siempre 1)
1                      (siempre 1)
N                      número de subprogramas, contando el principal
0  <lista: comentario> objeto Inicio del programa principal
   ...objetos...
1                      Fin del programa principal
-- repetido N-1 veces:
2  <lista: nombre> <lista: parámetros> <lista: comentario>
   ...objetos...
3                      Retornar
```

## Objetos

| Código | Objeto | Contenido |
|---|---|---|
| 4 | Salida | `<lista: expresiones separadas por comas>` |
| 5 | Lectura | `<lista: variables separadas por comas>` |
| 6 | Asignación | `k` y luego `k` pares de cadenas `variable`, `expresión` (no listas) |
| 7 | Decisión | `lado`, `<lista: condición>`, objetos, `13`, objetos, `13` |
| 8 | Ciclo Para | `<lista: variable> <lista: inicio> <lista: fin> <lista: incremento>`, objetos, `10` |
| 9 | Ciclo Mientras | `<lista: condición>`, objetos, `11` |
| 12 | Llamada | `<lista: nombre> <lista: argumentos>` |

En la decisión, `lado = 0` significa que la primera rama guardada es la del **No** y la
segunda la del **Sí**; `lado = 1` es al revés. DFD web lo usa para dibujar la rama del Sí
a la izquierda (1) o a la derecha (0).

## Ejemplo

`Ejemplos/Funciones/substring.dfd`, con `|` en lugar de cada CRLF:

```
(c)|1|1|1|0|1|20|Ejemplo de substring|6|1|3|Var|28|Substring('Algoritmo' ,1,4 )|4|1|3|Var|1
```

- `1|1|1`: versión, constante, un solo subprograma.
- `0|1|20|Ejemplo de substring`: Inicio con su comentario.
- `6|1|3|Var|28|Substring(...)`: asignación de un par, `Var ← Substring('Algoritmo',1,4)`.
- `4|1|3|Var`: salida de `Var`.
- `1`: Fin.

## Semántica del lenguaje deducida de los ejemplos

- Variables sin declarar, sin distinguir mayúsculas.
- Los arreglos se crean al asignar una posición. Las posiciones sin asignar valen 0
  (los ejemplos `Union` y `OrdenarMatriz` leen la posición 0 sin haberla asignado).
- Índices enteros de 0 a 65535.
- En un ciclo Para, el contador se puede cambiar dentro del cuerpo para salir antes
  (los ejemplos `8_Reinas` y `Caballo` lo hacen).
- Los parámetros que reciben una variable o un arreglo completo son por referencia;
  las expresiones son por valor.
