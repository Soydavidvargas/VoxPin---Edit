# Votality para Android

App para Android 8 o posterior. Usa el mismo servidor que la versión web.

## Compilar en Windows

Con Java 17 y Android SDK 36 disponibles, ejecuta desde esta carpeta:

```powershell
.\gradlew.bat assembleDebug
```

El APK queda en `app/build/outputs/apk/debug/app-debug.apk`. Para una distribución de producción, compila y firma la variante release con tu propia clave. Puedes fijar el servidor con `-PvotalityApiUrl=https://tu-dominio.co`. Si omites la propiedad, Android pide el origen la primera vez. Para producción usa el origen HTTPS donde se ejecuta el servidor de esta versión del proyecto.

## Uso

- Administrador: inicia sesión o regístrate con el código de correo. Básico entra directamente. Premium y las licencias de campaña abren el pago web con Wompi. El navegador puede pedir inicio de sesión. Al volver, Android consulta al servidor para verificar el estado del plan.
- Encuestador: entra por **Soy Encuestador**, pega el código o enlace de invitación y descarga el formulario con conexión una primera vez.
- El encuestador puede capturar sin Internet una vez descargado el formulario. La ubicación requiere permisos y señal. Android guarda cada encuesta en una cola cifrada y la envía al tener red. **Enviar pendientes** permite reintentar. Al confirmar el servidor el registro, se elimina la copia de la cola y solo queda el contador local.
- Android actualiza el panel **Mi campaña** cada 10 segundos en primer plano. Mapa, formularios y estadísticas abren las pantallas web correspondientes.
- Las invitaciones se pueden revocar desde la web. Una sesión de campo vence a los 30 días, y el servidor rechaza sincronizaciones de sesiones vencidas o revocadas. Los pendientes siguen en el dispositivo. No borres datos ni desinstales si hay encuestas pendientes.

## Protección

El almacenamiento local usa AES-GCM con clave de Android Keystore y archivos privados fuera de las copias de respaldo. La app bloquea capturas en sus pantallas y no envía credenciales al navegador. La compilación de distribución exige HTTPS. Solo debug permite HTTP local para el servidor de pruebas del emulador. El servidor aplica permisos y separación por campaña también cuando las peticiones llegan directamente a la API.
