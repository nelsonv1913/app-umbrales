# Umbrales · FC + FR (PWA para celular)

App para registrar **frecuencia cardíaca** (Coospo, BLE estándar con intervalos RR) y **frecuencia respiratoria** (Chaski) durante pruebas, y estimar umbrales y recuperación.

## Diseño
Tema **claro «Clínico claro»** por defecto (legible con sol directo, cifras condensadas, acento verde azulado) y **modo oscuro** con el botón de luna/sol de la cabecera. Se recuerda la elección.

## Atletas
Perfiles con nombre, fecha de nacimiento, sexo, peso, talla, FCmáx y FC de reposo, y notas. Cada atleta tiene su historial, zonas de FC (% FCmáx o Karvonen) y gráficos de progreso (FC en VT1/VT2 y RMSSD).

## Pruebas (modalidad: trotadora · bicicleta · campo)
- **Incrementales**: escalonado 3', rampa 1', **VAM · UM-TT (Montreal)**, **Léger 20 m**, **30-15 IFT** (30 s corre / 15 s pausa → VIFT), escalonado en pista con ritmo por vuelta.
- **Contrarreloj**: Cooper 12 min, test de 6 min (VAM), FTP 20 min.
- **Recuperación** post-esfuerzo, **HRV en reposo** (RMSSD, SDNN, pNN50) y registro libre.
- **Calculadora de velocidad / potencia crítica** (CS/D′, CP/W′) a partir de 2–3 esfuerzos.

## Análisis (al guardar)
- **VT1 / VT2**: quiebres de FR vs tiempo (regresión de 3 tramos) con confianza; deflexión de FC; **HRVT1/2** con DFA-α1.
- VAM/Pmáx/VIFT interpolados, VO₂ estimado (ACSM / Léger), zonas, recuperación (HRR, τ, FR), comparación con el test anterior, notas del entrenador.

## Exportar
Por prueba: CSV, JSON, informe imprimible/PDF y **Compartir** (WhatsApp, correo…). En Historial y en el perfil: **resumen CSV** (una fila por prueba, para Excel), **respaldo JSON** completo o por atleta, e **importar respaldo** (para pasar los datos a otro celular).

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
