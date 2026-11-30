# Network Reach V1 (Level 2B) — alcance peatonal desde un punto

Estado: **vertical slice local** (autorizado el 30-nov-2026). No publicado, no desplegado.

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

Servir el repositorio en `localhost` y abrir con `?networkReach=1`. Interruptor en «Evidencia de investigación».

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

## 6. Exportación

`network-reach-dossier/1`: consulta (lon, lat a 7 decimales, distancia), resumen, instalaciones dentro de la distancia en recta o por red, huellas SHA-256 de ambos archivos, estado y DOI de OSM, fuente municipal, método y límites. No incluye geometría de la red. `verifyReachDossier` lo recalcula con los mismos archivos.

## 7. Licencias

No es asesoramiento jurídico.

| Artefacto | Lectura | Situación |
|---|---|---|
| `barrio-113-graph.json` (solo OSM, filtrado) | *Derivative Database* ODbL 1.0. Distribuirlo exigiría ofrecerlo bajo ODbL 1.0, con atribución y aviso en el propio archivo | **Solo local.** Escribirlo a disco cambia la fila «Grafo filtrado: nunca se escribe a disco» de `NETWORK_EVIDENCE_V1.md` §9: ahora existe como archivo local ignorado por Git |
| `barrio-113-facilities.json` (solo municipal) | CC BY 4.0, atribución | Local junto al grafo |
| Mapa dibujado y capturas | *Produced Work* | Con atribución visible |
| Dossier de un punto | **Incierto:** une instalaciones municipales con distancias derivadas de OSM para un punto | Generado en local; `LOCAL_ONLY` |

**Para publicar la función** hace falta decidir:

1. Publicar el grafo como archivo separado bajo ODbL 1.0 (con su licencia, atribución y, preferiblemente, depósito versionado) dentro de un repositorio con código MIT. Es la pregunta 3 de la consulta al LWG de la OSMF (`OSMF_LWG_CONSULTATION_DRAFT.md`), **redactada y no enviada**.
2. Qué estado tiene un dossier de un solo punto (pregunta 4 de la misma consulta).

El grafo no contiene registros municipales, por lo que la duda de combinación con CC BY 4.0 (pregunta 5) no afecta al archivo de red.

## 8. Fuera de alcance

Tiempos de marcha, otros barrios o categorías, comparación A/B, escenarios What-If, teselas para todo Madrid, órdenes de Command. Una futura orden de Command sería otra acción tipada con el mismo esquema de vista previa y Ejecutar.
