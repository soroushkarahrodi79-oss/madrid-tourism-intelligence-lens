# Data Reliability V1 — auditoría y dictamen

**Verificación:** 4-dic-2026 (Europe/Madrid). **Base:** `main` en
`7ec2c5222c091ca3297c6da19a4318dcfb83585b`. **Alcance:** P0–P5 del encargo,
sin activar automatización, publicar, desplegar ni cambiar datos.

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

**MODIFY.** La arquitectura existente falla de forma cerrada ante respuestas
corruptas, distingue el feed oficial de alojamiento no disponible y mantiene
las fechas y procedencias. Sin embargo, la automatización aún no permite una
actualización mensual desatendida: la variable que habilitaría el cron no está
definida; el último `dry_run` documentado encontró guardas contradichas en dos
fuentes y un fallo no diagnosticado en una tercera; la ejecución manual
posterior solo contenía un ID no refrescable y no ejecutó builders. No procede
activar el cron.
Además, la interfaz expone fechas y cadencias, pero no calcula un estado común
`STALE`; la decisión de umbral y su tratamiento quedan pendientes. Ninguno de
estos hallazgos justifica inventar o sustituir datos.

## P0 — registro y clases de fuentes

Se contrastaron los IDs, artefactos, builders y fechas de
`data/source_registry.json` con `docs/DATA_PROVENANCE.md`, sus sidecars y los
contratos de validación. La cadencia describe lo declarado por el publicador;
`retrieved_at` es la descarga registrada; ninguna de las dos se presenta como
fecha de referencia si la fuente no la publica.

| Clase | Fuentes (ID canónico) | Situación observada y respuesta correcta |
|---|---|---|
| Rehechas al desplegar | `museum`, `info`, `bike`, `rail`, `park`, `stay` | El `runtime_poi.json` servido se generó el 3-dic-2026. Museums 69, información turística 10, BiciMAD 683, Metro/Cercanías 148 y parques 86 registros con `ok=true`. `stay` conserva capa vacía, `ok=false` y causa HTTP 200 con HTML; disponibilidad actual: no disponible. El recuento 0 es el tamaño de la capa fallida, no una observación de cero alojamientos. Frecuencia del publicador: no declarada en el registro para estas capas. |
| Rehecha al desplegar, evidencia observada | `pedestrian` | El artefacto público no contiene registros y lleva año de fuente 2024. Un 403 del endpoint municipal CKAN fue observado en Actions y está documentado en el historial de procedencia; el artefacto actual no conserva el error de esa ejecución. No hay cifra de actividad publicable mientras no exista una descarga validada. |
| Periódicas admitidas por `refresh-sources` | `hotel_demand`, `vut_licences`, `urban_licences` | INE hotelera: mensual, descarga 30-sep, 104 meses hasta 2026-08, último mes provisional. VUT con licencia: bimestral, descarga 30-sep, 1.025 expedientes concedidos con fechas 2019-03-06 a 2026-09-02; el publicador no declara fecha de referencia. Licencias urbanísticas: mensual, instantánea fechada 6-oct, cobertura de concesiones hasta 2026-09-30; el `dry_run` del 30-nov no completó el builder. Estos artefactos permanecen como instantáneas comprometidas, no como consultas en vivo. |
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
para comparar contenido, y solo actualiza la fecha de recuperación del
registro; no cambia guardas ni techos de interpretación. Después ejecuta los
builders que Pages necesita y el mismo validador de despliegue. Un error
restaura los artefactos comprometidos y hace fallar la ejecución. Los cambios
se preparan en rama y PR de borrador; nunca se empujan a `main`, fusionan ni
despliegan. `concurrency` serializa ejecuciones; permisos declarados: escritura
de contenidos y PR, sin secretos de fuente.

La ejecución manual `dry_run` 46534459220 del 30-nov (registrada en
`docs/SOURCE_REFRESH_V1.md`) observó cambios en hotelería y VUT que contradijeron
un valor fijado por fuente (1 en INE y 2 en VUT), y fallo del builder de
licencias urbanísticas. No reescribió instantáneas ni guardas, no creó PR y fue
sobre `8dacd3e`. La causa exacta del tercer fallo no quedó demostrada. La
ejecución manual posterior 46679459945 del 1-dic pidió `sources=stay`, que no
pertenece a la lista refrescable; terminó con error de uso antes de correr un
builder. Por tanto no es un fallo de fuente ni resolvió el `dry_run` anterior.
Es una defensa correcta frente a cambios inesperados, pero requiere revisión
humana antes de aceptar una nueva instantánea.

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

- `main` @ `7ec2c52` terminó con [Test verde](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47168505631)
  y [Deploy to GitHub Pages verde](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47168505747).
- La identidad pública de Pages declara ese mismo SHA. El manifiesto de
  `runtime_poi.json` prueba disponibilidad parcial y causa del alojamiento
  inválido, sin aceptar el HTML como XML.
- Los contratos de despliegue incluyen casos para alojamiento no disponible,
  fuentes no autorizadas, capa ausente y corrupción; `refresh_sources` tiene
  pruebas de sus tres fuentes admitidas, comparación sin relojes, restauración,
  guardas y cron desactivado por defecto. No se repitieron suites en esta rama:
  los cambios propuestos son solo documentación y la CI verde cubre el SHA base.
- No se afirma que esos checks prueben que todos los datos externos estén
  actualmente accesibles. La indisponibilidad externa está reportada como tal.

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

## Decisiones pendientes del propietario

1. Resolver los cambios legítimos/guardas contradichos de INE y VUT y
   diagnosticar el builder `urban_licences` antes de considerar un refresco
   normal.
2. Decidir más adelante si se habilita el cron mediante
   `REFRESH_SOURCES_ENABLED=true`; no se ha activado.
3. Definir, si se quiere una etiqueta `STALE`, tolerancia por fuente y texto de
   interfaz que no convierta antigüedad en una valoración de calidad.
4. Contactar con Madrid Destino/Ayuntamiento sobre una descarga oficial de
   alojamiento; no se envió correo.

**Conclusión:** la abstención ante errores y la trazabilidad están defendibles;
la fuente `stay` sigue no disponible y la actualización automática necesita
revisión humana antes de estar lista. Data Reliability V1 no queda en GO de
operación hasta resolver esas dependencias.

## Remediación técnica — ejecución del 4-dic-2026

**Estado: `REFRESH_PARTIALLY_READY`.** Se reejecutaron los tres IDs con el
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
que sigue bloqueado por `info`.

### Propuesta de frescura por fuente — para revisión humana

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
no debe superar el fallo independiente de `info` sin revisión de esa fuente.

## Cierre final — 4-dic-2026

**Dictamen: `REFRESH_READY_FOR_OWNER_APPROVAL`.** Este cierre sustituye el
estado provisional anterior de esta sección. Los PR siguen sin fusionar y la
decisión final de publicación pertenece al propietario.

### A. `info`: causa y abstención

No se encontró error de descarga, paginación o parsing en el JSON que usa
`build_runtime_poi.mjs`: el fichero directo responde HTTP 200, su `@graph` es
válido y contiene un registro válido, PK `178759`, el punto de información
turística de la Terminal 4 de Barajas. El CSV oficial también responde 200 y
contiene una fila con la misma PK; su cabecera declara UTF-8, pero sus bytes no
son UTF-8 estricto y requieren decodificación Windows-1252. El XML contiene el
mismo único registro. Son formatos del mismo conjunto, no fuentes
independientes. La acción `datastore_search` agotó el timeout en una consulta,
pero no es el endpoint que usa el builder, que descarga el JSON completo y no
pagina filas. El conjunto `201105-0-informacion-turismo` sigue activo; el
portal declara frecuencia diaria, dice que recoge lo que está publicado en
`madrid.es` y advierte explícitamente que la información puede no ser
exhaustiva. No encontramos aviso de migración ni una ruta oficial equivalente.

Por tanto, el **catálogo publicado** pasó de 10 a 1 registro, pero no se puede
demostrar que los otros nueve puntos hayan cerrado ni distinguir una reducción
del catálogo de una pérdida temporal de cobertura editorial. Los ficheros
originales con los diez registros no están versionados: el artefacto de auditoría
del despliegue expiró tras sus 30 días de retención. El portal no declara una
fecha de referencia o publicación separada de la actualización del recurso.

Se conserva `min_count=4` y `baseline_count=10`. Tras validar JSON, forma
`@graph`, nombres, IDs únicos, coordenadas finitas y ámbito, el builder deja
`layers.info=[]`, `status.info.ok=false` y `observed_count=1`; la interfaz usa
su estado explícito de no disponibilidad y no presenta el registro como
inventario ni como cero observado. El validador permite solo esta declaración
específica: una respuesta válida, no vacía, debajo del umbral. Descargas fallidas,
JSON/esquema incorrectos, coordenadas o IDs inválidos, respuesta vacía,
declaración malformada y una capa marcada `ok` con menos de cuatro registros
siguen bloqueando. La frecuencia declarada se registra como `DAILY`; referencia
y publicación continúan nulas. No se añadió un estado de interfaz.

### B. Callejero y licencias urbanísticas

El aumento de 325 filas netas del registro de licencias (20 ocurrencias se
retiran y 345 aparecen; 11.478 permanecen por NDP/fecha) es distinto de las
ediciones del callejero que también entran en el crosswalk:

| Entrada del crosswalk | Edición anterior | Edición candidata |
|---|---|---|
| Licencias | SHA `0f1009e3cfab7f3d02e180d9bda07e50b5539ffdccae70b941672f1046d0a8a0`, 2.921.075 bytes | SHA `94f58ac60a335ac14ea80393faf714e6a53a52dea7133ba342f1027ded2fb108`, 3.004.516 bytes |
| Callejero vigente | `direccionesvigentes_20261004.csv`, SHA `28b2ca7db810e23c0d5921ea2d3f79dceab3cad2d8d3947743476068960fbb28`, 34.712.120 bytes | `direccionesvigentes_20261129.csv`, SHA `dc063f6021f221237e4998261825b066e92590085de0592fa89ff87045b31da0`, 34.644.651 bytes |
| Callejero histórico | `direccionesevolucionhistorica_20261004.csv`, SHA `5e67975fdf066f76521308e702bab98620122b497133eda72526eaed80bebea5`, 62.676.776 bytes | `direccionesevolucionhistorica_20261129.csv`, SHA `e40132e57ace907302b39552afa9ab16d226149cab3d5e5c20c229ae1595845e`, 62.749.977 bytes |

En 11.478 observaciones con NDP/fecha compartidos, 21 cambiaron de estado o
procedencia al aplicar las nuevas ediciones de callejero (12 pasaron de vigente
a histórico, 4 de resuelto a discrepancia textual, 2 de histórico a discrepancia,
1 de no resuelto a discrepancia y 2 de discrepancia a ausente en el vigente).
Las otras 11.247 claves compartidas registran las nuevas huellas de callejero,
lo que no implica por sí mismo un cambio de coordenadas o de resolución. Por
eso el cambio de resueltas 11.265→11.581 no se atribuye solo a las nuevas
licencias. Se conservan las 21 columnas, los umbrales 0,90/9.000/20, el límite
de interpretación y el procedimiento manual de reconstruir y revisar el
crosswalk para cada nueva edición.

El producto derivado `AMBITO_BUILDING_LICENCES` se verificó con
`node scripts/build_ambito_building_licences.mjs --check`: coincide con un
rebuild fresco. Se reconcilian 5.974 licencias de obra ubicadas; 967 están en
ámbitos publicados, 354 en no publicados, 4.653 fuera y 130 sin resolver.
También pasan las suites de licencias urbanísticas, VUT, hotel y validación de
despliegue; no se ampliaron sus límites científicos.

### C. Integración y gate

La validación global real, tras reconstruir las snapshots de despliegue, termina
en `build_state=pass`, 0 errores y 2 avisos: `info` no disponible bajo el
umbral con una observación oficial retenida solo como evidencia diagnóstica, y
`stay` no disponible por la redirección HTML ya documentada. El resto de capas,
incluida la peatonal en esta ejecución, pasa. Suites locales: Node 1.591/1.594
(3 omitidas), Python 646 (51 omitidas); la suite específica del validador y
reconciliación pasa 197/197.

El último dry-run integral de Actions se lanzó en la rama funcional con los
tres IDs y terminó **verde**: los tres builders `unchanged`, cero pins
contradichos, `validate_deployment.mjs` exit 0, Node 1.591/1.594 (3 omitidas)
y Python 646 (42 omitidas). [Ejecución 47434232417](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47434232417).
En el manifiesto integral, `info` y `stay` son avisos de indisponibilidad
explícita, no errores. Una CI general verde no sustituye este run ni la
validación del manifiesto.

La orquestación de `hotel_demand` y `vut_licences` compara contenido y observa
los pins sin reescribirlos. En una ejecución normal, conserva los artefactos
cambiados, reescribe solo `retrieved_at`, registra la contradicción y el
workflow lleva los paths observados a una rama/PR de borrador aunque el gate
final quede rojo. En `dry_run`, restaura el checkout por contrato; no es la ruta
de preparación de un candidato. Por tanto, los cambios legítimos no se pierden
en el flujo normal y no se aprueban automáticamente. El cron sigue deshabilitado.

El builder urbano depende del crosswalk versionado y no lo reconstruye el
orquestador. Una nueva edición debe detenerse ante la SHA distinta; la persona
reconstruye y revisa manualmente el crosswalk con las versiones vigente e
histórica de callejero correspondientes. No se amplía esa automatización.

Orden recomendado: **#279 primero**, porque integra la abstención acotada y las
candidaturas revisables; ejecutar su despliegue validado al fusionar. Después
**#278**, que actualiza la documentación al comportamiento ya integrado. Ambos
PR siguen abiertos y no se fusionaron. Se recomienda completar las CI más
recientes de ambos antes de aprobar; fusionar `main` activa el despliegue.

### Decisiones del propietario

1. Aprobar `hotel_demand.reference_date` 2026-08→2026-10.
2. Aprobar los pins VUT 1.025→1.031 licencias y 1.483→1.490 unidades, teniendo
   presente que hubo revisiones históricas y que no son altas/bajas individuales
   verificadas.
3. Aprobar la huella de licencias y los nuevos callejeros del crosswalk en #279;
   conservar la revisión manual del crosswalk en futuras ediciones.
4. Aceptar la abstención temporal de `info` mientras el catálogo publicado siga
   por debajo de cuatro. Si el catálogo vuelve a cuatro o más registros válidos,
   el builder reanuda automáticamente la capa; no hay aprobación o publicación
   automática de los cambios científicos.
5. Aprobar como política V1 pendiente las propuestas de frescura por fuente; no
   se introducen nuevos estados de interfaz.

El cron permanece deshabilitado; el correo a Madrid Destino no se envió, las
licencias no cambiaron y Urban What-If sigue apagado.
