"""Проверки отдельных функций и запросов к тестовой базе."""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from .filters import BookFilter
from .models import Author, Book, Genre, Review, ShelfItem, User
from .serializers import BookSerializer

# Разрешаем тестам и фикстурам работать с отдельной базой Django.
pytestmark = pytest.mark.django_db


def test_author_name():
    assert Author(first_name="Лев", last_name="Толстой").full_name == "Лев Толстой"
    assert Author(first_name="-", last_name="Гомер").full_name == "Гомер"


@pytest.mark.parametrize("value", [0, -1, 100001, "текст"])
def test_pages_limit(value):
    with pytest.raises(ValidationError):
        BookSerializer().fields["pages"].run_validation(value)


@pytest.fixture
def book():
    item = Book.objects.create(title="Мастер и Маргарита", isbn="123", sample_text="Глава 1")
    item.authors.create(first_name="Михаил", last_name="Булгаков")
    item.genres.create(name="Тестовый жанр", slug="test-genre")
    return item


@pytest.fixture
def reader():
    return User.objects.create_user("test_reader", "reader@example.org", "Library-42")


def client_for(user):
    client = APIClient()
    token = Token.objects.create(user=user)
    client.credentials(HTTP_AUTHORIZATION="Token " + token.key)
    return client


@pytest.fixture
def admin():
    user = User.objects.create_superuser("admin", "admin@example.org", "Library-42")
    return client_for(user)


def test_registration():
    client = APIClient()
    url = "/api/v1/auth/register/"
    data = {
        "username": "student", "email": "a@example.org", "role": "admin",
        "password": "Library-Pages-42", "password_confirm": "wrong",
    }
    assert client.post(url, data, format="json").status_code == 400
    data["password_confirm"] = data["password"]
    result = client.post(url, data, format="json")
    assert result.status_code == 201
    assert result.data["user"]["role"] == "reader"
    assert "password" not in result.data["user"]
    assert User.objects.get(username="student").check_password(data["password"])
    data.update(username="other", email="A@EXAMPLE.ORG")
    assert client.post(url, data, format="json").status_code == 400


def test_login_and_logout(reader):
    client = APIClient()
    for login in [reader.username, reader.email]:
        data = {"username": login, "password": "Library-42"}
        response = client.post("/api/v1/auth/login/", data, format="json")
        assert response.status_code == 200
    client.credentials(HTTP_AUTHORIZATION="Token " + response.data["token"])
    assert client.get("/api/v1/auth/me/").data["id"] == reader.id
    assert client.post("/api/v1/auth/logout/").status_code == 200
    assert client.get("/api/v1/auth/me/").status_code == 401


def test_catalog_permissions(admin, reader, book):
    url = "/api/v1/books/"
    data = {
        "title": "f" * 255, "isbn": book.isbn,
        "author_names": ["Антон Чехов"], "genre_names": ["Проза"],
    }
    assert client_for(reader).post(url, data, format="json").status_code == 403
    assert admin.post(url, data, format="json").status_code == 400
    assert not Author.objects.filter(last_name="Чехов").exists()
    data["isbn"] = "456"
    result = admin.post(url, data, format="json")
    assert result.status_code == 201
    assert result.data["authors"][0]["full_name"] == "Антон Чехов"
    assert result.data["genres"][0]["name"] == "Проза"
    detail = f"{url}{result.data['id']}/"
    assert admin.patch(detail, {"title": "f" * 256}, format="json").status_code == 400
    assert admin.patch(detail, {"genre_ids": []}, format="json").data["genres"] == []
    assert Genre.objects.filter(name="Проза").exists()


def test_book_relations(book):
    author = book.authors.get()
    genre = book.genres.get()
    other = Book.objects.create(title="Сборник", isbn="456")
    other.authors.add(author, author)
    other.genres.add(genre)
    other.authors.create(first_name="Антон", last_name="Чехов")
    other.genres.create(name="Рассказы", slug="stories")
    assert other.authors.count() == other.genres.count() == 2
    assert author.books.count() == genre.books.count() == 2
    other.delete()
    assert author.books.get() == genre.books.get() == book


def test_search(book):
    client = APIClient()
    url = "/api/v1/books/"
    filters = {"search": "мастер булгаков", "genre": "test-genre", "author": book.authors.first().id}
    assert client.get(url, filters).data["count"] == 1
    for word in ["O'Reilly", "100%", "_", ".*", "f" * 120]:
        assert client.get(url, {"search": word}).data["count"] == 0
    for params in [{"search": "f" * 121}, {"search": "слово " * 11}, {"author": "1.5"}]:
        assert client.get(url, params).status_code == 400
    book_filter = BookFilter({"search": "O'Reilly"}, queryset=Book.objects.all())
    query = book_filter.qs.query
    sql, values = query.sql_with_params()
    assert "O'Reilly" not in sql
    assert any("O'Reilly" in str(value) for value in values)


def test_shelf(reader, admin, book):
    url = "/api/v1/shelf/"
    assert APIClient().get(url).status_code == 401
    client = client_for(reader)
    data = {"book": book.id}
    result = client.post(url, data, format="json")
    assert result.status_code == 201
    assert result.data["book_authors"] == ["Михаил Булгаков"]
    assert client.post(url, data, format="json").status_code == 409
    assert admin.get(url).data == []
    detail = f"{url}{result.data['id']}/"
    assert admin.delete(detail).status_code == 404
    assert client.delete(detail).status_code == 204
    assert Book.objects.filter(pk=book.pk).exists()


def test_review_rating(reader, admin, book):
    client = client_for(reader)
    url = f"/api/v1/books/{book.id}/reviews/"
    for data in [{"rating": 0}, {"rating": 6}, {"rating": 5, "comment": "f" * 2001}]:
        assert client.post(url, data, format="json").status_code == 400
    assert client.post(url, {"rating": 5}, format="json").status_code == 201
    assert client.post(url, {"rating": 3}, format="json").status_code == 409
    second = admin.post("/api/v1/reviews/", {"book": book.id, "rating": 3}, format="json")
    assert len(client.get(url).data) == 2
    book.refresh_from_db()
    assert book.avg_rating == 4
    detail = f"/api/v1/reviews/{second.data['id']}/"
    assert client.delete(detail).status_code == 403
    assert admin.patch(detail, {"rating": 1}, format="json").status_code == 200
    book.refresh_from_db()
    assert book.avg_rating == 3
    assert admin.delete(detail).status_code == 204
    book.refresh_from_db()
    assert book.avg_rating == 5


def test_delete_book(admin, reader, book):
    author_id = book.authors.get().pk
    ShelfItem.objects.create(user=reader, book=book)
    Review.objects.create(user=reader, book=book, rating=4)
    assert admin.delete(f"/api/v1/books/{book.id}/").status_code == 204
    assert not ShelfItem.objects.filter(book_id=book.id).exists()
    assert not Review.objects.filter(book_id=book.id).exists()
    assert Author.objects.filter(pk=author_id).exists()


@pytest.mark.parametrize("value", ["fff", -1, 2**70, None, [], {}, 1.5])
def test_invalid_book_id(reader, value):
    client = client_for(reader)
    for path in ["/api/v1/shelf/", "/api/v1/reviews/"]:
        response = client.post(path, {"book": value, "rating": 4}, format="json")
        assert response.status_code == 400


def upload(client, content):
    file = SimpleUploadedFile("books.csv", content, content_type="text/csv")
    return client.post("/api/v1/books/import-csv/", {"file": file}, format="multipart")


def test_import(admin, reader, book):
    data = "title,isbn\nНовое,123\nКнига,456\n,789\n".encode()
    assert upload(client_for(reader), data).status_code == 403
    result = upload(admin, data)
    assert result.data["created"] == result.data["updated"] == 1
    assert len(result.data["errors"]) == 1
    book.refresh_from_db()
    assert book.title == "Новое" and book.sample_text == "Глава 1"


def test_bad_files(admin):
    count = Book.objects.count()
    for data in [b"bad", b"\xff", b'title,isbn\nok,25\n"unfinished', b"f" * 2100000]:
        assert upload(admin, data).status_code == 400
    assert Book.objects.count() == count


@pytest.mark.parametrize("rating", [0, 6])
def test_rating_constraint(book, reader, rating):
    with pytest.raises(IntegrityError), transaction.atomic():
        Review.objects.create(book=book, user=reader, rating=rating)


def test_catalog_data():
    assert Book.objects.count() == 32
    assert Author.objects.count() == 28
    assert Genre.objects.count() == 8
    assert Review.objects.count() == 75
    assert ShelfItem.objects.count() == 3
    book = Book.objects.get(isbn="978-5-17-100001-1")
    assert book.title == "Мастер и Маргарита"
    for text in Book.objects.values_list("sample_text", flat=True):
        # Заголовок и шесть абзацев на три страницы.
        assert len(text.split("\n\n")) >= 7
    assert book.authors.get().last_name == "Булгаков"
    assert book.genres.get().slug == "classic"
    assert book.reviews.count() == 3
    assert book.avg_rating == 5


def test_catalog_queries(book):
    author = book.authors.get()
    genre = book.genres.get()
    for i in range(1, 32):
        item = Book.objects.create(title=f"Книга {i}", isbn=f"test-{i}", sample_text="Глава 1")
        item.authors.add(author)
        item.genres.add(genre)
    client = APIClient()
    for size in [1, 12, 32]:
        with CaptureQueriesContext(connection) as queries:
            response = client.get("/api/v1/books/", {"page_size": size, "genre": genre.id})
        cards = response.data["results"]
        assert len(cards) == size
        assert "sample_text" not in cards[0]
        assert "bio" not in cards[0]["authors"][0]
        assert len(queries) == 4
    with CaptureQueriesContext(connection) as queries:
        detail = client.get(f"/api/v1/books/{cards[0]['id']}/")
    assert detail.data["sample_text"]
    assert len(queries) == 3
