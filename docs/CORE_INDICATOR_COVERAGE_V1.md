# Core Indicator Coverage & Recovery V1

**`CORE_INDICATOR_COVERAGE_V1_PRODUCTION_VERIFIED`.** El [PR #287](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/pull/287)
integró el alcance aprobado en `afdb0fe0cadb885309e014a6990904e34fab2753`.
La referencia anterior `182542c86aeb4a106c86a219d7ef0ddea9d6b357`
corresponde al diagnóstico del 5 de diciembre de 2026. El cierre se sigue en
[#286](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/286)
y la publicación científica en [#284](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/284).

## Diagnóstico y decisiones

| Lectura | Diagnóstico | Dictamen y alcance del candidato |
| --- | --- | --- |
| Tourism POIs | El agregado usa el estado menos favorable de museos e información. Los museos se cargan, pero la información turística dispone de una ficha válida frente al mínimo estructural de cuatro. | **GO** para mostrar las fichas del catálogo de museos como lectura parcial identificada. El total y sus deltas siguen absteniéndose hasta que se recupere `info`. |
| Hotels & stays | El XML de Madrid Destino sigue devolviendo la portada HTML. El registro autonómico tiene otro universo y sus dos descargas carecen de coordenadas y estado operativo explícito. | **NO-GO** para sustituir el catálogo o incorporar recuentos por geometría en esta fase. Mantener la abstención. |
| Mobility nodes | La extracción CRTM operativa está acotada a un rectángulo central. Mantener su retención al cruzar el borde protege el total, pero oculta un recuento independiente de BiciMAD. | **GO** para el recuento descriptivo separado de BiciMAD. **MODIFY** para el inventario CRTM municipal. Existe candidato fuera del visor y queda por corroborar su vigencia y tratamiento operativo por modo. |
| Mean UTCI | 14 puntos exteriores del piloto HATI, 21 de agosto de 2023, a las 12:00, 15:00 y 18:00. El mapa fuera del dominio experimental carece de muestras válidas. | **GO** para mostrar el escenario y el tamaño de muestra, y distinguir ausencia de muestras de una geometría claramente fuera del piloto. **MODIFY** para una futura evidencia térmica municipal independiente. |

El diagnóstico usa el [manifiesto del despliegue de referencia](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47534751672)
y el [contrato actual de procedencia](DATA_PROVENANCE.md). La caída de `info` es
una insuficiencia del catálogo para el contrato. La reducción de sus fichas
carece de evidencia de cierres físicos.

## Fuentes, calidad y semántica

Recuperación el 5-dic-2026. Las huellas de las descargas identifican el material
auditado, con independencia de la fecha de referencia y de la fecha de
publicación. Los recuentos del portal describen sus registros.

| Fuente | Calidad y cobertura verificadas | Licencia, significado y uso |
| --- | --- | --- |
| [Museos, 201132](https://datos.madrid.es/dataset/201132-0-museos) | 69 fichas, 69 identificadores distintos, 69 coordenadas. 0 descartadas en Pages. | Condiciones generales del Ayuntamiento de Madrid. Fichas geolocalizadas del catálogo municipal, sin censo exhaustivo ni vigencia individual demostrada. |
| [Información turística, 201105](https://datos.madrid.es/dataset/201105-0-informacion-turismo) | 1 ficha con coordenadas, sin duplicados. El mínimo de 4 retiene la capa completa. Pages publica 0 fichas y estado indisponible. | Condiciones generales del Ayuntamiento. Conservar la abstención y el universo del catálogo. |
| [Madrid Destino, 300032](https://datos.madrid.es/dataset/300032-0-turismo-alojamientos) | 0 fichas admitidas. La ruta XML acaba en HTML. | Catálogo promocional documentado en Data Reliability V1. La recuperación de su ruta es mantenimiento externo. |
| [Alojamientos turísticos, Comunidad de Madrid](https://datos.comunidad.madrid/dataset/alojamientos_turisticos) | 8.172 filas en CSV y JSON, 170 nombres distintos de localidad. 5.881 filas dicen Madrid. Ninguna signatura duplicada o vacía. Ambas descargas carecen de coordenadas. En Madrid, 6 filas carecen de vía o número. | CC BY 4.0 según el [catálogo CKAN](https://datos.comunidad.madrid/api/3/action/package_show?id=alojamientos_turisticos). Dirección General de Turismo y Hostelería. Cadencia declarada semanal. Última modificación del recurso 30-nov-2026. Periodo de referencia, publicación de la edición y estado operativo por registro sin declarar. Registros clasificados por modalidad y signatura. |
| [Estaciones BiciMAD](https://datos.emtmadrid.es/dataset/5fcc0945-2cbd-46c3-801a-6a83f4167c11) | La instantánea de Pages auditó 685 filas, 683 admitidas, una coordenada inválida y una fila vacía. Incluye una estación virtual y 15 marcadas como no disponibles al recuperar. | Condiciones EMT aplicables al recurso. Fotografía del fichero publicado. Un registro de estación carece de información sobre capacidad, demanda o disponibilidad actual. |
| [CRTM](https://datos.crtm.es/?lang=es) capas de estaciones M4 y M5 | 293 y 111 entidades brutas. El recuento, los OBJECTID declarados y los de las entidades coinciden. 0 coordenadas inválidas y 0 identificadores de estación duplicados por modo. En Madrid, 242 registros Metro y 39 Cercanías. El filtro espacial y el código municipal concuerdan para toda la descarga. | [Licencia de datos estáticos del CRTM](https://www.crtm.es/licencia-de-uso). Atribuir CRTM e indicar el tratamiento, el enlace y la edición. Capas de estaciones separadas de accesos, vestíbulos, andenes y tramos. El candidato conserva las 19 claves de intercambiador compartidas entre modos, sin deduplicar ni sumar como sitios únicos. |
| [HATI-Madrid](DATA_PROVENANCE.md#hati-madrid-thermal-evidence-datahati_assetsjson) | 14 puntos de evidencia modelizada bloqueada. El rectángulo de referencia es contexto del piloto. | Se conservan atribuciones y gobernanza originales. El promedio siempre corresponde a puntos válidos en la geometría y a la hora seleccionada. |

El subconjunto Madrid del registro regional contiene 4.307 VUT, 387 casas de
huéspedes, 341 hoteles, 316 hostales, 226 apartamentos turísticos, 199 pensiones,
75 hosterías, 29 hoteles-apartamento y un camping. La unidad es una signatura de
registro. El recurso carece de un estado operativo explícito y carece de medidas
separadas de unidades de alojamiento y plazas. La etiqueta de localidad acota la
auditoría tabular sin constituir una comprobación espacial. El
[Callejero Oficial 213605](https://datos.madrid.es/dataset/213605-0-callejero-oficial)
es el primer candidato para un futuro cruce conservador. El cruce del visor
actual está fijado al universo de licencias de urbanismo y carece de una llave
NDP publicada para estas signaturas. Quedan sin resolver las 5.881
localizaciones del subconjunto auditado. Un eventual proyecto debería medir
coincidencias únicas y ambigüedades con el callejero actual e histórico y
revisar las condiciones de publicar puntos de VUT. Aquí se conserva la
abstención y se descarta la sustitución automática.

Huellas SHA-256 de las descargas usadas para el dictamen tabular:

| Recurso | SHA-256 |
| --- | --- |
| Museos JSON | `e2a2b4a7674aefaa5b5f26f23543c5d3b7e32ad8a11efb8a9f7cdd38a1439bf8` |
| Puntos de información JSON | `3c7a460fd26e14ad22ee4a734a311458167c5b0343cb1058c166abc71217376e` |
| Registro regional CSV | `7ae84ba0122fb46121a14d5cde8f2b57649b3a0f99546f0af12236aa7b852b38` |
| Registro regional JSON | `ce53f4e26d55f7d8045c2cd49c3a9961947f7e4bffd4a4f0ed0cddc07ae00457` |

## Candidato municipal CRTM y operación

Opción recomendada: recuentos independientes BiciMAD, Metro y Cercanías. La
interpretación de un agregado como sitios únicos exigiría una correspondencia
adicional de recintos multimodales. El campo `FECHAACTUAL` dice 29-may-2026 para
todos los registros de estaciones auditados. No garantiza servicio vigente.
Dentro del antiguo rectángulo quedaron 136 registros Metro y 10 Cercanías
del universo municipal de esta descarga. La recuperación de 106 y 29 registros
respectivamente amplía la extracción conocida y deja abierta la exhaustividad
del proveedor. El [GTFS Metro](https://datos.comunidad.madrid/dataset/red_de_metro_oferta_planificada_horarios_topologia)
y el [GTFS Cercanías](https://www.arcgis.com/home/item.html?id=1a25440bf66f499bae2657ec7fb40144)
sirven para cotejar vigencia y paradas padre con el catálogo de estaciones.
Los `stop_id` también describen elementos cuya relación con una estación debe
validarse. Los CSV y formatos GIS del portal son opciones de entrega de las
capas. La auditoría usa GeoJSON del servicio porque permite reconciliar
el conjunto de identidades directamente.

Las descargas GTFS confirman el límite de la comparación. Metro trae 1.050
filas de `stops.txt`: 240 con `location_type=1`, 290 con tipo 0 y 520
entradas o salidas (tipo 2). Su último día de servicio declarado es
27-may-2026. Cercanías trae 95 filas y no publica `location_type` ni
`parent_station` en la descarga. Su calendario alcanza el 19-dic-2026.
Esa vigencia programada no demuestra correspondencia con los 111 registros
GIS ni servicio efectivo. Las dos descargas son trazables por SHA-256
(`16e8e53ce16ab6d73efc2896be7aaeeb351a1f48f661ac7faa0a9e5b38204fb7` y
`d07ceca4adf103c3f3b05eb39a4f60a07243a43181fca01fc83dd9b9ac912f74`,
respectivamente). [GTFS Metro, descarga](https://www.arcgis.com/sharing/rest/content/items/5c7f2951962540d69ffe8f640d94c246/data) ·
[GTFS Cercanías, descarga](https://www.arcgis.com/sharing/rest/content/items/1a25440bf66f499bae2657ec7fb40144/data)


Para reconstruir el candidato fuera del repositorio, descargar una vez los
campos de estaciones y sus recuentos e identificadores. Registrar la hora UTC
de recuperación. El script valida los tres resultados en cada modo contra
la geometría municipal canónica y conserva sus huellas.

```sh
out=$(mktemp -d)
for layer in M4_Red M5_Red; do
  url="https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/$layer/FeatureServer/0/query"
  curl -fsSL "$url?where=1%3D1&outFields=%2A&outSR=4326&f=geojson" -o "$out/$layer.geojson" || exit 1
  curl -fsSL "$url?where=1%3D1&returnCountOnly=true&f=json" -o "$out/$layer-count.json" || exit 1
  curl -fsSL "$url?where=1%3D1&returnIdsOnly=true&f=json" -o "$out/$layer-ids.json" || exit 1
done
node scripts/audit_municipal_crtm.mjs "$out" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$out/crtm-candidato-municipal.json"
```

Antes de una integración operativa se revisaría cada modo con su propio
registro, guarda de identidad y fecha, comprobación de ediciones y abstención
territorial para geometrías que crucen el municipio. El candidato queda fuera
del sitio y del paquete científico. Las actualizaciones de CRTM, BiciMAD y
los catálogos municipales son automatizables con edición y huellas fijadas.
La recuperación del XML y la admisión de una fuente nueva requieren revisión
humana. HATI permanece experimental y fijo. El workflow de actualización y
sus guardas actuales conservan su configuración.

## Presentación y protección de los resultados

- Place muestra fichas del catálogo de museos cuando falta `info` y registros
  de estación BiciMAD cuando el combinado de movilidad queda retenido o falta
  CRTM. La fecha de estas líneas identifica la instantánea de despliegue.
  Un cero en la línea separada requiere una geometría íntegramente dentro
  del municipio y una fuente publicada. Se conservan recuentos positivos
  observados como registros dentro de una geometría, sin afirmar exhaustividad.
- El resumen compacto refleja la misma lectura. El encabezado identifica el
  radio restaurado o el polígono confirmado. HATI añade fecha, hora y
  muestras cuando hay datos. Cuando faltan, se declara «Fuera del ámbito
  piloto» solo si se puede demostrar disyunción. El estado apagado se conserva.
- Category Mix usa las categorías admisibles del contrato existente y
  señala las excluidas. Nearest se limita a registros cartografiados. Las
  líneas separadas quedan en Place. Los totales, densidades, deltas, halos,
  Bridge, Insight, respuestas de comandos, sesiones y dossiers conservan
  sus guardas. Spatial Comparison V2 conserva la fila por categoría cuando
  ambos lados comparten cobertura y fuente. City conserva sus series
  municipales independientes.

## Viabilidad térmica municipal

**MODIFY.** Un producto LST municipal tiene sentido como evidencia de
temperatura de superficie, con uso compatible con la hora de paso,
enmascaramiento de nubes, resolución y emisividad. Publicarlo separado de
la temperatura del aire, de la temperatura radiante media (MRT) y de UTCI.
[USGS Landsat Collection 2 Surface Temperature](https://www.usgs.gov/landsat-missions/landsat-collection-2-surface-temperature)

ERA5-HEAT estima UTCI y MRT a escala atmosférica (0,25°), útil como contexto
regional. Las observaciones de AEMET aportan condiciones meteorológicas de
estación que pueden servir de referencia o validación. La modelización de MRT a
escala urbana con SOLWEIG requiere geometría urbana, cobertura del suelo y
forzamiento meteorológico. Para UTCI debe añadirse viento, humedad, temperatura
del aire y validación independiente a la escala de la lectura. Una capa
municipal continua de UTCI queda fuera de esta fase y su ausencia no condiciona
la publicación de v1.0.0. [ERA5-HEAT](https://cds.climate.copernicus.eu/datasets/derived-utci-historical?tab=overview) ·
[AEMET OpenData](https://opendata.aemet.es/dist/) ·
[SOLWEIG en UMEP](https://umep-docs.readthedocs.io/en/latest/processor/Outdoor%20Thermal%20Comfort%20SOLWEIG.html)

## Efecto sobre Scientific Release v1.0.0

El registro operativo conserva sus fuentes y contratos. La semántica nueva
es una lectura descriptiva de categorías existentes. `CITATION.cff` y las
licencias se conservan. Se actualizan CHANGELOG, claims, atribuciones
documentadas y el borrador de descripción de v1.0.0. La nota de esta fase
entra en el archivo de software. El script experimental de auditoría y su
candidato CRTM quedan fuera de ese archivo y de las instrucciones de
recuperación del visor. El cierre técnico fija el árbol del que se regenera
el candidato final. La recuperación de las fuentes pendientes queda en el
[backlog del proyecto](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/blob/main/docs/STATUS.md#pendiente)
y deja de condicionar v1.0.0. La publicación del software sigue pendiente de
autorización en #284.
