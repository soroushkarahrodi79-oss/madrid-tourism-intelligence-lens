# Estado del proyecto (una página)

Verificado el **5-dic-2026**. #279 integró los candidatos Data Reliability V1 en `main` @ `3df58bef529c39f8b4ee0e87962c55e70179287a` (historia conserva el head revisado `84a9de0`); Test y Deploy pasaron y se verificó la identidad de ese despliegue. #278 actualiza este estado y limita el schedule a hotelería INE y VUT, sin activar el cron. Detalle en [`DATA_RELIABILITY_V1.md`](DATA_RELIABILITY_V1.md); cierre de seguimiento en [issue #277](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/277).


## Professional GIS UX V1 (5-dic-2026)

**Estado `PROFESSIONAL_GIS_UX_V1_PRODUCTION_VERIFIED`.** El [PR #282](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/pull/282) se publicó en `953a70eea8118ce5c5a4d6e117a7e24a4705d58a`. [Test](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47521878200) pasó las 14 comprobaciones y [Deploy](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47521878199) terminó en verde. La [identidad pública de Pages](https://soroushkarahrodi79-oss.github.io/madrid-tourism-intelligence-lens/build-identity.json) y los SHA-256 de seis archivos de la aplicación y dos artefactos declarados en la identidad coinciden con ese commit. El manifiesto de despliegue pasó con cero errores y dos avisos por las abstenciones de `info` y `stay`.

- **Recorridos en producción.** Chromium a 1440 × 900, 1280 × 720 y 390 × 844 comprobó dibujo, edición y lectura de indicadores de un polígono, comparación de polígono y círculo con retorno al mapa y cambio PNOA de 2006 a 2014 frente a 2023 con restauración de la vista, la geometría y el foco. El [PR #282](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/pull/282) conserva la evidencia antes/después y las mediciones de contraste.
- **Aceptación visual.** El propietario confirmó expresamente el 5-dic-2026 que revisó y aceptó los tres recorridos. [#200](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/200) quedó cerrada. La investigación formal de accesibilidad y reconocimiento visual sigue en [#153](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/153).

## Scientific & Legal Governance — closure gate (5-dic-2026)

**Estado: `GOVERNANCE_TECHNICALLY_READY`, con dependencias externas explícitas.** Este cierre no constituye una determinación jurídica ni una validación científica independiente.

- **Trabajo técnico completado.** El PR documental [#280](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/pull/280), con head revisado `d258a0a08a24bf21fb11aa347ce383d1055c61d6`, se integró como `aa5da4d5b67bcafa6789a954355a8780df7a3799`, con Test y Deploy verdes en ese despliegue. Ese commit es el pin canónico de Lens para MCP v0.5.1.
- **Consulta externa:** el correo a `legal-questions@osmfoundation.org` está preparado en [`OSMF_LWG_CONSULTATION_DRAFT.md`](OSMF_LWG_CONSULTATION_DRAFT.md), sin enviar. Envío y respuesta siguen pendientes. La incertidumbre de clasificación ODbL sobre la tabla histórica y resultados dinámicos continúa abierta; enviar la consulta no la resolvería.
- **MCP v0.5.1 y Lens #267.** El [PR #44 de SK Lab](https://github.com/soroushkarahrodi79-oss/sk-spatial-intelligence-lab/pull/44) quedó integrado como `a2db2465ed1b6633ae11dd773a164f2a9d286285`, con [CI verde](https://github.com/soroushkarahrodi79-oss/sk-spatial-intelligence-lab/actions/runs/47513318769). Se verificó la paridad de `AMBITO_BUILDING_LICENCES` en los 724 ámbitos (233 `COUNTED`, 433 `ZERO_MATCHES` válidos y 58 `NO_EVIDENCE_FOR_SCOPE`), y las 12 huellas del pin coinciden también con Lens `953a70e`. [#267 se cerró como completada](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/267#issuecomment-7437098112). El runtime v0.5.1 está preparado en aislamiento. Según el cierre, Claude Code sigue en el runtime anterior y Claude Desktop carece de una entrada `madrid-evidence`. La activación local requiere decisión del propietario.
- **Urban What-If:** permanece desactivado; la decisión de publicación queda pendiente de orientación suficiente y decisión explícita del propietario. Las exportaciones restringidas siguen desactivadas.
- **Historial y release:** el CSV histórico permanece en el repositorio y su historial Git no se reescribió. No se modificaron licencias. La release científica v1.0.0 y su DOI de software independiente en Zenodo quedan pendientes; no se publicó tag ni DOI.

## Core Indicator Coverage & Recovery V1 (5-dic-2026)

**Estado `CORE_INDICATOR_COVERAGE_V1_PRODUCTION_VERIFIED`.** El [PR #287](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/pull/287) integró el head revisado `c43621d84fc71cf09f1e21417d23447d1e39cd39` en `afdb0fe0cadb885309e014a6990904e34fab2753`. [CI del PR](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47570867774) · [Test de main](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47572500122) · [Deploy](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47572500090) · [Seguimiento #286](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/286).

En Pages, los recorridos ES/EN cubrieron Sol, Quintana, Timón y Los Jerónimos, Compare A/B y la exportación de evidencia. Place muestra fichas de museo y registros BiciMAD como lecturas separadas cuando corresponde. Los ceros válidos se limitan a fuentes y geometrías con cobertura. Continúan las abstenciones de `info` y `stay`, la guarda de extracción CRTM y el dominio del piloto HATI. Las comprobaciones de identidad incluyen el código afectado y el registro de fuentes. [Contrato y fuentes](CORE_INDICATOR_COVERAGE_V1.md).

## Scientific Software Release v1.0.0

**`SCIENTIFIC_RELEASE_V1_PUBLISHED_AND_DOI_VERIFIED`.** La release científica
`v1.0.0` está publicada en GitHub y Zenodo. Zenodo registra el software como
público, con fecha efectiva `2026-12-05`, versión `1.0.0`, licencia MIT y el
único autor declarado en `CITATION.cff`.

- **Zenodo, versión:** [10.5281/zenodo.24905327](https://doi.org/10.5281/zenodo.24905327) · [registro público](https://zenodo.org/records/24905327).
- **Zenodo, concepto:** [10.5281/zenodo.24905326](https://doi.org/10.5281/zenodo.24905326), que resuelve a la versión publicada.
- **Artefacto:** `madrid-urban-evidence-lens-1.0.0.zip`, 3.209.680 bytes. SHA-256 verificado tanto en la release de GitHub como tras descargarlo de Zenodo: `edbe37b9510e9888e807159cda99c15674b0b9a61051a52f87cd60f574015f2a`.
- **Identidad congelada:** etiqueta `v1.0.0` sobre `8d163653ed06b3a3e9e1f2072ce222c1c5d5ea73`. Ni la etiqueta ni los archivos publicados se modifican.
- **Relaciones:** los DOI `10.5281/zenodo.24664797` y `10.5281/zenodo.24288645` se citan como conjuntos de datos; la release de GitHub se identifica como el mismo software.
- **Alcance:** se conservan las limitaciones científicas y de licencias descritas en el depósito. La validación formal con personas y accesibilidad permanece abierta en [#153](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/153), como línea de investigación independiente.

El depósito, la resolución de ambos DOI, los metadatos públicos y la identidad del
archivo se registraron en [#284](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/284).
La reconciliación documental quedó integrada en [PR #289](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/pull/289); la release
congelada y el despliegue de Pages no se alteraron por este registro bibliográfico.

**Spatial Comparison V2 · RELEASED / PRODUCTION_VERIFIED.** La [prueba de aceptación](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47161731412) aprobó 14 comprobaciones y el [despliegue de verificación](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47161731345) publicó `e164c8e`. El commit posterior `7ec2c52` (#276) volvió a desplegar correctamente: [Test](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47168505631) y [Deploy](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47168505747); se verificó la identidad pública de ese despliegue. Su manifiesto registra cero errores y un aviso por alojamientos no disponibles. Chromium automatizado comprobó polígono–polígono y los dos órdenes mixtos en el sitio público, con la tabla visible en Compare, el foco de POI operativo y los alcances A/B correctos. La pareja de prueba poligonal mostró 33 y 54 registros, con B−A de −3,22 registros/km². [Contrato y evidencia](SPATIAL_COMPARISON_V2.md) · [Backlog](GATE_K_URBAN_DECISION_WORKSPACE.md#backlog-de-spatial-comparison-v2).

**Consolidación cerrada, 2-dic-2026.** `main` @ `4ceba394` incluye #266, #268 y #269. Para ese commit, [Test](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/46768575819) y [Deploy to GitHub Pages](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/46768575618) terminaron en verde. En producción, `data/network/reach/SHA256SUMS` coincide byte a byte con `main`; sus siete archivos pasan SHA-256 (7/7). `index.html`, `js/network-reach-view.js`, `js/network-reach.js` y `css/app.css` también coinciden byte a byte con `main`. Esto cierra la paridad de publicación y deja verificado en ese despliegue el código de atribución móvil de #253 y la interfaz T10. La evidencia de móvil es automatizada en Chromium; no afirma pruebas en hardware físico ni en WebKit.

**Despliegue restablecido, 1-dic-2026 16:19 UTC.** Entre el 30-nov 23:45 UTC y esa hora, cinco ejecuciones seguidas (`086157a`, `bd92a01`, `ba09957`, `1480956`, `5cee591`) terminaron en rojo porque la capa `stay` devolvía cero registros geocodificados y el validador se niega a publicar evidencia incompleta, así que el sitio público se quedó servido desde `8dacd3e` (30-nov, 23:08 UTC) durante 16 horas y media. La ejecución 46689414895 publicó `870dc1a` con `build_state=pass`, 0 errores y 1 aviso (la capa de alojamientos, no disponible). Con ella llegaron por fin al sitio público #259, #260, #262, #263, #264 y #265. Regla que sigue valiendo: antes de dar un cambio por publicado, comprobar la última ejecución del workflow, no solo el merge.

**Causa, verificada el 1-dic-2026 (no es nuestro código):** Madrid Destino migró su portal turístico. `www.esmadrid.com` redirige ahora toda petición, también la de este XML, a `www.madridcitytourism.com`, que responde 200 con el HTML de su portada (`content_type: text/html`, 952.113 bytes, raíz `html`, cero nodos `latitude`; comprobado desde un runner de GitHub Actions). La misma ruta en el dominio nuevo da 404, y el conjunto `300032-0-turismo-alojamientos` de datos.madrid.es sigue activo pero solo *enlaza* el fichero, así que no hay ruta alternativa que repuntar. El último despliegue que obtuvo el feed (30-nov, 23:08 UTC) trajo 613 registros. Detalle en [`DATA_PROVENANCE.md`](DATA_PROVENANCE.md) § *Accommodation feed withdrawal*. Arreglado en #265 (fusionada, `870dc1a`): la ausencia declarada deja de bloquear la publicación, las guardas de corrupción de la capa siguen intactas y el navegador abstiene en lugar de sustituir el feed por la muestra curada. **La capa de alojamientos y su métrica están en estado «no disponible» en el sitio público**, y lo seguirán hasta que el publicador restablezca una ruta: `data/runtime_poi.json` sirve `layers.stay = []` con `status.stay.ok = false`.

## Público

| Qué | Desde | Evidencia | Límite principal |
|---|---|---|---|
| Visor base (modos Place / Compare / City, capas oficiales) | antes de nov-2026 | despliegue de GitHub Pages | ver [`CLAIMS_AND_LIMITATIONS.md`](CLAIMS_AND_LIMITATIONS.md) |
| Spatial Comparison V2 · Comparar → Áreas Lens | 3-dic-2026, #275 (`e164c8e`) | polígono–polígono y pares mixtos verificados en Pages | tasas y deltas sujetos a cobertura y elegibilidad. El aviso de solapamiento informa de observaciones potencialmente compartidas |
| Network Evidence V1: vista **agregada**, 5 barrios | 30-nov-2026, 09:01 UTC (#245) | `NETWORK_EVIDENCE_PUBLIC_ACTIVATED = true` (`js/app.js`) | solo recuentos; nada por portal |
| Network Reach 2B: alcance peatonal desde un punto, **solo San Isidro** | 30-nov-2026, merge 18:52 UTC y despliegue en verde 18:54 UTC (#251) | `NETWORK_REACH_PUBLIC_ACTIVATED = true` (`js/app.js`); `data/network/reach/manifest.json` con `publication_status: PUBLIC` | un barrio; distancia modelizada sobre OSM sin auditoría de campo |
| Dynamic Network Compare A/B (T10) | 2-dic-2026, `main` @ `4ceba394` (#269) | sección opcional, apagada por defecto, en la tarjeta de Network Reach; despliegue en verde en el run 46768575618 | comparación en el mismo barrio, umbral y categoría; sin índice compuesto ni exportación del registro |
| Grafo peatonal de San Isidro (solo OSM) | igual que Network Reach | `data/network/reach/network/`, **ODbL 1.0**, con `LICENSE.md`, `README.md` y huella en `SHA256SUMS` | se distribuye; la consulta al LWG sobre esta forma de distribución no se ha enviado |
| 38 instalaciones deportivas municipales | igual que Network Reach | `data/network/reach/municipal/`, **CC BY 4.0**, archivo separado del grafo | el navegador une ambos archivos; nunca se fusionan en disco |
| Extractos OSM históricos (fuente del grafo) | antes de #245 | Zenodo [10.5281/zenodo.24288645](https://doi.org/10.5281/zenodo.24288645) y [10.5281/zenodo.24664797](https://doi.org/10.5281/zenodo.24664797), ODbL 1.0 | — |

## Solo en local o fuera del despliegue

| Qué | Situación |
|---|---|
| Resultados por portal de Network Evidence (`data/network/local/`) | ignorados por Git; nunca publicados |
| Tabla por dirección del piloto (`research/network_accessibility_pilot/results/origin_facility_distances.csv`) | excluida del artefacto de Pages por `scripts/pages_exclusions.json` (el workflow falla si se sirviera), **pero sigue en el repositorio público y en su historial**. No es una retirada |
| Dossier dinámico de Network Reach (exportación por punto) | **desactivado** en la vista pública; solo en modo local (`?networkReach=1` en un host local), con estado `LOCAL_ONLY` |
| Dossier de Network Reach y exportación del registro Dynamic Network Compare | dossier por punto `LOCAL_ONLY` (no público); exportación del registro Compare desactivada en vista pública y local mientras siga pendiente la duda 4b del LWG. La interfaz A/B sí es pública desde T10 (#269) y no exporta el registro |

## Decidido

| Decisión | Fecha | Dónde consta |
|---|---|---|
| Publicación mínima de Network Reach (opción A): grafo ODbL aparte, instalaciones CC BY aparte, exportación desactivada | 30-nov-2026 | [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §7.3 |
| No hacer un depósito nuevo en Zenodo para el grafo por ahora | 30-nov-2026 | [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §7.2 |
| Si la respuesta del LWG lo exige, el grafo se retira o se ajusta | 30-nov-2026 | [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §7.3 |
| Periodo de consolidación (verificación, documentación, Compare con el grafo real) antes de abrir nuevas fases de red | 30-nov-2026 | decisión del propietario; fuera del repositorio |
| Marco de indicadores V1: unidad de análisis por barrio, normalización **por 1.000 residentes**, guarda de concentración de VUT (unidades por licencia ≥ 3) y masa mínima de 5 unidades | 1-dic-2026 | [`INDICATOR_FRAMEWORK_V1.md`](INDICATOR_FRAMEWORK_V1.md) §3 y §9 |
| Cerradas las issues de UX #194 (dirección visual), #195 (botón de dibujo) y #219 (controlador PNOA compacto), con sus comentarios de cierre. En esa fecha #200 y #153 seguían abiertas | 30-nov-2026, 23:16 UTC | las propias issues en GitHub |

## Pendiente

Data Reliability V1 está verificado en producción. `info` y `stay` quedan como mantenimiento externo; la ausencia de cobertura mantiene abstenciones y no equivale a cero. La política de frescura V1 y candidaturas INE/VUT/licencias están aprobadas. El cron no se activa y ninguna candidatura se aprueba ni publica automáticamente.


| Qué | Bloquea | Quién decide |
|---|---|---|
| `stay`: esperar una ruta XML oficial vigente para `300032-0-turismo-alojamientos`; el enlace actual redirige a la portada HTML. La solicitud técnica está preparada, no enviada; la abstención continúa | recuperar la capa `stay` con procedencia oficial | mantenimiento externo; no bloquea Data Reliability V1 |
| `info`: esperar recuperación/documentación oficial de cobertura para `201105-0-informacion-turismo`; se observa 1 punto frente al mínimo de 4 y se mantiene la abstención | restablecer cobertura suficiente sin relajar el mínimo | mantenimiento externo; no bloquea Data Reliability V1 |
| Enviar la consulta al OSMF Licensing Working Group ([borrador](OSMF_LWG_CONSULTATION_DRAFT.md), sin enviar) | reactivar el dossier por punto; Compare con exportación | propietario |
| Activación deliberada del runtime local MCP v0.5.1 en Claude Code. La reconciliación técnica ya se cerró en [#267](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/267) | usar el runtime v0.5.1 en la configuración activa local | propietario |
| ~~Probar Compare Core con el grafo real~~ hecho en #255; ~~interfaz de Compare~~ hecha en T10 ([`NETWORK_COMPARE_V1.md`](NETWORK_COMPARE_V1.md) §7) | — | — |
| Validación con personas de #153 (abierta): protocolo, reclutamiento y sesiones. No la cubre #200 | cualquier afirmación de accesibilidad validada | propietario |
| Autorizar la publicación científica de `v1.0.0` en [#284](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/284) tras verificar el ZIP final | etiqueta, GitHub Release y depósito manual de Software en Zenodo | propietario |
| Geocodificación conservadora del registro autonómico de alojamientos mediante el Callejero Oficial | posible inventario independiente que conserve la unidad de registro y documente coincidencias y casos sin resolver | línea futura, fuera de v1.0.0 |
| Integración municipal CRTM por modo tras corroborar la vigencia y la correspondencia operativa de Metro y Cercanías | ampliar la cobertura con procedencia y guardas por modo | línea futura, fuera de v1.0.0 |
| Temperatura superficial municipal (LST) como producto independiente | evidencia de temperatura de superficie con resolución, hora de paso y máscara de nubes | línea futura, fuera de v1.0.0 |
| UTCI urbano tras validación científica suficiente a la escala de la lectura | evidencia térmica modelizada con forzamiento meteorológico, MRT y validación independiente | línea futura, fuera de v1.0.0 |
| Distinguir en la tarjeta de UTCI una lectura puntual de una sola muestra HATI de una media de varias muestras. Hoy ambas se rotulan «UTCI media»: la tarjeta declara el tamaño de muestra, así que no afirma nada falso, pero una sola muestra no tiene dispersión y el marco de indicadores V1 aplica una masa mínima de 5 en otras métricas y aquí ninguna. No se modifica HATI-Madrid | presentación del indicador térmico dentro de su dominio experimental | línea futura, fuera de v1.0.0 |
| Decidir en una operación posterior si se configura `REFRESH_SOURCES_ENABLED=true`. Sigue ausente; #278 deja el schedule limitado a `hotel_demand` y `vut_licences`, mientras `urban_licences` permanece manual y requiere reconstrucción/revisión del crosswalk | iniciar generación periódica de candidatos revisables | propietario; no forma parte del cierre técnico |

Ninguna lectura de licencias de este proyecto ha sido revisada por un jurista. Separar archivos y declarar licencias es una decisión de diseño, no una garantía jurídica.

## Investigación · Lens Urban What-If

**P0–P2 completados.** El PR #272 integró el núcleo de investigación con exclusión de Pages. P2 finalizó en local para San Isidro (113), con paridad frente a Network Reach. Se conservan sus resultados y evidencias en el archivo local.

**P3 aceptado visualmente por el propietario. P4 GO para beta limitada. P5 entregado con la beta desactivada en #274.** En Pages (`e164c8e`), `URBAN_WHAT_IF_BETA_ENABLED = false` y la ruta de la beta devuelve 404. El candidato se limita a San Isidro y ADD_FACILITY con cálculo en navegador. La revisión local de los artefactos comprueba ambas configuraciones en copias temporales. La activación requiere autorización expresa. La consulta al LWG queda sin enviar y la clasificación de las salidas dinámicas es provisional. La revisión de escritorio está completada, la validación formal con usuarios se difiere y la validación presencial queda fuera de V1. [Procedimiento P5](URBAN_WHAT_IF_V1.md#p5--entrega-desactivada-activación-y-reversión) · [Roadmap](GATE_K_URBAN_DECISION_WORKSPACE.md#191-lens-urban-what-if-p0p6) · [Issue #271](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/271).
