# API territorial de Votality

La API Django recibe encuestas del cliente web y lotes recogidos sin conexión por Android. Utiliza PostgreSQL con PostGIS para almacenar coordenadas, limitar las operaciones a la campaña asociada a cada sesión y conservar el registro original de cada encuesta.

## Arranque local

Requisitos. Python 3.12, PostgreSQL con PostGIS, GDAL y GEOS. Configura las variables `POSTGIS_DB`, `POSTGIS_USER`, `POSTGIS_PASSWORD`, `POSTGIS_HOST` y `POSTGIS_PORT` en el proceso que inicia Django.

En Windows, si GDAL y GEOS se instalaron con OSGeo4W, indica las rutas correspondientes antes de iniciar Django. El nombre de la biblioteca GDAL depende de la versión instalada.

```powershell
$env:GIS_DLL_DIRECTORY = 'C:\OSGeo4W\bin'
$env:GDAL_LIBRARY_PATH = Join-Path $env:GIS_DLL_DIRECTORY 'gdal313.dll'
$env:GEOS_LIBRARY_PATH = Join-Path $env:GIS_DLL_DIRECTORY 'geos_c.dll'
$env:PROJ_DATA = 'C:\OSGeo4W\share\proj'
```

Desde el directorio `backend` y con el entorno virtual activo, ejecuta estos comandos en una base nueva con permisos para habilitar las extensiones PostGIS y pg_trgm.

```powershell
python -m pip install -r requirements.txt
python manage.py check
python manage.py migrate
python manage.py test surveys.tests
python manage.py runserver 127.0.0.1:8000
```

Las bases que ya usan los cambios históricos de Liquibase requieren revisar y migrar su esquema antes de adoptar la migración inicial de Django. La migración inicial de Django incluye campos y tablas adicionales del modelo vigente.

## Sesión y encuesta

La respuesta de inicio de sesión o de consumo de invitación entrega un token opaco. Las solicitudes protegidas admiten `Authorization: Bearer <token>`, `Authorization: Token <token>` y `X-Session-Token: <token>`. En Android, consulta primero la sesión y la plantilla activa de la campaña. Envía los registros de campo a `POST /api/v1/surveys/sync-batch/` y revisa el resultado de cada registro en `ids` y `rechazos`.

El registro individual usa `POST /api/v1/surveys/`. El listado y la respuesta de creación enmascaran los campos marcados como sensibles en la plantilla. Kafka es opcional en desarrollo. Configura `KAFKA_BOOTSTRAP_SERVERS` con una lista de servidores separada por comas para usar el broker. El fallback local difunde por el canal en memoria de Django.
