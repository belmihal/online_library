"""Проверка полей форм и состав ответов API."""

import csv
import io
from urllib.parse import urlsplit

from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.db import transaction
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from .models import Author, Book, Genre, Review, ShelfItem, User


# Регистрация и вход
class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "username", "email", "role"]
        read_only_fields = ["id", "role"]


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(
        write_only=True, max_length=128, trim_whitespace=False, validators=[validate_password]
    )
    password_confirm = serializers.CharField(write_only=True, max_length=128, trim_whitespace=False)

    class Meta:
        model = User
        fields = ["username", "email", "password", "password_confirm"]

    @staticmethod
    def validate_email(value):
        if User.objects.filter(email__iexact=value).exists():
            raise ValidationError("Эта почта уже зарегистрирована.")
        return value.lower()

    @staticmethod
    def validate_username(value):
        if value != User.normalize_username(value):
            raise ValidationError("Используйте обычные буквы и цифры в логине.")
        if "@" in value:
            raise ValidationError(
                "Не используйте @ в логине. Этот символ нужен для входа по почте."
            )
        return value

    def validate(self, attrs):
        if not attrs["password"].strip():
            raise ValidationError({"password": "Введите пароль."})
        if attrs.pop("password_confirm") != attrs["password"]:
            raise ValidationError({"password_confirm": "Пароли не совпадают."})
        return attrs

    def create(self, validated_data):
        # create_user хеширует пароль. Роль читателя задаёт модель.
        return User.objects.create_user(**validated_data)


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=254)
    password = serializers.CharField(write_only=True, max_length=128, trim_whitespace=False)

    def validate(self, attrs):
        login = attrs["username"]
        if "@" in login:
            account = User.objects.filter(email__iexact=login).first()
            if account:
                login = account.username
        user = authenticate(username=login, password=attrs["password"])
        if not user:
            raise ValidationError("Неверное имя пользователя или пароль.")
        return {"user": user}


class SessionSerializer(serializers.Serializer):
    """Ответ на регистрацию и вход для схемы OpenAPI."""

    token = serializers.CharField()
    user = UserSerializer()


def book_reference():
    """Проверяет ID книги до поиска в таблице SQLite."""
    return serializers.PrimaryKeyRelatedField(
        queryset=Book.objects.all(),
        pk_field=serializers.IntegerField(min_value=1, max_value=2**63 - 1),
    )


# Книги и справочники
class AuthorSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(read_only=True)

    class Meta:
        model = Author
        fields = ["id", "first_name", "last_name", "full_name", "bio", "birth_date"]


class GenreSerializer(serializers.ModelSerializer):
    class Meta:
        model = Genre
        fields = ["id", "name", "slug", "description"]
        extra_kwargs = {
            "slug": {"required": False, "allow_blank": True},
        }


class BookSerializer(serializers.ModelSerializer):
    """Чтение возвращает объекты, запись принимает их идентификаторы."""

    authors = AuthorSerializer(many=True, read_only=True)
    genres = GenreSerializer(many=True, read_only=True)
    author_ids = serializers.PrimaryKeyRelatedField(
        pk_field=serializers.IntegerField(min_value=1, max_value=2**63 - 1),
        source="authors",
        queryset=Author.objects.all(),
        many=True,
        write_only=True,
        required=False,
    )
    genre_ids = serializers.PrimaryKeyRelatedField(
        pk_field=serializers.IntegerField(min_value=1, max_value=2**63 - 1),
        source="genres",
        queryset=Genre.objects.all(),
        many=True,
        write_only=True,
        required=False,
    )
    avg_rating = serializers.FloatField(read_only=True)
    reviews_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Book
        fields = [
            "id", "title", "isbn", "description", "sample_text", "published_year", "publisher",
            "pages", "language", "cover_url", "avg_rating", "reviews_count", "authors", "genres",
            "author_ids", "genre_ids", "created_at"
        ]
        extra_kwargs = {
            "pages": {"min_value": 1, "max_value": 100000},
            "published_year": {"min_value": 1, "max_value": 9999},
            "description": {"max_length": 5000},
            "sample_text": {"max_length": 100000},
        }

    @staticmethod
    def validate_cover_url(url):
        if url and urlsplit(url).scheme not in ("https", "http"):
            raise ValidationError("Укажите ссылку HTTP или HTTPS.")
        return url


class NewBookSerializer(BookSerializer):
    """Форма администратора позволяет ввести новые имена через запятую."""

    author_names = serializers.ListField(
        child=serializers.CharField(max_length=100), max_length=20, required=False, write_only=True
    )
    genre_names = serializers.ListField(
        child=serializers.CharField(max_length=100), max_length=20, required=False, write_only=True
    )

    class Meta(BookSerializer.Meta):
        fields = BookSerializer.Meta.fields + ["author_names", "genre_names"]

    @transaction.atomic
    def create(self, validated_data):
        author_names = validated_data.pop("author_names", [])
        genre_names = validated_data.pop("genre_names", [])
        book = super().create(validated_data)
        if author_names:
            authors = {}
            for author in Author.objects.only("first_name", "last_name"):
                authors[author.full_name.casefold()] = author
            for name in author_names:
                key = name.casefold()
                if key not in authors:
                    first, _, last = name.partition(" ")
                    # Если указано одно слово, считаем его фамилией.
                    if not last:
                        last = first
                        first = "-"
                    authors[key] = Author.objects.create(first_name=first, last_name=last)
                book.authors.add(authors[key])
        if genre_names:
            genres = {}
            for genre in Genre.objects.only("name"):
                genres[genre.name.casefold()] = genre
            for name in genre_names:
                key = name.casefold()
                if key not in genres:
                    genres[key] = Genre.objects.create(name=name)
                book.genres.add(genres[key])
        return book


class BookCardSerializer(serializers.ModelSerializer):
    """Поля, которые нужны каталогу, подборкам и таблице книг."""

    authors = serializers.SerializerMethodField()
    genres = serializers.SerializerMethodField()
    avg_rating = serializers.FloatField(read_only=True)
    reviews_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Book
        fields = [
            "id", "title", "isbn", "description", "published_year", "pages", "cover_url",
            "avg_rating", "reviews_count", "authors", "genres"
        ]

    @staticmethod
    def get_authors(book) -> list[dict]:
        authors = []
        for author in book.authors.all():
            authors.append({"id": author.id, "full_name": author.full_name})
        return authors

    @staticmethod
    def get_genres(book) -> list[dict]:
        genres = []
        for genre in book.genres.all():
            genres.append({"id": genre.id, "name": genre.name, "slug": genre.slug})
        return genres


# Отзывы и полка
class ReviewSerializer(serializers.ModelSerializer):
    book = book_reference()
    username = serializers.CharField(source="user.username", read_only=True)
    book_title = serializers.CharField(source="book.title", read_only=True)

    class Meta:
        model = Review
        fields = [
            "id", "user", "username", "book", "book_title", "rating", "comment", "created_at"
        ]
        read_only_fields = ["user"]

        extra_kwargs = {"comment": {"max_length": 2000, "allow_blank": False}}

    def validate_book(self, book):
        if self.instance and self.instance.book_id != book.pk:
            raise ValidationError("Нельзя перенести отзыв на другую книгу.")
        return book


class ShelfItemSerializer(serializers.ModelSerializer):
    book = book_reference()
    book_cover = serializers.CharField(source="book.cover_url", read_only=True)
    book_title = serializers.CharField(source="book.title", read_only=True)
    book_isbn = serializers.CharField(source="book.isbn", read_only=True)
    book_authors = serializers.SerializerMethodField()

    class Meta:
        model = ShelfItem
        fields = [
            "id", "user", "book", "book_title", "book_isbn", "book_cover", "book_authors",
            "added_at"
        ]
        read_only_fields = ["user"]

    @staticmethod
    def get_book_authors(obj) -> list[str]:
        return [author.full_name for author in obj.book.authors.all()]


# Загрузка CSV
class ImportSerializer(serializers.Serializer):
    file = serializers.FileField(max_length=255)

    @staticmethod
    def validate_file(file):
        if file.size > 2 * 1024 * 1024:
            raise ValidationError("Размер файла превышает 2 МБ.")
        return file


class ImportResultSerializer(serializers.Serializer):
    created = serializers.IntegerField()
    updated = serializers.IntegerField()
    errors = serializers.ListField(child=serializers.CharField())
    detail = serializers.CharField()


# Допустимые поля CSV. Остальные данные книги при обновлении сохраняются.
COLUMNS = {
    "title", "isbn", "published_year", "publisher", "pages",
    "language", "description", "sample_text", "cover_url",
}


@transaction.atomic
def import_books(file):
    try:
        text = file.read().decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text, newline=""), strict=True)
        headers = reader.fieldnames or []
        if not {"title", "isbn"}.issubset(headers):
            raise ValidationError({"file": "Нужны столбцы title и isbn."})
        if set(headers) - COLUMNS or len(set(headers)) != len(headers):
            raise ValidationError({"file": "Неизвестный или повторяющийся столбец."})

        created = updated = 0
        errors = []
        for number, row in enumerate(reader, start=2):
            if number > 1001:
                raise ValidationError({"file": "В одном файле допускается до 1000 книг."})
            if None in row or None in row.values():
                errors.append(f"Строка {number} — проверьте число столбцов.")
                continue
            book = Book.objects.filter(isbn=row["isbn"].strip()).first()
            serializer = BookSerializer(book, data=row)
            if not serializer.is_valid():
                field, messages = next(iter(serializer.errors.items()))
                errors.append(f"Строка {number}, {field} — {messages[0]}")
                continue
            serializer.save()
            if book:
                updated += 1
            else:
                created += 1
    except (UnicodeDecodeError, csv.Error):
        raise ValidationError({"file": "Проверьте кавычки и кодировку CSV (UTF-8)."})

    return {
        "created": created,
        "updated": updated,
        "errors": errors,
        "detail": f"Создано книг — {created}, обновлено — {updated}, пропущено — {len(errors)}.",
    }
