# Estado del proyecto (una página)

Verificado el **30-nov-2026** sobre `main` @ `8d1e1fa` (merge de #251). Si esta fecha tiene más de un mes, desconfía de la página y compruébala contra `main`.

**Regla que conviene tener presente:** un merge en `main` despliega a GitHub Pages automáticamente (`.github/workflows/deploy-pages.yml`, `on: push: branches: [main]`). Fusionar es publicar.

## Público

| Qué | Desde | Evidencia | Límite principal |
|---|---|---|---|
| Visor base (modos Place / Compare / City, capas oficiales) | antes de nov-2026 | despliegue de GitHub Pages | ver [`CLAIMS_AND_LIMITATIONS.md`](CLAIMS_AND_LIMITATIONS.md) |
| Network Evidence V1: vista **agregada**, 5 barrios | 30-nov-2026, 09:01 UTC (#245) | `NETWORK_EVIDENCE_PUBLIC_ACTIVATED = true` (`js/app.js`) | solo recuentos; nada por portal |
| Network Reach 2B: alcance peatonal desde un punto, **solo San Isidro** | 30-nov-2026, merge 18:52 UTC y despliegue en verde 18:54 UTC (#251) | `NETWORK_REACH_PUBLIC_ACTIVATED = true` (`js/app.js`); `data/network/reach/manifest.json` con `publication_status: PUBLIC` | un barrio; distancia modelizada sobre OSM sin auditoría de campo |
| Grafo peatonal de San Isidro (solo OSM) | igual que Network Reach | `data/network/reach/network/`, **ODbL 1.0**, con `LICENSE.md`, `README.md` y huella en `SHA256SUMS` | se distribuye; la consulta al LWG sobre esta forma de distribución no se ha enviado |
| 38 instalaciones deportivas municipales | igual que Network Reach | `data/network/reach/municipal/`, **CC BY 4.0**, archivo separado del grafo | el navegador une ambos archivos; nunca se fusionan en disco |
| Extractos OSM históricos (fuente del grafo) | antes de #245 | Zenodo [10.5281/zenodo.24288645](https://doi.org/10.5281/zenodo.24288645) y [10.5281/zenodo.24664797](https://doi.org/10.5281/zenodo.24664797), ODbL 1.0 | — |

No verificado en esta página: que los archivos servidos en producción coincidan byte a byte con `SHA256SUMS`. [X] Pendiente de la verificación posterior a la publicación.

## Solo en local o fuera del despliegue

| Qué | Situación |
|---|---|
| Resultados por portal de Network Evidence (`data/network/local/`) | ignorados por Git; nunca publicados |
| Tabla por dirección del piloto (`research/network_accessibility_pilot/results/origin_facility_distances.csv`) | excluida del artefacto de Pages por `scripts/pages_exclusions.json` (el workflow falla si se sirviera), **pero sigue en el repositorio público y en su historial**. No es una retirada |
| Dossier dinámico de Network Reach (exportación por punto) | **desactivado** en la vista pública; solo en modo local (`?networkReach=1` en un host local), con estado `LOCAL_ONLY` |
| Dynamic Network Compare (A/B) | el código está en `main` (#250, 30-nov-2026 17:42 UTC) pero **sin interfaz** y sin prueba con el grafo real; su registro es `LOCAL_ONLY` |

## Decidido

| Decisión | Fecha | Dónde consta |
|---|---|---|
| Publicación mínima de Network Reach (opción A): grafo ODbL aparte, instalaciones CC BY aparte, exportación desactivada | 30-nov-2026 | [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §7.3 |
| No hacer un depósito nuevo en Zenodo para el grafo por ahora | 30-nov-2026 | [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §7.2 |
| Si la respuesta del LWG lo exige, el grafo se retira o se ajusta | 30-nov-2026 | [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §7.3 |
| Periodo de consolidación (verificación, documentación, Compare con el grafo real) antes de abrir nuevas fases de red | 30-nov-2026 | decisión del propietario; fuera del repositorio |
| Marco de indicadores V1: unidad de análisis por barrio, normalización **por 1.000 residentes**, guarda de concentración de VUT (unidades por licencia ≥ 3) y masa mínima de 5 unidades | 1-dic-2026 | [`INDICATOR_FRAMEWORK_V1.md`](INDICATOR_FRAMEWORK_V1.md) §3 y §9 |

## Pendiente

| Qué | Bloquea | Quién decide |
|---|---|---|
| Enviar la consulta al OSMF Licensing Working Group ([borrador](OSMF_LWG_CONSULTATION_DRAFT.md), sin enviar) | reactivar el dossier por punto; Compare con exportación | propietario |
| Verificar en producción las huellas y la atribución en móvil de Network Reach | dar por cerrada la publicación | — |
| Probar Compare Core con el grafo real ([`NETWORK_COMPARE_V1.md`](NETWORK_COMPARE_V1.md) §6) | cualquier interfaz de Compare | — |
| Issues abiertas de UX: #219, #200, #195, #194, #153 | — | propietario |
| Activar la actualización programada de fuentes: variable de repositorio `REFRESH_SOURCES_ENABLED = true` ([`SOURCE_REFRESH_V1.md`](SOURCE_REFRESH_V1.md) §7). El workflow existe y las ejecuciones manuales funcionan; el cron está inerte | que las tres fuentes mensuales/bimestrales dejen de envejecer sin avisar | propietario |

Ninguna lectura de licencias de este proyecto ha sido revisada por un jurista. Separar archivos y declarar licencias es una decisión de diseño, no una garantía jurídica.
