# Move predeterminado para las lentes circulares

## Cambio

En Place y Compare, Mover es la herramienta activa al iniciar cuando la geometría activa es un círculo editable. Desde el mapa se puede situar la lente con un clic o arrastrar su círculo; arrastrar el fondo desplaza la cámara y la rueda conserva el zoom nativo. Cambiar A/B conserva Move y habilita el arrastre solo para la lente activa.

Explorar, Desplazar y Dibujar / editar mantienen sus funciones. La herramienta seleccionada se conserva al cambiar de modo, ámbito o filtros. Cuando la geometría o el contexto no permiten mover una lente —polígonos, City, ámbitos y PNOA histórico— el controlador aplica las capacidades existentes y dirige la edición de polígonos a Dibujar / editar.

La implementación reutiliza el controlador de interacción y los eventos de arrastre incorporados en #304. La previsualización sigue el puntero; la lectura analítica, URL y exportación se actualizan una vez al soltar. No se añadieron dependencias ni sistemas de estado. Los cálculos científicos, la release y el DOI permanecen intactos.

## Evidencia visual

Capturas Chromium con el mismo viewport y datos locales. La comparación anterior corresponde al commit `47c6f9e` (PR #304), que arranca en Explorar. Las solicitudes a los mosaicos externos se bloquearon; estas capturas documentan la interfaz y la disposición de controles, no la apariencia de un mapa base real.

| Escenario | Antes de la corrección | Corrección |
| --- | --- | --- |
| Place al abrir, escritorio 1440 × 900 | [Place · escritorio](before-place-desktop.jpg) | [Place · escritorio](after-place-desktop.jpg) |
| Place al abrir, teléfono 320 × 640 | — | [Place · teléfono](after-place-phone.jpg) |
| Herramientas e instrucciones visibles | — | [Caja de herramientas](after-toolbox-desktop.jpg) |

## Verificación

- Chromium: 10 pruebas focalizadas pasan. El caso nuevo empieza en Place sin activar ningún botón; valida clic, previsualización circular, un único commit al soltar, A/B, desplazamiento del fondo y zoom.
- WebKit: 9 pruebas pasan y se omite la prueba de pinza basada en eventos CDP de Chromium. La vista táctil española de 320 × 640 sí pasa.
- Se prueban las capacidades de polígono, City, ámbito y PNOA histórico, además de la persistencia de Explorar y Desplazar tras cambios de modo y filtros.
- La reproducción física en trackpad queda pendiente; las pruebas cubren puntero automatizado y toque emulado donde el motor lo permite.

**Evaluación:** GO para revisar esta corrección P1. La fase 2 continúa como backlog.
