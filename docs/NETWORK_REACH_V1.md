# Network Reach V1 (Level 2B) — alcance peatonal desde un punto

Estado: **versión pública mínima publicada** (decisión del propietario del 30-nov-2026, opción A; #251, fusionada y desplegada el 30-nov-2026). La exportación del dossier está **desactivada** en la versión pública. Estado general del proyecto: [`STATUS.md`](STATUS.md).

## 1. Qué responde

Desde un punto elegido en el mapa **dentro del barrio de San Isidro (113)** y una distancia de 100 a 1000 m:

- qué tramos de la red peatonal modelizada se alcanzan a esa distancia;
- cuánta de la red mapeada dentro del círculo en línea recta se alcanza;
- qué instalaciones deportivas básicas (IDB 200215) están a esa distancia en recta, y cuáles de ellas también por red.

No es un tiempo de viaje, una ruta verificada ni una medida de personas. No hay polígono de alcance.

## 2. Cómo usarlo en local

```powershell
py -3.14 scripts/build_network_reach_graph.py --cache <repo con caché de Fase 1B>/data/network/local/cache/area-113
```

Solo el grafo, desde el depósito público, sin ningún dato municipal:

```powershell
py -3.14 scripts/build_network_reach_graph.py --extract osm_highway_extract.json
```

Paquete de distribución (local, no publicado):

```powershell
py -3.14 scripts/prepare_network_reach_odbl_package.py
```

Copia pública (la que lee la aplicación sin parámetros):

```powershell
py -3.14 scripts/prepare_network_reach_odbl_package.py --publish
```

Escribe `data/network/reach/` (seguida por Git): `network/` (grafo, `LICENSE.md`, `README.md`, `metadata.json`), `municipal/` (instalaciones y su `README.md`), `README.md`, `SHA256SUMS` y `manifest.json` (`publication_status: PUBLIC`, `export: DISABLED`).

Interruptor «Alcance peatonal desde un punto» en «Evidencia de investigación»:

- sin parámetros (cualquier host): **modo público**, lee `data/network/reach/`, muestra «Datos, licencias y descarga» y no ofrece exportación;
- `?networkReach=1` en `localhost`/red privada: **modo local**, lee la compilación ignorada por Git `data/network/local/reach/` y mantiene la exportación `LOCAL_ONLY`.

## 3. Arquitectura y por qué

| Decisión | Motivo medido |
|---|---|
| Grafo preparado offline, sin simplificar | Reproduce el cálculo offline; 66.181 nodos, 77.399 tramos, 1,82 MB (593 KB gzip) |
| Dos archivos: red (solo OSM) e instalaciones (solo municipal) | Las fuentes no se distribuyen combinadas; el enganche ocurre en el navegador |
| Carga bajo demanda al activar | Sin el interruptor no se descarga nada |
| Dijkstra en el hilo principal, **sin Web Worker** | Cálculo 10–27 ms (25–42 ms con dibujo) y preparación ~100 ms en Chromium sin interfaz, portátil del proyecto; +25 MB de memoria |
| Proyección UTM 30N propia (series de Krüger) | Coincide con pyproj 3.7.2 a menos de 2 mm; sin dependencias |
| `js/floating-panel.js` | Mover y minimizar, compartido con Network Evidence |

Módulos: `js/network-reach.js` (puro), `js/network-reach-view.js` (DOM y Leaflet), `scripts/build_network_reach_graph.py`.

## 4. Reglas del modelo

- **Extracto:** el de Zenodo [10.5281/zenodo.24288645](https://doi.org/10.5281/zenodo.24288645), estado `2026-11-16T17:20:19Z`; el constructor para si el SHA-256 difiere. Filtro: variante `baseline` del piloto (calles y vías peatonales; sin autopistas ni autovías; `access`/`foot` = `no`/`private` excluidos).
- **Representación:** ejes de calle (`CENTRELINE_DOMINANT`). Las aceras no están mapeadas como vías propias en la mayor parte del barrio; los cruces no se verifican.
- **Enganche:** proyección sobre el tramo más cercano a 30 m como máximo (empate: tramo de índice menor). Los dos conectores rectos cuentan como distancia. No se crean conexiones.
- **Tramos parciales:** un tramo se corta exactamente donde se agota la distancia.
- **Borde:** el extracto llega al menos 1598 m más allá del barrio y las instalaciones 1000 m. Con origen dentro del barrio y distancia ≤1000 m, ni los caminos ni las instalaciones quedan truncados. Las distancias a instalaciones son exactas hasta 1500 m; por encima se indica «más de 1500 m».

### Abstenciones (sin cifras)

| Código | Cuándo |
|---|---|
| `OUTSIDE_AREA` | Punto fuera del polígono oficial del barrio |
| `OUT_OF_RANGE` | Distancia fuera de 100–1000 m o no múltiplo de 50 |
| `NOT_SNAPPED` | Sin tramo a 30 m. No significa falta de acceso |
| `DISCONNECTED` | El tramo más cercano no está en la componente principal (98,9 % de los nodos) |
| `NOT_BUILT`, `FINGERPRINT`, `INVALID` | Archivos ausentes, huella distinta o no válidos |

Una instalación sin tramo a 30 m es `NOT_EVALUABLE`, nunca «no alcanzable».

## 5. Validación

- **Sintética** (`tests/network_reach.test.mjs`): distancias conocidas, tramos parciales, tramo de origen, componente desconectada, límite de 30 m inclusivo, cobertura, dossier verificado y alterado.
- **Población completa:** los 2651 portales de San Isidro frente a la tabla offline del piloto: estado idéntico en todos; 2636 distancias a la instalación más cercana, diferencia máxima 0,035 m. (Se ejecuta solo donde existe la red local.)
- **Navegador** (`browser-tests/network-reach.browser.mjs`): red sintética; escritorio y móvil.

**Qué no valida:** que la red de OpenStreetMap refleje el terreno. No hubo trabajo de campo ni auditoría de cobertura.

### Sensibilidad que conviene saber

Mover el punto menos de un metro puede cambiar el tramo de enganche: al repetir la comparación con coordenadas redondeadas a 6 decimales (~0,1 m), un portal cambió de estado y una distancia varió 48 m. Un resultado es el de **ese** punto exacto.

#### Banda de sensibilidad del enganche

`snapCandidates` y `snapSensitivity` (en `js/network-reach.js`, funciones puras, probadas en `tests/network_reach_sensitivity.test.mjs`) recalculan las distancias como si el origen se hubiera enganchado a cada tramo candidato dentro del radio, y devuelven el valor del motor junto con el mínimo y el máximo. No tocan `computeReach`: el primer candidato **es** el enganche del motor, así que la cifra publicada siempre queda dentro de la banda. El parámetro `toleranceM` limita los candidatos a los que están a menos de esa distancia extra del más cercano. Las instalaciones conservan su propio enganche; solo se mueve el del origen. Se abstiene donde se abstiene el motor.

Medido sobre los 2651 portales de San Isidro del piloto, con el grafo publicado (2636 con cifra; banda = diferencia entre el máximo y el mínimo de la distancia por red a la instalación más cercana):

| Tolerancia | Candidatos (mediana / máx) | Banda mediana | p95 | Banda > 5 m | Banda > 50 m |
|---|---|---|---|---|---|
| 1 m | 1 / 5 | 0 m | 2,3 m | 2,2 % | 0,3 % |
| 5 m | 1 / 15 | 0 m | 42,6 m | 21,6 % | 4,6 % |
| 30 m (radio completo) | 4 / 61 | 23 m | 150,2 m | 76,5 % | 27,1 % |

Lectura: la banda con el **radio completo de 30 m es una cota pesimista**, porque trata como igual de plausible cualquier tramo a 30 m, incluida la calle del otro lado de la manzana. La inestabilidad real documentada arriba es un **empate de enganche**, y la recoge la tolerancia pequeña. Con tolerancia 1 m, el recuento de instalaciones dentro de 500 m cambia en el 0,23 % de los portales y la más cercana cruza el umbral en 1 de 2636.

#### Decisión de presentación (propietario, 30-nov-2026)

Umbral elegido: **banda > 5 m, medida con tolerancia de enganche de 1 m**. En el código, `SENSITIVITY_TOLERANCE_M` y `SENSITIVITY_REPORT_THRESHOLD_M`; `reachBand()` aplica esa lectura y devuelve `report: true` cuando merece decirse. Sobre los 2636 portales con cifra, avisaría en **57 (2,16 %)**, con una banda máxima de 166,8 m. El radio completo de 30 m avisaría en el 76,5 %, y por eso no se usa para el aviso.

La interfaz se ejecutó en T10 (1-dic-2026), con estas reglas, todas aplicadas:

1. **La cifra principal no cambia:** sigue siendo la del enganche más cercano, la que verifican el dossier y la prueba de población.
2. Se muestra siempre el enganche en metros (`snap_offset_m`); ya estaba en la tarjeta antes de T10, en la línea «Tu punto se engancha al tramo más cercano, a X m».
3. El aviso de banda aparece solo cuando `reachBand()` lo indica, junto a las cifras de instalaciones, y dice entre qué dos valores estaría la instalación más cercana; si el recuento dentro de la distancia también cambiaría, lo añade.
4. Si el extremo superior cae más allá del límite de búsqueda se dice «más de 1500 m»; nunca se inventa.
5. La banda **no** se dibuja en el mapa: ni segundo círculo ni tramos alternativos, para no sugerir un área de alcance.
6. En la tarjeta se enlaza la cifra ya medida del piloto (465 de 2636 portales dentro de 500 m en línea recta y fuera por red, `research/network_accessibility_pilot/RESULTS.md`). **No se enlaza, se enuncia:** `tests/test_network_accessibility_pilot.py` (`IsolationTests`) prohíbe que cualquier archivo de `js/`, `index.html` o `package.json` nombre el piloto, y esa aislamiento es anterior y más importante que la comodidad de un enlace. La tarjeta da la cifra; la ruta vive aquí, en la documentación. No se construye ningún índice compuesto de accesibilidad.
7. Si algún día se reactiva la exportación, la banda y la tolerancia usada van en el dossier. Sigue sin hacerse: la exportación continúa desactivada.

Coste medido en navegador (Chromium, contenedor de desarrollo, 1-dic-2026, 15 ejecuciones): la banda añade una mediana de 6,6 ms a 1366×900 y 6,1 ms a 390×844 sobre el grafo publicado, con 3 candidatos de enganche. Se calcula después del resultado, nunca antes.

## 6. Exportación

`network-reach-dossier/1`: consulta (lon, lat a 7 decimales, distancia), resumen, instalaciones dentro de la distancia en recta o por red, huellas SHA-256 de ambos archivos, estado y DOI de OSM, fuente municipal, método y límites. No incluye geometría de la red. `verifyReachDossier` lo recalcula con los mismos archivos.

## 7. Licencias

No es asesoramiento jurídico.

| Artefacto | Lectura | Situación |
|---|---|---|
| `barrio-113-graph.json` (solo OSM, filtrado) | *Derivative Database* ODbL 1.0, ofrecida bajo ODbL 1.0 con atribución y aviso en el propio archivo | **Publicado** en `data/network/reach/network/` con `LICENSE.md` (ODbL 1.0 + DbCL 1.0) y `README.md` |
| `barrio-113-facilities.json` (solo municipal) | CC BY 4.0, atribución y cambios declarados | **Publicado** aparte, en `data/network/reach/municipal/` |
| Mapa dibujado y capturas | *Produced Work* | Con atribución visible |
| Dossier de un punto | **Incierto:** une instalaciones municipales con distancias derivadas de OSM para un punto | **Desactivado** en la versión pública; solo en modo local, `LOCAL_ONLY` |

### 7.1 Paquete de distribución (versión 1.0.0)

`data/network/local/odbl-reach-1.0.0/` (ignorado por Git), generado por `scripts/prepare_network_reach_odbl_package.py`:

- `network/`: `barrio-113-graph.json` (1.819.817 B, SHA-256 `d348c376aa0183ccf863d2bb45b752cdcdf62e401eca1dbb987e55c58ef2600c`), su `.gz` determinista, `LICENSE.md` (ODbL 1.0 + DbCL 1.0), `README.md` (procedencia, estado histórico, método, reconstrucción, límites) y `metadata.json`.
- `municipal/`: `barrio-113-facilities.json` y su `README.md` (CC BY 4.0, con los cambios realizados).
- `README.md` y `SHA256SUMS`.

El script se niega a empaquetar un archivo de red con cualquier campo que no sea del grafo.

**Reconstrucción verificada (30-nov-2026)**, dos veces. En otro equipo: descargado `osm_highway_extract.json.gz` del registro `10.5281/zenodo.24288645` (MD5 igual al declarado; SHA-256 descomprimido `74416526…`), el constructor produjo un grafo **byte a byte idéntico**, sin caché municipal. Python 3.14.5, pyproj 3.7.2 (PROJ 9.5.1), shapely 2.1.2; otra versión de PROJ podría cambiar la huella sin cambiar la red de forma apreciable. En un MacBook (Python 3.9.6, pyproj 3.6.1, PROJ 9.3.0, shapely 2.0.7) el grafo salió también **byte a byte idéntico**.

**Instalaciones:** la edición del 16-nov-2026 de la fuente municipal ya no es descargable (se actualiza a diario). El archivo publicado sale de la edición del 29-nov-2026 (SHA-256 `159cdebd…`, descargada el 30-nov-2026T17:21:27Z) y da **los mismos 38 puntos de acceso** (ids, títulos y coordenadas a menos de 2 cm) que el piloto (`research/network_accessibility_pilot/results/facility_access_points.geojson`).

### 7.2 ¿Hace falta otro depósito en Zenodo? No, por ahora

- La fuente ya está depositada (DOI) y el método es código público y determinista.
- Si la aplicación sirve el propio archivo con su aviso, la base derivada queda ofrecida a quien la usa (ODbL 4.4 y 4.6).
- Un depósito nuevo duplicaría lo anterior. Solo se justificaría si el grafo va a citarse como conjunto de datos de investigación, o si deja de servirse y siguen circulando resultados derivados.

Es una lectura del proyecto, no asesoramiento jurídico.

### 7.3 Decisión de publicación (30-nov-2026)

El propietario eligió la **opción A** (publicación mínima):

1. Grafo publicado como base de datos propia bajo **ODbL 1.0**, en un repositorio cuyo código sigue bajo MIT. La consulta al LWG (preguntas 3a–3c, `OSMF_LWG_CONSULTATION_DRAFT.md`) sigue **sin enviar**; si su respuesta lo exige, se retira o se ajusta.
2. **Dossier dinámico desactivado** en la versión pública (pregunta 4b sin resolver). En la interfaz pública no hay botón ni función de exportación.
3. Activación en código hecha: `NETWORK_REACH_PUBLIC_ACTIVATED` en `js/app.js`, modo `public` en `js/network-reach-view.js` con enlaces a descarga, licencia, método y huellas; la guarda de `tests/network_reach.test.mjs` admite **un** grafo en **una** ruta y comprueba huellas, contenido y avisos.

Separar los archivos es una decisión de diseño, **no una garantía jurídica**. No se ha certificado esta lectura de las licencias.

El grafo no contiene registros municipales, así que la duda de combinación con CC BY 4.0 (pregunta 5) no afecta al archivo de red.

## 8. Fuera de alcance

Tiempos de marcha, otros barrios o categorías, escenarios What-If, teselas para todo Madrid, órdenes de Command. Una futura orden de Command sería otra acción tipada con el mismo esquema de vista previa y Ejecutar.

La comparación A/B dejó de estar fuera de alcance el 1-dic-2026 (T10): es una sección opcional de esta misma tarjeta, descrita en [`NETWORK_COMPARE_V1.md`](NETWORK_COMPARE_V1.md) §7. No compara barrios, categorías ni umbrales distintos.
