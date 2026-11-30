# Votality para Android

La app permite trabajar con una campaña local en Android 8 o posterior. Al abrirla por primera vez, el administrador crea el espacio con un nombre de usuario y una contraseña. El administrador puede editar el formulario, registrar encuestas, consultar las respuestas y ver cuántas encuestas hizo cada integrante.

Para agregar un encuestador, genera un código en **Invitar encuestador**. Cierra sesión e introduce el código desde **Soy encuestador** en el mismo teléfono. Cada integrante usa su propia cuenta. El código se consume al crearla. Los datos se guardan cifrados en el teléfono. El GPS es opcional y la dirección o el barrio se pueden escribir a mano. Para abrir un punto en el mapa se usa la app de mapas del dispositivo, si está instalada.

Esta versión guarda los datos por instalación. La conexión con la web, Wompi y el intercambio entre teléfonos quedan para la integración del servidor. Una instalación actualizada crea un espacio local separado. El archivo cifrado de la versión anterior se conserva en el dispositivo.

## Compilar

Con Java 17 y Android SDK 36, ejecuta en Windows desde esta carpeta:

```powershell
.\gradlew.bat assembleDebug
```

El APK de prueba queda en `app/build/outputs/apk/debug/app-debug.apk`.
