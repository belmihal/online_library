"""Маршруты API, документации и админки."""

from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from django.views.static import serve
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.routers import DefaultRouter

from library import views

# Один маршрутизатор формирует общий список ресурсов по адресу /api/v1/.
router = DefaultRouter()
router.register("authors", views.AuthorViewSet, basename="author")
router.register("genres", views.GenreViewSet, basename="genre")
router.register("books", views.BookViewSet, basename="book")
router.register("reviews", views.ReviewViewSet, basename="review")
router.register("shelf", views.ShelfItemViewSet, basename="shelf")

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/v1/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    path("api/v1/auth/register/", views.RegisterView.as_view(), name="auth-register"),
    path("api/v1/auth/login/", views.LoginView.as_view(), name="auth-login"),
    path("api/v1/auth/logout/", views.LogoutView.as_view(), name="auth-logout"),
    path("api/v1/auth/me/", views.MeView.as_view(), name="auth-me"),
    path("api/v1/", include(router.urls)),
]

# При локальном запуске Django отдаёт и страницы, и файлы интерфейса.
frontend = settings.BASE_DIR.parent / "frontend"
if frontend.is_dir():
    urlpatterns.append(path("", serve, {"document_root": frontend, "path": "index.html"}))
    for file in frontend.iterdir():
        if file.suffix in (".html", ".css", ".svg", ".csv"):
            urlpatterns.append(path(file.name, serve, {"document_root": frontend, "path": file.name}))
    for folder in ("js", "covers", "vendor"):
        urlpatterns.append(path(f"{folder}/<path:path>", serve, {"document_root": frontend / folder}))
