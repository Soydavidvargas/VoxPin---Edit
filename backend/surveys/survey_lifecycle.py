from collections.abc import Mapping

from django.contrib.gis.geos import Point
from django.core.exceptions import ValidationError as ModelValidationError
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.fields import UUIDField

from .kafka_streaming import KAFKA_TOPIC_PINES, get_kafka_producer
from .models import Campana, Encuesta, Plantilla, enmascarar_dato_sensible
from .serializers import SurveyInputSerializer


class SurveyLocationConflict(APIException):
    status_code = 409
    default_detail = 'Ya existe una encuesta registrada en este punto de la campaña.'


def campanas_disponibles(usuario, *, solo_administradas=False):
    campaigns = Campana.objects.filter(activa=True)
    if usuario.es_superadmin:
        return campaigns
    if usuario.es_encuestador:
        if solo_administradas:
            return campaigns.none()
        campanas_asignadas = usuario.asignaciones.filter(activo=True).values('campana_id')
        return campaigns.filter(pk__in=campanas_asignadas)
    return campaigns.filter(administrador=usuario)


def resolver_campana(request, *, solo_administradas=False, campana_id=None):
    campaigns = campanas_disponibles(request.user, solo_administradas=solo_administradas)
    datos = request.data if isinstance(request.data, Mapping) else {}
    campana_id = (
        campana_id or request.query_params.get('campana_id') or request.query_params.get('campaignId')
        or request.headers.get('X-Campaign-Id')
        or datos.get('campana_id') or datos.get('campaign_id') or datos.get('campaignId')
    )
    if campana_id and campana_id not in ('campana-activa', 'camp-default', 'default'):
        return get_object_or_404(campaigns, pk=UUIDField().run_validation(campana_id))
    return campaigns.order_by('creada_el').first()


def serializar_encuesta(encuesta, plantilla_activa=None):
    plantilla = encuesta.plantilla or plantilla_activa
    censurados = plantilla.campos_censurados() if plantilla else {'cedula'}
    respuestas = dict(encuesta.respuestas_personalizadas or {})

    def preparado(valor, campo):
        return enmascarar_dato_sensible(valor, campo) if campo in censurados and valor else valor

    for campo in respuestas:
        respuestas[campo] = preparado(respuestas[campo], campo.lower())

    encuestador = encuesta.encuestador
    return {
        'id': str(encuesta.pk),
        'campaignId': str(encuesta.campana_id),
        'plantillaId': str(plantilla.pk) if plantilla else None,
        'name': preparado(encuesta.nombre_completo, 'nombre'),
        'cedula': preparado(encuesta.cedula or (encuesta.respuestas_personalizadas or {}).get('cedula', ''), 'cedula'),
        'address': preparado(encuesta.direccion, 'direccion'),
        'lat': encuesta.coordenadas.y,
        'lng': encuesta.coordenadas.x,
        'answers': respuestas,
        'habeasDataAceptado': encuesta.habeas_data_aceptado,
        'surveyorId': str(encuesta.encuestador_id) if encuesta.encuestador_id else '',
        'surveyorName': (encuestador.get_full_name() or encuestador.username) if encuestador else 'Encuestador Android',
        'createdAt': encuesta.creado_el.isoformat(),
    }


def publicar_encuesta(pin):
    # La entrega al mapa es independiente de la escritura ya confirmada en PostGIS.
    event = {
        'event_type': 'PIN_CREATED',
        'pin_id': pin['id'],
        'campaign_id': pin['campaignId'],
        'name': pin['name'],
        'address': pin['address'],
        'latitude': pin['lat'],
        'longitude': pin['lng'],
        'answers': pin['answers'],
        'surveyor_id': pin['surveyorId'],
        'surveyor_name': pin['surveyorName'],
        'timestamp': pin['createdAt'],
    }
    get_kafka_producer().send(KAFKA_TOPIC_PINES, key=event['campaign_id'].encode(), value=event)


def registrar_encuesta(campana, usuario, datos, origen):
    serializer = SurveyInputSerializer(data=datos)
    serializer.is_valid(raise_exception=True)
    valores = serializer.validated_data
    punto = Point(valores['lng'], valores['lat'], srid=4326)

    try:
        with transaction.atomic():
            # Serializa las altas de la misma campaña para respetar la cuota en concurrencia.
            campana = campanas_disponibles(usuario).select_for_update().get(pk=campana.pk)
            plantillas = Plantilla.objects.filter(campana=campana)
            plantilla_id = valores['plantilla_id']
            plantilla = plantillas.filter(pk=plantilla_id).first() if plantilla_id else plantillas.filter(activa=True).first()
            if plantilla_id and plantilla is None:
                raise ValidationError({'plantilla_id': 'La plantilla no pertenece a la campaña.'})
            if (plantilla is None or plantilla.habeas_data_obligatorio) and not valores['habeas_data_aceptado']:
                raise ValidationError({'habeas_data_aceptado': 'Debe aceptar el tratamiento de datos antes de guardar.'})
            if Encuesta.objects.filter(campana=campana, coordenadas=punto).exists():
                raise SurveyLocationConflict()

            encuesta = Encuesta.objects.create(
                campana=campana,
                encuestador=usuario,
                plantilla=plantilla,
                nombre_completo=valores['nombre_completo'],
                cedula=valores['cedula'],
                direccion=valores['direccion'],
                coordenadas=punto,
                respuestas_personalizadas=valores['answers'],
                habeas_data_aceptado=valores['habeas_data_aceptado'],
                plan_origen=origen,
            )
            pin = serializar_encuesta(encuesta)
            transaction.on_commit(lambda: publicar_encuesta(pin), robust=True)
            return pin
    except Campana.DoesNotExist as exc:
        raise ValidationError('La campaña ya no está disponible para esta sesión.') from exc
    except ModelValidationError as exc:
        raise ValidationError(exc.messages) from exc
    except IntegrityError as exc:
        constraint = getattr(getattr(exc.__cause__, 'diag', None), 'constraint_name', None)
        if constraint == 'unique_campana_coordenadas_pin':
            raise SurveyLocationConflict() from exc
        raise
