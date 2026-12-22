"""Обработка токена и проверка прав пользователя."""

from rest_framework.authentication import TokenAuthentication
from rest_framework.permissions import SAFE_METHODS, BasePermission


class BearerAuthentication(TokenAuthentication):
    """Для клиентов, которые передают тот же токен с префиксом Bearer."""

    keyword = "Bearer"


class IsAdminRole(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.is_admin_role


class IsAdminRoleOrReadOnly(IsAdminRole):
    def has_permission(self, request, view):
        return request.method in SAFE_METHODS or super().has_permission(request, view)


class IsOwnerOrAdmin(BasePermission):
    """Проверяется после IsAuthenticatedOrReadOnly."""

    def has_object_permission(self, request, view, obj):
        if request.method in SAFE_METHODS:
            return True
        return obj.user_id == request.user.id or request.user.is_admin_role
