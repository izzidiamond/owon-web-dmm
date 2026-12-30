# owon-web-dmm

Usá tu multímetro **Owon B35T / B35T+** desde el navegador, por Bluetooth: lectura en vivo, gráfico, grabación, exportación a CSV y control remoto. Sin instalar programas, sin cuenta y sin servidor: las mediciones quedan en tu navegador.

Funciona también con los **B35T viejos (trama de 14 bytes, chip FS9922)**.

**[Abrir la aplicación](https://izzidiamond.github.io/owon-web-dmm/)** · [Demo sin multímetro](https://izzidiamond.github.io/owon-web-dmm/?demo=14)

*English: a Web Bluetooth app for Owon B35T / B35T+ multimeters, including the older 14-byte (FS9922) units. The interface is in Spanish.*

![Pantalla principal en modo demo](docs/captura.png)

> Proyecto independiente, sin relación con OWON. No lo uses como única referencia para verificar ausencia de tensión.

## Compatibilidad

| Equipo | Trama | Estado |
|---|---|---|
| B35T (2015, se anuncia como `OWON B35T`) | 14 bytes | Probado: lecturas, teclas y grabación |
| B35T+ y B35T posteriores a ~2017 (`BDM`) | 6 bytes | Implementado según documentación, sin probar en un equipo |
| Memoria interna del B35T+ | 6 bytes | Experimental, sin probar en un equipo |

| Sistema | Navegador | Estado |
|---|---|---|
| Linux | Chrome, con un flag (ver abajo) | Probado |
| Android | Chrome | Debería funcionar; falta probarlo en un teléfono |
| Windows, macOS | Chrome, Edge | Debería funcionar; sin probar |
| iPhone, iPad | — | No: sus navegadores no permiten Web Bluetooth |

¿Lo probaste en otro equipo? Abrí un *issue* y adjuntá el archivo de **Descargar captura** (consola de diagnóstico).

## Uso

1. Solo en Linux, una vez: habilitar `chrome://flags/#enable-experimental-web-platform-features` y reiniciar Chrome.
2. En el multímetro, mantener △/ᛒ hasta que aparezca el ícono de Bluetooth.
3. **Conectar multímetro** y elegir `BDM` u `OWON B35T`. Si no figura, **No aparece mi equipo**. No hace falta emparejarlo desde el sistema.

Se puede instalar como aplicación desde el menú de Chrome, y después abre sin internet.

En el teléfono, dejá la aplicación a la vista mientras grabás: mantiene la pantalla encendida, pero si la minimizás el sistema puede cortar la conexión.

### Exportación
- **CSV**: coma y punto decimal, fechas UTC. `pandas.read_csv("archivo.csv", parse_dates=["timestamp"])`
- **CSV Excel**: punto y coma, coma decimal y hora local, para Excel o LibreOffice en español.
- `value` y `unit` están en unidad base (V, A, Ω); `display_value` y `display_unit`, como en la pantalla. En sobrecarga `value` queda vacío y `overload` vale 1.
- `time_estimated` vale 1 si la hora es estimada: con el sistema muy cargado las tramas pueden llegar amontonadas, y se reparten según el ritmo habitual del equipo.

## Desarrollo

JavaScript sin dependencias ni compilación.

```bash
npm start      # http://localhost:8737 (usa python3)
npm test       # Node 20 o superior
```

Si agregás archivos, sumalos a la lista de `sw.js` y subí `VERSION`.

## Protocolo

- Servicio `fff0`: notificaciones en `fff4`, teclas en `fff3`, comandos en `fff1`, información en `fff2`. El B35T viejo no anuncia el servicio: hay que filtrar por nombre.
- **14 bytes**: ASCII del FS9922. El punto decimal se codifica `'0'`, `'1'`, `'2'`, `'4'` (0, 3, 2 y 1 decimales). Ver [owon14.js](js/protocol/owon14.js).
- **6 bytes**: tres `uint16` little-endian. La lectura es signo y magnitud, no complemento a dos. Ver [owon6.js](js/protocol/owon6.js).
- **Teclas**: `[código, pulsación]`, con 1 = corta y 0 = larga. Ver [commands.js](js/protocol/commands.js).

Documentación consultada: `fs9922.c` de [libsigrok](https://github.com/sigrokproject/libsigrok), [DeanCording/owonb35](https://github.com/DeanCording/owonb35), [dmm-tools](https://github.com/antoinecellerier/dmm-tools) y [reaper7/M5Stack_BLE_client_Owon_B35T](https://github.com/reaper7/M5Stack_BLE_client_Owon_B35T). La especificación original del proyecto está en [docs/especificacion.md](docs/especificacion.md).

## Licencia

[MIT](LICENSE). Incluye [uPlot](https://github.com/leeoniya/uPlot), también MIT.
