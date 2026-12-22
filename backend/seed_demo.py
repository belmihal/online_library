"""Начальное заполнение пустой базы. Запуск после миграций — python seed_demo.py."""

import json
import os
from pathlib import Path

import django
from django.db import transaction


@transaction.atomic
def seed_demo():
    # При запуске из консоли модели доступны только после django.setup().
    from library.models import Author, Book, Genre, Review, ShelfItem, User

    # Повторный запуск не должен возвращать удалённые книги или менять пароли.
    if (
        User.objects.exists()
        or Book.objects.exists()
        or Author.objects.exists()
        or Genre.objects.exists()
    ):
        print("База уже содержит данные. Заполнение пропущено.")
        return

    path = Path(__file__).with_name("demo.json")
    data = json.loads(path.read_text(encoding="utf-8"))
    User.objects.create_superuser("admin", "admin@lithub.local", "admin123")
    readers = {}
    for name in data["readers"]:
        readers[name] = User.objects.create_user(name, f"{name}@lithub.local", "reader123")

    # В демонстрационном наборе фамилии уникальны.
    authors = {}
    for row in data["authors"]:
        authors[row["last_name"]] = Author.objects.create(**row)
    genres = {}
    for row in data["genres"]:
        genres[row["slug"]] = Genre.objects.create(**row)

    for row in data["books"]:
        names = row.pop("authors")
        slugs = row.pop("genres")
        reviews = row.pop("reviews", [])
        on_shelf = row.pop("on_shelf", False)
        book = Book.objects.create(**row)
        book.authors.set([authors[name] for name in names])
        book.genres.set([genres[slug] for slug in slugs])
        for review in reviews:
            user = readers[review.pop("reader")]
            Review.objects.create(user=user, book=book, **review)
        if on_shelf:
            ShelfItem.objects.create(user=readers["reader"], book=book)

    print(f"Книг: {Book.objects.count()}, отзывов: {Review.objects.count()}.")


if __name__ == "__main__":
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "settings")
    django.setup()
    seed_demo()
