# Madrid Urban Evidence Lens v1.0.0

**Versión candidata sin publicar.** El alcance y el depósito manual en Zenodo
están aprobados. **Core Indicator Coverage & Recovery V1** está verificado
en producción y la recuperación de las fuentes pendientes sigue como trabajo
independiente. El ZIP final de candidatura identifica su SHA en
`RELEASE_COMMIT`. La fecha efectiva, la etiqueta y el DOI se asignarán al
publicar con autorización expresa en
[#284](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/284).

El despliegue de referencia para la verificación inicial del 5 de diciembre
de 2026 fue `953a70eea8118ce5c5a4d6e117a7e24a4705d58a`.

## 1. Preparación y alcance

| Requisito de la propuesta inicial | Estado y evidencia |
| --- | --- |
| Recuperar el despliegue | Data Reliability V1 se integró en #279 y se cerró #277. La referencia `953a70e` pasó Test y Deploy. Su manifiesto declaró abstenciones para `info` y `stay`. |
| Verificar paridad en producción | La consolidación documentada en [STATUS en GitHub](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/blob/main/docs/STATUS.md) cerró la paridad de Network Reach. #283 registra además la verificación de Professional GIS UX V1 y la comprobación de las 12 huellas del contrato MCP frente a `953a70e`. |
| Desambiguar la autoría | El [registro público de ORCID](https://orcid.org/0009-0003-8495-4601) identifica a Soroush Karahrodi. Figura como autor del software y como creador de los dos depósitos de datos consultados. OpenStreetMap conserva la atribución de los datos. |
| Resolver las consultas externas | La consulta al LWG está preparada y sigue pendiente de envío y respuesta. #153 sigue abierta para validación formal con personas. Ambos límites se declaran en la publicación. |

[Identidad pública](https://soroushkarahrodi79-oss.github.io/madrid-tourism-intelligence-lens/build-identity.json) · [Test de main](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47521878200) · [Deploy de main](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47521878199) · [PR documental #283](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/pull/283) · [Validación con personas #153](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/153)

`v1.0.0` identifica el primer alcance estable del visor, con contratos públicos
para la comparación espacial, la procedencia y la abstención. La versión
`v0.1.0` y las revisiones fijadas por commit también se pueden citar. `v0.1.0`
describe la lente inicial con evidencia HATI y precede a las capacidades aquí
documentadas. El alcance de la versión estable es el visor estático y sus
contratos documentados, sin compromiso de estabilidad para módulos internos.

MCP v0.5.1 está integrado en SK Lab mediante
[#44](https://github.com/soroushkarahrodi79-oss/sk-spatial-intelligence-lab/pull/44),
en `a2db2465ed1b6633ae11dd773a164f2a9d286285`, y #267 está cerrada.
La activación local sigue pendiente y queda fuera de esta versión del visor.

## 2. Borrador de notas para GitHub Release

### Madrid Urban Evidence Lens v1.0.0

- **Place, Compare y City** presentan evidencia documentada de urbanismo, turismo
  y movilidad en las unidades espaciales de cada fuente, con procedencia, ámbito,
  periodo y límites de interpretación.
- **Spatial Comparison V2** permite comparar círculos, polígonos dibujados y
  pares mixtos. La comparación declara las diferencias de soporte espacial.
  Compare ofrece además un recorrido separado para dos ámbitos oficiales.
- **Network Evidence** presenta resultados agregados en cinco barrios. **Network
  Reach y Dynamic Network Compare** se limitan a San Isidro. A/B compara dos
  orígenes en el mismo barrio, para el mismo umbral y la misma categoría de
  instalaciones deportivas.
- **PNOA Time Machine** permite contrastar coberturas históricas del IGN como
  referencia visual. Los mosaicos dependen del servicio WMS.
- **Data Reliability V1** documenta la frescura y las abstenciones de las fuentes.
  El [candidato Core Indicator Coverage V1](CORE_INDICATOR_COVERAGE_V1.md)
  muestra las fichas de museos y los registros BiciMAD por separado cuando
  el total queda indisponible o retenido.
  **Professional GIS UX V1** consolida jerarquía, paneles, controles cartográficos
  y legibilidad. Los recorridos automatizados en producción son evidencia
  técnica sobre esos recorridos.

El visor trabaja con ediciones de fuentes de cobertura y periodos diferentes y
carece de monitorización en tiempo real. La falta de evidencia produce una
abstención, nunca un cero observado. `info` y `stay` siguen en abstención mientras
no se recuperen y validen sus fuentes. El alcance peatonal modelizado carece de
certificación de transitabilidad física y de verificación de campo. La
accesibilidad carece de validación formal con usuarios. Las comparaciones son
descriptivas y el visor no realiza inferencias causales. Urban What-If y las
exportaciones restringidas quedan fuera de la publicación. Sigue pendiente
orientación sobre la tabla histórica por portal, el grafo derivado, la
logística de su oferta y las exportaciones o combinaciones dinámicas. Véanse
[Claims and limitations](CLAIMS_AND_LIMITATIONS.md) y
[Data provenance](DATA_PROVENANCE.md).

## 3. Qué se redistribuye

| Clase | En el ZIP de software | Por separado |
| --- | --- | --- |
| A · Código original MIT | Visor (`index.html`, `js/`, `css/`), herramientas seleccionadas de preparación/reconstrucción y los dos módulos que importa el constructor de San Isidro, licencia y dependencias declaradas. | La historia Git y las demás herramientas quedan en el repositorio. |
| B · Datos oficiales | Documentación de procedencia y referencias. | Catálogo y metadatos de cada editor. Algunos artefactos municipales son CC BY 4.0, otros mantienen condiciones propias. `RUNTIME_INPUTS.sha256` fija archivos concretos disponibles por separado para ejecutar el visor. |
| C · OSM | Método, referencias y avisos. | Dos depósitos históricos ODbL 1.0 con sus propios DOI. El grafo publicado de San Isidro mantiene ODbL 1.0 / DbCL 1.0 y sus avisos. Las instalaciones municipales mantienen CC BY 4.0 en un archivo aparte. |
| D · Material experimental | Solo dos módulos de código requeridos para reconstruir el grafo, sin resultados del piloto. | Urban What-If, otros pilotos, prototipos y material de investigación fuera del alcance. |
| E · Resultados derivados | Se excluyen todos los datos e instantáneas de la distribución de software, incluidos los resultados agregados y los de clasificación pendiente. | El agregado público se puede recuperar por separado con sus avisos. La recuperación documentada omite el CSV histórico y los resultados por portal o por punto restringidos. |
| F · Evidencia y documentación | Contratos y procedencia seleccionados, cuatro pruebas de código y huellas. | CI, capturas, grabaciones, pruebas dependientes de todo el repositorio y documentación histórica. |
| Dependencias redistribuidas | Leaflet bajo su licencia vendorizada BSD-2-Clause, Inter y Source Serif 4 bajo sus respectivas OFL 1.1. Se incluyen sus avisos íntegros. | Dependencias de pruebas desde npm mediante `npm ci`. Bibliotecas Python de reconstrucción desde sus distribuidores. |

El CSV `research/network_accessibility_pilot/results/origin_facility_distances.csv`
contiene 2.651 filas con identificadores de portal, direcciones, coordenadas,
identificadores de instalaciones y distancias calculadas sobre OSM, entre otros
campos. Combina fuentes municipales CC BY 4.0 con resultados derivados de una
red ODbL. La clasificación como *Produced Work*, base derivada o colectiva
sigue abierta. El archivo conserva su ubicación e historial Git y ya se excluye
de Pages. También queda fuera de los nuevos archivos de distribución y de
cualquier depósito de software. Las decisiones previas sobre publicación mínima
del grafo y separación de instalaciones siguen documentadas en
[Network Reach](NETWORK_REACH_V1.md#7-licencias). El criterio de archivo de
v1.0.0 no depende de extender esa lectura a nuevos materiales.

[Directrices de OSMF sobre Produced Work](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Produced_Work_-_Guideline) ·
[Consulta preparada al LWG en el repositorio](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/blob/main/docs/OSMF_LWG_CONSULTATION_DRAFT.md)

| Distribución | Contenido que debe comprobarse |
| --- | --- |
| Pages | Su flujo copia el checkout y aplica `scripts/pages_exclusions.json` al artefacto desplegado. Sus exclusiones solo tienen ese alcance. |
| ZIP y tar.gz automáticos de GitHub | Los dos archivos de `953a70e` incluyen el CSV, Urban What-If y el grafo. El candidato delimita los archivos de código fuente con `.gitattributes`. Verificar ambos formatos descargados por SHA contra `git archive`, con especial atención a los directorios de datos, experimentos y evidencias excluidos. |
| ZIP científico preparado | El script toma el árbol filtrado del commit y añade `RELEASE_COMMIT`, `MANIFEST.sha256` y `RUNTIME_INPUTS.sha256`. El SHA-256 externo fija el ZIP completo. |
| GitHub → Zenodo automático | Al habilitar el repositorio, una nueva release puede activar la ingestión del ZIP de fuente que toma la integración. Los assets adjuntos por el propietario no seleccionan el contenido de ese depósito. |
| Zenodo manual | Subir el ZIP científico verificado como **Software**, con sus huellas internas. Mantener el checksum completo en GitHub y en los metadatos del registro. Un solo ZIP cumple el requisito de empaquetado para consideración por Software Heritage. |

El depósito manual permite elegir exactamente el mismo ZIP que se adjunta a
GitHub y controlar su descripción y licencias.

[GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) ·
[GitHub source archives](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives) ·
[Git export-ignore](https://git-scm.com/docs/git-archive) ·
[Conexión automática de Zenodo](https://help.zenodo.org/docs/github/enable-repository/) ·
[Ingestión del ZIP fuente](https://github.com/inveniosoftware/invenio-github/blob/master/invenio_github/api.py) ·
[Manual de Zenodo para software](https://help.zenodo.org/docs/vcs/archive-software/manual-upload/)

## 4. Reproducibilidad

### Verificar y ejecutar el software

Desde un checkout de desarrollo, generar el ZIP del candidato con Python
3.12 y Git. Se lee el commit seleccionado, incluidos sus atributos de exportación.

```sh
python3 scripts/prepare_scientific_release.py <commit-aprobado> /ruta/a/salida
```

Desde la descarga del ZIP científico y su checksum, en macOS o Linux. Los
archivos automáticos de GitHub contienen el código fuente, y el ZIP adjunto
aporta además los manifiestos de integridad y de datos de referencia.

```sh
shasum -a 256 -c madrid-urban-evidence-lens-1.0.0.zip.sha256
unzip madrid-urban-evidence-lens-1.0.0.zip
cd madrid-urban-evidence-lens-1.0.0
shasum -a 256 -c MANIFEST.sha256
node --test tests/*.test.mjs
```

Para abrir el visor con las instantáneas de referencia, trabajar en una copia
extraída y recuperar los archivos por separado. Sus condiciones y atribuciones
siguen vigentes. El listado fija los bytes de Git y evita recuperar el árbol
completo. Se necesitan `curl`, `shasum` y acceso a GitHub.

```sh
release_commit=$(cat RELEASE_COMMIT)
source="https://raw.githubusercontent.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/${release_commit}"
while read -r hash relative_file; do
  mkdir -p "$(dirname "$relative_file")" || exit 1
  curl -fsSL "$source/$relative_file" -o "$relative_file" || exit 1
done < RUNTIME_INPUTS.sha256
shasum -a 256 -c RUNTIME_INPUTS.sha256
(cd data/network/reach && shasum -a 256 -c SHA256SUMS)
npm ci
python3 -m http.server 8000 --bind 127.0.0.1
```

Abrir `http://127.0.0.1:8000/?lg=es` para entrar directamente al visor.
La portada `discover/` y sus imágenes quedan en el repositorio. El visor usa
Leaflet local y no requiere compilación. `npm ci` instala las dependencias de desarrollo del lockfile
(Playwright 1.63.0 y su núcleo). Los navegadores de Playwright se recuperan por
separado con `npx --no-install playwright install chromium`. Las pruebas de
integración completas se ejecutan en el checkout de desarrollo en CI.

El perfil local con instantáneas Git puede mostrar muestras etiquetadas para
POI. Las abstenciones de producción de `info` y `stay` las declara el
`runtime_poi.json` generado en el despliegue. Para examinar ese comportamiento
en local, consultar el [manifiesto](https://soroushkarahrodi79-oss.github.io/madrid-tourism-intelligence-lens/data/deployment_manifest.json)
y recuperar `data/runtime_poi.json` y `data/pedestrian_activity.json` del mismo
despliegue mientras esté disponible, identificando el commit y registrando las
huellas de esas copias aparte. Esos bytes pueden cambiar entre despliegues.
Network Evidence requiere el resumen y su manifiesto. Reach y A/B requieren
además el grafo y las instalaciones, con sus respectivas licencias. Place y
Compare requieren geografía y artefactos municipales; City requiere las
instantáneas del INE. Las teselas base, el WMS del IGN y algunos enlaces y
recursos visuales externos requieren acceso a sus servicios.

### Reconstruir el grafo de San Isidro

Con la geografía de referencia recuperada como arriba, ejecutar desde el ZIP
extraído. Se requieren Python 3.12 y los paquetes fijados para este método
(`pyproj==3.7.2`, `shapely==2.1.2`, `numpy==2.5.5`). Registrar PROJ y GEOS
de la rueda de la plataforma, porque la proyección y la geometría pueden variar.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install pyproj==3.7.2 shapely==2.1.2 numpy==2.5.5
python -c 'import pyproj, shapely; print(pyproj.proj_version_str, shapely.geos_version_string)'
curl -fsSL 'https://zenodo.org/records/24288645/files/osm_highway_extract.json.gz?download=1' -o osm_highway_extract.json.gz
gunzip -kc osm_highway_extract.json.gz > osm_highway_extract.json
python scripts/build_network_reach_graph.py --extract osm_highway_extract.json
cmp data/network/local/reach/barrio-113-graph.json data/network/reach/network/barrio-113-graph.json
shasum -a 256 data/network/local/reach/barrio-113-graph.json
```

SHA-256 esperado del extracto descomprimido
`74416526312589d95fc5857c9469850545ec0649abbb197c49faca548d085edf`.
SHA-256 esperado del grafo
`d348c376aa0183ccf863d2bb45b752cdcdf62e401eca1dbb987e55c58ef2600c`.
Los cuatro recortes adicionales y las cinco extracciones de barreras se
encuentran en [el segundo depósito de datos](https://doi.org/10.5281/zenodo.24664797).

| Grado | Alcance |
| --- | --- |
| Exacto | ZIP científico reproducible para un mismo commit y archivos de software e instantáneas Git verificables por SHA-256. Pruebas esenciales de código fijadas en el paquete. |
| Exacto con fuentes externas archivadas | Reconstrucción del grafo San Isidro con el extracto OSM fijado por DOI, la geografía fijada por SHA y el entorno indicado. |
| Depende de servicios cambiantes | Generación de POI y aforos de despliegue, teselas, ortofotos y respuestas WMS. El manifiesto temporal describe peticiones y carece de hashes de imagen. |
| Sin reconstrucción exacta demostrada en esta preparación | Registros municipales originales de ediciones sustituidas, reconstrucción integral de todos los artefactos y experimentos históricos, y entorno completo de un despliegue pasado. Las instantáneas derivadas conservadas son verificables como archivos. |

## 5. Metadatos de Zenodo

| Campo | Valor previsto |
| --- | --- |
| Tipo y título | Software · Madrid Urban Evidence Lens |
| Versión | 1.0.0 |
| Autor y creador | Soroush Karahrodi · [ORCID 0009-0003-8495-4601](https://orcid.org/0009-0003-8495-4601) |
| Contribuciones, afiliación y financiación | Omitir campos sin contribuciones individualizadas, afiliación o financiación confirmadas para este depósito. Conservar atribuciones de terceros. |
| Editor y fecha | Zenodo. Introducir la fecha efectiva de primera publicación del paquete aprobado y reflejarla en la cita. |
| Licencias y acceso | MIT para código y documentación originales, BSD-2-Clause para Leaflet y OFL-1.1 para Inter y Source Serif 4. Registrar las licencias y su alcance en la descripción. Acceso público al ZIP validado tras aprobación. |
| Idiomas | Inglés y español. |
| Software | Aplicación web estática en JavaScript, con herramientas de preparación y reconstrucción en Python. Repositorio y URL de la versión en los campos específicos de software. |
| Palabras clave | Geographic information systems, spatial comparison, urban evidence, Madrid, tourism, data provenance, pedestrian networks, OpenStreetMap, reproducibility. |
| Repositorio y web | [Repositorio](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens) · [Aplicación pública](https://soroushkarahrodi79-oss.github.io/madrid-tourism-intelligence-lens/) |
| Relaciones | `Requires` con `10.5281/zenodo.24288645` para reconstrucción y `References` con `10.5281/zenodo.24664797`. `IsIdenticalTo` con el URL del ZIP adjunto a GitHub cuando se confirme igualdad. Incluir URL de la etiqueta, SHA completo y SHA-256 del archivo en las notas. |
| Identificador | DOI independiente para software, asignado por Zenodo al publicar. Los DOI de los datos identifican registros separados. |
| Archivo | `madrid-urban-evidence-lens-1.0.0.zip` verificado. |

### Description (English)

Madrid Urban Evidence Lens is bilingual, browser-based research software for
examining documented urban development, tourism and mobility evidence in Madrid.
Place, Compare and City expose the provenance, geographic scope, reference
periods and interpretation limits of the source data. Spatial Comparison V2
supports circles, drawn polygons and mixed pairs. Compare also offers a
separate workflow for two official planning areas. Network Evidence reports
aggregates for five neighbourhoods. Modelled pedestrian reach and A/B network
comparison cover San Isidro only. The PNOA Time Machine compares IGN historical
orthophotos as visual reference. The release includes the Data Reliability V1
source and abstention contracts and the Professional GIS UX V1 interface.

The application uses sources with different spatial and temporal coverage.
Unavailable evidence is reported as an abstention and the `info` and `stay`
layers abstain pending source recovery. Place can expose museum and BiciMAD
records as separately named partial evidence. HATI provides modelled UTCI
for sampled locations within its historical Madrid pilot. The viewer handles
dated editions and does not provide real-time monitoring or causal inference.
Modelled reach does not certify physical walkability. Formal user accessibility validation remains
pending. Urban What-If and restricted exports are outside the public release.
Specific ODbL classification and redistribution questions remain open. The
software archive includes source, documentation and tests with a file manifest.
Datasets and dynamic services are accessed separately under their own terms.

### Descripción en español

Madrid Urban Evidence Lens es software científico bilingüe que funciona en el
navegador para examinar evidencia documentada de urbanismo, turismo y movilidad
en Madrid. Place, Compare y City exponen la procedencia, el ámbito, los periodos
de referencia y los límites de interpretación de las fuentes. Spatial Comparison
V2 admite círculos, polígonos dibujados y pares mixtos. Compare ofrece también
un recorrido separado para dos ámbitos oficiales. Network Evidence
publica resultados agregados para cinco barrios. El alcance peatonal modelizado
y la comparación A/B de red se limitan a San Isidro. PNOA Time Machine contrasta
ortofotos históricas del IGN como referencia visual. La versión incorpora los
contratos de Data Reliability V1 y la interfaz de Professional GIS UX V1.

Las fuentes tienen coberturas y periodos distintos. La ausencia de evidencia se
expresa mediante abstención, nunca como cero observado. Las capas `info` y
`stay` siguen en abstención a la espera de recuperar sus fuentes. Place puede mostrar
registros de museos y BiciMAD como evidencia parcial identificada. HATI aporta
UTCI modelizado en las localizaciones muestreadas del piloto histórico de
Madrid. El visor usa ediciones con fecha, carece de monitorización en tiempo
real y no realiza inferencias causales. El alcance modelizado carece de
certificación de transitabilidad física. Queda pendiente la validación formal de accesibilidad
con usuarios. Urban What-If y las exportaciones restringidas quedan fuera de la
publicación. Siguen abiertas cuestiones específicas de clasificación y
redistribución ODbL. El archivo contiene código, documentación y pruebas con
huellas. Los datos y servicios dinámicos se consultan por separado conforme a
sus condiciones.

## 6. Integración y publicación

1. #283 y #285 cerraron la integración técnica de la propuesta. #287 cerró
   Core Indicator Coverage & Recovery V1. Los resultados por SHA de Test,
   Deploy, la identidad de Pages y los contratos afectados se registran en
   #284.
2. Revisar el candidato final y obtener autorización expresa en #284 para
   la etiqueta, la GitHub Release y el depósito manual en Zenodo.
3. Fijar el SHA definitivo y comprobar que la integración automática
   del repositorio en Zenodo está desactivada. Verificar por SHA los archivos
   automáticos de GitHub frente al inventario autorizado. Si el CSV o algún
   contenido excluido aparece, detener la publicación de GitHub hasta contar
   con una ruta de etiqueta y archivos aprobada.
4. Generar el ZIP científico dos veces desde el SHA congelado, comprobar la
   igualdad, extraer en un entorno limpio y comprobar sus huellas. Repetir
   las verificaciones afectadas por la fase de recuperación o por el cambio
   de SHA. Conservar el ZIP y su checksum fuera del árbol de Git.
5. Validar `CITATION.cff` con el esquema 1.2.0 y comprobar título, versión,
   autor, atribuciones y relaciones del depósito. Mantener la fecha efectiva
   en metadatos externos. La etiqueta y el manifiesto fijan el commit sin
   incorporar en CFF el SHA de su propio commit.
6. Con autorización, crear la etiqueta anotada `v1.0.0` sobre el SHA
   congelado y publicar GitHub Release con estas notas, el ZIP y el checksum.
   Verificar de nuevo el contenido descargado por etiqueta.
7. Depositar manualmente el mismo ZIP en Zenodo como Software. Revisar el
   registro, fecha efectiva y licencias antes de publicar. Zenodo permite
   reservar un DOI en un borrador, pero aquí es suficiente asignarlo al
   publicar e incorporar el enlace en las notas GitHub y otros metadatos
   externos. Así se conservan los bytes congelados.
8. Registrar el **DOI de versión** para las citas de v1.0.0 y el **DOI de
   concepto** para la serie de software. Descargar el ZIP de ambos sitios,
   comparar el SHA-256 y contrastar el manifiesto, el SHA de la etiqueta, el
   campo de versión y los DOI. Registrar el estado de Software Heritage si se
   informa. Para los cambios posteriores, crear una versión nueva del registro.

[CFF 1.2.0](https://github.com/citation-file-format/citation-file-format/blob/1.2.0/schema.json) ·
[Crear depósito](https://help.zenodo.org/docs/deposit/create-new-upload/) ·
[Licencias múltiples en Zenodo](https://help.zenodo.org/docs/deposit/describe-records/licenses/) ·
[Reserva de DOI](https://help.zenodo.org/docs/deposit/describe-records/reserve-doi/) ·
[DOI de versión y de concepto](https://zenodo.org/help/versioning)

## 7. Textos académicos reutilizables

Plantillas para usar después de verificar la publicación. Hasta ese momento,
describir el trabajo como candidato y citar por commit si se utilizó esa revisión.

- **Cita de software** · Karahrodi, S. (AAAA). *Madrid Urban Evidence Lens*
  (versión 1.0.0) [Software]. Zenodo. [DOI de versión].
- **ORCID** · Añadir mediante el DOI de versión y comprobar título, fecha y
  tipo de obra **Software**. [Instrucciones de ORCID](https://support.orcid.org/hc/en-us/articles/360022298153-Add-works-using-an-identifier)
- **ResearchGate** · Madrid Urban Evidence Lens 1.0.0 [Software de investigación].
  Visor GIS bilingüe para comparar evidencia urbana, turística y de movilidad
  en Madrid con procedencia y límites por fuente. Archivo de software [DOI de
  versión].
- **LinkedIn** · Madrid Urban Evidence Lens 1.0.0 reúne en un visor GIS
  documentación urbana, turística y de movilidad de Madrid. La versión permite
  comparar lugares y consultar la procedencia y los límites de cada lectura.
  Código y documentación de la versión [DOI de versión].
- **CV científico** · Karahrodi, S. · Madrid Urban Evidence Lens 1.0.0 ·
  Software científico GIS, MIT para código original · Zenodo, AAAA · [DOI de
  versión].
