"""Фильтры каталога и регистронезависимый поиск по русскому тексту."""

import re

import django_filters
from django.db.models import Q
from rest_framework.exceptions import ValidationError

from .models import Book


class BookFilter(django_filters.FilterSet):
    search = django_filters.CharFilter(method="search_books", max_length=120)
    genre = django_filters.CharFilter(method="filter_by_genre", max_length=120)
    author = django_filters.NumberFilter(
        field_name="authors__id", min_value=1, max_value=2**63 - 1, decimal_places=0
    )
    published_year = django_filters.NumberFilter(min_value=1, max_value=9999, decimal_places=0)

    class Meta:
        model = Book
        fields = ["genre", "author", "published_year", "search"]

    def filter_by_genre(self, queryset, name, value):
        if value.isdecimal():
            return queryset.filter(genres__id=int(value))
        return queryset.filter(genres__slug__iexact=value)

    def search_books(self, queryset, name, value):
        # В SQLite обычный LIKE не различает регистр только для латиницы.
        # Экранируем каждое слово, чтобы спецсимволы искались буквально.
        words = value.split()
        if len(words) > 10:
            raise ValidationError({"search": "Введите не больше 10 слов."})
        for word in words:
            text = re.escape(word)
            queryset = queryset.filter(
                Q(title__iregex=text)
                | Q(isbn__iregex=text)
                | Q(description__iregex=text)
                | Q(authors__last_name__iregex=text)
                | Q(authors__first_name__iregex=text)
            )
        return queryset.distinct()


class BookReferenceFilter(django_filters.FilterSet):
    """Фильтр по внешнему ключу без отдельного SELECT для проверки книги."""

    book = django_filters.NumberFilter(
        field_name="book_id", min_value=1, max_value=2**63 - 1, decimal_places=0
    )


class ReviewFilter(BookReferenceFilter):
    user = django_filters.NumberFilter(
        field_name="user_id", min_value=1, max_value=2**63 - 1, decimal_places=0
    )
