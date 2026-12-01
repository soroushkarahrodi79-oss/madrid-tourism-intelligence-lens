# Propuesta de etiqueta `v1.0.0`

**Estado: PROPUESTA. No ejecutada.** Crear la etiqueta y la *release* exige autorización
explícita del propietario, igual que conectar Zenodo con GitHub. Este documento existe para que
esa decisión se tome con los datos delante, no para anunciarla.

Redactado el 1-dic-2026 sobre `main` @ `ba09957`. Convención: **[H]** hecho verificado,
**[I]** inferencia, **[O]** opinión, **[X]** dato que falta.

---

## 1. Qué problema resuelve una etiqueta

Hoy el software no se puede citar. [H] No hay `CITATION.cff` en `main` antes de esta rama, no
hay DOI del código y la única etiqueta publicada, `v0.1.0` (25-sep-2026, `9d67f2c`), describe
una aplicación que ya no existe: se llamaba *Madrid Tourism Intelligence Lens* y su contenido
era la lente arrastrable con evidencia térmica HATI. [I] Citar `v0.1.0` para hablar de Network
Reach o del marco de indicadores sería describir mal el software.

La consecuencia práctica: cualquiera que quiera citar Lens en un trabajo (incluido tu TFM) solo
puede citar un commit, que no tiene título, ni fecha de publicación, ni archivo permanente.
Para ser citable como software hacen falta dos cosas, metadatos de cita y un identificador
persistente (Smith et al., 2016). Esta rama aporta la primera. La etiqueta es el paso que
habilita la segunda.

## 2. Qué se propone, exactamente

| Campo | Valor propuesto |
|---|---|
| Etiqueta | `v1.0.0` |
| Commit | el `main` del momento en que se autorice, **no** `ba09957` si `main` ha avanzado |
| Título de la *release* | Madrid Urban Evidence Lens v1.0.0 |
| Cuerpo | la sección «Unreleased» de [`CHANGELOG.md`](../CHANGELOG.md), más el bloque de limitaciones |
| Marcada como *pre-release* | **no** |
| Zenodo | **no se conecta.** Decisión vigente de no abrir un depósito nuevo (`NETWORK_REACH_V1.md` §7.2) |

### 2.1 Por qué `1.0.0` y no `0.2.0`

[O] A favor de `1.0.0`: lo que hay en `main` es un producto público con contratos escritos
(ámbito espacial y frescura en `js/evidence-scope.js`, techo de interpretación por fuente,
abstención explícita en lugar de cero), con reconstrucción byte a byte del grafo y con
atribución y licencias separadas en disco. Eso es una versión 1 defendible.

[O] En contra: el criterio de SemVer para `1.0.0` es tener una interfaz pública estable a la
que comprometerse. Lens no se compromete aún a estabilidad de nada: el visor es un sitio
estático sin API, los datos cambian de forma, y hay tres capacidades a medio camino (Compare sin
interfaz, cron inerte, dossier desactivado).

[O] Mi recomendación: **`v1.0.0`**, por una razón concreta y no de marketing. SemVer gobierna
la compatibilidad de una API para quien consume código; aquí el consumidor real no consume una
API, cita un estado. Lo que necesita es que la versión que cita esté archivada, descrita y
delimitada. Quedarse en `0.x` transmite «esto todavía no se puede citar», que es precisamente el
problema que estás cerrando. El coste de equivocarse es bajo: la siguiente versión será `1.1.0`
o `2.0.0` y nada se rompe.

### 2.2 Qué NO debe decir la *release*

- Que Lens monitoriza Madrid. [H] Reach cubre un barrio y Evidence cinco; cualquier afirmación
  sobre «Madrid» es extrapolación.
- Que los datos están verificados en campo. [H] `NETWORK_REACH_V1.md` §5: no hubo trabajo de
  campo ni auditoría de cobertura.
- Que hay conformidad WCAG o validación con personas. [H] #153 sigue abierta y es exactamente
  ese alcance.
- Que alguna lectura de licencias está revisada jurídicamente. [H] Ninguna lo está.

## 3. Bloqueos antes de etiquetar

Ordenados por gravedad. [O] El primero es, para mí, descalificante: una etiqueta es una
promesa de que ese estado es el que la gente ve.

1. **[H] El despliegue está roto desde el 30-nov 23:45 UTC.** Las tres últimas ejecuciones de
   *Deploy to GitHub Pages* (`086157a`, `bd92a01`, `ba09957`) fallaron: la capa `stay` devuelve
   cero registros geocodificados y el validador se niega a publicar evidencia incompleta. El
   sitio público sirve todavía `8dacd3e`. Etiquetar `ba09957` como `v1.0.0` crearía una versión
   «publicada» que nadie puede ver. **Arreglar el despliegue primero.**
2. **[H] La verificación posterior a la publicación de Network Reach no se ha hecho:** nadie ha
   comprobado que los archivos servidos en producción coincidan con `SHA256SUMS`. Es una
   comprobación de una tarde y es justo lo que una versión citable debe poder afirmar.
3. **[H] La consulta al OSMF LWG sigue sin enviar** mientras el grafo ODbL ya se distribuye. [I]
   No bloquea la etiqueta en lo técnico, pero sí conviene que la *release* diga en qué situación
   está, porque un lector que descargue el grafo tiene derecho a saberlo.
4. **[X] Falta tu ORCID** en `CITATION.cff`. Sin él, la cita no desambigua al autor. Si tienes
   uno, lo añado; si no, crearlo es gratis y lleva cinco minutos.

## 4. Lista de comprobación para el día de la etiqueta

Para que la haga quien tenga la autorización, en este orden:

1. El despliegue de `main` termina en verde y el sitio público sirve ese commit.
2. Huellas verificadas en producción contra `SHA256SUMS`; el resultado se anota en `docs/`.
3. `CHANGELOG.md`: la sección «Unreleased» pasa a `## [1.0.0] — AAAA-MM-DD` y se abre una
   «Unreleased» vacía; se actualizan los enlaces de comparación del pie.
4. `CITATION.cff`: se añaden `version: 1.0.0` y `date-released`, se actualiza `commit`, y se
   quita del comentario de cabecera la nota de que no hay versión. Validar el archivo otra vez.
5. Commit de esos dos archivos en `main`, y **etiqueta sobre ese commit**, no sobre el anterior.
6. *Release* en GitHub con el cuerpo del CHANGELOG y el bloque de limitaciones de §2.2.
7. Zenodo: no se toca, salvo autorización aparte. Si algún día se autoriza, el orden correcto es
   conectar Zenodo **antes** de publicar la *release*, porque Zenodo solo archiva las posteriores
   a la conexión. [I] Verificar ese comportamiento en la documentación de Zenodo antes de
   hacerlo; no lo he comprobado hoy.

## 5. Sostenibilidad

[O] Una etiqueta es la medida de sostenibilidad más barata de este proyecto: congela un estado
descrito y hace que el trabajo siga siendo utilizable y auditable cuando tú no estés
manteniéndolo. Sin versión citable, cientos de commits de disciplina metodológica dependen de que la
rama `main` siga existiendo y de que alguien sepa qué commit mirar. Con versión, el método
sobrevive al repositorio. El mismo argumento vale para el ahorro de esfuerzo ajeno: quien quiera
replicar no tiene que reconstruir el contexto, que es la parte más costosa de replicar un trabajo.

## 6. Referencias

Smith, A. M., Katz, D. S., & Niemeyer, K. E. (2016). Software citation principles. *PeerJ
Computer Science, 2*, e86. https://doi.org/10.7717/peerj-cs.86

Citation File Format. (2021). *Citation File Format (CFF) specification, version 1.2.0*.
https://github.com/citation-file-format/citation-file-format/blob/1.2.0/schema-guide.md
(Autoría completa y DOI de la especificación: [X] no verificados en esta sesión; el archivo de
este repositorio se validó contra el esquema JSON de la versión 1.2.0.)
