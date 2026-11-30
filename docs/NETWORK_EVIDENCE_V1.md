# Network Evidence V1 — Brecha de proximidad

**Estado: Fase 1C, vista pública agregada activada** (#245, fusionada y desplegada el 30-nov-2026). Estado general del proyecto: [`STATUS.md`](STATUS.md).
El artefacto por portal **no está publicado** (ver Licencias). La Fase 1A partió de `origin/main` @ `399103b` y del barrio **113 San Isidro** (Carabanchel), no Embajadores.

## 1. Qué responde

> ¿Qué portales oficiales están a ≤ X m de una instalación deportiva básica municipal (IDB)
> en línea recta, pero no por la red peatonal modelizada? ¿Hasta qué punto es estable esa
> conclusión?

Umbrales: 300, 500 y 800 m, inclusivos (≤). **Solo 500 m coincide en valor** con el umbral del
indicador municipal `I.Gn.2.1.2` para «equipamientos deportivos de uso público». Este resultado
**no es ese indicador**:

- el indicador cuenta residentes (Padrón) y este resultado cuenta portales;
- el indicador incluye equipamientos deportivos de uso público de cualquier tipo y aquí solo se usan las IDB;
- el indicador prescribe un *buffer* y aquí se añade la distancia por red.

La auditoría del indicador sigue en **HOLD** (`research/network_accessibility_pilot/MUNICIPAL_INDICATOR_AUDIT.md`).
300 y 800 m son umbrales de sensibilidad del piloto, no estándares municipales.

## 2. Cómo usarlo en local

```
PILOT_CACHE=<caché del piloto> python scripts/build_network_evidence.py   # pyproj 3.7.2 + shapely 2.1.2
python -m http.server 8931 --bind 127.0.0.1
http://127.0.0.1:8931/?v=1&m=PLACE&lg=es&networkEvidence=1
```

Uso en la interfaz:

1. En el rail, abre «Evidencia de investigación» y activa «Evidencia de red».
2. Elige el umbral en la tarjeta.
3. Selecciona un portal en el mapa o en la lista de brechas.
4. Pulsa «Exportar evidencia».

Para verificar un export: `node scripts/network_dossier_verify.mjs <dossier.json>`.
Para comprobar la reproducibilidad: `python scripts/build_network_evidence.py --verify`, que reconstruye el artefacto y compara su SHA-256.

**Staging por portal:** exige un host *loopback* o de LAN privada **y** `?networkEvidence=1` (mismo predicado que P0-a). Sin ambos, la vista usa exclusivamente el resumen agregado; en producción nunca solicita el artefacto local.

## 3. Arquitectura

| Pieza | Archivo | Papel |
|---|---|---|
| Builder offline | `scripts/build_network_evidence.py` | Reutiliza `run_pilot.measure` y sus 7 variantes sobre los bytes cacheados del piloto. Añade clase por umbral, robustez, libro de denominadores e indicios. Se detiene si no reproduce el piloto publicado |
| Modelo puro | `js/network-evidence.js` | Valida el artefacto (falla cerrado), recalcula los recuentos desde los portales, describe un portal, construye y verifica el dossier |
| Vista | `js/network-evidence-view.js` | Entrada en el rail, tarjeta flotante, capa temática agregada y export. El inspector por portal solo se usa en staging local |
| Manifiesto (commiteado) | `data/network/manifest.json` | Identidades, huella SHA-256 y estado de publicación. **Sin valores derivados de OSM** |
| Artefacto (local) | `data/network/local/barrio-113-idb.json` | Un registro por portal. En `.gitignore`: nunca se commitea ni se despliega |

La tarjeta, el mapa, la lista y el dossier leen **una sola derivación** (`summarize`), así que no pueden discrepar entre sí.
La vista comprueba la huella del artefacto contra el manifiesto y se abstiene si no coincide.

## 4. Modelo analítico

| Concepto | Definición |
|---|---|
| Proximidad euclídea | Distancia plana en EPSG:25830 (m) entre la coordenada publicada del portal y el punto de acceso IDB más cercano (coordenada publicada), sobre el mismo conjunto de IDB que la red |
| Distancia por red | Camino mínimo sobre la red OSM modelizada (ejes de calle + vías peatonales; reglas del piloto) más los conectores rectos de ajuste (≤30 m) en ambos extremos. **No es tiempo de viaje** |
| `IN_BOTH` | Dentro del umbral por recta y por red |
| `GAP` (brecha) | Dentro por recta, fuera por red. Solo se asigna a orígenes evaluables |
| `OUTSIDE` | Fuera por recta y, por tanto, también por red (la red nunca es más corta) |
| `NOT_EVALUABLE` | Sin tramo a ≤30 m, o ajustado pero sin ruta a ninguna IDB en el componente principal. **No es «fuera» ni «sin acceso»**: es abstención |
| `ROBUST` / `SENSITIVE` | Robusta si la clase se repite en todas las variantes válidas (`no_steps`, `permissive_access`, `snap_50m`, `facility_buffer_500m`, las que cumplen A1 y A3). Si una variante cambia la clase o no mide el portal, es sensible. **La estabilidad entre modelos no es exactitud empírica** |
| Indicio (hipótesis) | Geométrico: la recta cruza a nivel una vía `motorway`/`trunk` excluida de la red. Calculado: la clase cambia al ignorar restricciones de acceso o al excluir escaleras |

**Corrección del indicio durante el desarrollo.** Un primer indicio de «vía con acceso restringido» señalaba 220 brechas a 500 m cruzando «Calle del Tercio».
Esa vía es una calzada con `foot=no` + `sidewalk=both` y aceras mapeadas aparte, es decir, una convención de etiquetado, no una barrera física.
Además, la variante `permissive_access` mantiene la brecha en esos portales. El indicio se eliminó.
Hoy ninguna brecha a 500 m tiene indicio geométrico; 5 dependen de las restricciones de acceso.
El extracto no contiene ferrocarriles, ríos, vallas ni recintos, así que la explicación de barreras está **limitada por los datos**.

## 5. Denominadores (libro de orígenes)

`total = no_ajustados + ajustados` y `ajustados = no_alcanzables + medidos`.
El builder (`check_ledger`) y el modelo JS (`validateArtifact`) fallan si no se cumple.

| Variante | Total | No ajustados | Ajustados | No alcanzables | Medidos | Válida |
|---|---:|---:|---:|---:|---:|---|
| baseline | 2 651 | 9 | 2 642 | 6 | 2 636 (99,43 %) | sí |
| strict_pedestrian | 2 651 | 1 754 | 897 (33,84 %) | 265 | **632 (23,84 %)** | no (A1) |
| snap_15m | 2 651 | 148 | 2 503 (94,42 %) | 6 | 2 497 | no (A1) |
| no_steps / permissive_access / snap_50m / facility_buffer_500m | 2 651 | 10 / 5 / 1 / 9 | — | 7 / 3 / 6 / 6 | 2 634 / 2 643 / 2 644 / 2 636 | sí |

El 23,84 % son los **portales medidos** con la red estrictamente peatonal: 632 de 2 651.
Los 897 que sí se ajustan (33,84 %) incluyen 265 sin ruta a ninguna IDB.
Esa cifra no describe la cobertura de aceras. Un test (`test_ledger_rejects_a_population_that_does_not_add_up`) impide tratar los 897 como medidos.

## 6. Resultados (San Isidro, IDB; red OSM `2026-11-16T17:20:19Z`)

| Umbral | Evaluables / total | Dentro por recta | Dentro por ambos | Brecha (robusta · sensible) | Fuera | No evaluables |
|---:|---:|---:|---:|---:|---:|---:|
| 300 m | 2 636 / 2 651 | 1 737 | 1 123 | **614** (613 · 1) | 899 | 15 |
| 500 m | 2 636 / 2 651 | 2 374 | 1 909 | **465** (460 · 5) | 262 | 15 |
| 800 m | 2 636 / 2 651 | 2 636 | 2 510 | **126** (122 · 4) | 0 | 15 |

Las cifras de brecha, dentro por recta y dentro por ambos reproducen **exactamente** el piloto publicado (#190).
Robustez e indicios son nuevos.

**Límites:** un barrio y una categoría; la red usa ejes de calle (OSM mapea pocas aceras aquí); los destinos son coordenadas publicadas, no entradas verificadas; no hay verificación de campo; no mide tiempo, pendiente, movilidad reducida ni horarios.
Ningún resultado se extiende a Madrid.

## 7. Estado de validación (distinto por dimensión)

| Dimensión | Estado |
|---|---|
| Corrección computacional | Probada: 26 tests del piloto (forma cerrada, invariantes) + 14 tests del builder + 7 del modelo JS + 6 de navegador |
| Validación topológica | Parcial: A1–A3 se cumplen; no hay comprobación de campo de enlaces |
| Adecuación metodológica | **MODIFY** (veredicto del piloto, sin cambios) |
| Calidad de los datos | Sin auditar fuera de este ámbito; IDB sin *source gate* (auditada, no adoptada) |
| Afirmaciones territoriales | Limitadas a San Isidro × IDB |
| Preparación para publicación | **Bloqueada** (ver Licencias) |

## 8. IDB (D3), verificación

| Aspecto | Hallazgo |
|---|---|
| Definición oficial | Instalaciones municipales «normalmente de uso libre y para la práctica de un deporte», distintas de los polideportivos (conjunto 200186) |
| Fuente / fecha | datos.madrid.es 200215, recurso JSON con `Last-Modified` del 15-nov-2026, recuperado el 16-nov-2026, SHA-256 `92c0366b…` |
| Licencia | CC BY 4.0 (CKAN `cc-by`) |
| Identificadores | `id` por fila. **Corregido en 1B** (`data/network/idb_source_review.json`): 606 filas con 606 id, títulos y fichas únicos; solo 16 pares comparten coordenada. Una fila es un registro de instalación con nombre, no una subinstalación de un mismo recinto (el catálogo habla de ~475 instalaciones; la diferencia no está explicada). Las filas con la misma coordenada se agrupan en un punto de acceso: 38 en el entorno de 1 000 m de San Isidro |
| Geometría | Un punto por fila (geocodificación por dirección). **No hay entradas físicas**: las distancias terminan en la coordenada publicada |
| Indicador municipal | No equivalente (categoría más amplia, población residente, *buffer*). Ver §1 |

## 9. Licencias y publicación (D2)

Clasificación revisada contra las directrices OSMF (*Community Guidelines*, *Produced Work*, *Collective Database*, *Attribution*; consultadas el 29-nov-2026).
No es asesoramiento jurídico.

| Artefacto | Contenido | Lectura | Decisión |
|---|---|---|---|
| Extractos OSM (Overpass) | Datos OSM | *Derivative Database* | Caché local y dos depósitos ODbL: viario de 113 en `10.5281/zenodo.24288645`; viario de 174/052/115/045 y barreras de los cinco barrios en `10.5281/zenodo.24664797` |
| Grafo filtrado | Red derivada de OSM | *Derivative Database* | Publicado el 30-nov-2026 (decisión del propietario, opción A) como base de datos propia bajo ODbL 1.0 en `data/network/reach/network/`, solo el de San Isidro (`NETWORK_REACH_V1.md` §7) |
| Registros municipales (callejero 213605, IDB 200215) | CC BY 4.0 | Atribución | Citados en el artefacto, la tarjeta y el export |
| `data/network/local/*.json` | Por portal: distancia por red, clases, indicios | **Incierta.** Las directrices no tratan valores derivados por registro. *Trivial Transformations* (en fase de propuesta) exige «ninguna otra fuente», y aquí intervienen fuentes municipales. *Collective Database* extiende el *share-alike* a lo «derivado de datos OSM» | **Solo local, no publicado** (`.gitignore`). El *flag* **no** es la restricción: lo es que el archivo no está en el repositorio ni en el despliegue |
| `data/network/manifest.json` | Identidades, SHA-256, estado | Sin datos OSM ni derivados | Commiteado |
| Export del dossier | Recuentos agregados + como máximo un portal + metadatos | Probable *Produced Work* (no pensado para extraer datos) | Se genera en local; lleva atribución y estado `LOCAL_ONLY`. No se distribuye en esta fase |
| Capturas | Imagen del mapa | *Produced Work* | Locales, fuera del PR; atribución visible en el mapa |
| Código | `js/`, `scripts/`, tests | MIT | Sin cambios de licencia |

Atribución en el mapa (mientras la capa está activa): «Red peatonal: © OpenStreetMap (ODbL)», con enlace a `openstreetmap.org/copyright`.
El crédito completo, que incluye las fuentes municipales, está en la tarjeta y en cada export.

**Hallazgo histórico previo a #243.** El despliegue público servía
`research/network_accessibility_pilot/results/origin_facility_distances.csv`: HTTP 200, 368 156 B, comprobado el 29-nov-2026. Tras #243, esa URL devuelve HTTP 404 (30-nov-2026).
Es una tabla por portal con distancias derivadas de OSM, publicada con el piloto (#190) bajo una lectura
de *Produced Work* con incertidumbre documentada en su `ATTRIBUTION.md`. Es inconsistente con el criterio D2 actual
(«si es incierto, solo local»). Sigue en el repositorio público aunque ya no se sirve desde Pages; su tratamiento definitivo está pendiente.

**Desbloqueo (Fase 1B/1C):** hace falta una de estas dos cosas: una lectura experta que clasifique la tabla por portal, o publicar esos ficheros como base de datos ODbL 1.0 separada (atribución, licencia y oferta de la base).
La segunda requiere comprobar que la combinación con CC BY 4.0 es compatible: CC BY 4.0 permite redistribuir con atribución, pero conviene confirmarlo antes de publicar.

## 10. Command

No se integra en la Fase 1A. Las cuatro acciones de `SPATIAL_COMMAND_V1.md` no tienen una acción de «pregunta de evidencia», y añadirla cambia un contrato cerrado.
Contrato propuesto para cuando exista necesidad: `{ action: "ask_evidence_question", questionId: "NETWORK_PROXIMITY_GAP", area: { type: "official_area", id: "BARRIO:113" }, thresholdM: 300|500|800 }`.
Debe rechazar con `NO_NETWORK_COVERAGE` fuera de las áreas del manifiesto, y con `ranking` cualquier frase del tipo «¿qué barrio es más accesible?».

## 11. Fase 1B — prerregistro (commiteado antes de calcular cualquier distancia de red nueva)

**Pregunta de decisión.** ¿Para qué ámbitos y con qué forma (por portal o agregada) puede publicarse una primera versión pública de la Brecha de proximidad?

**Selección territorial.** La regla está en `scripts/select_network_evidence_areas.py` (docstring `RULE`) y es fija:

- Universo: los 131 barrios oficiales.
- Elegibilidad:
  - E1 (borde): el barrio más 1 000 m queda dentro del municipio, porque IDB y callejero son municipales.
  - E2 (datos): al menos 500 portales y al menos 5 puntos IDB a ≤1 000 m.
  - E3: excluye San Isidro, que queda como referencia.
- Ejes:
  - B: km por km² de ferrocarril, autovía/trunk y cauce mapeados a nivel.
  - F: puntos IDB por km² en el barrio más 1 000 m.
- Celdas 2×2: B alto (≥ p75) o B nulo, por F ≥ o < mediana.
- En cada celda se elige el barrio con densidad de portales (M) más próxima a la mediana. Así la morfología se mantiene aproximadamente constante.
- Si una celda queda vacía, hay menos barrios y se justifica.
- Ninguna entrada de la regla es una distancia ni un resultado. La muestra **no es representativa de Madrid**.

**Comparabilidad.**

- Una sola vintage OSM: `2026-11-16T17:20:19Z`, mediante consultas Overpass *attic*.
- Las mismas ediciones de callejero e IDB.
- El mismo filtro, las mismas variantes y los mismos criterios A1–A3.
- Un barrio que no cumple A1–A3 se declara «red no apta» y sale de la comparación.
- Antes de usar consultas *attic* se compara una *attic* de San Isidro con el extracto archivado en Zenodo. Si no coinciden los elementos, se documenta y se decide antes de continuar.

**Muestra de validación** (a 500 m, por barrio, semilla `20261129`, orden por `sha256(semilla:id)`):

| Estrato | Casos por barrio |
|---|---|
| Brecha robusta | 3 |
| Brecha sensible | 1 |
| Dentro por ambos | 1 |
| No evaluable | 1 |

Si un estrato tiene menos casos que los indicados, se revisan todos los que haya.

**Cómo se revisa.** Revisión visual por el agente sobre PNOA 2023 (servicio WMS del IGN/SCNE, CC BY 4.0). Cada panel muestra la recta y el camino modelizado.

**Resultados posibles de la revisión:**

| Caso | Resultados |
|---|---|
| Brecha | `CONSISTENT_WITH_VISIBLE_BARRIER` · `MISSING_LINK_SUSPECTED` (conexión visible que la red no tiene) · `NOT_DETERMINABLE` |
| Dentro por ambos | `NO_ISSUE_VISIBLE` · `NOT_DETERMINABLE` |
| No evaluable | `DATA_LIMITATION` · `PHYSICAL_ISOLATION_VISIBLE` · `NOT_DETERMINABLE` |

La ortofoto no demuestra el acceso legal, los horarios ni la apertura de puertas. **No hay verificación de campo** y no se declarará.

**Niveles de explicación de barreras:**

| Nivel | Qué lo establece |
|---|---|
| Indicio | Intersección geométrica de la recta con una infraestructura mapeada a nivel |
| Evidencia documentada | Indicio + elemento visible en PNOA en la revisión |
| Validación independiente | Solo con observación de campo (no disponible en 1B) |
| No determinable | El resto |

Calle del Tercio (`foot=no` + `sidewalk=both`) se conserva como **caso negativo de referencia**: nunca debe producir un indicio.

**Decisión de producto que se tomará con estos resultados.**

1. Qué barrios cumplen A1–A3 y son comparables.
2. Si la sensibilidad metodológica (brechas sensibles / brechas) cambia entre barrios.
3. Si las brechas revisadas son mayoritariamente `NOT_DETERMINABLE` o `MISSING_LINK_SUSPECTED`. En ese caso, el producto público debe presentarse como «discrepancia modelizada», no como diagnóstico de barreras.
4. Qué artefactos pueden publicarse (§9).

## 12. Fase 1B — resultados

Estado OSM: `2026-11-16T17:20:19Z`. IDB y callejero: las mismas ediciones que en 1A.

**Selección aplicada** (`data/network/area_selection_1b.json`). Son elegibles 78 de los 131 barrios (25 fallan E1 por borde y 32 fallan E2 por datos). Sale un barrio por celda:

| Celda | Barrio |
|---|---|
| B alto, F alto | **174 Los Rosales** |
| B alto, F bajo | **052 Prosperidad** |
| B nulo, F alto | **115 Puerta Bonita** |
| B nulo, F bajo | **045 Lista** |
| Referencia | **113 San Isidro** |

Los cinco son contrastes, no una muestra de Madrid.

**Reproducibilidad.**
- Una consulta Overpass *attic* a la fecha fijada reproduce el extracto archivado de San Isidro elemento por elemento (87 364 de 87 364).
- En las respuestas *attic*, Overpass devuelve la hora del servidor como `timestamp_osm_base`. Por eso la vintage es la fecha de la consulta, no ese campo.
- `build_network_evidence.py --verify` reconstruye los cinco artefactos con SHA-256 idéntico.
- San Isidro sigue reproduciendo exactamente el piloto publicado.

### 12.1 Resultados

Los cinco barrios cumplen A1–A3 («apta con reservas»).

| Barrio | Portales (no evaluables) | Puntos IDB a ≤1 km | Red | 300 m: brecha / dentro en recta | **500 m: brecha / dentro en recta** (robusta · sensible) | 800 m: brecha / dentro en recta |
|---|---:|---:|---|---:|---:|---:|
| 113 San Isidro | 2 651 (15; 0,57 %) | 38 | ejes | 614 / 1 737 (35,4 %) | **465 / 2 374 (19,6 %)** (460 · 5) | 126 / 2 636 (4,8 %) |
| 174 Los Rosales | 1 437 (25; 1,74 %) | 37 | ejes | 326 / 613 (53,2 %) | **330 / 1 156 (28,5 %)** (329 · 1) | 40 / 1 412 (2,8 %) |
| 052 Prosperidad | 1 031 (22; 2,13 %) | 21 | ejes | 207 / 430 (48,1 %) | **254 / 906 (28,0 %)** (253 · 1) | 4 / 1 009 (0,4 %) |
| 115 Puerta Bonita | 1 680 (10; 0,60 %) | 29 | ejes | 310 / 874 (35,5 %) | **305 / 1 335 (22,8 %)** (305 · 0) | 119 / 1 665 (7,1 %) |
| 045 Lista | 509 (3; 0,59 %) | 9 | aceras † | 30 / 64 (46,9 %) | **65 / 176 (36,9 %)** (62 · 3) | 108 / 444 (24,3 %) |

**Cómo leer la tabla.**
- El porcentaje tiene como denominador los portales evaluables que están dentro en línea recta a ese umbral.
- «Ejes»: la red estrictamente peatonal solo mide entre el 21,5 % y el 53,1 % de los portales, así que las distancias recorren sobre todo ejes de calle.
- † Lista: la red estrictamente peatonal mide el 95,87 % de los portales, porque allí las aceras están mapeadas como vías propias. El filtro es el mismo, pero la geometría disponible es otra; la comparación lo señala.

**Lectura para producto.**
- La brecha a 500 m existe en los cinco barrios y es mayoritariamente robusta: como mucho 5 brechas sensibles por barrio.
- Su tamaño relativo va del 19,6 % al 36,9 %. Con cinco casos, la regla de selección no permite atribuir esa variación a B ni a F.
- Lista combina pocas IDB (solo 176 portales dentro en línea recta) con otra representación de red.
- Nada de esto se generaliza a Madrid.

**Agrupación de IDB** (campo `idb_grouping_sensitivity` de cada artefacto).
- Agrupar puntos IDB por nombre base no cambia ninguna clase en línea recta a 300, 500 ni 800 m, en ningún barrio. En Los Rosales, 37 puntos pasan a 36 «instalaciones».
- Un id único no se trata como prueba de que dos instalaciones estén físicamente separadas.

**Desviación de método, detectada después de calcular.**
- En 1A, las variantes de robustez eran «las válidas en el área». En Lista también son válidas `strict_pedestrian` y `snap_15m`, así que allí la sensibilidad se medía con 6 variantes y en el resto con 4.
- Se fija un **conjunto común** válido en los cinco barrios: `no_steps`, `permissive_access`, `snap_50m` y `facility_buffer_500m`.
- Ninguna cifra de brecha cambia. En Lista, las brechas sensibles pasan de 7 a 3.

### 12.2 Barrier Diagnostics

| Nivel | Qué lo establece | Resultado en 1B |
|---|---|---|
| Discrepancia calculada | Clase `GAP` | Tabla 12.1 |
| Indicio | La recta cruza un elemento mapeado a nivel (ferrocarril, autovía/trunk, cauce, valla/muro), o la clase cambia en una variante | Infraestructura: 33 brechas en Los Rosales (ferrocarril) y 3 en Prosperidad (M-30). Vallas y muros: frecuentes pero **inespecíficos** |
| Barrera documentada | Indicio + elemento visible en la revisión PNOA | 7 de los 15 casos de brecha robusta revisados |
| Validación independiente | Observación de campo | **Ninguna**: no se ha hecho campo |
| No determinable | El resto | §12.3 |

- **El indicio de valla o muro no discrimina.** Aparece también donde no hay brecha: en el 100 % de los portales «dentro por ambos» de Lista y en el 84 % de Los Rosales. Por eso se etiqueta como «indicio inespecífico» y no se usa como explicación.
- **Los indicios de infraestructura sí son más específicos.** En Los Rosales aparecen en el 10 % de las brechas frente al 2,5 % de los casos sin brecha.
- **Calle del Tercio** sigue sin producir ningún indicio. Hay un test de regresión con sus etiquetas OSM exactas.

### 12.3 Validación independiente

Protocolo de §11: 29 casos, revisados visualmente sobre ortofoto PNOA por el agente. No hay verificación de campo.

| Estrato | Casos | Resultado |
|---|---:|---|
| Brecha robusta | 15 | 12 consistentes con estructura visible (5 por manzanas edificadas o trama, 6 por recintos o franjas vallados con valla mapeada, 1 por el corredor M-30/ferrocarril) · 3 no determinables (Puerta Bonita: la IDB está en el interior de una manzana y la entrada real decide) · **0 casos de enlace ausente sospechado** |
| Brecha sensible | 4 | 4 no determinables (dependen del acceso o de las escaleras) |
| Dentro por ambos | 5 | 5 sin problema visible (2 tienen indicio de valla, lo que confirma que no discrimina) |
| No evaluable | 5 | 5 por limitación de datos (portal sin vía a ≤30 m, a menudo en el interior de una manzana). Ningún aislamiento físico visible |

**Límites de esta validación.**
- La ortofoto no permite establecer el acceso legal, los horarios, las puertas ni la entrada real de cada IDB.
- Hubo un único revisor, sin concordancia entre evaluadores.

**Decisión prerregistrada (§11, punto 3 de la decisión).** Las brechas revisadas no son mayoritariamente «no determinables» ni «enlace ausente sospechado». Por tanto, pueden presentarse como **discrepancia modelizada, con explicación visible cuando existe**. Nunca como diagnóstico automático de barreras.

### 12.4 Publicación

| Artefacto | Contenido | Decisión |
|---|---|---|
| `data/network/summary_1b.json` | Recuentos y porcentajes por barrio y umbral, aptitud de la red, representación, sensibilidad de agrupación IDB y consultas *attic*. Sin coordenadas, sin identificadores y sin valores por registro | **Publicable** (ver la justificación debajo) |
| `manifest.json`, `area_selection_1b.json`, `idb_source_review.json` | Identidades, decisión de selección (solo agregados) y revisión de la fuente municipal | Publicables |
| `data/network/local/*` | Artefactos por portal, extractos, hojas PNOA, revisión caso a caso y capturas: valores por portal derivados de OSM | **Solo local**: su clasificación ODbL sigue siendo incierta |

Por qué el resumen es publicable:
- Una estadística agregada es *Produced Work* según la guía de la OSMF.
- Lleva atribución a OSM y a las fuentes municipales.
- Los extractos OSM de los cinco barrios están ofertados en Zenodo bajo ODbL; las consultas *attic* y el builder completan la trazabilidad del método.

**Archivo completado el 29-nov-2026:** los cuatro extractos viarios nuevos y los cinco de barreras están en [Zenodo 10.5281/zenodo.24664797](https://doi.org/10.5281/zenodo.24664797), además del viario de San Isidro en [10.5281/zenodo.24288645](https://doi.org/10.5281/zenodo.24288645).

### 12.5 Interfaz

La Fase 1B añadió en staging:
- un selector de barrio;
- una comparación a un mismo umbral, que se abstiene si difieren la categoría o el estado OSM, o si la red no es apta;
- una marca (†) para barrios con otra representación de red;
- el veredicto de aptitud traducido;
- el **modo agregado**: cuando no hay artefacto por portal (siempre, fuera de una build local), la tarjeta y la comparación leen `summary_1b.json` y no dibujan puntos.

El modo agregado es la modalidad autorizada para la versión pública.

## 13. Fase 1C — versión pública (solo agregada)

### 13.1 Qué se publica y cómo se activa

| Pieza | Estado |
|---|---|
| Datos | `data/network/summary_1b.json`: 5 barrios × 3 umbrales, solo agregados. `manifest.json.summary.sha256` fija su huella y la tarjeta no muestra nada si no coincide |
| Geometría | Los límites oficiales de barrio ya incluidos en Lens (`data/geography/madrid_admin.geojson`) |
| Activación | `NETWORK_EVIDENCE_PUBLIC_ACTIVATED = true` en `js/app.js` desde la autorización del 30-nov-2026. La rama prepara la activación; la exposición pública depende de un merge y despliegue posteriores |
| Vista previa local | `?networkEvidence=public` en un host local o de LAN privada muestra exactamente lo que verá el público. El modo de staging por portal sigue siendo `?networkEvidence=1` |
| Datos por portal | Nunca se solicitan en modo público. Los tests comprueban 0 peticiones a `data/network/local/` |

### 13.2 Experiencia

Recorrido: rail «Evidencia de investigación» → elegir barrio (selector o clic en el mapa) → encuadre automático de su geometría oficial → umbral 300/500/800 → recuentos con denominador, robustas/sensibles y no evaluables → leyenda → comparación de los cinco barrios → método y límites → exportar el dossier agregado.

**Mapa temático:**

| Elemento | Representación |
|---|---|
| Los 5 barrios estudiados | Relleno por la cuota de brecha (sobre los portales dentro en línea recta), en tres clases fijas: <20 %, 20–30 % y ≥30 % |
| Lista † | Contorno discontinuo |
| Barrio seleccionado | Borde grueso |
| Los otros 126 barrios | Solo contorno, con tooltip «no evaluado». Nunca se pintan como «sin brecha» |

Las clases son redondas, para lectura visual; el valor exacto siempre aparece en la tarjeta y en el tooltip. No hay puntos, rutas ni áreas de accesibilidad.

### 13.3 Dossier agregado

- Esquema `network-evidence-aggregate-dossier/1`: barrio, umbral, resultado, comparación de los cinco barrios, aptitud de la red, representación, nota sobre el indicador municipal, límites, atribución y huella del resumen.
- Verificable con `node scripts/network_dossier_verify.mjs <dossier.json> data/network/summary_1b.json`.

### 13.4 Licencias y publicación

| Artefacto | Situación | Obligaciones |
|---|---|---|
| `summary_1b.json` (ya servido desde el merge de #240) | Agregados estadísticos: *Produced Work* según la lectura documentada; la clasificación jurídica de otros productos sigue abierta | Atribución «© OpenStreetMap contributors» (enlace a /copyright) y Ayuntamiento de Madrid (CC BY 4.0), visibles en el mapa, la tarjeta y el dossier. Los insumos OSM están archivados en `10.5281/zenodo.24288645` y `10.5281/zenodo.24664797`; se conservan consulta *attic* y builder para reproducibilidad |
| Geometría de barrios | Oficial municipal, ya en Lens | Sin cambios |
| `data/network/local/*` | En `.gitignore`. En producción devuelve 404 (comprobado el 29-nov-2026) | No se distribuyen |

### 13.5 CSV histórico de #190: hallazgo y resolución posterior

**Situación anterior a #243.** Producción servía estos recursos el 29-nov-2026:

| Archivo | Respuesta | Tamaño | Contenido |
|---|---|---:|---|
| `research/network_accessibility_pilot/results/origin_facility_distances.csv` | HTTP 200 | 368 156 B | 2 651 filas: `cod_ndp`, dirección, coordenadas UTM y distancias derivadas de OSM |
| `research/network_accessibility_pilot/viewer/data/portal_coordinates.csv` | HTTP 200 | 82 197 B | Coordenadas de portales para el visor |
| `research/network_accessibility_pilot/viewer/` | HTTP 200 | — | Visor de investigación que consume ambos archivos |

- Procedencia: piloto #190 (commit `f6bb74d`), con su `ATTRIBUTION.md`.
- Licencias de origen: callejero e IDB en CC BY 4.0; distancias calculadas sobre OSM (ODbL 1.0).
- En su momento se clasificó como *Produced Work*, con la incertidumbre documentada.

**Problema.** Es exactamente la clase de artefacto (tabla sistemática por portal con valores derivados de OSM) que el criterio D2 actual mantiene solo en local. Las guías de la OSMF no resuelven si es *Produced Work* o *Derivative/Collective Database*. **Esta clasificación exige interpretación jurídica especializada**, y no la doy aquí.

**Opciones consideradas entonces, de menor a mayor intervención:**

1. **Retirarlo del despliegue sin tocar Git.** Excluir del artefacto de Pages `research/network_accessibility_pilot/results/*.csv` y `viewer/data/` (cambio en el paso de *build* de `deploy-pages.yml`). El visor dejaría de funcionar en Pages y seguiría funcionando en local. Reduce la distribución web, pero **no despublica**: el repositorio público y su historial siguen conteniendo los archivos.
2. **Tratarlo como base ODbL explícita.** Declarar esos dos CSV como base de datos bajo ODbL 1.0, con atribución y oferta. Requiere confirmar que incluir datos CC BY 4.0 en una base ODbL es compatible: **consulta jurídica**.
3. **Sustituirlo en HEAD por agregados.** Eliminar los archivos de la rama principal (no del historial) y adaptar el visor. Requiere tu autorización expresa.

**Situación actual.** Se aplicó la opción 1 mediante #243. Sigue pendiente una consulta especializada (por ejemplo, al Licensing Working Group de la OSMF) para decidir el tratamiento del CSV en el repositorio. No reescribir el historial.

**Estado posterior:** #243 aplicó la exclusión solo al artefacto de Pages. El 30-nov-2026, la URL pública de `origin_facility_distances.csv` devuelve HTTP 404 mientras Lens y `viewer/data/portal_coordinates.csv` devuelven HTTP 200. El CSV de distancias permanece en el repositorio público y su historial; la retirada de Pages no resuelve su clasificación jurídica.

### 13.6 Depósito en Zenodo (realizado el 29-nov-2026)

El registro *Dataset* 1.0.0 [10.5281/zenodo.24664797](https://doi.org/10.5281/zenodo.24664797) contiene cuatro extractos viarios, cinco de barreras, `README.md`, `SHA256SUMS` y `zenodo_metadata.json` (12 archivos, 5 017 899 B). El DOI conceptual `10.5281/zenodo.24664796` identifica la serie de versiones y no sustituye al DOI 1.0.0 para reproducir este análisis. La licencia estructurada del nuevo registro es ODbL 1.0 (`odc-odbl` en el vocabulario de Zenodo) y la atribución es «© OpenStreetMap contributors». El registro se vincula como suplemento, no como nueva versión, del viario de San Isidro. No contiene datos por portal ni registros municipales.

### 13.7 Command

No se integra. Las acciones tipadas de `SPATIAL_COMMAND_V1.md` son un contrato cerrado sin acción de «pregunta de evidencia», y la mínima útil («muestra la brecha en Lista a 500 m») necesita una acción nueva. Queda aplazada al Nivel 2, con el contrato propuesto en §10.

## 14. Cierre de publicación del Nivel 1 (2026-11-29)

**Retirada del despliegue (sin despublicar).**
- `scripts/pages_exclusions.json` y `scripts/apply_pages_exclusions.mjs` añaden un paso en `deploy-pages.yml`, después de «Record build identity» y antes de `upload-pages-artifact`.
- Ese paso elimina **solo del artefacto de Pages** `research/network_accessibility_pilot/results/origin_facility_distances.csv`. Después analiza todo lo desplegable y **falla el despliegue** si queda cualquier otra tabla por registro con distancias de red derivadas de OSM.
- El archivo sigue en Git (HEAD e historial) y el repositorio es público: **no es una despublicación completa**.
- `viewer/data/portal_coordinates.csv` no se excluye: solo contiene `cod_ndp`, longitud y latitud del callejero municipal (CC BY 4.0), sin valores OSM. `pilot_report.json` contiene solo agregados.

**Impacto verificado sobre una copia del artefacto** (todos los archivos rastreados más los no ignorados, con la exclusión aplicada de verdad):
- el CSV devuelve 404 y todo lo demás 200;
- Lens carga;
- Network Evidence (vista previa pública) muestra 5 barrios estudiados y 126 no evaluados;
- el visor de investigación del piloto avisa de que la tabla está retenida en el sitio público y sigue funcionando en local (smoke 5/5).

Verificación de producción del 30-nov-2026: la URL del CSV excluido devuelve HTTP 404; la portada de Lens y `viewer/data/portal_coordinates.csv` devuelven HTTP 200. Esto verifica la retirada de Pages, no la del repositorio Git ni su historial.

**Resumen agregado** (`summary_1b.json`):
- Contiene estadísticas por barrio, sin valores por registro: lectura de *Produced Work*.
- Lleva atribución OSM y municipal (mapa, tarjeta, dossier, archivo).
- Los extractos OSM están preservados en los DOI de versión `10.5281/zenodo.24288645` (viario de 113) y `10.5281/zenodo.24664797` (viario de los cuatro contrastes y barreras de los cinco barrios), además de conservarse el método mediante consulta *attic* y builder.
- La clasificación de las tablas por portal, grafos derivados y dossiers individuales sigue pendiente de consulta al LWG.

### 14.1 Paquete Zenodo (publicado y verificado)

- `scripts/prepare_zenodo_network_evidence_1b.py` genera el paquete en local (`data/network/local/zenodo-1b/`, ignorado por Git):
  - 4 extractos viarios nuevos (174, 052, 115, 045) y 5 extractos de barreras;
  - gzip determinista, 5,0 MB en total;
  - `SHA256SUMS`, `README.md` con cada consulta *attic* y `zenodo_metadata.json`.
- Comprobaciones superadas:
  - el SHA-256 de cada extracto coincide con el registrado en su artefacto de 1B;
  - cada archivo contiene solo elementos OSM;
  - incluye el aviso ODbL de Overpass.
- [DOI de versión 1.0.0: `10.5281/zenodo.24664797`](https://doi.org/10.5281/zenodo.24664797). DOI conceptual: `10.5281/zenodo.24664796`; usar el DOI de versión para huellas y reconstrucción.
- Los 12 archivos publicados coinciden por tamaño y MD5 con el paquete verificado; los nueve gzip se descomprimen y sus SHA-256, comprimidos y sin comprimir, coinciden con `SHA256SUMS` y los artefactos 1B.
- Licencia ODbL 1.0 en el campo estructurado (`odc-odbl`); contenido individual DbCL 1.0. Atribución: «© OpenStreetMap contributors». Creador: Soroush Karahrodi, Universidad Complutense de Madrid.
- El registro anterior declara ODbL mediante un derecho estructurado con título y enlace, pero su respuesta pública no expone un identificador normalizado de licencia. Una normalización de sus metadatos sería separada y no exige nueva versión ni modificación de archivos.

### 14.2 Consulta al LWG de la OSMF (borrador, NO enviado)

`docs/OSMF_LWG_CONSULTATION_DRAFT.md` plantea cinco preguntas: la tabla por portal, las estadísticas agregadas (y ODbL 4.6), las redes derivadas, los dossiers y la combinación con CC BY 4.0. Cita ambos DOI de versión. No incluye datos personales y no se ha enviado.

### 14.3 Activación

**AGGREGATE_RELEASE_READY = YES**, limitado a la vista agregada de cinco barrios. Los dos archivos OSM están publicados con DOI de versión; las huellas de los nueve extractos de 1B coinciden; el resumen y el dossier apuntan a sus fuentes; el CSV histórico devuelve 404 en Pages; y las pruebas de la interfaz pública pasan sin solicitar datos por portal. Esta valoración aplica la lectura documentada de las estadísticas como *Produced Work*; no constituye una resolución jurídica sobre los datos por portal.

**Obligaciones pendientes:** resolver la clasificación y el tratamiento del CSV histórico aún presente en el repositorio público; consultar al LWG sobre tablas por portal, grafos y dossiers individuales antes de distribuirlos; mantener la atribución OSM y municipal y la oferta de los extractos. Normalizar el identificador de licencia del registro antiguo sería una mejora de metadatos, separada de la activación agregada.

**Nivel 2A (autorizado el 30-nov-2026).** El panel se puede mover y minimizar (solo presentación, guardada en la sesión). Spatial Command consulta la vista agregada con órdenes tipadas `version: 3` (`docs/SPATIAL_COMMAND_V1.md` §2c); sustituye al contrato propuesto en §10 y al aplazamiento de §13.7. No cambia método, cifras, licencias ni artefactos publicados.

**PUBLIC_ACTIVATION_READY = YES**, limitado a la vista agregada. La atribución visible y los dos depósitos ODbL de versión, junto con las consultas *attic* y el builder, cubren las obligaciones identificadas para este alcance según las [directrices de Produced Work de OSMF](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Produced_Work_-_Guideline) y [ODbL 4.3/4.6](https://opendatacommons.org/licenses/odbl/1-0/). La incertidumbre de los valores individuales no bloquea esta vista porque no se solicitan ni exportan. La consulta al LWG permanece preparada y sin enviar.

La autorización del 30-nov-2026 permite preparar la activación agregada: `NETWORK_EVIDENCE_PUBLIC_ACTIVATED = true` en esta Draft PR. No hay merge ni despliegue en esta tarea; los datos por portal siguen reservados a staging local.
