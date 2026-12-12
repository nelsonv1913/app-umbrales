# Umbrales · FC + FR (PWA para celular)

App para registrar **frecuencia cardíaca** (Coospo, BLE estándar con intervalos RR) y **frecuencia respiratoria** (Chaski) durante pruebas, y estimar umbrales y recuperación.

## Pruebas
- **Test incremental** (escalonado 3' o rampa 1'): reposo → etapas con carga creciente (aviso sonoro/vibración) → recuperación.
- **Recuperación**: esfuerzo libre → «Terminar esfuerzo» → recuperación cronometrada.
- **Registro libre**.

## Análisis (al guardar)
- **VT1 / VT2**: quiebres de FR vs tiempo (regresión lineal continua de 3 tramos); con indicador de confianza.
- **Deflexión de FC** (tipo Conconi).
- **HRVT1/HRVT2**: DFA-α1 de los RR cruzando 0.75 / 0.50.
- **Zonas** de FC (3 zonas) desde la mejor fuente disponible.
- **Recuperación**: pico, caída a 1/2/3/5 min (HRR), constante τ, y FR.
- Exporta CSV (FC/FR 1 Hz + RR) y JSON.

Sin gases (VO₂/VCO₂) los umbrales son *estimaciones*; no sustituyen un test de laboratorio.

## Publicar en GitHub Pages (sin build)
1. En GitHub: repositorio → **Settings → Pages**.
2. *Source*: **Deploy from a branch** · Branch: `main` (o `claude/practical-darwin-1yd3pk`) · carpeta `/ (root)` → Save.
3. Espera ~1 min. URL: `https://nelsonv1913.github.io/app-umbrales/`
4. Ábrela en Chrome del celular → menú ⋮ → **Instalar app** / *Agregar a pantalla de inicio*.

Nota: en cuentas gratuitas Pages exige repositorio público (la app no contiene datos personales; las pruebas quedan solo en tu celular).

## Usar en el celular
Web Bluetooth exige **HTTPS** (o localhost). Publica la carpeta (p. ej. GitHub Pages) y ábrela en **Chrome para Android** → menú → «Instalar app».
iPhone: Safari no soporta Web Bluetooth; usa el navegador **Bluefy**.

Local: `python3 -m http.server 8000` (en el mismo PC, `localhost` vale).

## Chaski
Su protocolo no es estándar: en *Sensores → Configuración del Chaski* pon UUID de servicio y característica (los ves con nRF Connect), formato (uint8/16, float, texto), byte inicial y factor. Los últimos paquetes en hex se muestran para ajustar. Con el **simulador** puedes probar todo sin sensores.

## Pruebas
`node test/analysis.test.mjs` valida la detección de umbrales con datos sintéticos de umbral conocido.

## Chaski: datos conocidos
Por un script Python (bleak) se sabe que `0a4077aa-7a47-ed82-1806-137b8e67d94e` es la **característica** (no el servicio) y que el valor es un entero little-endian de ~2,8·10⁹, probablemente una señal respiratoria cruda. Por eso la app usa por defecto «Entero LE» + «Señal cruda → calcular FR» (detección de ciclos en ventana de 60 s, `js/resp.js`). Falta el UUID del **servicio** padre (obtenlo con nRF Connect o `client.services` en bleak) para poder conectar desde el navegador.

**Confirmado con nRF Connect:** dispositivo `CHASKi ONE`; servicios `0a407777-…` (anunciado), `0a405555-…`, `0a40bbbb-…` (todos con sufijo `-7a47-ed82-1806-137b8e67d94e`) y DFU `0xFE59`. La app usa por defecto servicio `0a407777-…` + característica `0a4077aa-…`.
