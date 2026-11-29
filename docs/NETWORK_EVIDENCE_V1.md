# Network Evidence V1 — Brecha de proximidad (Fase 1A)

**Estado: Fase 1A, solo local, detrás de un *flag* de staging desactivado por defecto.**
No está activado públicamente. El artefacto por portal **no está publicado** (ver Licencias).
Base: `origin/main` @ `399103b`. Ámbito: barrio **113 San Isidro** (Carabanchel), no Embajadores.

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

**Activación:** el *flag* exige un host *loopback* o de LAN privada **y** el parámetro `?networkEvidence=1` (mismo predicado que P0-a).
Sin el *flag* no se descarga ningún módulo ni dato y no se añade nada al DOM (lo cubre un test de navegador).

## 3. Arquitectura

| Pieza | Archivo | Papel |
|---|---|---|
| Builder offline | `scripts/build_network_evidence.py` | Reutiliza `run_pilot.measure` y sus 7 variantes sobre los bytes cacheados del piloto. Añade clase por umbral, robustez, libro de denominadores e indicios. Se detiene si no reproduce el piloto publicado |
| Modelo puro | `js/network-evidence.js` | Valida el artefacto (falla cerrado), recalcula los recuentos desde los portales, describe un portal, construye y verifica el dossier |
| Vista | `js/network-evidence-view.js` | Entrada en el rail, tarjeta flotante, capa Leaflet en canvas, inspector y export. Solo se carga con el *flag* |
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
| Identificadores | `id` por fila. **Una fila = una subinstalación**: 606 filas en la ciudad, ~475 instalaciones según el propio catálogo. Las filas con la misma coordenada se agrupan en un punto de acceso: 38 en el entorno de 1 000 m, 10 dentro del barrio |
| Geometría | Un punto por fila (geocodificación por dirección). **No hay entradas físicas**: las distancias terminan en la coordenada publicada |
| Indicador municipal | No equivalente (categoría más amplia, población residente, *buffer*). Ver §1 |

## 9. Licencias y publicación (D2)

Clasificación revisada contra las directrices OSMF (*Community Guidelines*, *Produced Work*, *Collective Database*, *Attribution*; consultadas el 29-nov-2026).
No es asesoramiento jurídico.

| Artefacto | Contenido | Lectura | Decisión |
|---|---|---|---|
| Extracto OSM (Overpass) | Datos OSM | *Derivative Database* | Solo caché local + Zenodo ODbL (10.5281/zenodo.24288645), como en el piloto |
| Grafo filtrado | Red derivada de OSM | *Derivative Database* | Nunca se escribe a disco ni se publica |
| Registros municipales (callejero 213605, IDB 200215) | CC BY 4.0 | Atribución | Citados en el artefacto, la tarjeta y el export |
| `data/network/local/*.json` | Por portal: distancia por red, clases, indicios | **Incierta.** Las directrices no tratan valores derivados por registro. *Trivial Transformations* (en fase de propuesta) exige «ninguna otra fuente», y aquí intervienen fuentes municipales. *Collective Database* extiende el *share-alike* a lo «derivado de datos OSM» | **Solo local, no publicado** (`.gitignore`). El *flag* **no** es la restricción: lo es que el archivo no está en el repositorio ni en el despliegue |
| `data/network/manifest.json` | Identidades, SHA-256, estado | Sin datos OSM ni derivados | Commiteado |
| Export del dossier | Recuentos agregados + como máximo un portal + metadatos | Probable *Produced Work* (no pensado para extraer datos) | Se genera en local; lleva atribución y estado `LOCAL_ONLY`. No se distribuye en esta fase |
| Capturas | Imagen del mapa | *Produced Work* | Locales, fuera del PR; atribución visible en el mapa |
| Código | `js/`, `scripts/`, tests | MIT | Sin cambios de licencia |

Atribución en el mapa (mientras la capa está activa): «Red peatonal: © OpenStreetMap (ODbL)», con enlace a `openstreetmap.org/copyright`.
El crédito completo, que incluye las fuentes municipales, está en la tarjeta y en cada export.

**Hallazgo previo a esta PR (no modificado aquí).** El despliegue público ya sirve
`research/network_accessibility_pilot/results/origin_facility_distances.csv`: HTTP 200, 368 156 B, comprobado el 29-nov-2026.
Es una tabla por portal con distancias derivadas de OSM, publicada con el piloto (#190) bajo una lectura
de *Produced Work* con incertidumbre documentada en su `ATTRIBUTION.md`. Es inconsistente con el criterio D2 actual
(«si es incierto, solo local»). Retirarla o mantenerla es una decisión del propietario, pendiente.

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
