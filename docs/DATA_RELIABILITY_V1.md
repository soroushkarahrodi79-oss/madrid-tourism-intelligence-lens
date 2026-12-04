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
