from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.test import SimpleTestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from .serializers import SurveyInputSerializer
from .views import SurveyBatchSyncAPIView, SurveyCreateAPIView


class SurveyInputTests(SimpleTestCase):
    def test_normaliza_entrada_android_y_web(self):
        serializer = SurveyInputSerializer(data={
            'name': 'Encuesta de verificación',
            'address': 'Calle 73 Sur # 80 - 15',
            'latitude': '4.60935',
            'longitude': '-74.1988',
            'answers': {'cedula': '1030000123'},
            'habeasDataAceptado': False,
        })

        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertEqual(serializer.validated_data['nombre_completo'], 'Encuesta de verificación')
        self.assertEqual(serializer.validated_data['cedula'], '1030000123')
        self.assertEqual(serializer.validated_data['lat'], 4.60935)
        self.assertIs(serializer.validated_data['habeas_data_aceptado'], False)

    def test_rechaza_coordenada_no_finita_y_respuestas_invalidas(self):
        datos = {
            'nombre_completo': 'Encuesta de verificación',
            'direccion': 'Calle 73 Sur # 80 - 15',
            'lat': 4.60935,
            'lng': -74.1988,
        }
        for cambios in ({'lat': 'nan'}, {'lng': -95}, {'answers': []}):
            with self.subTest(cambios=cambios):
                serializer = SurveyInputSerializer(data={**datos, **cambios})
                self.assertFalse(serializer.is_valid())


class SurveyRouteTests(SimpleTestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.user = SimpleNamespace(is_authenticated=True, active_session_token='sesion-vigente', es_encuestador=True)

    def test_rechaza_sesion_revocada_antes_de_acceder_a_campana(self):
        solicitud = self.factory.get('/api/v1/surveys/')
        force_authenticate(solicitud, user=self.user, token='sesion-revocada')

        with patch('surveys.views.resolver_campana') as resolver:
            respuesta = SurveyCreateAPIView.as_view()(solicitud)

        self.assertIn(respuesta.status_code, (401, 403))
        resolver.assert_not_called()

    def test_guardado_devuelve_el_identificador_del_pin_persistido(self):
        campana = SimpleNamespace(pk=uuid4())
        datos = {'name': 'Encuesta de verificación', 'habeasDataAceptado': True}
        identificador = str(uuid4())
        solicitud = self.factory.post('/api/v1/surveys/', datos, format='json')
        force_authenticate(solicitud, user=self.user, token='sesion-vigente')

        with (
            patch('surveys.views.resolver_campana', return_value=campana),
            patch('surveys.views.registrar_encuesta', return_value={'id': identificador}) as registrar,
        ):
            respuesta = SurveyCreateAPIView.as_view()(solicitud)

        registrar.assert_called_once_with(campana, self.user, datos, 'android')
        self.assertEqual(respuesta.status_code, 201)
        self.assertEqual(respuesta.data['id'], identificador)
        self.assertEqual(respuesta.data['data']['id'], identificador)

    def test_lote_informa_indice_rechazado_y_conserva_el_guardado(self):
        from .survey_lifecycle import SurveyLocationConflict

        campana = SimpleNamespace(pk=uuid4())
        identificador = str(uuid4())
        solicitud = self.factory.post('/api/v1/surveys/sync-batch/', {'surveys': [{}, {}]}, format='json')
        force_authenticate(solicitud, user=self.user, token='sesion-vigente')

        with (
            patch('surveys.views.resolver_campana', return_value=campana),
            patch('surveys.views.registrar_encuesta', side_effect=[{'id': identificador}, SurveyLocationConflict()]),
        ):
            respuesta = SurveyBatchSyncAPIView.as_view()(solicitud)

        self.assertEqual(respuesta.status_code, 201)
        self.assertEqual(respuesta.data['ids'], [identificador])
        self.assertEqual(respuesta.data['rechazos'][0]['index'], 1)
        self.assertEqual(respuesta.data['rechazos'][0]['status'], 409)
