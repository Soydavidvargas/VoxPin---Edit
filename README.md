# Votality · VoxPin

Votality reúne el panel web de administración, la captura de encuestas en el mapa y la incorporación de encuestadores para trabajar desde Android.

## Ejecutar el panel y la API

Con Node.js 24 y las dependencias instaladas mediante `npm ci`, copia `.env.example` a `.env`. Define `VOTALITY_DATA_DIR` como un directorio persistente, separado del repositorio. Para registrar cuentas o restablecer contraseñas, configura SMTP y la URL pública mediante `APP_URL`.

```powershell
npm run dev
```

Para ejecutar la compilación con la misma API:

```powershell
npm run build
npm start
```

El servidor compilado escucha por defecto en `127.0.0.1:3000`. Usa el mismo origen para el navegador y para el cliente de campo que deba compartir las encuestas del panel. Si los encuestadores se conectan desde otros dispositivos, configura una URL accesible desde esos dispositivos y un proxy HTTPS para un despliegue público. `VITE_LOCAL_IP` permite generar enlaces compartibles desde un navegador que esté en localhost.

## Flujos y dependencias

- **Registro y recuperación.** Los códigos se entregan por SMTP. Una cuenta nueva comienza en el plan gratuito y el servidor activa las licencias al confirmar el pago.
- **Campaña.** El director elige un nombre de proyecto y administra plantillas, pines e invitaciones. Los encuestadores canjean un enlace de un solo uso. Con esa sesión consultan la plantilla activa y sincronizan encuestas con consentimiento. Los reintentos con el mismo identificador conservan una sola encuesta.
- **Pagos.** La pasarela administra cobros de una sola transacción. Premium dura un mes y se renueva manualmente. Las licencias territoriales duran seis meses. Una orden pendiente conserva el plan actual. Para probar el flujo sin cargos, activa expresamente `WOMPI_SIMULATE_PAYMENTS=true` en una instancia con datos de prueba. Consulta la [integración Wompi](docs/WOMPI_INTEGRATION.md).
- **Datos.** La API Node guarda JSON en `VOTALITY_DATA_DIR` y debe ejecutarse con un solo proceso por directorio. Conserva una copia de ese directorio. Los datos que existan en `backend/data` se conservan en su ubicación original hasta que se decida migrarlos.
- **Django/PostGIS.** El backend geoespacial tiene su propia configuración y almacenamiento. Consulta el [arranque de Django](backend/README.md). Los datos, sesiones y licencias de la API Node y los de Django se administran de forma independiente.

## Búsqueda de dirección y barrios

En la captura y reubicación, selecciona el departamento y el municipio, escribe o elige el barrio y añade la dirección. En el buscador del mapa puedes usar el formato `Calle 73 Sur # 80-15, Bosa Laureles, Bogotá`. Si el resultado es aproximado, verifica el pin en el mapa. Si solo aparece el municipio, marca el punto de la vivienda o usa el GPS.

El selector usa los códigos DIVIPOLA del catálogo del proyecto y consulta OpenStreetMap por municipio. Bogotá suma los sectores y las placas publicadas por Catastro Distrital. La cobertura de barrios depende de las fuentes disponibles. El campo admite nombres que aún faltan en ellas.

Para buscar placas fuera de Bogotá, configura `GOOGLE_GEOCODING_API_KEY` en el servidor con acceso a Geocoding API. `GEO_OVERPASS_URL` permite configurar otra instancia de Overpass para el catálogo territorial.

## Verificación

```powershell
npm run lint
npm test
npm run build
```

Las pruebas de Node usan datos temporales y proveedores simulados. Para aceptar un despliegue web, valida SMTP y Wompi Sandbox. La app Android funciona localmente y se compila por separado. Consulta la [guía de Android](android/README.md).
