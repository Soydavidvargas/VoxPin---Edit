from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed

from .models import Usuario


class ActiveSessionAuthentication(BaseAuthentication):
    """Authenticate the opaque session token issued by the web and Android login APIs."""

    def authenticate(self, request):
        token = request.headers.get('X-Session-Token')
        authorization = get_authorization_header(request).split()

        if authorization and authorization[0].lower() in (b'bearer', b'token'):
            if len(authorization) != 2:
                raise AuthenticationFailed('Token de sesión inválido.')
            try:
                authorization_token = authorization[1].decode('ascii')
            except UnicodeDecodeError as exc:
                raise AuthenticationFailed('Token de sesión inválido.') from exc
            if token and token != authorization_token:
                raise AuthenticationFailed('Los tokens de sesión no coinciden.')
            token = authorization_token

        if not token:
            return None
        usuario = Usuario.objects.filter(is_active=True, active_session_token=token).first()
        if not usuario:
            raise AuthenticationFailed('Sesión inválida o revocada. Inicie sesión nuevamente.')
        return usuario, token

    def authenticate_header(self, request):
        return 'Bearer'
