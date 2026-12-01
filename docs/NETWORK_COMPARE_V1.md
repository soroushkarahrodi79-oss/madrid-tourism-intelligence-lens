# Dynamic Network Compare V1 — núcleo analítico A/B

Estado (1-dic-2026): **núcleo puro + interfaz** (T10). El núcleo se fusionó en `main` (#250) y se probó en CI con el grafo publicado de San Isidro (#255, T03); la interfaz vive en la tarjeta de Network Reach como una sección opcional (§7). Sigue sin integración en Command. Sin datos reales nuevos: nada se añadió al repositorio de datos.

> Nota de versión: hasta #255 este documento describía una reconstrucción de los tramos alcanzados dentro de `network-compare.js` y decía que el núcleo no se había probado con el grafo real. Las dos cosas dejaron de ser ciertas con #255; las secciones 2, 4 y 5 están actualizadas.

## 1. Qué responde

Para dos orígenes A y B **en el mismo grafo, con el mismo método, la misma categoría de instalaciones y el mismo umbral de distancia**:

- longitud de red alcanzable desde A y desde B (la del motor de Network Reach, sin recalcular);
- longitud alcanzable por ambos, solo por A y solo por B, y su unión;
- distancia entre A y B en línea recta y por red;
- instalaciones alcanzables por red desde ambos, solo desde A, solo desde B, y las no evaluables;
- diferencias absolutas, y relativas solo donde son interpretables;
- abstención explícita si cualquiera de los dos resultados no es evaluable.

No responde cuál de los dos puntos es «mejor». Más red alcanzable describe la red mapeada de OpenStreetMap; no mide calidad urbana ni accesibilidad para personas. No hay índice compuesto.

## 2. Decisión arquitectónica

| Decisión | Motivo |
|---|---|
| Módulo nuevo `js/network-compare.js`, puro (sin DOM, Leaflet, red ni reloj) | Mismo patrón que `network-reach.js`; se prueba en Node; no toca archivos que trabaja otro hilo |
| Cada origen pasa por `reachFrom` / `computeReach` de `network-reach.js` | Un solo motor: mismo enganche a 30 m, misma componente principal, mismo Dijkstra, mismas abstenciones |
| Las `pieces` del motor llevan tramo e intervalo: `[x1, y1, x2, y2, edge, lo, hi]` | Sin índice de tramo no se puede intersecar A con B. Cambio aditivo en `computeReach` (#255): la vista solo lee los cuatro primeros valores y el dossier solo cuenta piezas. **No cambia ninguna distancia**: la huella SHA-256 de 7.953 resultados reales (2.651 portales × 100, 400 y 1000 m: estado, resumen, instalaciones, vector de distancias y geometría) es idéntica antes y después |
| El corte de tramos existe una sola vez, en `network-reach.js` | Hasta #255 el núcleo repetía esa aritmética y exigía que reprodujera la del motor. Ahora lee los intervalos de las `pieces`. En 600 pares reales, la salida completa es idéntica a la de la versión anterior |
| Guarda `ENGINE_CONTRACT_MISMATCH` sobre la coherencia interna de las `pieces` | Abstiene si una pieza no trae tramo (motor anterior), el tramo o el intervalo están fuera de rango, los intervalos de un tramo se solapan o desordenan, las coordenadas no son las del intervalo declarado o la suma no da el total del motor. 0 falsas alarmas sobre 7.908 resultados reales evaluables. Límite en §4 |
| Distancia A→B con la fórmula del motor para instalaciones, comprobada en ambos sentidos | El grafo es no dirigido; si A→B ≠ B→A, abstención |

La alternativa que este documento proponía (índice de tramo en las `pieces`) es la que se aplicó en #255.

## 3. Contrato

### Entrada

```js
compareReachFrom(context, { a: { lon, lat }, b: { lon, lat } }, maxM)   // contexto de Network Reach
compareReachResults(graph, resultA, resultB)                              // dos resultados ya calculados
```

`context` es el mismo que usa `reachFrom`: `{ graph, facilities, area, fingerprints, sources }`. Un único contexto garantiza mismo grafo y misma categoría; un único `maxM`, mismo umbral.

### Salida (`status: "OK"`)

| Campo | Contenido |
|---|---|
| `query` | `a`, `b` (lon/lat a 7 decimales, como `reachFrom`), `max_m` |
| `origins.a/b.summary` | Resumen del motor, sin cambios |
| `between` | `straight_m`, `network_m` (`null` si supera 1500 m), `network_beyond_limit`, `search_limit_m` |
| `network` | `reached_a_m`, `reached_b_m`, `shared_m`, `only_a_m`, `only_b_m`, `union_m`, `shared_share_of_union_pct` |
| `facilities` | `shared`, `only_a`, `only_b`, `not_evaluable` (con distancias por red de cada lado) y `counts` |
| `differences` | `reached_length_b_minus_a_m`, `reached_length_relative_to_a_pct` (`null` si A = 0), `facilities_by_network_b_minus_a` |
| `pieces` | Geometría `shared` / `only_a` / `only_b` en EPSG:25830 para una vista futura. **No sale en el registro** |

Reglas de interpretación:

- «Alcanzable por red» = clase `IN_BOTH` del motor (distancia por red ≤ umbral). Una instalación sin tramo a 30 m es `not_evaluable`, nunca «no alcanzable».
- La diferencia relativa usa A como base: si se intercambian A y B, cambia. Se documenta en lugar de esconderlo.
- Para instalaciones solo hay diferencia absoluta: con recuentos pequeños, un porcentaje no es interpretable.
- `shared_share_of_union_pct` es un solapamiento descriptivo de dos longitudes, no una puntuación.

### Abstenciones (`status: "ABSTAIN"`, sin cifras)

| Razón | Cuándo |
|---|---|
| `ORIGIN_A_NOT_EVALUABLE` / `ORIGIN_B_NOT_EVALUABLE` | El motor devuelve `OUTSIDE_AREA`, `OUT_OF_RANGE`, `NOT_SNAPPED` o `DISCONNECTED` para ese origen (se conserva en `origins.x.status`) |
| `IDENTICAL_ORIGINS` | A y B son el mismo punto tras el redondeo |
| `DIFFERENT_DISTANCE` | Dos resultados calculados con umbrales distintos |
| `ENGINE_CONTRACT_MISMATCH` | Las `pieces` de un origen no son coherentes (ver §2) o A→B ≠ B→A |

### Registro reproducible `network-compare-record/1`

`buildCompareRecord` exige `dataKind`: `REAL_LOCAL` o `SYNTHETIC_TEST`. Incluye consulta, resúmenes, `between`, `network`, instalaciones (id, título, distancia por red de cada lado), diferencias, huellas SHA-256 de grafo e instalaciones, versión del modelo de alcance y de comparación, límites y atribución. `publication_status: "LOCAL_ONLY"`. Sin geometría de red. `verifyCompareRecord` lo recalcula con los mismos archivos y rechaza cualquier cambio de cifras, huellas o versiones.

## 4. Límites

- Hereda todos los de Network Reach (`NETWORK_REACH_V1.md` §1, §4, §5): distancia modelizada, OSM no auditado, coordenadas representativas, sensibilidad a desplazamientos de menos de un metro del origen.
- Solo compara dos puntos del mismo barrio cubierto. Hoy es solo San Isidro, cuyo grafo es público desde el 30-nov-2026 (#251, `data/network/reach/network/`). No compara barrios, categorías ni umbrales distintos.
- El registro combina distancias derivadas de OSM con instalaciones municipales, igual que el dossier de Network Reach: misma incertidumbre jurídica (pregunta 4b de la consulta al LWG, no enviada). El dossier está desactivado en la versión pública de Network Reach; este registro debe seguir `LOCAL_ONLY` mientras esa duda no se resuelva.
- **La guarda vigila menos que antes de #255.** Al recalcular los tramos desde el vector `distances`, la versión anterior detectaba también un vector de distancias alterado. Ahora solo comprueba la coherencia interna de las `pieces`; un `distances` alterado solo lo detecta la comprobación A→B = B→A (si afecta a esa distancia). Es el coste de no duplicar el corte: la divergencia entre dos implementaciones, que era lo que la guarda protegía, ya no puede darse.
- Rendimiento, **con el grafo real y solo en Node** (v22.23.5, contenedor de desarrollo, 30-nov-2026; no se generaliza a navegador ni a otros dispositivos): `compareReachFrom` completo (dos cálculos de alcance + comparación), mediana 13,4 ms, p95 24,6 ms, máx. 59,9 ms en los 200 pares de la prueba. Medido aparte en el mismo entorno: dos alcances, mediana 11,1 ms; comparación sola, mediana 1,4 ms (p95 6,5). La prueba imprime estas cifras como diagnóstico en cada ejecución, sin aserción de tiempo. La medición anterior sobre una rejilla sintética (46–76 ms por comparación) queda sustituida.

## 5. Validación (`tests/network_compare.test.mjs`)

Salvo la última prueba, todos los grafos e instalaciones son **fixtures sintéticos** con resultado derivado a mano. Caso principal: calle de 300 m con ramal de 100 m en x = 100; A en (50, 0), B en (250, 0), umbral 150 m.

- A alcanza 0–200 por la calle y el ramal entero: 300 m. B alcanza 100–300: 200 m.
- Común 100 m (100–200); solo A 200 m; solo B 100 m; unión 400 m; solapamiento 25 %.
- Diferencia B − A = −100 m; relativa a A = −33,3 %. Intercambiando A y B: +50 %.
- Entre orígenes: 200 m en recta y por red.
- Instalaciones: una común (105 m desde ambos), una solo A, una solo B, una no evaluable (50 m del tramo más cercano).

Además: tramos parciales con solape dentro de un mismo tramo, abstenciones de cada tipo, resultado alterado o de un motor sin índice de tramo (guarda del motor: coordenada movida, tramo o intervalo cambiado, intervalo invertido o repetido, pieza ausente, total alterado), ausencia de un segundo corte de tramos, distancia entre orígenes por encima de 1500 m, invariantes sobre 40 pares pseudoaleatorios deterministas en una rejilla sintética (común + exclusivo = total del motor; simetría; red ≥ recta; recuentos iguales a los del motor), registro verificado y alterado, y ausencia de un segundo motor de caminos mínimos.

**Con el grafo publicado** (sin `skip`, en CI Linux y Windows): huella del grafo y de las instalaciones contra `manifest.json` y `SHA256SUMS`; 200 pares deterministas (semilla fija) de portales del piloto, umbral 100–1000 m, **todos por la entrada pública `compareReachFrom`** y otra vez con A y B intercambiados. Resultado: 196 pares comparados, 4 abstenciones `ORIGIN_*_NOT_EVALUABLE` (portales sin tramo a 30 m), 0 `ENGINE_CONTRACT_MISMATCH`. Se cumplen común + exclusivo = total del motor, unión, simetría, A→B = B→A, red ≥ recta y recuentos de instalaciones iguales a los del motor. En 10 pares se comprueba además que `compareReachResults` sobre los resultados del motor da lo mismo. En `tests/network_reach.test.mjs`, la prueba de los 2.651 portales mantiene sus cifras (2.636 comparados, 0 discrepancias de estado, peor diferencia 0,035 m) y comprueba que las etiquetas de tramo suman el total de cada resultado.

**Qué no valida:** que las cifras sean correctas como descripción de San Isidro más allá de lo que ya valida Network Reach (las invariantes no dicen nada de la calidad de OSM); rendimiento en navegador; comparaciones fuera de San Isidro.

## 6. Plan mínimo de integración posterior

1. ~~Con el grafo publicado: comparaciones reales en CI sin `ENGINE_CONTRACT_MISMATCH`.~~ Hecho en #255 (§5).
2. ~~Índice de tramo en las `pieces` de `computeReach` y eliminar la reconstrucción.~~ Hecho en #255 (§2).
3. ~~Vista: segundo origen en `network-reach-view.js`, tres colores (común / solo A / solo B) con leyenda que no ordene los orígenes, y la tabla de este contrato. Exportación del registro desactivada mientras siga la duda 4b.~~ Hecho en T10 (§7).
4. Command: acción tipada «comparar alcance» con vista previa y Ejecutar, como las demás.
5. ~~Documentación: quitar «comparación A/B» de la lista «Fuera de alcance» de `NETWORK_REACH_V1.md` §8 cuando haya interfaz.~~ Hecho en T10.

---

## 7. La interfaz (T10)

Vive en la tarjeta de Network Reach (`js/network-reach-view.js`), no en una tarjeta propia, porque compara dos puntos del mismo ámbito con el mismo motor.

| Decisión | Motivo |
|---|---|
| Sección opcional, apagada por defecto («Comparar dos puntos (A y B)») | Quien no la pide ve la tarjeta de un punto tal como estaba. Evita que una tarjeta ya larga crezca para todo el mundo |
| Tres estados con color **y** patrón de trazo: común gris continuo, solo A azul de trazo largo, solo B naranja de trazo corto | El color no puede ser el único portador del significado; es la misma regla que ya siguen los símbolos de instalaciones (forma + relleno). El gris neutro para lo común evita sugerir que un origen gana |
| Marcadores con letra A y B mientras se compara | Un resultado de dos puntos que no dice cuál es cuál en el mapa no se puede leer. La letra es etiqueta, no orden |
| Las instalaciones **no** se marcan en el mapa en la comparación | El núcleo no devuelve su geometría por grupo; dibujarlas exigiría recomponerla en la vista, que es justo lo que §2 prohíbe. Se listan con su distancia desde cada punto |
| La única entrada es `compareReachFrom` | Un solo contexto y un solo umbral por construcción; la vista no calcula nada |
| Mover A o B, o cambiar la distancia, borra el resultado | Una cifra pertenece a un par exacto |
| Exportación del registro **desactivada en los dos modos**, también en local | §6.3 la condicionaba a la duda 4b de la consulta al LWG, que sigue sin enviarse. No hay botón ni objeto global del que sacarla |
| Las abstenciones muestran la razón de la comparación **y** la del motor para ese origen | «No evaluable» sin el motivo del motor se lee como «no hay acceso», que es justo lo que el motor no dice |

**Rendimiento, medido en Chromium con el grafo publicado** (contenedor de desarrollo, 1-dic-2026, 15 ejecuciones por caso; no se generaliza a otros dispositivos): comparación completa (dos alcances + comparación) mediana 10,3 ms y p95 72,5 ms a 1366×900; mediana 11,1 ms y p95 76,1 ms a 390×844. Un alcance solo: mediana 4,7 ms / 6,0 ms. La banda de sensibilidad añade mediana 6,6 ms / 6,1 ms. La primera carga del grafo (1,8 MB) sigue siendo el coste dominante. Es la primera medición en navegador de este código: la de §4 era solo de Node.

**Lo que la interfaz no valida:** que las cifras describan bien San Isidro (eso no lo dice ninguna prueba de interfaz), el rendimiento fuera de este contenedor, ni el uso por personas reales (#153 sigue abierto).

**Prueba:** `browser-tests/network-compare.browser.mjs`, con redes sintéticas servidas por interceptación: la sección es opcional; las cifras en pantalla son exactamente las del núcleo puro llamado desde Node con el mismo contexto; los tres estados tienen geometría y la leyenda lleva tres trazos distintos, dos con patrón; no hay palabras de veredicto; la exportación está declarada desactivada en los dos modos; las abstenciones no enseñan ninguna cifra; y la tarjeta cabe a 390×844 y 360×640 sin desbordamiento lateral.
