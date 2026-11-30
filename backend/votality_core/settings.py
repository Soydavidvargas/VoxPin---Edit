"""
Votality SIG - Django Core Settings
Configured for GeoDjango, PostGIS, Django Channels & Kafka
"""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

GDAL_LIBRARY_PATH = os.getenv('GDAL_LIBRARY_PATH') or None
GEOS_LIBRARY_PATH = os.getenv('GEOS_LIBRARY_PATH') or None
if os.name == 'nt':
    GIS_DLL_DIRECTORY = os.getenv('GIS_DLL_DIRECTORY')
    if GIS_DLL_DIRECTORY:
        GIS_DLL_DIRECTORY_HANDLE = os.add_dll_directory(GIS_DLL_DIRECTORY)

SECRET_KEY = os.getenv('DJANGO_SECRET_KEY', 'votality-sig-insecure-secret-key-change-in-production-2026')
DEBUG = os.getenv('DEBUG', 'True') == 'True'
ALLOWED_HOSTS = ['*']

INSTALLED_APPS = [
    'daphne',  # ASGI WebSocket Handler
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # GeoDjango & PostgreSQL
    'django.contrib.gis',
    'django.contrib.postgres',
    # Third-party
    'rest_framework',
    'rest_framework_gis',
    'channels',
    'corsheaders',
    # Local Apps
    'surveys.apps.SurveysConfig',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'votality_core.urls'
WSGI_APPLICATION = 'votality_core.wsgi.application'
ASGI_APPLICATION = 'votality_core.asgi.application'

TEMPLATES = [{
    'BACKEND': 'django.template.backends.django.DjangoTemplates',
    'APP_DIRS': True,
    'OPTIONS': {
        'context_processors': [
            'django.template.context_processors.request',
            'django.contrib.auth.context_processors.auth',
            'django.contrib.messages.context_processors.messages',
        ],
    },
}]

AUTH_USER_MODEL = 'surveys.Usuario'

# PostGIS Database Connection
DATABASES = {
    'default': {
        'ENGINE': 'django.contrib.gis.db.backends.postgis',
        'NAME': os.getenv('POSTGIS_DB', 'votality_db'),
        'USER': os.getenv('POSTGIS_USER', 'votality_admin'),
        'PASSWORD': os.getenv('POSTGIS_PASSWORD', 'votality_secure_pass'),
        'HOST': os.getenv('POSTGIS_HOST', 'localhost'),
        'PORT': os.getenv('POSTGIS_PORT', '5432'),
    }
}

# Django Channels (Redis or In-Memory Layer)
CHANNEL_LAYERS = {
    'default': {
        'BACKEND': 'channels.layers.InMemoryChannelLayer'
        # En producción: 'channels_redis.core.RedisChannelLayer' con 'hosts': [('localhost', 6379)]
    },
}

REST_FRAMEWORK = {
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'surveys.authentication.ActiveSessionAuthentication',
        'rest_framework.authentication.SessionAuthentication',
    ],
}

# ==============================================================================
# CONFIGURACIÓN SMTP GMAIL - RECUPERACIÓN DE CONTRASEÑA Y NOTIFICACIONES
# ==============================================================================
EMAIL_BACKEND = os.getenv('EMAIL_BACKEND', 'django.core.mail.backends.smtp.EmailBackend')
EMAIL_HOST = os.getenv('EMAIL_HOST', 'smtp.gmail.com')
EMAIL_PORT = int(os.getenv('EMAIL_PORT', 587))
EMAIL_USE_TLS = os.getenv('EMAIL_USE_TLS', 'True').lower() in ('true', '1', 't')
EMAIL_HOST_USER = os.getenv('EMAIL_HOST_USER', os.getenv('SMTP_USER', 'votalitynotify@gmail.com'))
EMAIL_HOST_PASSWORD = os.getenv('EMAIL_HOST_PASSWORD', os.getenv('SMTP_PASS', ''))
DEFAULT_FROM_EMAIL = os.getenv('DEFAULT_FROM_EMAIL', 'Votality <votalitynotify@gmail.com>')
EMAIL_TIMEOUT = 10

# Autenticación Nativa y Hasheo Seguro (Sin proveedores externos / OAuth)
AUTHENTICATION_BACKENDS = [
    'django.contrib.auth.backends.ModelBackend',
]

PASSWORD_HASHERS = [
    'django.contrib.auth.hashers.PBKDF2PasswordHasher',
    'django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher',
    'django.contrib.auth.hashers.Argon2PasswordHasher',
    'django.contrib.auth.hashers.BCryptSHA256PasswordHasher',
]

CORS_ALLOW_ALL_ORIGINS = True
LANGUAGE_CODE = 'es-co'
TIME_ZONE = 'America/Bogota'
USE_I18N = True
USE_TZ = True
STATIC_URL = 'static/'
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

