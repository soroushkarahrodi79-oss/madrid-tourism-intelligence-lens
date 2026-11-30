# Dynamic Network Compare V1 — núcleo analítico A/B

Estado (30-nov-2026): **núcleo puro con pruebas sintéticas**, fusionado en `main` (#250). Sin interfaz, sin integración en `js/app.js`, Command ni panel: el código está en el repositorio público, pero la aplicación no lo usa. Sin datos reales nuevos.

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
| Reconstrucción de intervalos por tramo, **verificada contra el motor** | `computeReach` devuelve `pieces` sin índice de tramo, y sin índice no se puede intersecar A con B. El núcleo repite la aritmética del corte de tramos y exige que reproduzca exactamente las `pieces` y el total del motor; si no, abstiene con `ENGINE_CONTRACT_MISMATCH` |
| No se modifica `network-reach.js` | Instrucción de no pisar el trabajo de Network Reach. Coste: el corte de tramos está escrito dos veces. La guarda lo convierte en un fallo visible, no en una divergencia silenciosa |
| Distancia A→B con la fórmula del motor para instalaciones, comprobada en ambos sentidos | El grafo es no dirigido; si A→B ≠ B→A, abstención |

Alternativa mejor a medio plazo (requiere tocar `network-reach.js`, fuera de este hilo): que `computeReach` devuelva el índice de tramo de cada pieza. Eliminaría la reconstrucción. Es un cambio aditivo que no altera la semántica.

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
| `ENGINE_CONTRACT_MISMATCH` | Los intervalos reconstruidos no reproducen las `pieces` o el total del motor, o A→B ≠ B→A |

### Registro reproducible `network-compare-record/1`

`buildCompareRecord` exige `dataKind`: `REAL_LOCAL` o `SYNTHETIC_TEST`. Incluye consulta, resúmenes, `between`, `network`, instalaciones (id, título, distancia por red de cada lado), diferencias, huellas SHA-256 de grafo e instalaciones, versión del modelo de alcance y de comparación, límites y atribución. `publication_status: "LOCAL_ONLY"`. Sin geometría de red. `verifyCompareRecord` lo recalcula con los mismos archivos y rechaza cualquier cambio de cifras, huellas o versiones.

## 4. Límites

- Hereda todos los de Network Reach (`NETWORK_REACH_V1.md` §1, §4, §5): distancia modelizada, OSM no auditado, coordenadas representativas, sensibilidad a desplazamientos de menos de un metro del origen.
- Solo compara dos puntos del mismo barrio cubierto. Hoy es solo San Isidro, cuyo grafo es público desde el 30-nov-2026 (#251, `data/network/reach/network/`). No compara barrios, categorías ni umbrales distintos.
- El registro combina distancias derivadas de OSM con instalaciones municipales, igual que el dossier de Network Reach: misma incertidumbre jurídica (pregunta 4b de la consulta al LWG, no enviada). El dossier está desactivado en la versión pública de Network Reach; este registro debe seguir `LOCAL_ONLY` mientras esa duda no se resuelva.
- Rendimiento: medido solo en Node sobre una rejilla **sintética** de 66.049 nodos y 131.584 tramos (más tramos que el grafo real), umbral 1000 m: 46–76 ms por comparación además de los dos cálculos de alcance. No se ha medido con el grafo real ni en navegador; no se generaliza a otros dispositivos.

## 5. Validación (`tests/network_compare.test.mjs`)

Todos los grafos e instalaciones son **fixtures sintéticos** con resultado derivado a mano. Caso principal: calle de 300 m con ramal de 100 m en x = 100; A en (50, 0), B en (250, 0), umbral 150 m.

- A alcanza 0–200 por la calle y el ramal entero: 300 m. B alcanza 100–300: 200 m.
- Común 100 m (100–200); solo A 200 m; solo B 100 m; unión 400 m; solapamiento 25 %.
- Diferencia B − A = −100 m; relativa a A = −33,3 %. Intercambiando A y B: +50 %.
- Entre orígenes: 200 m en recta y por red.
- Instalaciones: una común (105 m desde ambos), una solo A, una solo B, una no evaluable (50 m del tramo más cercano).

Además: tramos parciales con solape dentro de un mismo tramo, abstenciones de cada tipo, resultado alterado (guarda del motor), distancia entre orígenes por encima de 1500 m, invariantes sobre 40 pares pseudoaleatorios deterministas en una rejilla sintética (común + exclusivo = total del motor; simetría; red ≥ recta; recuentos iguales a los del motor), registro verificado y alterado, y ausencia de un segundo motor de caminos mínimos.

**Qué no valida:** ningún resultado con el grafo real de San Isidro. Desde #251 el grafo está versionado en `data/network/reach/network/barrio-113-graph.json`, así que la prueba ya puede ejecutarse en CI sin depender de archivos locales. Sigue pendiente y debe hacerse antes de cualquier interfaz.

## 6. Plan mínimo de integración posterior

1. Con el grafo publicado (`data/network/reach/`, verificando su huella contra `SHA256SUMS`): ejecutar en CI comparaciones reales de San Isidro (pares deterministas) y comprobar que `ENGINE_CONTRACT_MISMATCH` no aparece. Como el archivo está en el repositorio, la prueba no necesita `skip`.
2. Opcional, en un PR propio: índice de tramo en las `pieces` de `computeReach` y eliminar la reconstrucción.
3. Vista: segundo origen en `network-reach-view.js`, tres colores (común / solo A / solo B) con leyenda que no ordene los orígenes, y la tabla de este contrato. Exportación del registro desactivada mientras siga la duda 4b.
4. Command: acción tipada «comparar alcance» con vista previa y Ejecutar, como las demás.
5. Documentación: quitar «comparación A/B» de la lista «Fuera de alcance» de `NETWORK_REACH_V1.md` §8 cuando haya interfaz.
