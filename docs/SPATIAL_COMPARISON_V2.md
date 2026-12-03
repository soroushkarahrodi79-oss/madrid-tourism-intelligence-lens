# Spatial Comparison V2 · contrato para geometrías A/B

Seguimiento en [#273](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/273). Auditoría sobre `131a07e`, 3 de diciembre de 2026. La sesión original no está disponible. Con polígonos de prueba de 5,59 y 20,10 km², Chromium reprodujo la tabla plegada y Bridge e Insight ocultos en ambos órdenes mixtos y en polígono–polígono. El control círculo–círculo conserva el flujo de Gate J.

## P0 · Admisibilidad

Las fuentes, términos de reutilización y techos íntegros están en [el registro](../data/source_registry.json), [Provenance](DATA_PROVENANCE.md#licensing-boundary) y [License](../README.md#13-license). Una fecha de generación identifica un artefacto, aunque el editor no declare un periodo de referencia. El extracto público `runtime_poi.json` del 2 de diciembre de 2026, 20:43:51 UTC, declara 69 museos, 10 puntos de información, 683 registros BiciMAD, 148 registros CRTM y alojamientos no disponibles. El artefacto peatonal de las 20:45:15 UTC incluye 24 contadores y 102.913 observaciones de enero a junio de 2024.

| Identificador y fuente (términos) | Unidad observacional, soporte, fecha y cobertura | Extracción, numerador, denominador y unidad | Disponibilidad, comparación A/B y techo heredado | Dictamen |
|---|---|---|---|---|
| `museum`, `info`, `tourism` (Ayuntamiento, condiciones generales de reutilización) | Punto de registro municipal. Estado del registro en la recuperación, sin periodo declarado. Municipio como dominio común; inventarios publicados no exhaustivos. | Inclusión en la geometría exacta. Recuento de museos e información, y suma de ambos. Densidad de registros por km² del área completa. | Un componente ausente suspende el agregado, no el otro componente. Muestra curada descriptiva, sin tasa o delta. Con fuentes comparables y cobertura de ambas geometrías, delta de densidad B−A. Delta bruto solo con superficies iguales. Presencia registrada, sin inferir oferta completa, visitantes, calidad o atractivo. | **GO condicionado** |
| `stays` (Madrid Destino, términos del catálogo) | Una ficha promocional con punto. Instantánea recuperada, ciudad y alrededores sin perímetro de cobertura externo. | Fichas oficiales dentro de cada geometría, con el mismo filtro; área completa como denominador dentro del municipio. Un registro por ficha. | La edición pública declara ausencia. Se abstiene también si solo hay muestra OSM/Overpass. Si vuelve el XML oficial, aplicar las guardas POI. La tasa representa fichas del catálogo; excluye inferencias sobre capacidad, ocupación, legalidad o stock. | **MODIFY** · abstención actual |
| `mobility` (EMT BiciMAD y CRTM M4/M5, términos de cada portal) | Registros puntuales de nodos, incluida estación virtual. Edición cargada. CRTM consultado dentro de un rectángulo central; completitud sin verificar. | Mismo filtrado y extracción de Lens. La regla conservadora usa el círculo envolvente solo para comprobar el límite de extracción. El recuento usa cada geometría real. No se combinan intercambiadores como si fueran estaciones únicas. | Recuento cuando las fuentes y la extracción lo permiten. Delta bruto solo con igual superficie y evidencia compatible; sin densidad. Presencia de registros; no equivale a infraestructura física, capacidad, servicio o accesibilidad. | **GO condicionado** |
| `pedestrian` (Ayuntamiento, condiciones generales de reutilización) | Observación horaria de contador fijo, recurso de 2024 con periodo efectivo por contador. Extracción central; último trimestre publicado provisional si el editor así lo declara. | Inclusión de contador. Suma de pasos observados entre número de registros horarios publicados, y recuento de contadores. Sin división por área. | Si la capa está disponible y activa, mostrar media y muestra. Delta en pasos/hora con muestras de la misma edición y ventanas observadas iguales; con ventanas distintas, mostrar las medias descriptivas. Sin extrapolación a todo el polígono, turistas ni flujo total. | **GO condicionado** |
| `utci` (HATI-Madrid, evidencia publicada del piloto fijado) | UTCI SOLWEIG en 14 puntos exteriores, 21-ago-2023, 12:00/15:00/18:00. El límite del piloto sirve de contexto. | Inclusión de puntos con UTCI válido a la hora seleccionada. Suma de valores dividida por muestras, °C. | Capa activa, ambas muestras disponibles, misma hora y mismo piloto para delta descriptivo en °C. Las muestras pueden diferir en tamaño. No es confort medido ni una superficie térmica. | **GO condicionado** |
| `urban_licences`, `callejero_ndp_crosswalk` (Ayuntamiento, CC BY 4.0) | Acto concedido asociado a punto de dirección vigente en su fecha, `FECHA_FIRMA_RESOLUCION`. Artefacto 13-ene-2023 a 30-sep-2026. 11.265 identificadores únicos resueltos de 11.498 filas, 233 sin coordenada resoluble. Varias licencias pueden compartir NDP. | #71 cuenta separadamente edificación, actividad y actividad temporal, con ventana de fechas y punto oficial. La consulta de #268 agrega otra lectura en ámbitos oficiales. | El techo registrado autoriza recuentos en círculos. La fracción sin ubicación carece de asignación espacial y puede variar por familia y periodo. No hay estimador de cobertura por polígono. Un acto concedido no demuestra obra o actividad efectiva. | **NO-GO** para recuentos/deltas poligonales; extensión con gate propio |
| `population`, `vut_licences`, `registered_unemployment_rate`, `hospitality_commercial_context` (Ayuntamiento, condiciones según artefacto) | Cifras de barrio oficial, con fecha de referencia o ventana de cada artefacto. Los cocientes conservan su numerador y población oficial del barrio. | No hay extracción por geometría dibujada ni reparto por área. | Contexto administrativo en su soporte original. Aplican escalas, mínimos y techos de [Indicadores V1](INDICATOR_FRAMEWORK_V1.md). | **NO-GO** |
| `hotel_demand`, `domestic_origin_context` (INE/Dataestur, términos según registro) | Series municipales por mes, universo y edición de cada fuente. | Sin extracción submunicipal. | Contexto de Ciudad. Sin reconstruir demanda en una geometría dibujada. | **NO-GO** |
| `planning_ambito_state`, `AMBITO_BUILDING_LICENCES` y geometría (Ayuntamiento, CC BY 4.0 o condiciones generales según artefacto) | Estado/edificabilidad de la edición oficial y recuentos del ámbito, soporte oficial completo. | Sin asignación por proporción, sin denominador de geometría dibujada. | Conservan sus recorridos oficiales. Un ámbito de contexto no es evidencia medida dentro de A o B. | **NO-GO** |
| Parques, Network Reach / Evidence y Urban What-If | Cartografía de contexto, recorridos modelados o resultados de investigación con soporte y distribución propios. | Sin numerador ni denominador autorizados para este comparador. | Conservan los recorridos y límites de publicación vigentes. | **NO-GO** |

## P1 · Geometrías y reglas

El círculo conserva `πr²`. Un polígono simple usa la integral de área sobre la esfera Lens (radio 6.371 km) para aristas rectas en longitud/latitud. Es un área esférica en km², no un levantamiento catastral elipsoidal. Se mantienen los bordes semiabiertos de la inclusión puntual de polígonos y el borde cerrado del círculo. Se rechazan cruces, contactos consigo mismo, aristas degeneradas y más de 2.000 vértices, el límite de sesión existente. El borrador no cambia la lectura confirmada.

El denominador es toda la geometría confirmada. Para cada tasa se exige cobertura municipal estricta en ambas áreas, sin recorte. Una área inferior a 1 m² conserva su recuento descriptivo; se retiene su tasa por la sensibilidad del cociente a cambios submétricos. Para el delta bruto, la tolerancia de igualdad es 1 ppm del área menor con máximo de 1 m². Los ceros válidos mantienen su unidad y la resta absoluta. A y B pueden compartir observaciones; el comparador advierte contacto o solapamiento, sin sumar las áreas ni los recuentos.

Ejemplo de referencia: 20 / 2 = 10 y 30 / 5 = 6 registros/km². B−A = −4 registros/km². B contiene más registros observados; A tiene mayor densidad de registros. Se retiene el delta bruto por diferencia de áreas.


## P2 · Lectura y reproducción

La tabla, Comparison Bridge, Decision Insight y la transcripción comparten el
modelo calculado al actualizar la geometría, filtro o evidencia. El foco usa los
controles existentes. Para los POI el Insight distingue el área con más registros
del área con mayor densidad cuando las dos direcciones difieren. Los deltas de
aforo y UTCI son diferencias descriptivas entre muestras. La comparación puede
incluir las mismas observaciones en ambos lados. El halo y la sensibilidad radial
se mantienen para parejas circulares.

[Guardar sesión](EVIDENCE_EXPORT.md#201-polygon-and-mixed-lens-comparisons)
conserva geometría, filtro, periodo, alcance y huella de la lectura. Los cambios
de edición o metodología se verifican aparte de la geometría. La longitud de URL
sigue limitada por #197.

## P3 · Reproducción y coste

![Antes y después del panel Compare con la misma pareja de polígonos](screenshots/spatial-comparison-v2.jpg)

Fixture de reproducción en grados EPSG:4326, orden sur/oeste/norte/este. A:
`40.402, −3.718, 40.424, −3.691`. B: `40.408, −3.731, 40.448, −3.6776`.
Las coordenadas son de prueba. Se verificaron los dos órdenes mixtos y el
control círculo–círculo, en Chromium de escritorio, tableta y móvil.

| Comprobación independiente | A | B |
|---|---:|---:|
| Área esférica analítica del rectángulo (km²) | 5,59196263 | 20,10398829 |
| Área elipsoidal WGS84 con aristas geodésicas (pyproj, km²) | 5,59843808 | 20,12733811 |
| Dentro del municipio, Shapely `contains_properly` | Sí | Sí |
| Puntos de `runtime_poi.json`, Shapely `contains` | 27 museos + 6 puntos | 47 museos + 7 puntos |
| Registros/km² de área esférica | 5,90132699 | 2,68603419 |

Delta B−A de densidad: −3,21529280 registros/km². La diferencia entre los
modelos geométricos fue de aproximadamente 0,12 % en ambos rectángulos.

Medición en el mismo equipo y Chromium, usando los mismos artefactos publicados.
Se midió trabajo síncrono con `performance.now()`, sin tiempo de red ni
pintura. Cien repeticiones por lectura tras diez de calentamiento. Cuarenta
confirmaciones de edición tras ocho de calentamiento, alternando una variación
de vértice. No es una medición de latencia en dispositivos físicos.

| Caso, escritorio | Render p95 antes → después (ms) | Confirmar 4 vértices p95 (ms) | Confirmar 120 vértices p95 (ms) |
|---|---:|---:|---:|
| Polígono–polígono | 0,5 → 0,7 | 1,5 → 1,5 | 4,0 → 4,1 |
| Círculo–polígono | 0,5 → 0,7 | 1,4 → 1,4 | 3,9 → 4,0 |
| Polígono–círculo | 0,5 → 0,5 | 1,4 → 1,3 | 3,9 → 4,1 |
| Círculo–círculo | 1,0 → 1,1 | — | — |

En móvil a 390 × 844, el par poligonal midió p95 0,6 → 0,6 ms en render
y 3,9 → 4,1 ms al confirmar 120 vértices. El resultado depende del tamaño
y forma de las geometrías y de la carga del equipo. El aviso de contacto
o solapamiento puede agrupar inclusión y contacto; no estima área de intersección.

Para abrir una copia local: `python3 -m http.server 8000 --bind 127.0.0.1`,
abrir `http://127.0.0.1:8000/?lang=es` y seleccionar Comparar → Áreas Lens.
Una copia de Git usa sus muestras locales y conserva las abstenciones.
El despliegue proporciona los extractos operativos en `data/runtime_poi.json`
y `data/pedestrian_activity.json`.
