"""Обработчики запросов к библиотеке."""

from django.db import transaction
from django.db.models import Count, Prefetch
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema
from rest_framework import viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.exceptions import NotAuthenticated
from rest_framework.filters import OrderingFilter
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.response import Response
from rest_framework.views import APIView

from .filters import BookFilter, BookReferenceFilter, ReviewFilter
from .models import Author, Book, Genre, Review, ShelfItem
from .permissions import IsAdminRole, IsAdminRoleOrReadOnly, IsOwnerOrAdmin
from .serializers import (
    AuthorSerializer, BookCardSerializer, BookSerializer, GenreSerializer,
    ImportResultSerializer, ImportSerializer, LoginSerializer, NewBookSerializer,
    RegisterSerializer, ReviewSerializer, SessionSerializer, ShelfItemSerializer,
    UserSerializer, import_books,
)


class AuthorViewSet(viewsets.ModelViewSet):
    """Справочник авторов."""

    queryset = Author.objects.all()
    serializer_class = AuthorSerializer
    permission_classes = [IsAdminRoleOrReadOnly]
    search_fields = ["first_name", "last_name"]


class GenreViewSet(viewsets.ModelViewSet):
    """Справочник жанров."""

    queryset = Genre.objects.all()
    serializer_class = GenreSerializer
    permission_classes = [IsAdminRoleOrReadOnly]
    search_fields = ["name", "slug"]


class BookPagination(PageNumberPagination):
    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 200


class BookViewSet(viewsets.ModelViewSet):
    """Список книг с фильтрами, сортировкой и постраничной выдачей."""

    queryset = Book.objects.annotate(reviews_count=Count("reviews", distinct=True))
    permission_classes = [IsAdminRoleOrReadOnly]
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    pagination_class = BookPagination
    filterset_class = BookFilter
    ordering_fields = ["id", "title", "published_year", "avg_rating", "reviews_count", "created_at"]
    ordering = ["-id"]

    def get_queryset(self):
        # Один запрос на книги, ещё по одному на всех их авторов и жанры.
        if self.action == "list":
            books = self.queryset.defer("sample_text", "publisher", "language", "created_at")
            authors = Author.objects.defer("bio", "birth_date")
            genres = Genre.objects.defer("description")
            return books.prefetch_related(
                Prefetch("authors", queryset=authors),
                Prefetch("genres", queryset=genres),
            )
        if self.action == "retrieve":
            return self.queryset.prefetch_related("authors", "genres")
        return super().get_queryset()

    def get_serializer_class(self):
        if self.action == "list":
            return BookCardSerializer
        if self.action == "create":
            return NewBookSerializer
        return BookSerializer

    @extend_schema(request=ImportSerializer, responses=ImportResultSerializer)
    @action(
        detail=False,
        methods=["post"],
        url_path="import-csv",
        permission_classes=[IsAdminRole],
        parser_classes=[MultiPartParser],
    )
    def import_csv(self, request):
        serializer = ImportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(import_books(serializer.validated_data["file"]))

    @extend_schema(methods=["GET"], responses=ReviewSerializer(many=True))
    @extend_schema(methods=["POST"], request=ReviewSerializer, responses={201: ReviewSerializer})
    @action(
        detail=True,
        methods=["get", "post"],
        url_path="reviews",
        permission_classes=[IsAuthenticatedOrReadOnly],
        filter_backends=[],
    )
    def book_reviews(self, request, **_kwargs):
        # get_object() сам берёт номер книги из маршрута.
        book = self.get_object()
        if request.method == "POST":
            return add_review(request, book)
        reviews = book.reviews.select_related("user", "book")
        return Response(ReviewSerializer(reviews, many=True).data)


@transaction.atomic
def add_review(request, book=None):
    """Оба маршрута создания отзыва используют одну проверку дубликатов."""
    data = request.data
    if book and isinstance(data, dict):
        data = data.copy()
        data["book"] = book.pk
    serializer = ReviewSerializer(data=data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    review, created = Review.objects.get_or_create(
        user=request.user, book=values["book"], defaults=values
    )
    if not created:
        return Response({"detail": "Вы уже оставляли отзыв на эту книгу."}, status=409)
    return Response(ReviewSerializer(review).data, status=201)


class ReviewViewSet(viewsets.ModelViewSet):
    queryset = Review.objects.select_related("user", "book").only(
        "user__username", "book__title", "rating", "comment", "created_at"
    )
    serializer_class = ReviewSerializer
    permission_classes = [IsAuthenticatedOrReadOnly, IsOwnerOrAdmin]
    filterset_class = ReviewFilter

    def get_queryset(self):
        if self.request.query_params.get("mine", "").lower() in ("true", "1", "yes"):
            if not self.request.user.is_authenticated:
                raise NotAuthenticated()
            return self.queryset.filter(user=self.request.user)
        return super().get_queryset()

    def create(self, request, *args, **kwargs):
        return add_review(request)

    @transaction.atomic
    def perform_update(self, serializer):
        serializer.save()


class ShelfItemViewSet(viewsets.ModelViewSet):
    """Читатель видит и удаляет только свои записи."""

    serializer_class = ShelfItemSerializer
    permission_classes = [IsAuthenticated]
    filterset_class = BookReferenceFilter
    http_method_names = ["get", "post", "delete", "head", "options"]
    queryset = (
        ShelfItem.objects.select_related("book")
        .defer("book__sample_text", "book__description")
        .prefetch_related("book__authors")
    )

    def get_queryset(self):
        return self.queryset.filter(user_id=self.request.user.pk)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item, created = ShelfItem.objects.get_or_create(
            user=request.user, book=serializer.validated_data["book"]
        )
        if not created:
            return Response({"detail": "Эта книга уже добавлена в вашу библиотеку."}, status=409)
        return Response(self.get_serializer(item).data, status=201)


def session_response(user, status=200):
    token, _ = Token.objects.get_or_create(user=user)
    return Response({"token": token.key, "user": UserSerializer(user).data}, status=status)


class RegisterView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(request=RegisterSerializer, responses={201: SessionSerializer})
    @transaction.atomic
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return session_response(serializer.save(), status=201)


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(request=LoginSerializer, responses=SessionSerializer)
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return session_response(serializer.validated_data["user"])


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses={200: dict})
    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response({"detail": "Вы вышли из системы."})


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=UserSerializer)
    def get(self, request):
        return Response(UserSerializer(request.user).data)
