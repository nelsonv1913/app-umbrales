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

## Usar en el celular
Web Bluetooth exige **HTTPS** (o localhost). Publica la carpeta (p. ej. GitHub Pages) y ábrela en **Chrome para Android** → menú → «Instalar app».
iPhone: Safari no soporta Web Bluetooth; usa el navegador **Bluefy**.

Local: `python3 -m http.server 8000` (en el mismo PC, `localhost` vale).

## Chaski
Su protocolo no es estándar: en *Sensores → Configuración del Chaski* pon UUID de servicio y característica (los ves con nRF Connect), formato (uint8/16, float, texto), byte inicial y factor. Los últimos paquetes en hex se muestran para ajustar. Con el **simulador** puedes probar todo sin sensores.

## Pruebas
`node test/analysis.test.mjs` valida la detección de umbrales con datos sintéticos de umbral conocido.
