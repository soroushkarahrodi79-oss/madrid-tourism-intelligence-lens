# Interacción y navegación del mapa · fase 1

La auditoría y las capturas toman como base `d24719c` en `main`. El mapa principal usa Leaflet 1.9.4 con renderizado Canvas preferente, capas temáticas y grupos de marcadores propios. `js/modes.js` controla Place, Compare y City. `js/app.js` ya conservaba centros y radios por lente, y un espacio de trabajo por lente para el anillo confirmado, el dibujo y la edición. El panel lateral, la restauración de enlaces y los comandos pasan por la activación de lente existente. Se conservó ese flujo y su formato de serialización. [Issue #302](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/302) · [Referencia de Leaflet](https://leafletjs.com/reference-1.9.4.html)

Antes del cambio, dos listeners del mapa atendían el mismo clic. El clic de fondo reposicionaba la lente, Hostelería también podía reposicionarla al seleccionar un barrio y el arrastre de vértices reactivaba el desplazamiento solo al soltar dentro del mapa. El controlador ahora decide el destino del clic una vez. Explorar conserva la consulta de entidades, agrupamientos, popups y ámbitos. Desplazar deja activos los gestos de cámara. Mover se arma para la lente circular activa y confirma un destino dentro de la envolvente que ya usa el enlace compartido. El centro permanece confirmado durante el arrastre y se consolida una vez al soltar. Para polígonos, Dibujar/editar usa el flujo existente de vértices, con el arrastre nativo de Leaflet. Los borradores sobreviven a la suspensión de la herramienta y al cambio de lente, geometría o modo.

## Capacidades por vista

| Vista | Navegación y consulta | Geometría / edición |
| --- | --- | --- |
| Place | Explorar, Desplazar, zoom nativo, encuadre A y vista inicial | Radio, mover círculo A, dibujar y editar A |
| Compare · lentes | Las mismas herramientas, encuadres A, B y ambas | Selector A/B en geometría, edición de la lente activa, mover su círculo |
| Compare · ámbitos | Consultar y seleccionar ámbitos oficiales, Desplazar, zoom nativo, encuadrar sus selecciones o la vista inicial | La selección A/B pertenece al comparador de ámbitos |
| City | Explorar, Desplazar, zoom nativo y vista inicial | Lectura municipal |
| PNOA actual | Las herramientas del modo activo | PNOA es una capa de referencia |
| Comparación histórica PNOA | Cámara nativa, divisor, ejemplo, encuadre regional y retorno propios | Consulta visual histórica. Los borradores se conservan al salir |
| Network Evidence / Network Reach | Las herramientas del modo activo y las acciones propias de cada panel | El selector de origen de Reach recibe el siguiente clic cuando está armado. Elegir otra herramienta lo desarma y conserva el origen confirmado |
| Mapa auxiliar de orígenes, Urban What-If, escenas 3D de investigación | Controles de cada superficie | Orígenes, baseline y escenario tienen sus propios estados |

El encuadre usa los límites de la geometría confirmada y reserva espacio para los controles visibles. La vista inicial toma el centro y zoom de arranque como referencia y adapta el encuadre al espacio disponible. En teléfonos compactos, los menús de navegación y de geometría en Compare pliegan temporalmente la lectura para dejar accesibles sus opciones. La atribución permanece visible. La navegación por teclado usa flechas y zoom nativos de Leaflet, botones con estado accesible y Escape dentro de los controles del mapa. El destino de un círculo y la posición de un vértice elegido pueden fijarse con el centro del mapa.

## Revisión visual

Capturas manualmente revisadas de Chromium con teselas de OpenStreetMap, datos del checkout y tema claro. Los eventos y los viewports se automatizaron con Playwright.

| Escenario | Base | Fase 1 |
| --- | --- | --- |
| Compare, 1440 × 900, EN | [Geometría](before-1440-geometry.jpg) | [Geometría](after-1440-geometry.jpg) · [Navegación](after-1440-navigation.jpg) |
| Compare, 320 × 640, ES, táctil emulado | [Geometría](before-320-geometry.jpg) | [Geometría](after-320-geometry.jpg) · [Navegación](after-320-navigation.jpg) |

## Verificación y límites

- Node aprobó 1.643 pruebas y omitió 3 por paquetes locales de investigación. Python 3.12 con Pillow registró 666 pruebas y omitió 31 por dependencias o datos opcionales de investigación.
- E2E focalizado en Chromium y WebKit. Incluye A→B→A, las cuatro combinaciones de geometrías, borradores y cambio de modo, reapertura de URL, igualdad del contenido analítico exportable, foco, teclado, clic, rueda, arrastre, pérdida de foco, PNOA histórico y toque emulado a 320 px. Las regresiones de ámbito, comandos, dibujo, PNOA, red, agrupamientos, Hostelería, licencias y What-If se ejecutaron con las suites del repositorio.
- Medición local comparativa en Chromium con 16 repeticiones por escenario y calentamiento. Incluye el trabajo síncrono de cambiar A→B y de cambiar el zoom 14→15→14. Las muestras excluyen el tiempo de pintura y de carga de teselas. Comparan el panel lateral de la base con el selector de geometría del candidato. [Muestras en milisegundos](timings.json)
- Roles, nombres y estados comprobados en el árbol de accesibilidad de Chromium, con navegación por teclado y colores forzados emulados. Pendientes la revisión presencial con lector de pantalla, el trackpad físico, gestos multitáctiles y dispositivos móviles físicos. Las pruebas PNOA usan respuestas controladas del navegador. La verificación en producción corresponde a después de un merge autorizado.

Fase 2 en el backlog del issue. Incluye medición, historial de cámara, zoom por rectángulo y el gate técnico independiente de rotación.
