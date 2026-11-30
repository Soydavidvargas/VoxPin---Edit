"""
Votality SIG - Django REST Framework Serializers
Includes Spatial Validation for Survey Pins strictly restricted to Colombia
and Dynamic Survey Template (`Plantilla`) Serialization for Web Admin & Android Mobile.
"""

from math import isfinite

from rest_framework import serializers
from .models import (
    SurveyRecord,
    Plantilla,
    COLOMBIA_BBOX,
    DEFAULT_HABEAS_DATA_LEY_1581,
    normalizar_campos_plantilla,
)


class SurveyInputSerializer(serializers.Serializer):
    nombre_completo = serializers.CharField(max_length=200)
    cedula = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    direccion = serializers.CharField(max_length=250)
    lat = serializers.FloatField(min_value=COLOMBIA_BBOX['min_lat'], max_value=COLOMBIA_BBOX['max_lat'])
    lng = serializers.FloatField(min_value=COLOMBIA_BBOX['min_lon'], max_value=COLOMBIA_BBOX['max_lon'])
    answers = serializers.DictField(required=False, default=dict)
    plantilla_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    habeas_data_aceptado = serializers.BooleanField(required=False, default=False)

    def to_internal_value(self, data):
        if not isinstance(data, dict):
            return super().to_internal_value(data)
        normalized = dict(data)
        aliases = {
            'nombre_completo': ('name', 'respondent_name'),
            'direccion': ('address', 'residential_address'),
            'lat': ('latitude',),
            'lng': ('longitude',),
            'answers': ('respuestas_personalizadas',),
            'plantilla_id': ('plantillaId',),
            'habeas_data_aceptado': ('habeasDataAceptado',),
        }
        for field, alternatives in aliases.items():
            if field not in normalized:
                for alternative in alternatives:
                    if alternative in data:
                        normalized[field] = data[alternative]
                        break

        answers = normalized.get('answers')
        if isinstance(answers, dict) and not normalized.get('cedula') and 'cedula' in answers:
            normalized['cedula'] = answers['cedula']
        return super().to_internal_value(normalized)

    def validate(self, attrs):
        if not isfinite(attrs['lat']) or not isfinite(attrs['lng']):
            raise serializers.ValidationError('Las coordenadas deben ser valores numéricos finitos.')
        return attrs


class PlantillaCampoSerializer(serializers.Serializer):
    """
    Serializer de validación para cada apartado (nativo o personalizado) de una Plantilla.
    """
    id = serializers.CharField(max_length=120)
    label = serializers.CharField(max_length=220)
    tipo = serializers.ChoiceField(choices=['text', 'number', 'date', 'select', 'radio', 'checkbox', 'boolean'], required=False, default='text')
    type = serializers.ChoiceField(choices=['text', 'number', 'date', 'select', 'radio', 'checkbox', 'boolean'], required=False)
    obligatorio = serializers.BooleanField(required=False, default=False)
    required = serializers.BooleanField(required=False)
    censurado = serializers.BooleanField(required=False, default=False)
    censurar = serializers.BooleanField(required=False)
    nativo = serializers.BooleanField(required=False, default=False)
    isDefault = serializers.BooleanField(required=False)
    opciones = serializers.ListField(child=serializers.CharField(), required=False)
    options = serializers.ListField(child=serializers.CharField(), required=False)


class PlantillaSerializer(serializers.ModelSerializer):
    """
    Serializer completo del modelo `Plantilla`:
    - Persiste nombre, responsabilidades, lista ordenada `campos` (3 nativos + personalizados),
      `clausula_habeas_data` y `activa`.
    - Entrega estructura compatible con React Web y la App Móvil Android.
    """
    campana_id = serializers.UUIDField(source='campana.id', read_only=True)
    campanaId = serializers.UUIDField(source='campana.id', read_only=True)
    clausula_habeas_data = serializers.CharField(
        required=False,
        allow_blank=False,
        default=DEFAULT_HABEAS_DATA_LEY_1581,
    )
    habeasData = serializers.SerializerMethodField()
    updatedAt = serializers.DateTimeField(source='actualizada_el', read_only=True)

    class Meta:
        model = Plantilla
        fields = [
            'id',
            'campana_id',
            'campanaId',
            'nombre',
            'responsabilidades',
            'campos',
            'clausula_habeas_data',
            'habeas_data_titulo',
            'habeas_data_obligatorio',
            'habeasData',
            'activa',
            'creada_el',
            'actualizada_el',
            'updatedAt',
        ]
        read_only_fields = ['id', 'campana_id', 'campanaId', 'creada_el', 'actualizada_el', 'updatedAt']

    def get_habeasData(self, obj: Plantilla) -> dict:
        return {
            'activo': True,
            'titulo': obj.habeas_data_titulo,
            'textoLegal': obj.clausula_habeas_data,
            'requeridoEnMovil': obj.habeas_data_obligatorio,
        }

    def validate_campos(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("El campo 'campos' debe ser una lista ordenada de apartados.")
        return normalizar_campos_plantilla(value)

    def to_representation(self, instance: Plantilla):
        data = super().to_representation(instance)
        data['campos'] = normalizar_campos_plantilla(instance.campos)
        return data


class SurveyRecordSerializer(serializers.ModelSerializer):
    """
    Serializer for georeferenced survey records with PostGIS Point validation.
    """
    latitude = serializers.FloatField(write_only=True)
    longitude = serializers.FloatField(write_only=True)

    class Meta:
        model = SurveyRecord
        fields = [
            'id',
            'campaign',
            'census_sector',
            'surveyor',
            'respondent_name',
            'residential_address',
            'latitude',
            'longitude',
            'location',
            'answers',
            'created_at',
        ]
        read_only_fields = ['id', 'location', 'created_at']

    def validate(self, attrs):
        lat = attrs.get('latitude')
        lon = attrs.get('longitude')

        if lat is not None and lon is not None:
            # Validación territorial estricta: Solo dentro de Colombia
            if not (COLOMBIA_BBOX['min_lat'] <= lat <= COLOMBIA_BBOX['max_lat']) or \
               not (COLOMBIA_BBOX['min_lon'] <= lon <= COLOMBIA_BBOX['max_lon']):
                raise serializers.ValidationError(
                    {"location": "El punto geográfico debe pertenecer al territorio colombiano."}
                )

        return attrs
