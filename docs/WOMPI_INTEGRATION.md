# Pagos de Votality con Wompi

Cada compra se vincula a una cuenta autenticada. El servidor determina el precio en COP y aplica el plan o la ampliación únicamente tras una transacción aprobada.

## Demostración local

Copia `.env.example` como `.env` y define `WOMPI_SIMULATE_PAYMENTS=true` con `WOMPI_ENV=sandbox`. Inicia la aplicación e ingresa con una cuenta de prueba. El registro de nuevas cuentas requiere un servidor SMTP para recibir el código de verificación. La pantalla identifica los pagos simulados y el servidor omite las peticiones a Wompi. Usa datos de prueba.

## Prueba en Wompi Sandbox

1. Usa `WOMPI_SIMULATE_PAYMENTS=false`, `WOMPI_ENV=sandbox` y `WOMPI_API_URL=https://sandbox.wompi.co/v1`.
2. Copia desde el panel de Wompi los valores de `WOMPI_PUBLIC_KEY`, `WOMPI_PRIVATE_KEY`, `WOMPI_INTEGRITY_SECRET` y `WOMPI_EVENTS_SECRET` a tu entorno local. Las claves privadas y secretos se usan exclusivamente en el servidor.
3. Registra `POST /api/wompi/webhook` como la URL de eventos. Si pruebas con un túnel ngrok, autoriza su host específico antes de iniciar Vite. En PowerShell:

   ```powershell
   $env:__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS = 'xxxx.ngrok-free.app'
   npm run dev
   ```

4. Usa [los datos oficiales de prueba de Wompi](https://docs.wompi.co/docs/colombia/datos-de-prueba-en-sandbox/) para verificar pago aprobado, rechazado y pendiente. PSE abre el banco en una pestaña y la página original consulta el estado. Nequi solicita autorización en la aplicación del usuario.
5. Confirma que un estado pendiente o rechazado mantiene el plan original y que un pago aprobado se refleja al regresar al mapa o iniciar sesión de nuevo.

El servidor obtiene los [dos contratos de aceptación](https://docs.wompi.co/docs/colombia/tokens-de-aceptacion/) y consulta el [estado de la transacción](https://docs.wompi.co/docs/colombia/transacciones/#verificar-el-estado-de-una-transacción) con la llave privada. El webhook valida la firma del evento y confirma el estado en Wompi antes de aplicar los beneficios.

## Entorno de producción

Configura el servidor de Votality con `WOMPI_ENV=production`, `WOMPI_SIMULATE_PAYMENTS=false`, `WOMPI_API_URL=https://production.wompi.co/v1` y las credenciales de producción de tu comercio. Registra la URL HTTPS del webhook en el panel de Wompi. Ejecuta un solo proceso de API por directorio de datos y usa almacenamiento persistente para las transacciones y las cuentas.
