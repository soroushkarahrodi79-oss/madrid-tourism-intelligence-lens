# Actualización programada de fuentes V1

De instantánea a monitorización mínima: cómo se vuelven a descargar las fuentes
comprometidas, qué se automatiza, qué **no** se automatiza a propósito y qué
fuentes quedan excluidas.

Piezas: `.github/workflows/refresh-sources.yml` (cuándo),
`scripts/refresh_sources.mjs` (qué), `data/source_registry.json` (sobre qué),
`tests/refresh_sources.test.mjs` (qué garantías están fijadas).

## 1. El problema que resuelve

Cada artefacto de datos de este repositorio es una instantánea comprometida:
`rebuilt_at_deploy: false` significa que un despliegue en verde **no** vuelve a
consultar al publicador. El 30-nov-2026, tres fuentes con cadencia declarada
llevaban entre ocho y nueve semanas sin reejecutarse (demanda hotelera del INE,
mensual, descargada el 30-sep; VUT, bimestral, 30-sep; licencias urbanísticas,
mensual, 6-oct), y no existía ningún workflow programado que las refrescara.
El riesgo no es técnico sino de interpretación: una cifra antigua presentada sin
señal de antigüedad se lee como actual.

## 2. Lo que hace una ejecución

```
REGISTRO -> REEJECUTAR EL BUILDER YA REGISTRADO -> COMPARAR IGNORANDO RELOJES
    -> ESCRIBIR SOLO retrieved_at -> VALIDAR -> PR EN BORRADOR + INFORME
```

1. Lee `data/source_registry.json` y, para cada fuente admitida, ejecuta **el
   builder que el propio registro nombra**. No hay segunda vía de ingesta: el
   orquestador no descarga, no parsea y no interpreta nada.
2. Compara el artefacto nuevo con el comprometido **eliminando los relojes de
   descarga** (`retrieved_at`, `generated_at`, a cualquier profundidad). Un
   builder siempre estampa su reloj, así que sin esta comparación un cron
   mensual abriría doce PR vacías al año.
3. Si el contenido cambió, copia el reloj del propio sidecar al campo
   `retrieved_at` del registro. Es el **único** campo que escribe, y la edición
   es textual y quirúrgica: reserializar el JSON convertiría `-3.0` en `-3`,
   expandiría los arrays de una línea y enterraría un cambio de una línea en un
   diff de mil.
4. Ejecuta `scripts/validate_deployment.mjs`, la misma puerta que el despliegue
   de Pages, precedida de los mismos tres builders de despliegue que ese
   workflow ejecuta (si no, la validación fallaría por motivos ajenos a la
   actualización).
5. Escribe un informe en Markdown, que es el cuerpo de la PR y el resumen de la
   ejecución.

La PR se abre **en borrador**, con `main` como base, asignada al propietario.
El workflow no fusiona, no despliega y no empuja a `main` en ningún caso:
en este proyecto fusionar es publicar.

## 3. Lo que no automatiza, a propósito

**Ningún guardarraíl se reescribe solo.** `expected_source_totals`,
`expected_counts`, `reference_date` y el resto de valores fijados del registro
existen para que un cambio de la fuente sea **visible** en una revisión. Si el
artefacto nuevo los contradice, el orquestador lo pone en una tabla del informe
(«campo, valor del registro, valor observado») y deja que una persona edite esas
líneas en la misma PR. Un script que actualiza su propia alarma no es una alarma.

**Los techos de interpretación no se tocan nunca.** Que una cifra cambie no
cambia nada de lo que el registro dice sobre lo que esa cifra *no* permite
concluir.

**La frescura no se inventa.** `retrieved_at` se copia del sidecar del
artefacto, nunca del reloj del proceso que ejecuta el workflow.

## 4. Cambio de esquema en origen

Los builders de este proyecto fallan cerrado: un `TIPO` de licencia que no está
en la taxonomía cerrada, una serie del INE que cambia de operación estadística o
una columna que desaparece abortan la construcción en vez de publicar un número
plausible y equivocado. El orquestador propaga ese fallo, restaura los archivos
comprometidos tal cual estaban, explica en el informe qué fuente falló y con qué
salida, y termina con código distinto de cero, de modo que la ejecución queda en
rojo. Un fallo de validación del despliegue o un guardarraíl contradicho tienen
el mismo efecto.

Dado que una PR abierta con `GITHUB_TOKEN` no dispara otros workflows, el propio
workflow de actualización ejecuta las suites de Node y de Python; sus resultados
van en una tabla al principio del cuerpo de la PR, y si alguna falló el título
empieza por `REVISAR:`.

## 5. Fuentes admitidas (3)

Criterios de admisión: ruta HTTPS pública, sin credenciales, sin *scraping* de
HTML, builder que falla cerrado ante un cambio de forma, y artefacto
comprometido que la puerta de despliegue ya verifica.

| Fuente | Builder | Ruta | Licencia | Cadencia declarada |
|---|---|---|---|---|
| `hotel_demand` | `scripts/build_destination_context.py` | API JSON Tempus3 del INE, series fijadas por código con su operación estadística verificada | [Aviso legal del INE](https://www.ine.es/aviso_legal) | mensual |
| `vut_licences` | `scripts/build_vut_licence_numerator.py` | XLSX + SHP estáticos de datos.madrid.es / geoportal.madrid.es | CC BY 4.0 | bimestral |
| `urban_licences` | `scripts/build_urban_licences.py` | API CKAN del catálogo + registro CSV publicado | CC BY 4.0, declarada en `data/planning/madrid_urban_licences.meta.json` (`source.licence`) y no en el registro | mensual |

Atribución: la actualización no cambia ninguna cadena de atribución ni ninguna
licencia. Cada artefacto sigue declarando su autoridad y su licencia en el
sidecar y en el registro, y la interfaz las muestra como antes.

Dependencias: `vut_licences` necesita `shapely` y `pyproj` en tiempo de
construcción (reproyección EPSG:25830 → EPSG:4326 y contención en el barrio
canónico), instaladas con las versiones que fija
`scripts/requirements-build.txt`. Las otras dos usan solo la biblioteca estándar
de Python. No se añade ninguna dependencia nueva al proyecto.

Dependencia que esta actualización **no** refresca: `urban_licences` resuelve
las direcciones contra el *crosswalk* de callejero comprometido
(`data/callejero/madrid_ndp_crosswalk.json`). Las localizaciones son tan frescas
como ese archivo y no más. Automatizar el callejero (cadencia semanal) es una
decisión aparte.

## 6. Fuentes excluidas y por qué

| Fuente | Motivo de la exclusión |
|---|---|
| `museum`, `info`, `bike`, `rail`, `stay`, `park`, `pedestrian` | `rebuilt_at_deploy: true`: se reconstruyen en cada despliegue, así que una actualización programada no añadiría nada |
| `callejero_ndp_crosswalk` | Cadencia semanal y es la dependencia de `urban_licences`: refrescar los dos a la vez mezclaría en un mismo diff un cambio de registro con un cambio de geografía administrativa. Candidata a una segunda fase, con su propia PR |
| `planning_ambito_state`, `planning_ambito_geometry` | Las ediciones son `.xls` BIFF8 heredados que el builder audita contra un esquema de época fijado; un cambio de edición es un trabajo de revisión, no una reejecución |
| `population`, `registered_unemployment_rate`, `municipality_reference_points`, `domestic_origin_context`, `hospitality_commercial_context` | Cadencia anual o no declarada; el coste de automatizarlas no se justifica frente a una reejecución manual al año |
| `hati`, `snapshot_fallback`, `geography` | Instantáneas de investigación o de referencia, sin cadencia de publicación |

Ninguna de las tres fuentes admitidas exige credencial ni *scraping* de HTML. Si
una pasara a exigirlo, queda fuera: la regla es explícita y la tabla de arriba es
el lugar donde se documenta.

## 7. Cuándo se ejecuta, y cómo se activa

El cron está escrito (`10 6 25 * *`, día 25 de cada mes): el día 25 cae después
de que el INE publique el mes provisional de ocupación hotelera (su calendario
dice «en torno al día 23 del mes siguiente»), y una ejecución mensual cubre
también el extracto bimestral de VUT y el registro mensual de licencias sin
sondearlos.

**El cron no está activo.** Toda ejecución programada termina de inmediato
mientras la variable de repositorio `REFRESH_SOURCES_ENABLED` no valga `true`
(Settings → Secrets and variables → Actions → Variables). Activarlo y
desactivarlo es un acto del propietario, revocable, que no exige editar este
workflow. Las ejecuciones manuales («Run workflow») funcionan siempre, y admiten
`sources` (lista de ids) y `dry_run`.

Sostenibilidad del cómputo: GitHub Actions no tiene coste en un repositorio
público, y el workflow está hecho igualmente para no desperdiciarlo. Una
ejecución al mes, un solo runner Ubuntu, sin matriz ni motores de navegador,
`pip` limitado a las dos bibliotecas que necesita el builder de VUT con caché
sobre el archivo de requisitos fijado, `concurrency` para que no haya dos
actualizaciones a la vez, y ninguna PR cuando los publicadores no han cambiado
nada. GitHub además desactiva los workflows programados tras 60 días sin
actividad en el repositorio; aquí eso es una propiedad deseable.

## 8. Histórico

Cada ejecución crea una rama propia, `data/refresh-sources-<fecha>-<run id>`, y
su propia PR. Ninguna ejecución reescribe la rama ni el commit de otra: cada
edición de cada fuente queda en el historial como su propio commit, con enlace a
la ejecución que la produjo. Si ya hay una PR de actualización abierta, la
ejecución siguiente empuja su rama, lo dice en el resumen y **no** abre una
segunda.

## 9. Uso manual

```bash
node scripts/refresh_sources.mjs --list                 # qué es refrescable y por qué
node scripts/refresh_sources.mjs --dry-run              # construir, comparar, no escribir
node scripts/refresh_sources.mjs --only hotel_demand    # una sola fuente
node scripts/refresh_sources.mjs --report informe.md    # informe a un archivo
```

Códigos de salida: `0` todo correcto; `1` un builder falló, la validación del
despliegue falló o un valor fijado quedó contradicho; `2` problema de uso o de
entorno. `REFRESH_SOURCES_PYTHON` cambia el intérprete (`python` en Windows, o
un doble de prueba para ejercitar el orquestador sin red).

## 10. Lo que esta pieza no es

No es datos en vivo: el navegador sigue leyendo artefactos comprometidos y nunca
llama a un servicio oficial en tiempo de ejecución. No es una serie temporal
propia: cada actualización sustituye la instantánea, y el historial de ediciones
vive en Git, no en el artefacto. No es una garantía de frescura: si el
publicador deja de publicar, esta pieza lo hace visible, no lo arregla.

## 11. Primera ejecución real (30-nov-2026, `dry_run`)

Ejecución manual `46534459220` sobre `main` @ `8dacd3e`, con `dry_run = true`:
nada escrito, ninguna PR abierta. Resultado observado, no inferido:

| Fuente | Resultado |
|---|---|
| `hotel_demand` | contenido nuevo; 1 valor fijado contradicho |
| `vut_licences` | contenido nuevo; 2 valores fijados contradichos |
| `urban_licences` | **el builder falló** (salida 1) |

Interpretación: las dos primeras confirman lo que la auditoría decía, que las
instantáneas de septiembre están desactualizadas, y confirman también que los
guardarraíles fijados se contradicen en la primera actualización real, tal como
se diseñó (§3).

El fallo de `urban_licences` no está diagnosticado. [H] Lo que sí está
comprobado: `datos.madrid.es` devuelve `403 Forbidden` a los runners de GitHub.
Se observó en esa misma ejecución (prebuild de peatones:
`CKAN DataStore: HTTP Error 403: Forbidden`) y también en el despliegue de Pages
en verde del mismo día (run 46533830271, `[pedestrian-activity] available=False
... route=none`), así que no es un incidente puntual de esta pieza: la capa de
peatones se publica como «sin evidencia» por ese motivo. [I] Inferencia, no
hecho: `urban_licences` descarga del mismo host y probablemente falla por lo
mismo, aunque usa `package_show` y la descarga del CSV y no el DataStore, que es
el endpoint donde el 403 está observado. `vut_licences`, en
`geoportal.madrid.es`, funcionó. Si se confirma, esa fuente no es automatizable
desde Actions y pasa a la tabla de exclusiones del §6 con ese motivo; la
ejecución siguiente lo dirá, porque el informe ya llega al log.

Defecto corregido a raíz de esta ejecución: el informe era el único sitio donde
vivía el error del builder y el workflow lo publicaba solo en el resumen de la
ejecución, así que el log —que es donde se lee un fallo— decía únicamente
«builder exited 1». Ahora el informe se escribe también en la salida de error
cuando la ejecución falla.

## 12. Cierre Data Reliability V1 (5-dic-2026)

El diagnóstico posterior resolvió el fallo del builder urbanístico: el fallo de
la ejecución inicial no demostró un HTTP 403. La comprobación separada confirmó
`package_show` y el CSV oficial, redirecciones y contenido recibidos, y las
dependencias locales; la ejecución integral posterior completó el builder
urbano. No se excluye `urban_licences` por bloqueo de runner. Cada nueva edición
requiere reconstrucción y revisión manual del crosswalk con las versiones
actual e histórica del callejero.

La [validación integral de refresco](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/actions/runs/47434232417)
corrió los tres IDs correctos. Los builders reportaron `unchanged`, no hubo
pins contradichos y el manifiesto terminó con cero errores y dos advertencias
explícitas, `info` y `stay`. El `dry_run` restaura los artefactos al terminar;
la ejecución normal conserva los artefactos cambiados y genera una rama/PR de
candidato para revisión. Ningún flujo aprueba ni publica automáticamente los
cambios científicos. La continuidad de VUT incorpora la advertencia de
revisiones históricas; los cambios netos no identifican altas o bajas
individuales.

El ajuste mínimo del workflow programa solo `hotel_demand` y `vut_licences` en
eventos `schedule`. `urban_licences` sigue seleccionable mediante despacho
manual. La variable `REFRESH_SOURCES_ENABLED` permanece sin configurar, por lo
que no se activa el cron en este cierre.

El propietario aprobó los pins/candidaturas, guardas estructurales y política
de frescura V1. `info` permanece en abstención mientras el catálogo entregue
menos de cuatro registros válidos; `stay` permanece en abstención mientras la
URL XML oficial entregue la portada HTML. Ambas dependencias quedan registradas
como mantenimiento pendiente, sin bloquear el cierre técnico. Ver
[`DATA_RELIABILITY_V1.md`](DATA_RELIABILITY_V1.md) y el estado de producción en
[`STATUS.md`](STATUS.md).
