# Proyecto: Web DMM Logger — Interfaz Web BLE para Multímetros Owon (B35T / B35T+)

## 1. Objetivo General
Desarrollar una aplicación web 100% client-side (sin backend obligatorio) que corra en navegadores basados en Chromium en Linux utilizando la **Web Bluetooth API** para conectarse a multímetros Owon serie B (específicamente **B35T** y **B35T+**). La aplicación debe mostrar mediciones en tiempo real, permitir grabar sesiones de datos en el navegador, visualizar gráficos en vivo y exportar los registros.

## 2. Stack Tecnológico
- **Core:** HTML5, CSS3 (diseño responsivo tipo instrumento de banco, tema oscuro), JavaScript ES6+ modular (o Vite + Vanilla JS / TypeScript).
- **Conectividad:** Web Bluetooth API (`navigator.bluetooth`), apuntando al servicio GATT `0xfff0` y característica de notificación `0xfff4` (y escritura `0xfff3` para comandos remotos si aplica).
- **Gráficos en tiempo real:** `uPlot` o `Chart.js` (priorizar `uPlot` por bajo consumo de CPU en series largas).
- **Persistencia local:** `IndexedDB` (para evitar pérdida de datos en grabaciones largas) + generación de `Blob` para descarga directa en **CSV** y **JSON**.

## 3. Arquitectura de Decodificación (Multi-modelo)
Implementar una capa de abstracción de protocolo con auto-detección y selector manual en la UI (`Auto`, `Owon B35 / B35T (14 bytes)`, `Owon B35T+ / B41T+ (6 bytes)`):
- **Parser 14 bytes (B35 / B35T):** Tramas ASCII/binarias de 14 bytes iniciadas por signo (`+` / `-`) y finalizadas en `CR+LF` (`0x0D 0x0A`), extrayendo valor numérico, punto decimal, unidad, escala y flags de estado (HOLD, REL, MIN/MAX, Auto, batería baja, AC/DC).
- **Parser 6 bytes (B35T+ / B41T+):** Tramas binarias compactas de 6 bytes (3 enteros `uint16` little-endian) decodificando bits de función, escala, posición decimal y lectura cruda con signo.
- **Salida normalizada del parser:**
  ```json
  {
    "timestamp": 1735500000000,
    "rawHex": "2b 31 32 2e 33 34 ...",
    "modelDetected": "B35T",
    "value": 12.34,
    "displayValue": "12.34",
    "unit": "V",
    "prefix": "",
    "mode": "DC",
    "flags": { "hold": false, "rel": false, "auto": true, "lowBat": false }
  }
  ```
