# Estado del proyecto (una página)

Verificado el **1-dic-2026** sobre `main` @ `870dc1a` (merge de #265). Si esta fecha tiene más de un mes, desconfía de la página y compruébala contra `main`.

**Regla que conviene tener presente:** un merge en `main` despliega a GitHub Pages automáticamente (`.github/workflows/deploy-pages.yml`, `on: push: branches: [main]`). Fusionar es publicar.

**Despliegue restablecido, 1-dic-2026 16:19 UTC.** Entre el 30-nov 23:45 UTC y esa hora, cinco ejecuciones seguidas (`086157a`, `bd92a01`, `ba09957`, `1480956`, `5cee591`) terminaron en rojo porque la capa `stay` devolvía cero registros geocodificados y el validador se niega a publicar evidencia incompleta, así que el sitio público se quedó servido desde `8dacd3e` (30-nov, 23:08 UTC) durante 16 horas y media. La ejecución 46689414895 publicó `870dc1a` con `build_state=pass`, 0 errores y 1 aviso (la capa de alojamientos, no disponible). Con ella llegaron por fin al sitio público #259, #260, #262, #263, #264 y #265. Regla que sigue valiendo: antes de dar un cambio por publicado, comprobar la última ejecución del workflow, no solo el merge.

**Causa, verificada el 1-dic-2026 (no es nuestro código):** Madrid Destino migró su portal turístico. `www.esmadrid.com` redirige ahora toda petición, también la de este XML, a `www.madridcitytourism.com`, que responde 200 con el HTML de su portada (`content_type: text/html`, 952.113 bytes, raíz `html`, cero nodos `latitude`; comprobado desde un runner de GitHub Actions). La misma ruta en el dominio nuevo da 404, y el conjunto `300032-0-turismo-alojamientos` de datos.madrid.es sigue activo pero solo *enlaza* el fichero, así que no hay ruta alternativa que repuntar. El último despliegue que obtuvo el feed (30-nov, 23:08 UTC) trajo 613 registros. Detalle en [`DATA_PROVENANCE.md`](DATA_PROVENANCE.md) § *Accommodation feed withdrawal*. Arreglado en #265 (fusionada, `870dc1a`): la ausencia declarada deja de bloquear la publicación, las guardas de corrupción de la capa siguen intactas y el navegador abstiene en lugar de sustituir el feed por la muestra curada. **La capa de alojamientos y su métrica están en estado «no disponible» en el sitio público**, y lo seguirán hasta que el publicador restablezca una ruta: `data/runtime_poi.json` sirve `layers.stay = []` con `status.stay.ok = false`.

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
| Dynamic Network Compare (A/B) | núcleo en `main` (#250) y probado con el grafo real (#255); **interfaz** desde T10 (1-dic-2026) como sección opcional de la tarjeta de Network Reach, apagada por defecto. La exportación del registro sigue **desactivada en los dos modos** mientras no se resuelva la duda 4b |

## Decidido

| Decisión | Fecha | Dónde consta |
|---|---|---|
| Publicación mínima de Network Reach (opción A): grafo ODbL aparte, instalaciones CC BY aparte, exportación desactivada | 30-nov-2026 | [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §7.3 |
| No hacer un depósito nuevo en Zenodo para el grafo por ahora | 30-nov-2026 | [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §7.2 |
| Si la respuesta del LWG lo exige, el grafo se retira o se ajusta | 30-nov-2026 | [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §7.3 |
| Periodo de consolidación (verificación, documentación, Compare con el grafo real) antes de abrir nuevas fases de red | 30-nov-2026 | decisión del propietario; fuera del repositorio |
| Marco de indicadores V1: unidad de análisis por barrio, normalización **por 1.000 residentes**, guarda de concentración de VUT (unidades por licencia ≥ 3) y masa mínima de 5 unidades | 1-dic-2026 | [`INDICATOR_FRAMEWORK_V1.md`](INDICATOR_FRAMEWORK_V1.md) §3 y §9 |
| Cerradas las issues de UX #194 (dirección visual), #195 (botón de dibujo) y #219 (controlador PNOA compacto), con sus comentarios de cierre. #200 y #153 siguen abiertas | 30-nov-2026, 23:16 UTC | las propias issues en GitHub |

## Pendiente

| Qué | Bloquea | Quién decide |
|---|---|---|
| Avisar a Madrid Destino / al responsable del conjunto en datos.madrid.es (`dgtransparenciayc@madrid.es`) de que el enlace del feed de alojamientos está roto, o encontrar la ruta nueva si la publican | recuperar la capa `stay` con datos reales | propietario |
| Enviar la consulta al OSMF Licensing Working Group ([borrador](OSMF_LWG_CONSULTATION_DRAFT.md), sin enviar) | reactivar el dossier por punto; Compare con exportación | propietario |
| Verificar en producción las huellas y la atribución en móvil de Network Reach | dar por cerrada la publicación | — |
| ~~Probar Compare Core con el grafo real~~ hecho en #255; ~~interfaz de Compare~~ hecha en T10 ([`NETWORK_COMPARE_V1.md`](NETWORK_COMPARE_V1.md) §7) | — | — |
| Restos de #200 (UX-07, abierta): sustituir 8 glifos de texto (`⌕`, `☷`, `◎`, `▣`, `▢`, `▸`) por SVG de la familia elegida, revisar la competencia visual entre *clusters*/halos y geometrías A/B, y medir el contraste sobre ortofoto real | cerrar #200 | — |
| Revisión visual humana de los tres recorridos de #200 (dibujar y editar, comparar A/B, consultar histórico y volver) | cerrar #200 | propietario, nadie más puede hacerla |
| Validación con personas de #153 (abierta): protocolo, reclutamiento y sesiones. No la cubre #200 | cualquier afirmación de accesibilidad validada | propietario |
| Etiquetar `v1.0.0` ([propuesta](RELEASE_V1_0_0_PROPOSAL.md)), y el ORCID del autor que falta en `CITATION.cff` | que el software se pueda citar con una versión, no con un commit | propietario |
| Activar la actualización programada de fuentes: variable de repositorio `REFRESH_SOURCES_ENABLED = true` ([`SOURCE_REFRESH_V1.md`](SOURCE_REFRESH_V1.md) §7). El workflow existe y las ejecuciones manuales funcionan; el cron está inerte | que las tres fuentes mensuales/bimestrales dejen de envejecer sin avisar | propietario |

Ninguna lectura de licencias de este proyecto ha sido revisada por un jurista. Separar archivos y declarar licencias es una decisión de diseño, no una garantía jurídica.
