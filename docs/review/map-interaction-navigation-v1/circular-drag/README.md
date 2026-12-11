# Corrección del arrastre de lentes circulares

La reproducción con puntero de navegador en producción y en el checkout de `4391539` mostró que arrastrar desde el centro en Explorar desplazaba la cámara. En Mover, el marcador sí se desplazaba mientras el círculo quedaba en el origen hasta soltar. El centro tenía un objetivo de 18 px y el panel de herramientas podía interceptarlo. Cada colocación volvía a Explorar. Estas observaciones identifican fallos reproducibles del flujo. La reproducción del gesto exacto del propietario en su trackpad queda pendiente. [Incidencia y ampliación en #302](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/issues/302#issuecomment-7597001221)

## Comportamiento corregido

- Explorar y Mover permiten arrastrar el centro de la lente circular activa. El objetivo interior tiene 32 px con puntero fino y 44 px con puntero grueso. Solo la lente activa recibe el gesto. Desplazar deja que la cámara responda desde ese mismo punto.
- Los eventos nativos de Leaflet mueven el marcador y el círculo dibujado durante el arrastre. El centro confirmado sigue alimentando lecturas, halo, URL y exportaciones. Al soltar dentro de la envolvente de Madrid se actualiza una vez. Escape, la pérdida de foco, una cancelación del puntero o un segundo contacto restauran la previsualización. [Eventos de arrastre de Leaflet 1.9.4](https://github.com/Leaflet/Leaflet/blob/v1.9.4/src/layer/marker/Marker.Drag.js)
- Mover sigue seleccionado después de arrastrar, pulsar en el mapa o usar «Mover al centro del mapa». Al activar Mover con el puntero, el panel se pliega para dejar libre el mapa y el modo sigue visible en el lanzador. La activación por teclado conserva el acceso a «Mover al centro del mapa». El panel indica cuándo corresponde usar Dibujar / editar para modificar los vértices de un polígono.

## Evidencia

| Escenario en Chromium, 1440 × 900, ES | Base | Corrección |
| --- | --- | --- |
| Herramientas del mapa | [Antes](before-tools.jpg) | [Después](after-tools.jpg) |
| Mismo desplazamiento con el botón aún pulsado | [Antes](before-mid-drag.jpg) | [Después](after-mid-drag.jpg) |

Las pruebas del navegador ejercitan arrastre con puntero, radios y centros independientes A/B, previsualización, un recálculo al soltar, URL/exportaciones, bloqueo de clic residual, persistencia de Mover, panel superpuesto, clics sucesivos sobre el mapa, Pan y cancelación. Chromium también ejecuta arrastre y pinza mediante toque emulado. WebKit ejecuta los casos de puntero, teclado y toque emulado a 320 px. La prueba de ámbitos P0-a usa solo los artefactos locales para eliminar la dependencia del arranque de las fuentes POI externas.

## Aceptación con equipo físico

En el navegador del propietario, con dos círculos y radios distintos en Compare:

1. En Explorar, presiona físicamente el trackpad sobre el centro de A y arrastra sin soltar. Comprueba que se desplaza el círculo completo y que las cifras se actualizan al soltar. Repite con B y comprueba la independencia de ambas lentes.
2. Activa Mover y repite dos veces seguidas sin rearmarlo. Durante un arrastre, pulsa Escape y comprueba que se recupera el último círculo confirmado.
3. En Desplazar, arrastra desde el centro. Comprueba que solo cambia la cámara. Verifica también el gesto de dos dedos y el zoom.

La aceptación definitiva requiere esa prueba. La fase 2 sigue en backlog.
