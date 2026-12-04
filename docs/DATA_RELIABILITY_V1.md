# Data Reliability V1 — cierre de producción

**Verificación:** 5-dic-2026 (Europe/Madrid). **Base funcional en producción:**
`main` @ `3df58bef529c39f8b4ee0e87962c55e70179287a` (merge de #279; conserva el
commit revisado `84a9de0`). **Estado:** `DATA_RELIABILITY_V1_PRODUCTION_VERIFIED`.
El [Test](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47440845776)
pasó y el [Deploy](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47440845822)
pasó en su segundo intento. La identidad pública de [GitHub Pages](https://soroushkarahrodi79-oss.github.io/madrid-tourism-intelligence-lens/build-identity.json)
coincide con `3df58be`; el manifiesto registra 0 errores y 2 avisos explícitos
(`info` y `stay`). #279 y sus candidatos están aprobados e integrados.

Este informe no crea un segundo catálogo. `data/source_registry.json` sigue
siendo el registro canónico de las 21 fuentes registradas. Para cada ID, ese
registro y el contrato enlazado aportan organismo, URL, licencia o condiciones
de reutilización, alcance,
artefacto, builder, fechas, cadencia, estado declarado por el publicador,
validadores/guardas e interpretación permitida. `docs/DATA_PROVENANCE.md` añade
el esquema, periodo, cobertura, dependencias analíticas y comportamiento ante
errores de los contratos de cada familia. Las instantáneas de red OSM se rigen
por sus contratos de Network Evidence/Reach y sus depósitos versionados; no se
duplican en el Evidence Registry.

## Dictamen ejecutivo

**`DATA_RELIABILITY_V1_PRODUCTION_VERIFIED`.** El propietario aprobó los
candidatos INE, VUT y licencias urbanísticas, la política de frescura V1, la
abstención de `info` y el mantenimiento de la abstención de `stay`. #279 se
fusionó y desplegó. La política no añade estados de interfaz.

El workflow prepara candidatos revisables. El cambio de workflow incluido en
#278 limita los eventos programados a `hotel_demand` y `vut_licences`; `urban_licences`
sigue disponible para despacho manual porque cada edición necesita reconstruir
y revisar el crosswalk. `REFRESH_SOURCES_ENABLED` permanece sin activar. La
indisponibilidad externa de `info` y `stay` queda registrada como mantenimiento
pendiente y no bloquea el cierre técnico.

## P0 — registro y clases de fuentes

Se contrastaron los IDs, artefactos, builders y fechas de
`data/source_registry.json` con `docs/DATA_PROVENANCE.md`, sus sidecars y los
contratos de validación. La cadencia describe lo declarado por el publicador;
`retrieved_at` es la descarga registrada; ninguna de las dos se presenta como
fecha de referencia si la fuente no la publica.

| Clase | Fuentes (ID canónico) | Situación observada y respuesta correcta |
|---|---|---|
| Rehechas al desplegar | `museum`, `info`, `bike`, `rail`, `park`, `stay` | Pages ejecutó el build del 4-dic-2026. `info` valida 1 registro oficial, pero publica 0 y `unavailable` al quedar bajo su mínimo estructural de 4 (basal 10); `stay` publica 0 y `unavailable` ante HTTP 200 con HTML. Ambos estados son abstenciones, no ceros observados. El manifiesto de producción tiene 0 errores y 2 avisos explícitos. |
| Rehecha al desplegar, evidencia observada | `pedestrian` | El artefacto público no contiene registros y lleva año de fuente 2024. Un 403 del endpoint municipal CKAN fue observado en Actions y está documentado en el historial de procedencia; el artefacto actual no conserva el error de esa ejecución. No hay cifra de actividad publicable mientras no exista una descarga validada. |
| Periódicas admitidas por `refresh-sources` | `hotel_demand`, `vut_licences`, `urban_licences` | INE hotelera: mensual, 106 meses hasta 2026-10; octubre provisional según el calendario oficial. VUT con licencia: bimestral, 1.031 expedientes concedidos y 1.490 unidades; el publicador no declara fecha de referencia y hay revisiones históricas. Licencias urbanísticas: mensual, 11.823 concesiones hasta 2026-10-30, 11.581 ubicadas y 242 no resueltas. Candidatos revisados, no consultas en vivo. El crosswalk de licencias se reconstruye/revisa manualmente por edición. |
| Periódicas/manuales fuera del refresco automático | `population`, `registered_unemployment_rate`, `planning_ambito_state`, `callejero_ndp_crosswalk` | Anual, anual, semestral y semanal respectivamente según el registro. La capa de licencias urbanísticas depende del crosswalk de callejero comprometido; el refresco conjunto mezcla dos cambios y se excluyó justificadamente. Revisar estas instantáneas conforme a sus contratos, sin inferir vigencia de un despliegue verde. |
| Referencia, investigación o cadencia no declarada | `hati`, `snapshot_fallback`, `geography`, `hospitality_commercial_context`, `domestic_origin_context`, `municipality_reference_points`, `planning_ambito_geometry` | Instantáneas fijadas, material histórico o cadencia no declarada; no se refrescan automáticamente. El fallback es una muestra heterogénea, con alojamientos derivados de OSM, y no reemplaza el feed Madrid Destino. HATI es evidencia de investigación fijada, no una observación actual. |

La categoría de registro (`role`) no equivale a disponibilidad ni frescura. Las
fechas `null` exigidas por el contrato K2 significan que el publicador no
proporcionó ese campo; no se rellenan con la hora de build. Los formatos y
esquemas son específicos de cada contrato: entre otros, GeoJSON/CSV de POI,
XML para alojamientos, XLSX+SHP para licencias VUT, series JSON de INE y CSV/API
para licencias administrativas. Los builders validan campos, claves, geometría,
reconciliaciones y guardas de cobertura donde aplica; `validate_deployment.mjs`
es la puerta común antes de Pages. Una rotura de forma o de guardas hace fallar
la construcción/refresco, no genera una cifra territorial alternativa.

## P1 — alojamientos turísticos de Madrid Destino

**Dictamen: NO DISPONIBLE; sin alternativa oficial equivalente verificada.**

- [`300032-0-turismo-alojamientos`](https://datos.madrid.es/dataset/300032-0-turismo-alojamientos)
  sigue publicado en Datos Abiertos del
  Ayuntamiento y lista siete recursos XML por idioma. El recurso español
  conserva formato y MIME `application/xml`, pero su enlace de descarga redirige
  a `https://www.madridcitytourism.com/`.
- Comprobación reproducible del 4-dic-2026 con solicitudes GET y seguimiento de
  redirecciones: la URL antigua `https://www.esmadrid.com/opendata/alojamientos_v1_es.xml`
  devolvió HTTP 200, URL final `https://www.madridcitytourism.com/`,
  `text/html` y documento HTML; el XML bajo el dominio nuevo devolvió 404. La
  ruta de descarga del recurso municipal también terminó en la portada HTML.
- El builder comprobó `Content-Type`, estructura XML y nodos de coordenadas:
  el último artefacto de Pages registra cero puntos y el motivo
  `http_status=200 ... content_type=text/html ... root=html ... latitude_nodes=0`.
  El 200, por tanto, no se acepta como datos.
- La [nota municipal de lanzamiento](https://www.madrid.es/portales/munimadrid/es/Inicio/El-Ayuntamiento/Notas-de-prensa-de-hoy/Madrid-transforma-su-promocion-turistica-con-madridcitytourism-com-una-plataforma-inteligente-impulsada-por-inteligencia-artificial-y-datos/?vgnextchannel=2fe262215c483510VgnVCM2000001f4a900aRCRD&vgnextfmt=default&vgnextoid=e55f740270732a10VgnVCM2000001f4a900aRCRD)
  confirma que `madridcitytourism.com` sustituye a esMADRID.com, pero no
  documenta una nueva ruta de exportación del dataset. El [PDF de estructura de
  Madrid Destino](https://datos.madrid.es/en/dataset/300032-0-turismo-alojamientos/resource/300032-6-turismo-alojamientos/download/300032-6-turismo-alojamientos.pdf)
  (versión marzo 2024) define
  alojamientos de la ciudad y alrededores, fichas del portal, coordenadas y
  categorías; una página promocional o una API distinta no demuestra el mismo
  universo ni la misma estructura.
- El fallback empaquetado usa OSM y tiene otra procedencia, licencia y universo.
  No se activa para la ausencia declarada. `stay` y las métricas dependientes
  deben seguir absteniéndose; no se afirma que haya cero alojamientos.

**Comparabilidad:** la última versión válida documentada fue de 613 registros
(30-nov-2026, antes del fallo). Ninguna nueva ruta oficial válida fue hallada,
por lo que no hay una versión candidata que comparar. No se propone adaptación
ni cambio de esquema. El recurso municipal sigue publicando una licencia de
reutilización específica; no se reasigna licencia. Contactar a Madrid Destino o
al responsable municipal sigue pendiente del propietario. No se envió correo.

## P2 — workflow de refresco

`.github/workflows/refresh-sources.yml` está **activo como workflow**, con
`workflow_dispatch` y cron mensual `10 6 25 * *` UTC. El job programado tiene
la condición `vars.REFRESH_SOURCES_ENABLED == 'true'`; la lectura de la variable
de Actions el 4-dic devolvió **“not found”**. El cron, por tanto, queda
deshabilitado. La ejecución manual no depende de esa variable. No hubo
ejecuciones `schedule` en el historial consultado.

El orquestador admite exactamente tres IDs: `hotel_demand`, `vut_licences` y
`urban_licences`. Reusa sus builders, elimina `retrieved_at`/`generated_at`
para comparar contenido y registra recuperación sin aprobar pins ni guardas.
En ejecución normal conserva los artefactos fuente observados y prepara una
rama/PR de candidato; nunca fusiona ni publica automáticamente. El `dry_run`
restaura los archivos por contrato. Un error de builder o de validación queda
visible en el informe y detiene el gate.

La modificación mínima preparada en #278 limita **solo el evento `schedule`**
a `hotel_demand,vut_licences`. La ejecución manual conserva el selector
explícito, incluido `urban_licences`; esa fuente exige reconstruir y revisar el
crosswalk con las versiones vigente e histórica del callejero para cada edición.
`REFRESH_SOURCES_ENABLED` sigue sin configurarse, por lo que el cron permanece
inactivo. No se activa como parte de este cierre.

La ejecución integral real de Actions [47434232417](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47434232417)
completó los tres IDs: los builders quedaron `unchanged`, no hubo contradicción
de pin ni cambio de artefacto, y la validación del manifiesto terminó con
`build_state=pass`, cero errores y dos avisos (`info` y `stay`). Es distinta de
la CI general. Los hallazgos de la ejecución del 30-nov son históricos y quedan
resueltos por las candidaturas revisadas en #279; no se vuelven a presentar
como gate pendiente.

**Coste:** el repositorio es público; GitHub documenta que los runners
estándar hospedados en repositorios públicos no generan cargos ([billing and
usage](https://docs.github.com/en/actions/concepts/billing-and-usage)). No se
verificó el uso/coste de cuenta. El
workflow ejecuta como máximo un runner Ubuntu por ejecución, sin matriz ni
navegadores y con timeout de 60 minutos; una frecuencia mensual significa como
máximo 12 ejecuciones programadas al año una vez autorizado y habilitado el
cron. Ese es el límite configurado, no una medición de duración real. Pip
instala solo Shapely y pyproj fijados con caché.

## P3 — disponibilidad, antigüedad y abstención

Lens no usa un enum transversal con los nombres `AVAILABLE/STALE/UNAVAILABLE/
INVALID/NOT_EVALUATED`. Los contratos preservan cinco campos K2 —referencia,
publicación, recuperación, cadencia y estado declarado por el publicador— y
varios contratos de producto tienen estados locales. No debe leerse el estado
del publicador (`PROVISIONAL`, `NOT_DECLARED_BY_PUBLISHER`, etc.) como estado de
disponibilidad.

- **Disponible:** una capa solo se presenta con los artefactos y campos que
  pasaron su builder/validación. El `runtime_poi` actual publica sus capas
  operativas disponibles y marca `stay` no disponible.
- **No disponible / sin evidencia:** `stay` vacío con `ok=false` y la
  actividad peatonal sin registros no se deben leer como cero observado. La
  interfaz/exportación conservan estados, procedencia y fechas; las
  comparaciones que no cumplen cobertura son withheld/abstenciones.
- **Inválido:** el builder/validador rechaza HTML, esquemas incompatibles,
  coordenadas fuera de sus guardas o descensos de cobertura relevantes antes de
  publicar. No hay degradación a una afirmación derivada del error.
- **No evaluado:** ciertos contratos locales expresan carga pendiente o ámbito
  no evaluado; no se reasigna a cero ni se ofrece un valor más cercano.
- **Antigüedad (`STALE`):** no se calcula un umbral general. Las vistas de City,
  Place y Evidence & limits muestran el periodo/fecha de referencia cuando la
  fuente lo publica, y la procedencia muestra la fecha de recuperación y
  cadencia. Las exportaciones incluyen procedencia y frescura. Por ejemplo,
  City lleva hotelería hasta 2026-08 (provisional), recuperada 2026-09-30; no se
  denomina “actual”. El diseño no asigna automáticamente una etiqueta stale
  porque el umbral/gracia por fuente no está acordado. Esta es una limitación
  visible que requiere decisión del propietario antes de prometer avisos de
  caducidad.

VUT con licencia es una capa administrativa aparte de `stay`: cuenta licencias
concedidas y unidades recogidas en esas licencias, por barrio. No representa
todo alojamiento ni VUT en operación y no se reparte en círculos. La
excepcional semántica de un cero queda limitada a ese extracto completo y su
cobertura municipal, según su contrato.

## P4 — evidencia técnica y científica

- El commit funcional `3df58bef529c39f8b4ee0e87962c55e70179287a` (#279) pasó
  [Test](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47440845776)
  y [Deploy](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47440845822);
  la identidad pública de Pages confirma ese SHA. El primer intento del job de
  Pages falló transitoriamente y el reintento terminó en verde.
- Los artefactos públicos de INE, VUT, licencias y el registro de fuentes se
  cotejaron con `main`; la validación del manifiesto informa 0 errores y dos
  avisos de abstención (`info`, `stay`).
- El dry-run integral de refresco está enlazado en P2. El test unitario local
  del nuevo selector de schedule pasa 16/16; la CI de #278 en el head anterior
  pasó todas sus comprobaciones, y la revisión final del selector queda sujeta
  a la nueva CI de este commit.
- Ninguno de estos checks implica que todos los proveedores externos estén
  disponibles; esas dependencias están registradas como mantenimiento.

## P5 — operación y reversión mínima

1. Ejecutar manualmente `refresh-sources` con `dry_run=true`; conservar el
   resumen y clasificar cada fallo por fuente.
2. Si el builder o una guarda falla, no actualizar el guardrail para hacer
   pasar la fuente. Revisar el diff, el esquema, cobertura, periodos, unidades,
   semántica y licencia. El propietario decide si el cambio de fuente es
   aceptable; documentar guardas nuevas en la misma revisión humana.
3. Repetir dry-run y después ejecutar normal. Revisar artefactos y fechas,
   validación de despliegue, suites incluidas y el PR de borrador. El cron no
   participa en este procedimiento hasta una decisión expresa del propietario.
4. Si el PR no es defendible, cerrarlo sin merge y mantener la instantánea
   válida comprometida. Si un cambio ya fue fusionado, revertir el commit de
   datos mediante otro PR revisado; comprobar Test, Deploy y la identidad de
   Pages. Merge equivale a publicar.
5. Si un builder falla de forma sostenida, revisar el run y su resumen; el
   informe se conserva en Actions. Escalar al propietario/issues existente.
   Alojamiento: solicitar una ruta oficial a Madrid Destino/Ayuntamiento; no
   degradar a OSM ni enviar correo sin aprobación.

## Decisiones operativas posteriores

Las decisiones científicas de Data Reliability V1 quedaron aprobadas el
5-dic-2026. Como decisión operativa futura, el propietario aún puede activar
`REFRESH_SOURCES_ENABLED`; permanece ausente y no es condición para este cierre.
La solicitud sobre `stay` está preparada, no enviada. El mantenimiento de
`info` y `stay` se sigue conforme a sus contratos, sin relajar guardas.

**Nota histórica:** antes de la aprobación y de la remediación documentada abajo,
esta auditoría recomendaba no dar GO. Ese dictamen queda sustituido por el cierre
final de producción al final del documento.

## Remediación técnica — ejecución del 4-dic-2026 (histórico, revisado al cierre)

**Estado histórico al inicio de la remediación: `REFRESH_PARTIALLY_READY`.** Se ejecutaron los tres IDs con el
orquestador y sus builders. Las candidaturas siguientes se han preparado en una
rama funcional independiente de este PR documental. No se modificaron umbrales
estructurales ni techos de interpretación. Los nuevos valores fijados son
referencias observadas que requieren aprobación del propietario.

| Fuente | Causa y valores | Corrección preparada | Evidencia y pruebas | Decisión |
|---|---|---|---|---|
| `hotel_demand` | El pin `reference_date` 2026-08 contradijo la serie publicada hasta 2026-10. | Artefacto 104→106 meses; pin 2026-08→2026-10. Sin cambios en los 104 meses compartidos. | Mismo municipio 28079, operación INE 238 y series fijadas. Septiembre y octubre son provisionales. El calendario INE lista octubre el 23-nov y la nota oficial confirma esa publicación. | Apto para generar candidatos automáticos; propietario debe aprobar el pin y el artefacto. |
| `vut_licences` | Los pins `expected_source_totals.licences` 1.025→1.031 y `units` 1.483→1.490. El XLSX pasa de Last-Modified 7-sep a 4-nov; el extracto llega hasta concesiones de 20-oct. | Actualizados artefacto, sidecar y ambos pins. Se conservan 131 barrios y 106 con licencias. | 15 barrios cambiaron; los recuentos por año también revisan datos anteriores (2022: 133→132; 2023: 371→370). No se conservó el XLSX previo, así que los cambios no se pueden clasificar expediente por expediente. 30 pruebas Python y pruebas de despliegue/clientes cubren reconciliación y procedencia. | Apto para generar candidatos automáticos; revisión humana de aumentos, reducciones y pins. Referencia/publicación siguen indeterminadas. |
| `urban_licences` | El builder paró por contradicción SHA: crosswalk guardaba `0f1009e3cfab7f3d02e180d9bda07e50b5539ffdccae70b941672f1046d0a8a0`; CSV recibido fue `94f58ac60a335ac14ea80393faf714e6a53a52dea7133ba342f1027ded2fb108`. Era otra edición de datos, no cambio de esquema. No fue un 403: `package_show` respondió 200 (JSON, 8.719 bytes), el recurso CSV 200 (`text/csv`, 3.004.516 bytes) con 21 columnas esperadas. Una descarga local posterior a varias peticiones dio 403 transitorio; un `package_show`, `HEAD` y `GET` posterior volvió a dar 200. | Reconstruidos crosswalk y artefacto en la misma candidatura. CSV: 11.498→11.823 filas (+325 netas); identidad NDP/fecha: 11.478 permanecen, 20 se retiran y 345 aparecen. Crosswalk: 11.265→11.581 resueltas; 242 no resueltas. Actualizados artefactos, fingerprints y baselines observados. | `RESOLUCION=Conceder` en todas las filas; cero `TIPO` nuevos sin clasificar. Cobertura 97,97%→97,95%; histórico 86→98. Familias separadas 6.104/5.528/191; umbrales 0,90, 9.000 y 20 intactos. El run real del runner completó la descarga y los tres builders: no hay evidencia de bloqueo de GitHub. Builder urbano con stdlib; entorno local Python 3.12, Shapely 2.1.2 y pyproj 3.7.2 para VUT. | Candidatura válida. Toda edición exige crosswalk de la misma edición y revisión humana; no se cambia la guarda SHA para hacerla pasar. Automatizable como candidato mientras el portal responda. Plan manual reproducible si solo se bloquea la descarga: guardar el CSV oficial intacto como `640505-1-licencias-urbanisticas-otorgadas.csv` en un cache privado con su `Last-Modified`, `ETag` y `Content-Length` en el sidecar `.headers.json`; ejecutar `build_callejero_ndp_crosswalk.py --cache-dir <cache> --out-dir data/callejero`, luego `build_urban_licences.py --cache-dir <cache> --out-dir data/planning`, y revisar huellas, esquema, cobertura y diff. El `package_show` sigue siendo requisito para resolver URL/recurso; si también falla, detenerse. La automatización actual no consume ese cache; como el runner descargó correctamente, no se excluye ahora la fuente. |
| `stay` (alojamientos) | El catálogo `300032-0-turismo-alojamientos` sigue enlazando una ruta antigua. Esa ruta devuelve HTTP 200 tras redirigir a la portada HTML de Madrid City Tourism; la misma ruta bajo el dominio nuevo devuelve 404. | Se conserva `status.stay.ok=false` y la abstención. No se activó fallback ni se buscó otra ruta. | Catálogo municipal 200; XML antiguo termina en `https://www.madridcitytourism.com/`, `text/html`, raíz HTML y cero nodos de latitud; ruta nueva 404. El enlace PDF estructural de la documentación devuelve 200 `application/pdf`. | Sigue manual/no disponible hasta recibir del organismo la URL XML oficial. Correo preparado abajo, no enviado. |

### Reconciliación, fallos y reversibilidad

El dry-run integral final con `--only
hotel_demand,vut_licences,urban_licences` terminó los tres builders: **0 fallos,
0 pins contradichos, 3 fuentes sin cambios respecto a las candidaturas
comprometidas**. El comparador del orquestador ignoraba `generated_at` del
artefacto, pero no la huella del sidecar que incluye ese reloj, y marcaba cada
ejecución urbanística como cambio. Se corrigió para ignorar solo esa huella
derivada en la comparación de refresco; el validador de despliegue sigue
recalculando la huella íntegra. La descarga urbanística devolvió 403 en una
ejecución local después de varias descargas; una consulta posterior de
`package_show`, `HEAD` y `GET` al CSV oficial devolvió 200, con CSV de 3.004.516
bytes y SHA-256 `94f58ac60a335ac14ea80393faf714e6a53a52dea7133ba342f1027ded2fb108`.
No se atribuye el evento a un runner de GitHub.

El validador global del dry-run no quedó verde: `info` produjo 1 punto frente a
su mínimo 4 (basal 10 a 29-sep), una guarda independiente de estas tres fuentes.
Se conserva el mínimo. `stay` declaró su ausencia permitida; la capa peatonal
optativa quedó no disponible por un 403 del DataStore en ese prebuild y no
bloqueó. El run de Actions también terminó fallido por esta guarda, aunque el
paso de refresco individual terminó correctamente con las tres fuentes sin
fallos ni pins contradichos: 0 cambios de contenido y 3 fuentes `unchanged`.
En ese run Node pasó 1.588/1.591 (3 omitidas) y Python 646 (42 omitidas). El
resumen del workflow es [ejecución 47429778687](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47429778687).
El dry-run restauró las fuentes después de comparar; los artefactos funcionales
preparados son reversibles con un revert del PR sin tocar otras fuentes.

La primera suite integral Node tuvo una prueba inestable en un checkout macOS:
el CLI no reconocía su propia ruta cuando `/tmp` y `/private/tmp` eran alias.
Se corrigió la detección de entrada mediante ruta real. La suite Node pasó
1.588/1.591 (3 omitidas) y las suites Python 646 (42 omitidas en Actions; 51
omitidas localmente). La prueba aislada del CLI pasó 9/9. Esto no sustituye al
dry-run, cuyo estado de fuentes fue satisfactorio, ni al validador integral,
que en aquella ejecución seguía bloqueado por `info`; la abstención explícita y el dry-run global posterior quedaron validados en #279.

### Política de frescura V1 — aprobada por el propietario el 5-dic-2026

No se propone un estado transversal nuevo. La automatización puede producir una
señal de revisión específica por contrato:

- **INE:** referencia = último mes observado; publicación = fecha confirmada en
  el calendario/nota oficial (para octubre: 23-nov-2026); recuperación = reloj
  del builder (4-dic); disponibilidad = la serie JSON responde y pasa esquema.
  Comparar con el próximo día publicado del calendario INE y señalar retraso
  solo si sigue faltando el periodo publicado al vencer el plazo oficial más
  siete días. La edición presente estaba dentro de calendario; noviembre se
  publica el 22-dic según calendario 2026. Meses del año corriente mantienen
  estado provisional.
- **VUT:** referencia y publicación indeterminadas; recuperación = 4-dic;
  disponibilidad = XLSX y SHP descargables y builder válido; Last-Modified
  (4-nov) y grant-date hasta 20-oct son estados del recurso y de los registros.
  Por la cadencia bimestral declarada, proponer aviso de revisión si no cambia
  el recurso durante dos ciclos (cuatro meses), sin convertirlo en fecha de
  referencia ni en etiqueta de frescura del dato.
- **Licencias urbanísticas:** referencia y publicación indeterminadas;
  recuperación = 4-dic; disponibilidad = API/CSV y crosswalk exactos validados;
  cobertura del catálogo hasta 31-oct y Last-Modified 3-nov son evidencia del
  recurso, no fecha estadística. Por la cadencia mensual declarada, proponer
  revisión si el recurso no cambia durante dos ciclos (60 días). Mantener
  `source_period` nulo.

### Solicitud preparada, no enviada

**Asunto:** Ubicación vigente del catálogo XML oficial de alojamientos de
Madrid — conjunto 300032-0-turismo-alojamientos

Buenos días:

Estamos actualizando una integración del conjunto municipal
`300032-0-turismo-alojamientos`. El enlace XML publicado
(`https://www.esmadrid.com/opendata/alojamientos_v1_es.xml`) responde HTTP 200,
pero redirige a `https://www.madridcitytourism.com/` y entrega HTML
(`text/html`, raíz `html`, sin nodos de latitud); la misma ruta en el dominio
nuevo devuelve HTTP 404. ¿Podrían indicarnos la URL vigente del catálogo XML
oficial y, si procede, actualizar el recurso en datos.madrid.es? No hemos
reemplazado el feed ni inferido equivalencia con otra fuente.

Gracias,

### Referencias oficiales comprobadas

- [Calendario de disponibilidad del INE 2026](https://www.ine.es/dynt3/Calendario/es/calenHTML.htm?q=2026) y [nota EOH de octubre de 2026](https://www.ine.es/dyngs/Prensa/CTH1026.htm): HTTP 200.
- [Catálogo municipal VUT 300694](https://datos.madrid.es/dataset/300694-0-viviendas-turisticas-geoportal): HTTP 200.
- [Catálogo municipal de licencias 640505](https://datos.madrid.es/dataset/640505-0-licencias-urbanisticas-otorgadas) y [PDF de estructura](https://datos.madrid.es/id/dataset/640505-0-licencias-urbanisticas-otorgadas/resource/640505-2-licencias-urbanisticas-otorgadas/download/640505-2-licencias-urbanisticas-otorgadas.pdf): HTTP 200; PDF `application/pdf`.
- [Catálogo de alojamientos 300032](https://datos.madrid.es/dataset/300032-0-turismo-alojamientos): HTTP 200; el enlace XML está activo como enlace, pero entrega la portada HTML descrita arriba.

El cron sigue deshabilitado. No se fusionó PR, no hubo despliegue ni cambio de
licencia; Urban What-If no se activó. La aprobación pendiente es del propietario
para los nuevos pins y baselines documentales, y para el dry-run funcional que
la abstención estructural de `info` se conserva sin relajar el mínimo.

## Cierre final — 5-dic-2026

**Dictamen: `DATA_RELIABILITY_V1_PRODUCTION_VERIFIED`.** El propietario aprobó
los candidatos INE, VUT y licencias urbanísticas, las guardas documentadas, la
política de frescura V1, la abstención de `info` y el mantenimiento de la
abstención de `stay`. #279 se integró primero en `main` mediante el commit
`3df58bef529c39f8b4ee0e87962c55e70179287a`, conservando en su historia el head
revisado `84a9de0`. El Test y Deploy de ese commit terminaron en verde; el
Deploy necesitó reintentar el job de publicación tras un fallo transitorio de
Pages. La identidad pública de Pages quedó comprobada para `3df58be`.

La validación integral de las tres fuentes admitidas pasó: `hotel_demand`,
`vut_licences` y `urban_licences` no tenían cambios pendientes frente a las
candidaturas aceptadas. El manifiesto global quedó en `build_state=pass`, cero
errores y dos avisos explícitos. Las nuevas licencias se separaron de las
variaciones de callejero vigente e histórico en el crosswalk; los productos
derivados reconciliados incluyen `AMBITO_BUILDING_LICENCES`. Los mínimos y
límites de interpretación siguen intactos. En VUT, las revisiones históricas
impiden interpretar diferencias netas como altas/bajas individuales
verificadas.

### Mantenimiento externo registrado

- **`info`:** el conjunto `201105-0-informacion-turismo` entrega un registro
  validable frente al mínimo estructural de cuatro; el basal versionado era
  diez. No hay evidencia suficiente para distinguir una reducción real del
  catálogo de una pérdida editorial de cobertura. Se mantiene la abstención,
  con `observed_count=1`, inventario publicado vacío y advertencia visible. No
  equivale a cero observado. Se conserva `min_count=4` y la integridad del
  builder; revisar cuando el publicador restablezca al menos cuatro registros o
  documente una ruta oficial equivalente.
- **`stay`:** la URL XML del conjunto
  `300032-0-turismo-alojamientos` redirige con HTTP 200 a la portada de
  `madridcitytourism.com` (`text/html`, raíz `html`, sin coordenadas); la misma
  ruta en el dominio nuevo devuelve 404. La fuente sigue absteniéndose; no se
  usa el fallback OSM como equivalente. La petición de nueva URL está preparada
  en este documento y no se envió.

Estos dos asuntos quedan en mantenimiento pendiente y no bloquean el cierre
técnico. El manifiesto y Pages muestran indisponibilidad explícita, no cifras
cero ni sustituciones de procedencia.

### Operación aprobada

- La política de frescura V1 diferencia fecha de referencia, publicación,
  recuperación y disponibilidad según calendario oficial del INE y cadencias
  declaradas de VUT y licencias. Cuando la referencia/publicación no está
  declarada, permanece indeterminada; no se añade un estado transversal de UI.
- El workflow crea candidatos revisables. El schedule queda preparado para
  seleccionar solo `hotel_demand` y `vut_licences`; `urban_licences` se mantiene
  disponible en ejecución manual y requiere revisión manual del crosswalk.
- `REFRESH_SOURCES_ENABLED` permanece ausente/no activada. No se activa el cron.
  Ningún cambio científico se aprueba o publica automáticamente.
- `Urban What-If` permanece desactivado; no se enviaron correos.

### Evidencia de producción

La base funcional #279 está en `3df58bef529c39f8b4ee0e87962c55e70179287a`.
[CI Test](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47440845776)
y [CI Deploy](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47440845822)
terminaron en verde y la [identidad de Pages](https://soroushkarahrodi79-oss.github.io/madrid-tourism-intelligence-lens/build-identity.json)
confirmó el commit publicado. #278 actualiza este registro y prepara el filtro
de schedule; su merge y el despliegue de documentación se registran en
`STATUS.md` una vez completados. La issue principal es [#277](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/277).
