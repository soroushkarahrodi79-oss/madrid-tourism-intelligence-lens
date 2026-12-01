# Marco de indicadores urbano-turísticos V1

Estado: **V1 aprobada por el propietario el 1-dic-2026** (T06 del plan de seguimiento). Es un documento de semántica: no cambia ningún cálculo ni nada de lo publicado. Estado general del proyecto: [`STATUS.md`](STATUS.md).

Escrito el 1-dic-2026 contra `main` @ `bd92a01` y contra los artefactos de `data/`. Borrador de trabajo y mediciones de apoyo: `t06-marco-indicadores/` en los archivos del proyecto (fuera del repositorio).

Convención: **[H]** hecho verificado contra el repositorio o la fuente original · **[I]** inferencia · **[O]** opinión razonada · **[X]** dato sin verificar, que no debe publicarse como cierto.

Documentos relacionados: [`PRODUCT_SEMANTICS.md`](PRODUCT_SEMANTICS.md) (qué significa cada modo del visor), [`CLAIMS_AND_LIMITATIONS.md`](CLAIMS_AND_LIMITATIONS.md) (qué puede y no puede afirmar el producto), [`DATA_PROVENANCE.md`](DATA_PROVENANCE.md) (procedencia de cada fuente), [`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §5 (presentación de la banda de sensibilidad).

---

## 0. Para qué sirve este documento y qué decide

Lens ya publica cifras. Lo que no tiene es una regla escrita de **qué cuenta como indicador, a qué escala significa algo y qué no se puede concluir con él**. Sin esa regla, cada nueva fuente añade una cifra con su propia semántica y el visor acaba siendo un montón de números incomparables entre sí.

Este marco fija cinco cosas:

1. la **unidad de análisis** de cada indicador (sección 2), que es la decisión de la que cuelga todo lo demás;
2. nueve **fichas de indicador** con numerador, denominador, fuente, licencia, escala, periodicidad, techo de interpretación y qué no permite concluir (sección 4);
3. las **reglas transversales** que cualquier indicador futuro debe cumplir para entrar (sección 3);
4. la **correspondencia real** con ETIS y SF-MST, incluidas las correspondencias que **no existen** (sección 5);
5. la **semántica de VUT** que el preregistro de la issue #261 tiene que heredar (sección 7).

**[O] Lo importante de este documento no son los nueve indicadores, son las dos reglas de la sección 3.2 y 3.3.** Los indicadores se pueden cambiar; las reglas son lo que impide que el proyecto diga una tontería defendible con datos oficiales.

---

## 1. Qué hay realmente disponible (inventario de partida)

**[H] El repositorio declara 21 fuentes en `data/source_registry.json` (contrato 1.1.0), cada una con un `scope` analítico de un enum cerrado y un `interpretation_ceiling` escrito.** Esto es poco común y es el mayor activo del proyecto: el marco de indicadores no parte de cero, parte de un registro que ya separa «envoltorio de integridad» de «significado geométrico del valor».

Reparto por escala analítica declarada:

| `scope` declarado | Fuentes | Qué significa el valor |
|---|---|---|
| `POINT_OBSERVATION` | 9 (museum, info, bike, rail, stay, park, pedestrian, hati, snapshot_fallback) | un punto observado, sin valor entre puntos |
| `OFFICIAL_BARRIO` | 5 (geography, population, vut_licences, registered_unemployment_rate, hospitality_commercial_context) | el valor pertenece al barrio oficial completo |
| `MUNICIPALITY` | 2 (hotel_demand, domestic_origin_context) | el valor es del municipio entero |
| `PLANNING_AMBITO` | 2 (planning_ambito_geometry, planning_ambito_state) | ámbito de planeamiento |
| `ADDRESS_POINT` | 2 (callejero_ndp_crosswalk, urban_licences) | punto de dirección oficial |
| `PARCEL`, `EXECUTION_UNIT`, etc. | enum autorizado, sin producción | sin evidencia publicada |

**[H] Ya existe un precedente de registro de indicadores en el proyecto:** `research/hospitality_commercial_gate/results/gate_f_indicator_registry.json` define cinco indicadores con `indicator_id`, `numerator`, `denominator`, `unit`, `geography`, `reference_period`, `interpretation_ceiling`, `temporal_use`, `known_sensitivity` y una `risk_matrix` de ocho ejes. Uno de ellos, `core_hospitality_premises_per_1000_residents`, **ya está en producción** y es un indicador «por 1.000 residentes».

**[O] Consecuencia práctica, y es la primera decisión del marco: no inventes un formato de ficha nuevo. El formato de Gate F ya está auditado y en uso. Este marco lo adopta y lo amplía con dos campos (`etis_correspondence` y `does_not_support`).** Hacer otra cosa duplicaría vocabulario en un proyecto cuyo problema declarado es la redundancia.

---

## 2. La unidad de análisis (la decisión fundacional)

### 2.1 Cuatro escalas, no una

**[H] Lens tiene cuatro escalas incompatibles y el registro ya las distingue:**

1. **Círculo del Lens** (`LENS_CIRCLE`): un radio elegido por el usuario sobre el mapa. Solo admite valores que se puedan contar por inclusión de puntos (POI, direcciones).
2. **Barrio oficial** (`OFFICIAL_BARRIO`): 131 barrios, versión de geometría `v3.4.1`. Admite cocientes con población.
3. **Municipio** (`MUNICIPALITY`): Madrid, 28079. Serie estadística oficial.
4. **Punto y red** (el caso de Network Reach): un punto de origen y distancias por la red peatonal modelizada.

### 2.2 La regla que no se negocia

**[H] El techo de interpretación de `population` dice literalmente que la población de un barrio «belongs to the whole official barrio and must never be spatially distributed into a circular Lens». El de `vut_licences` dice lo mismo de los recuentos de VUT. El de `hospitality_commercial_context` prohíbe calcular sus valores «inside a Lens circle or used in Lens A/B comparisons».**

**Regla 1 (escala).** Un indicador construido sobre fuentes `OFFICIAL_BARRIO` se calcula y se muestra **solo a escala de barrio, distrito o municipio**. Nunca dentro de un círculo. Un círculo puede, como máximo, **nombrar** el barrio que contiene al punto y mostrar la cifra de ese barrio completo, etiquetada como cifra del barrio y no del círculo.

**[O] Esto es incómodo porque el producto se vende como «círculo sobre el mapa», y el indicador de presión turística es justo el que el usuario querría ver dentro del círculo. Decirlo ahora y por escrito es más barato que retirarlo después.**

### 2.3 Qué es una unidad de VUT (donde está el riesgo real)

**[H] En el artefacto publicado `data/accommodation/madrid_vut_licences.json`: 1.025 licencias, 1.483 unidades VUT, 131 barrios, 106 con al menos una licencia. Los 153 registros son agregados por barrio y distrito; no hay coordenadas.**

**[H] El techo de la propia fuente dice: «The primary quantity is units; the licence count is supporting evidence and a licence is NOT a dwelling» y, además, que la fuente no publica revocación, caducidad ni cese, de modo que nada puede llamarse «activo» ni «en operación».**

**[H] Las concesiones van del 2019-03-06 al 2026-09-02, con 371 de 1.025 (36 %) en 2023.** Es una acumulación de 7,5 años, no una foto de un momento.

**Regla 2 (unidad VUT).** La unidad es la **unidad de vivienda de uso turístico con licencia concedida y no revocada según un registro que no publica revocaciones**. En texto público se escribe siempre «unidades con licencia concedida», nunca «VUT activas», «en operación» ni «pisos turísticos».

---

## 3. Reglas transversales de admisión

Un indicador entra en Lens solo si cumple las seis.

### 3.1 Dos fechas visibles, nunca una

**[H] El desfase es real: el padrón tiene fecha de referencia 2026-01-01 y el extracto de VUT se descargó el 2026-09-30, sin que la fuente declare ninguna fecha de referencia (solo un `Last-Modified` del 2026-09-07 que el propio artefacto prohíbe presentar como fecha de publicación).**

**Regla 3.** Todo cociente muestra la fecha del numerador y la del denominador por separado. Prohibido colapsarlas en «2026».

### 3.2 Masa mínima y fragilidad del cociente

**[H] Calculado por mí sobre los artefactos publicados: 25 de 131 barrios tienen 0 licencias, 66 de 131 tienen menos de 5, y 96 de 131 tienen menos de 10. El barrio menos poblado tiene 1.690 residentes; el más poblado, 77.038.**

**[I] Con esos números, un cociente por barrio es ruido en más de la mitad de los barrios.** Un barrio con 2 licencias y 2.000 habitantes salta de 0,5 a 1,0 por 1.000 con una sola licencia nueva.

**Regla 4.** Un cociente por barrio se publica solo si el numerador del barrio alcanza **5 unidades**. Por debajo se muestra «menos de 5 unidades: cifra no publicada», no un cero ni un número pequeño. Los barrios con 0 se muestran como 0 explícito, porque 0 sí es un dato de la fuente (106 de 131 con al menos una licencia implica 25 ceros reales).

### 3.3 Guarda de concentración (la prueba que tumbó el indicador ingenuo)

Esto es lo más importante que he encontrado. **Calculé el indicador que la auditoría propone, unidades de VUT por 1.000 residentes, barrio a barrio, con los dos artefactos publicados.** El resultado:

| Barrio | Distrito | Licencias | Unidades | Unidades/1.000 hab. |
|---|---|---|---|---|
| 095 Valdemarín | Moncloa - Aravaca | **1** | **48** | **6,23** |
| 011 Palacio | Centro | 36 | 42 | 1,79 |
| 016 Sol | Centro | 8 | 14 | 1,73 |
| 015 Universidad | Centro | 40 | 56 | 1,68 |
| 012 Embajadores | Centro | 69 | 80 | 1,66 |

**[H] Valdemarín encabeza el ranking de «presión turística» por una sola licencia que cubre 48 unidades.** Es un barrio residencial de baja densidad en Moncloa-Aravaca, no un punto caliente turístico. Municipio completo: 1.483/3.497.277 = **0,42 unidades por 1.000 residentes**; mediana de los 106 barrios con alguna licencia: **0,31**.

**[H] El mismo cálculo con licencias en el numerador da un orden completamente distinto y plausible:** 011 Palacio 1,54 · 012 Embajadores 1,43 · 013 Cortes 1,40 · 015 Universidad 1,20 · 064 Almenara 1,11 · 016 Sol 0,99. Valdemarín desaparece.

Las cifras de esta sección se reproducen con `medir-vut.mjs`, en `t06-marco-indicadores/` de los archivos del proyecto: lee solo los artefactos publicados y no descarga nada.

**[O] Conclusión: publicar «unidades por 1.000 residentes» como cifra única y ordenar barrios por ella produciría un mapa falso con datos oficiales.** No es un detalle de presentación; es el indicador que está mal especificado.

**Regla 5 (guarda de concentración).** Las dos cifras se publican **siempre juntas** —unidades por 1.000 y licencias por 1.000— y se acompañan de **unidades por licencia** del barrio, que es la guarda. **[H] Distribución calculada: global 1,45; mediana por barrio 1,23; p90 2,56; 16 barrios con ≥ 2; 8 barrios con ≥ 3; máximo 48 (Valdemarín).** Umbral propuesto: **unidades por licencia ≥ 3 activa un aviso explícito** de que la cifra del barrio está dominada por pocos expedientes grandes. Afecta a 8 de 106 barrios, es decir, avisa poco y avisa donde importa.

**[O] Es el mismo patrón de diseño que T04 fijó con `reachBand()`: una cifra principal, una guarda medida y un aviso solo por encima de un umbral justificado ([`NETWORK_REACH_V1.md`](NETWORK_REACH_V1.md) §5). Reutilizarlo aquí es coherencia, no copia.**

### 3.4 Prohibición de índices compuestos

**Regla 6.** Ningún indicador de este marco se combina con otro en un índice, puntuación o semáforo. **[H] El proyecto ya tomó esta decisión dos veces: `docs/NETWORK_REACH_V1.md` §6 dice que no se construye «ningún índice compuesto de accesibilidad», y el techo de `population` prohíbe expresamente una «tourism-pressure measure or a composite score».** Un índice compuesto oculta justamente las guardas de la regla 5.

### 3.5 Techo de interpretación heredado

**Regla 7.** Cada indicador hereda el `interpretation_ceiling` de su fuente **palabra por palabra**, no una paráfrasis. Si un indicador combina dos fuentes, hereda los dos techos y el más restrictivo manda.

### 3.6 Sostenibilidad como criterio de admisión, no como adorno

**[O] La lectura sostenible de este marco no es turística, es residencial.** Lo que estos indicadores pueden iluminar honestamente es **cómo se reparte el uso turístico sobre tejido de vivienda y sobre servicios de proximidad**, que es la dimensión social de la sostenibilidad del destino (uso del parque residencial, acceso a equipamientos). Lo que no pueden hacer es medir capacidad de carga ni saturación: **[H] los techos de `hospitality_commercial_context` y `population` prohíben literalmente «carrying capacity», «saturation» y «overtourism».**

**Regla 8.** Un indicador se admite si responde a una pregunta de reparto o de acceso. Se rechaza si solo sirve para hacer un ranking de atractivo o una cifra de volumen sin denominador territorial.

Sobriedad computacional: **[H] los nueve indicadores de la sección 4 se calculan con aritmética sobre artefactos JSON ya publicados, sin GPU, sin servicio nuevo y sin descarga nueva, salvo I6-I7 (que ya tienen su `cron` en T05) e I8-I9 (ya calculados en el navegador).**

---

## 4. Las nueve fichas

Estado de admisibilidad: **PRODUCCIÓN** (ya calculable y publicable hoy con lo que hay en `data/`) · **CANDIDATO** (calculable, no implementado en la interfaz) · **BLOQUEADO** (fuente no operativa hoy).

---

### I1 · Unidades de VUT con licencia por 1.000 residentes

- **Pregunta:** ¿cuántas unidades de vivienda de uso turístico con licencia concedida hay por cada 1.000 personas registradas en el padrón de ese barrio?
- **Numerador:** `vut_units` del barrio (suma de unidades incluidas en las licencias concedidas y resueltas a ese barrio por contención poligonal). Universo: 1.025 licencias, 1.483 unidades.
- **Denominador:** `residents` del barrio, padrón municipal a 1 de enero de 2026, × 1.000.
- **Fuente y licencia:** Ayuntamiento de Madrid, Agencia de Actividades, *Viviendas de uso turístico con licencia* (`300694-0-viviendas-turisticas-geoportal`), CC BY 4.0, recuperada 2026-09-30 · Ayuntamiento de Madrid, Subdirección General de Estadística, *Padrón municipal de habitantes* (`300557-0-poblacion-distrito-barrio`), CC BY 4.0, recuperada 2026-09-29.
- **Escala:** barrio oficial (131, geometría `v3.4.1`), distrito y municipio. **Nunca círculo.**
- **Periodicidad:** la fuente VUT se declara bimestral; el padrón, anual. El cociente se recalcula cuando cambia cualquiera de los dos y se reetiqueta con las dos fechas.
- **Guardas obligatorias:** regla 4 (mínimo 5 unidades), regla 5 (publicar junto a I2 y a unidades/licencia, aviso si ≥ 3).
- **Techo de interpretación (heredado literal):** «A count of urban-planning activity licences GRANTED for tourist-dwelling use... It does NOT establish that the dwellings are currently operating: the source carries no revocation, expiry or cessation field».
- **Qué NO permite concluir:** no es un recuento de VUT en funcionamiento; no es oferta disponible ni plazas; no es presión turística medida; no es capacidad de carga; no distingue licencia concedida de vivienda efectivamente alquilada; no es comparable con plataformas de alquiler; no se puede leer como situación actual, porque acumula concesiones de 2019 a 2026.
- **Correspondencia con marcos:** análoga, **no equivalente**, al indicador núcleo ETIS **C.1.4 «Number of second homes per 100 homes»** y al **C.1.3 «Number of beds available in commercial accommodation establishments per 100 residents»** (European Commission, 2016). Tres diferencias que impiden llamarlo ETIS: (a) el numerador de ETIS son camas o viviendas, aquí son unidades licenciadas; (b) ETIS normaliza por 100, aquí por 1.000; (c) el denominador de C.1.4 son viviendas, no residentes. **Decidido (1-dic-2026): se mantiene «por 1.000 residentes»** por coherencia interna con el indicador ya en producción `core_hospitality_premises_per_1000_residents`, y la divergencia con ETIS se declara en esta ficha en lugar de forzar un «por 100» que rompería la comparabilidad dentro del propio Lens.
- **Estado:** CANDIDATO (los dos artefactos están publicados y el cálculo es una división; no hay interfaz).

---

### I2 · Licencias de VUT concedidas por 1.000 residentes

- **Pregunta:** ¿cuántos expedientes de licencia VUT concedida hay por cada 1.000 residentes del barrio?
- **Numerador:** `vut_licences` del barrio. **La unidad es el expediente administrativo, no la vivienda.**
- **Denominador:** idéntico a I1.
- **Por qué existe como ficha propia:** **[H] porque el orden de los barrios cambia según se use unidades o licencias (sección 3.3), y la fuente declara que una licencia llegó a cubrir 48 unidades.** Las dos cifras miden cosas distintas: I1 mide volumen de alojamiento licenciado, I2 mide intensidad de actividad administrativa de licenciamiento.
- **Techo y límites:** todo lo de I1, más: una licencia no es una vivienda; varias licencias pueden compartir dirección oficial (`COD_NDP`), de modo que I2 tampoco cuenta portales ni edificios.
- **Correspondencia:** ninguna en ETIS. **[H] El toolkit 2016 no contiene ningún indicador de expedientes o licencias de alojamiento.** No inventar código.
- **Estado:** CANDIDATO.

---

### I3 · Locales de hostelería documentados por 1.000 residentes

- **Pregunta:** ¿cuántos locales con actividad de hostelería documentada hay por cada 1.000 residentes del barrio?
- **Numerador:** `core_hospitality_premises_count`, definido en el registro de Gate F como «U3: distinct U1 premises with at least one division 56 activity», tras las exclusiones de la fuente (`situacion` 8 o 9, o `access` 12).
- **Denominador:** residentes del barrio (padrón 2026-01-01) × 1.000.
- **Fuente:** Ayuntamiento de Madrid, *Censo de Locales* (`209548-0-censo-locales-historico`), instantánea nominal 2026-09 con huella SHA-256 registrada. **[X] La licencia de este recurso no aparece declarada en la entrada del registro de fuentes; verificar en el catálogo antes de publicar.**
- **Escala:** barrio, distrito, municipio. Nunca círculo (prohibición literal del techo).
- **Periodicidad:** `NONE_DECLARED`. Instantánea actual únicamente: **[H] la regla temporal del artefacto dice «Current snapshot only. No approved current indicator automatically supports a trend»**.
- **Techo (literal):** «Not verified active or operating businesses, tourism pressure, resident burden, tourism stress, carrying capacity, saturation, overtourism, visitor demand, commercial vitality, accommodation capacity, tourist beds or tourist intensity.»
- **Qué NO permite concluir:** nada sobre turistas. Es un indicador de equipamiento comercial del barrio para sus residentes, y solo eso.
- **Correspondencia:** ninguna directa en ETIS. **[O] Es el indicador menos turístico de los nueve y por eso el más honesto: describe el tejido, no la demanda.**
- **Estado:** **PRODUCCIÓN** (ya calculado y expuesto, `indicator_registry_version` 1.0.0).

---

### I4 · Locales de clase alojamiento documentados (recuento)

- **Pregunta:** ¿cuántos locales de la clase alojamiento (división 55) están documentados en el barrio?
- **Numerador:** `accommodation_class_premises_count`. **Sin denominador: es un recuento.**
- **Por qué sin denominador:** **[H] el techo del artefacto declara que la división 55 «remains a heterogeneous premises class and is not merged with the separate accommodation catalogue or licensed-VUT source».** Un hotel de 300 habitaciones y una pensión de 4 cuentan igual. Un cociente por residentes daría una falsa métrica de capacidad.
- **Escala y periodicidad:** como I3.
- **Qué NO permite concluir:** no es capacidad, no son plazas, no son camas, no se suma con I1 ni con el catálogo `stay`.
- **Correspondencia:** **ninguna**. El ETIS C.1.3 pide camas, que esta fuente no publica. **[O] Si en algún momento quieres un indicador comparable con ETIS C.1.3, necesitas plazas hoteleras, que están en el Registro de Empresas y Actividades Turísticas de la Comunidad de Madrid, fuera de este repositorio. [X] No he verificado su licencia ni su desagregación por barrio.**
- **Estado:** PRODUCCIÓN.

---

### I5 · Viajeros y pernoctaciones hoteleras mensuales (municipio)

- **Pregunta:** ¿cuánta demanda hotelera registra la estadística oficial en el municipio de Madrid cada mes?
- **Numerador:** `travellers` (viajeros entrados) y `overnight_stays` (pernoctaciones), por mes. **[H] Último dato en el artefacto: 2026-08, 867.449 viajeros y 1.708.606 pernoctaciones, estado `provisional`; 2026-07, 896.552 y 1.790.426, también provisional.**
- **Denominador:** ninguno. Serie absoluta.
- **Fuente:** Instituto Nacional de Estadística, *Encuesta de Ocupación Hotelera*. Condiciones de uso: aviso legal del INE (no CC BY). Estado: PROVISIONAL para los meses del año estadístico en curso.
- **Escala:** **municipio**. No admite desagregación por barrio ni por círculo.
- **Periodicidad:** mensual; **[H] la metodología sitúa el avance provisional en torno al día 23 del mes siguiente** y los meses provisionales se revisan después.
- **Techo (literal):** «'Travellers' is the survey's viajeros entrados: persons making one or more consecutive overnight stays in the SAME establishment, so a person staying in two hotels is counted twice — it is NOT a count of unique people and NOT a count of visitors to Madrid... excludes tourist apartments, tourist dwellings (VUT), campsites, rural accommodation».
- **Qué NO permite concluir:** no es el número de turistas en Madrid; no es toda la demanda; **no se puede cruzar con I1 para calcular «turistas por VUT», porque los universos no se solapan** (la EOH excluye expresamente las VUT).
- **Correspondencia:** el indicador núcleo ETIS **C.1.1 «Number of tourists/visitors per 100 residents»** (European Commission, 2016) **no se puede construir con esta fuente**, porque sus viajeros no son personas únicas. **[O] Documentar esa imposibilidad vale más que publicar un C.1.1 aproximado.** Relacionado pero distinto: ETIS **B.2.2 «Occupancy rate in commercial accommodation per month and year»**, que requiere plazas ofertadas, no publicadas en este artefacto.
- **Estado:** PRODUCCIÓN (expuesto como contexto de destino), con el `cron` de T05 pendiente de activación.

---

### I6 · Estancia media hotelera (municipio)

- **Pregunta:** ¿cuántas noches se queda, de media, un viajero hotelero en el municipio?
- **Numerador / denominador:** pernoctaciones / viajeros entrados, del **mismo mes y la misma fuente**. **[H] Con los datos del artefacto: agosto 2026 = 1.708.606/867.449 = 1,97 noches; julio 2026 = 1.790.426/896.552 = 2,00 noches.** Marcados provisionales.
- **Por qué es admisible:** numerador y denominador salen de la misma encuesta, el mismo universo y el mismo mes. No hay desfase de fechas ni mezcla de universos, que es el defecto de la mayoría de los cocientes tentadores.
- **Escala y periodicidad:** municipio, mensual, revisable.
- **Qué NO permite concluir:** no es la estancia media de los visitantes de Madrid (excluye VUT, apartamentos y camping); una persona en dos hoteles cuenta dos veces, lo que **sesga la media a la baja**; no es duración de viaje.
- **Correspondencia:** **[X] No he verificado si el toolkit ETIS 2016 incluye un indicador núcleo de estancia media. En la lectura de los indicadores de las secciones B y C no apareció; no afirmes correspondencia sin comprobarlo.**
- **Estado:** CANDIDATO (una división sobre un artefacto ya publicado).

---

### I7 · Instalaciones deportivas básicas alcanzables a 500 m por la red peatonal

- **Pregunta:** desde un punto concreto, ¿a cuántas instalaciones deportivas básicas se llega caminando por la red peatonal modelizada en 500 m?
- **Numerador:** instalaciones del inventario municipal IDB 200215 cuya distancia por red desde el punto es ≤ 500 m.
- **Denominador:** ninguno; recuento desde un punto. Opcionalmente, las instalaciones dentro de 500 m en línea recta, lo que convierte el indicador en el cociente de I8.
- **Fuente y licencia:** instalaciones deportivas municipales, © Ayuntamiento de Madrid, CC BY 4.0 · red peatonal derivada de OpenStreetMap, **ODbL 1.0**, estado OSM 2026-11-16, DOI de archivo 10.5281/zenodo.24288645 y 10.5281/zenodo.24664797. **[H] Las dos fuentes se distribuyen en archivos separados y el enganche ocurre en el navegador, precisamente para no distribuirlas combinadas.**
- **Escala:** **punto y red**, no área. **[H] Hoy solo existe para el barrio de San Isidro (113), con radio máximo 1.000 m.**
- **Periodicidad:** el grafo se reconstruye cuando se actualiza el extracto OSM; no hay cadencia automática.
- **Guarda obligatoria:** **[H] la banda de sensibilidad del enganche decidida en T04 (`reachBand()`, tolerancia 1 m, aviso por encima de 5 m; avisa en 57 de 2.636 portales, 2,16 %).** Un indicador de proximidad sin esta guarda no entra.
- **Techo:** no es tiempo de viaje, no es una ruta verificada, no es una medida de personas y no hay polígono de alcance. No existe valor entre los puntos de la red.
- **Qué NO permite concluir:** no es «calidad de vida», no es un índice de caminabilidad, no se agrega a escala de barrio sin un muestreo de portales declarado, y no es comparable con el indicador municipal I.Gn.2.1.2 **[H] (la auditoría del piloto lo dejó en HOLD el 2026-11-20 porque la documentación pública no permite verificar el cálculo municipal efectivo)**.
- **Correspondencia:** **ninguna en ETIS.** **[H] Verificado contra el toolkit 2016: no existe ningún indicador núcleo ni suplementario de distancia o proximidad a servicios.** Los más cercanos miden otra cosa: D.1.2 (modo de desplazamiento), D.1.3 (distancia del domicilio al destino), C.4.3 y C.4.4 (accesibilidad para personas con discapacidad). **[O] Este es el indicador más original del proyecto y, a la vez, el que no puede apoyarse en ningún marco internacional. Eso es una aportación metodológica del proyecto, no un defecto; conviene presentarlo como tal y no buscarle un código prestado.**
- **Estado:** PRODUCCIÓN, limitado a un barrio, con exportación desactivada por la cuestión ODbL pendiente.

---

### I8 · Brecha entre distancia recta y distancia por red a 500 m

- **Pregunta:** ¿a cuántos portales cambia la clasificación de «cubierto» cuando se mide por la red peatonal en lugar de en línea recta?
- **Numerador / denominador:** portales reclasificados / portales comparados, al umbral de 500 m.
- **Valor medido:** **[H] 465 de 2.636 portales de San Isidro, es decir 19,59 % de los 2.374 cubiertos en recta y 17,64 puntos porcentuales de diferencia de cobertura en el conjunto pareado (`research/network_accessibility_pilot/RESULTS.md` y `MUNICIPAL_INDICATOR_AUDIT.md`).**
- **Escala:** barrio, como agregado de portales; San Isidro únicamente.
- **Por qué está en el marco:** **[O] es el único indicador que mide el error de un método en lugar de medir el territorio.** Es la evidencia de que un buffer SIG de 500 m sobreestima la cobertura, que es la aportación metodológica defendible del proyecto.
- **Qué NO permite concluir:** no es una estimación municipal ni poblacional; **[H] la auditoría del piloto dice expresamente «No se estimó una discrepancia municipal o poblacional»**; no demuestra que el indicador municipal esté mal calculado, solo que la documentación pública no permite verificarlo.
- **Correspondencia:** ninguna. Es un indicador de método.
- **Estado:** CANDIDATO (medido y documentado; no expuesto como cifra con ficha propia, solo enlazado desde la tarjeta de Reach).

---

### I9 · Tasa de paro registrado del barrio (contexto residencial)

- **Pregunta:** ¿cuál es la tasa absoluta de paro registrado del barrio, según el panel municipal?
- **Numerador / denominador:** parados registrados (SEPE, febrero) / población de 16-64 años del padrón del mismo barrio, en porcentaje. **[H] Es el cociente que publica la fuente, no uno que calcule Lens.**
- **Fuente:** Ayuntamiento de Madrid, *Panel de indicadores de distritos y barrios* (`300087-0-indicadores-distritos`), CC BY 4.0, periodo de referencia 2026-02, recuperada 2026-11-02.
- **Escala:** barrio oficial. Nunca círculo.
- **Techo (literal):** «NOT a tourism impact and NOT evidence that tourism or visitor activity causes, relates to or is relieved by unemployment».
- **Por qué entra en un marco turístico:** **[O] solo como estratificador. Permite decir «la concentración de licencias VUT se da en barrios con estas características socioeconómicas», que es una descripción. No permite decir que una cosa cause la otra, y el techo lo prohíbe explícitamente.** Si deja de usarse así, sale del marco: un indicador que no se puede relacionar con nada es peso muerto.
- **Qué NO permite concluir:** no es la tasa EPA; no es vulnerabilidad ni privación; no es un efecto del turismo.
- **Correspondencia:** **[X] El toolkit ETIS 2016 tiene indicadores de empleo en la sección B (valor económico). No he verificado si alguno es asimilable a una tasa de paro registrado de base residencial. No afirmes correspondencia.**
- **Estado:** PRODUCCIÓN (como contexto).

---

## 5. Correspondencia con ETIS y SF-MST: lo que hay y lo que no

### 5.1 ETIS 2016, verificado en el documento original

**[H] Documento verificado: *The European Tourism Indicator System: ETIS toolkit for sustainable destination management*, marzo de 2016, Oficina de Publicaciones de la Unión Europea, doi:10.2873/983087. Declara «43 core indicators and an indicative set of supplementary indicators», numerados por sección A-D. Los indicadores suplementarios no llevan código.**

| Indicador de Lens | ETIS 2016 | ¿Equivalente? |
|---|---|---|
| I1 unidades VUT/1.000 hab. | C.1.4 «Number of second homes per 100 homes» (núcleo); C.1.3 «Number of beds available in commercial accommodation establishments per 100 residents» (núcleo) | **No.** Numerador, denominador y escala distintos |
| I2 licencias VUT/1.000 hab. | — | **No existe** |
| I3 hostelería/1.000 hab. | — | **No existe** |
| I4 locales clase alojamiento | C.1.3 pide camas | **No.** La fuente no publica plazas |
| I5 viajeros y pernoctaciones | C.1.1 «Number of tourists/visitors per 100 residents» (núcleo); B.2.2 «Occupancy rate in commercial accommodation per month and year» (núcleo) | **No construible**: viajeros entrados no son personas únicas |
| I6 estancia media | **[X]** sin verificar | — |
| I7 proximidad por red 500 m | — | **No existe ningún indicador de proximidad en ETIS** |
| I8 brecha red/recta | — | **No existe** |
| I9 paro registrado | **[X]** sección B, sin verificar | — |

**[H] Advertencia sobre los códigos que circulan en la literatura:** los informes de la primera fase piloto del ETIS (julio 2013 - abril 2014) usaban una numeración distinta, con 27 indicadores núcleo, y en ella el equivalente de camas por residentes figuraba como **opcional** («C 1.1.2. (opt)»). **En la edición final de 2016 es núcleo y su código es C.1.3.** Si citas códigos ETIS, cita la edición de 2016; los códigos de la fase piloto no son los vigentes.

**[O] Lectura honesta: de nueve indicadores, ninguno es un indicador ETIS. Dos son análogos declarados (I1, I5) y siete no tienen correspondencia.** Eso no invalida el marco; lo sitúa. Lens no es una implementación de ETIS, es un instrumento de escala intraurbana, y ETIS está diseñado para destinos como unidad.

### 5.2 SF-MST

**[H] Verificado en el folleto oficial: *The Statistical Framework for Measuring the Sustainability of Tourism* (SF-MST), publicado por UN Tourism en colaboración con la División de Estadística de las Naciones Unidas, la OIT y otros. Adoptado por la Asamblea General de UN Tourism en su 25.ª reunión (16-20 de octubre de 2023) y respaldado («endorsed») por la Comisión de Estadística de las Naciones Unidas en su 55.º periodo de sesiones (27 de febrero - 1 de marzo de 2024).**

**[H] Dos hechos que cambian cómo hay que citarlo:**

1. **El SF-MST no publica una lista cerrada de indicadores con códigos.** Proporciona «the main concepts, definitions and data organization structures» y presenta los temas como un menú. El folleto dice que la estrategia de implementación «is likely to include... the development of a core set of SF-MST based indicators»: **el conjunto núcleo de indicadores es trabajo futuro, no algo que se pueda citar hoy.** Por tanto, **cualquier «código de indicador SF-MST» que aparezca en un texto es sospechoso.**
2. **La escala subnacional es explícita:** el marco «integrates economic, environmental and social measurement and across relevant spatial levels (global, national and subnational)».

**[H] El folleto no menciona vivienda, segundas residencias ni alojamiento turístico.** **[I] La correspondencia de Lens con el SF-MST es, por tanto, de arquitectura y no de indicadores:** el SF-MST avala medir en el nivel subnacional e integrar dimensiones económica, ambiental y social, que es lo que hace este marco. **[O] Esa es la cita defendible: el SF-MST justifica la escala de barrio, no los indicadores concretos.**

**[X] No he podido leer el documento completo del SF-MST.** La página oficial de UN Tourism devolvió un error de cliente persistente. Todo lo anterior sale del folleto oficial de 2024. Antes de citarlo en un texto académico hay que conseguir el documento completo y verificar la redacción exacta.

---

## 6. Indicadores rechazados, y por qué

**[O] Un marco se juzga por lo que deja fuera.**

| Rechazado | Razón |
|---|---|
| Peatones por los aforos municipales | **[H] `data/pedestrian_activity.json` está publicado como `available: false` y la ejecución real del 2026-11-30 devolvió `CKAN DataStore: HTTP Error 403: Forbidden` contra datos.madrid.es.** BLOQUEADO: no hay dato. Además, su techo dice que no son turistas ni demanda |
| Alojamientos del catálogo `stay` por residentes | **[H] Es un catálogo de promoción turística, no un registro administrativo: «a 300-room hotel and a 4-room pension each count as one», e incluye residencias universitarias y campings.** Un cociente sobre ese universo heterogéneo no significa nada. Además, el despliegue falla hoy por esta capa (0 registros geocodificados) |
| Cualquier cifra de barrio dentro del círculo del Lens | Regla 1. Prohibición literal de tres techos de interpretación |
| Índice de caminabilidad o de presión compuesto | Regla 6, y decisión previa ya registrada en `NETWORK_REACH_V1.md` §6 |
| «Turistas por residente» (ETIS C.1.1) | **[H] La EOH cuenta viajeros entrados por establecimiento, no personas únicas.** El indicador saldría inflado por un defecto conocido de la fuente |
| Tasa de aprobación de licencias urbanísticas | **[H] El registro es `RESOLUCION=Conceder`: «there is no applications/refusals denominator and NO approval rate... exists»** |
| Origen de los visitantes nacionales como distribución | **[H] Solo se publican cruces con más de 30 turistas y el mismo ámbito provincial queda fuera del universo: «absent origins are not zero»**. Sirve como contexto, no como indicador con denominador |
| Tendencia temporal de locales de hostelería | **[H] Regla temporal del propio artefacto: instantánea actual únicamente, sin inferencia de tendencia** |

---

## 7. Lo que el preregistro de #261 tiene que heredar

Esto es la razón por la que T06 iba antes que #261. Cinco decisiones, ya tomadas arriba, que el preregistro **no debe volver a abrir**:

1. **La unidad es el expediente de licencia** (regla 2 e I2). El punto que entra en un DBSCAN es un expediente, no una vivienda. Si el piloto quiere hablar de viviendas, tiene que ponderar por unidades y decirlo, y entonces no está agrupando los mismos objetos.
2. **La guarda de concentración de la regla 5 se aplica igual a los clústeres.** Un clúster cuyo volumen de unidades venga de un solo expediente grande (≥ 3 unidades por licencia) se declara como tal. El caso Valdemarín, 48 unidades en una licencia, demuestra que el riesgo es real y no teórico.
3. **La línea base es I1 e I2 a escala de barrio, calculados con el artefacto publicado.** **[H] Ya están calculados en la sección 3.3 de este documento.** El piloto solo aporta algo si supera esa línea base, es decir, si encuentra concentración que cruza fronteras de barrio o que se concentra dentro de un barrio grande.
4. **El vocabulario prohibido es el de la regla 2 y los techos:** nada de «VUT activas», «en operación», «presión turística medida», «saturación» ni «capacidad de carga». Un mapa de clústeres que use esas palabras incumple la licencia de uso del dato tanto como su metadato.
5. **La regla 4 de masa mínima vale también para el piloto.** **[H] 66 de 131 barrios tienen menos de 5 licencias.** Cualquier comparación de clústeres contra barrios tiene que declarar que en la mitad del municipio la línea base es ruido.

---

## 8. Qué falta verificar antes de publicar esto

| Marca | Qué hay que verificar |
|---|---|
| [X] | Licencia del recurso *Censo de Locales* (`209548`): no está declarada en la entrada del registro de fuentes |
| [X] | Si el ETIS 2016 tiene indicador núcleo de estancia media (I6) y de paro de base residencial (I9) |
| [X] | El documento completo del SF-MST, no solo el folleto. La página oficial de UN Tourism no respondió |
| [X] | Si el Registro de Empresas y Actividades Turísticas de la Comunidad de Madrid publica plazas por barrio con licencia reutilizable, que es lo único que permitiría un indicador comparable con ETIS C.1.3 |
| [I] | El umbral de 3 unidades por licencia de la regla 5 se fijó a partir de la distribución observada (mediana 1,23, p90 2,56), igual que el umbral de 5 m de T04. Es un criterio, no un valor derivado de la fuente; revisarlo cuando cambie el extracto de VUT |

---

## 9. Decisiones tomadas y lo que queda fuera de este documento

**Decidido por el propietario el 1-dic-2026**, sobre el borrador completo:

| Decisión | Valor |
|---|---|
| Normalización de los indicadores de presión | **por 1.000 residentes**, no por 100 como ETIS, por coherencia con `core_hospitality_premises_per_1000_residents`, ya en producción. La divergencia se declara en la ficha I1 |
| Umbral de la guarda de concentración (regla 5) | **unidades por licencia ≥ 3** activa aviso. Afecta a 8 de los 106 barrios con licencias |
| Masa mínima (regla 4) | **5 unidades** en el numerador del barrio para publicar un cociente |
| Forma de entrega | este documento. **Sin interfaz, sin cálculo nuevo en producción, sin cambio en ningún artefacto** |

Queda fuera de este documento, de forma deliberada:

- **La interfaz de I1 e I2.** Mostrar las dos cifras, la guarda y las dos fechas es un trabajo aparte. **[O] Mezclar la fijación de la semántica con su presentación es lo que obligó a T04 a medir una banda de sensibilidad después de haber publicado la cifra.**
- **El preregistro del piloto de patrón espacial (issue #261).** Hereda la sección 7 de este documento y no vuelve a abrirla.
- **Cualquier indicador que necesite datos no abiertos.** Regla de parada de la ficha T06.

## 10. Referencias

European Commission. (2016). *The European Tourism Indicator System: ETIS toolkit for sustainable destination management*. Publications Office of the European Union. https://doi.org/10.2873/983087

UN Tourism. (2024). *The Statistical Framework for Measuring the Sustainability of Tourism* [Folleto]. World Tourism Organization. https://pre-webunwto.s3.eu-west-1.amazonaws.com/s3fs-public/2024-06/SF-MST-Brochure-Final.pdf

Ayuntamiento de Madrid. (2026a). *Padrón municipal de habitantes: población por distrito y barrio* [Conjunto de datos]. Portal de datos abiertos del Ayuntamiento de Madrid. CC BY 4.0. https://datos.madrid.es/dataset/300557-0-poblacion-distrito-barrio (fecha de referencia 1 de enero de 2026; recuperado el 29 de septiembre de 2026)

Ayuntamiento de Madrid. (2026b). *Viviendas de uso turístico con licencia* [Conjunto de datos]. Portal de datos abiertos del Ayuntamiento de Madrid. CC BY 4.0. https://datos.madrid.es/dataset/300694-0-viviendas-turisticas-geoportal (sin fecha de referencia declarada por la fuente; recuperado el 30 de septiembre de 2026)

Ayuntamiento de Madrid. (2026c). *Censo de locales y actividades* [Conjunto de datos]. Portal de datos abiertos del Ayuntamiento de Madrid. https://datos.madrid.es/dataset/209548-0-censo-locales-historico (instantánea nominal de septiembre de 2026; recuperado el 1 de octubre de 2026)

Ayuntamiento de Madrid. (2026d). *Panel de indicadores de distritos y barrios* [Conjunto de datos]. Portal de datos abiertos del Ayuntamiento de Madrid. CC BY 4.0. https://datos.madrid.es/dataset/300087-0-indicadores-distritos (periodo de referencia febrero de 2026; recuperado el 2 de noviembre de 2026)

Instituto Nacional de Estadística. (2026). *Encuesta de ocupación hotelera* [Serie estadística]. INE. https://www.ine.es/dynt3/metadatos/es/RespuestaDatos.html?oe=30235 (mes de referencia agosto de 2026, datos provisionales; recuperado el 30 de septiembre de 2026)

OpenStreetMap contributors. (2026). *Extracto de la red peatonal de Madrid* [Conjunto de datos]. Open Database License 1.0. https://doi.org/10.5281/zenodo.24288645

**[X] Nota sobre las referencias de datos abiertos:** he construido las entradas con el nombre del conjunto, la URL del catálogo y las fechas que declara el registro de fuentes del repositorio. El portal no publica una cita recomendada formal, así que el año de la entrada es el de recuperación, no el de una publicación declarada. Si la normativa de citación aplicable exige otro formato para conjuntos de datos, hay que rehacerlas.
