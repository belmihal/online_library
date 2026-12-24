"""Таблицы библиотеки и связи между ними."""

from django.contrib.auth.models import AbstractUser
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Avg
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver
from django.utils.text import slugify


class User(AbstractUser):
    ROLE_READER = "reader"
    ROLE_ADMIN = "admin"
    ROLES = [(ROLE_READER, "Читатель"), (ROLE_ADMIN, "Администратор")]

    email = models.EmailField("Электронная почта", unique=True)
    role = models.CharField("Роль", max_length=20, choices=ROLES, default=ROLE_READER)

    class Meta:
        db_table = "users_user"
        verbose_name = "Пользователь"
        verbose_name_plural = "Пользователи"
        ordering = ["id"]

    def save(self, *args, **kwargs):
        if self.is_superuser:
            self.role = self.ROLE_ADMIN
        super().save(*args, **kwargs)

    @property
    def is_admin_role(self):
        return self.role == self.ROLE_ADMIN or self.is_superuser


class Author(models.Model):
    first_name = models.CharField(max_length=100, verbose_name="Имя")
    last_name = models.CharField(max_length=100, verbose_name="Фамилия")
    bio = models.TextField(blank=True, default="", verbose_name="Биография")
    birth_date = models.DateField(null=True, blank=True, verbose_name="Дата рождения")

    class Meta:
        db_table = "catalog_author"
        verbose_name = "Автор"
        verbose_name_plural = "Авторы"
        ordering = ["last_name", "first_name"]

    @property
    def full_name(self) -> str:
        if self.first_name == "-":
            return self.last_name
        return f"{self.first_name} {self.last_name}".strip()

    def __str__(self) -> str:
        return self.full_name


class Genre(models.Model):
    name = models.CharField(max_length=100, unique=True, verbose_name="Название жанра")
    slug = models.SlugField(max_length=120, unique=True, blank=True, verbose_name="Слаг (URL)")
    description = models.TextField(blank=True, default="", verbose_name="Описание жанра")

    class Meta:
        db_table = "catalog_genre"
        verbose_name = "Жанр"
        verbose_name_plural = "Жанры"
        ordering = ["name"]

    def save(self, *args, **kwargs):
        # Если адрес занят, добавляем номер к названию жанра.
        if not self.slug:
            base_slug = str(slugify(self.name, allow_unicode=True))
            if not base_slug:
                base_slug = "genre"
            slug_candidate = base_slug
            counter = 1
            while Genre.objects.filter(slug=slug_candidate).exclude(pk=self.pk).exists():
                slug_candidate = f"{base_slug}-{counter}"
                counter += 1
            self.slug = slug_candidate
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return self.name


class Book(models.Model):
    title = models.CharField("Название", max_length=255)
    isbn = models.CharField("ISBN", max_length=20, unique=True)
    description = models.TextField("Описание", blank=True, default="")
    sample_text = models.TextField("Текст для чтения", blank=True, default="")
    published_year = models.PositiveIntegerField("Год издания", default=2024)
    publisher = models.CharField("Издательство", max_length=255, blank=True, default="")
    pages = models.PositiveIntegerField("Страниц", default=100)
    language = models.CharField("Язык", max_length=50, default="Русский")
    cover_url = models.URLField("Обложка", max_length=500, blank=True, default="")
    avg_rating = models.DecimalField("Рейтинг", max_digits=3, decimal_places=2, default=0)
    created_at = models.DateTimeField("Добавлена", auto_now_add=True)

    # Каждая пара книга–автор или книга–жанр занимает одну строку в таблице связи.
    authors = models.ManyToManyField(Author, related_name="books", blank=True)
    genres = models.ManyToManyField(Genre, related_name="books", blank=True)

    class Meta:
        db_table = "catalog_book"
        verbose_name = "Книга"
        verbose_name_plural = "Книги"
        ordering = ["-id"]
        indexes = [models.Index(fields=["published_year"], name="book_year_idx")]

    def __str__(self):
        return f"{self.title} ({self.isbn})"


class ShelfItem(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="shelf_items")
    book = models.ForeignKey(Book, on_delete=models.CASCADE, related_name="shelf_items")
    added_at = models.DateTimeField("Дата добавления", auto_now_add=True)

    class Meta:
        db_table = "shelf_item"
        unique_together = [("user", "book")]
        ordering = ["-added_at"]
        verbose_name_plural = "Книги на полках"

    def __str__(self):
        return f"{self.user} — {self.book}"


class Review(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="reviews")
    book = models.ForeignKey(Book, on_delete=models.CASCADE, related_name="reviews")
    rating = models.PositiveSmallIntegerField(
        "Оценка", validators=[MinValueValidator(1), MaxValueValidator(5)]
    )
    comment = models.TextField("Отзыв", blank=True, default="")
    created_at = models.DateTimeField("Дата публикации", auto_now_add=True)

    class Meta:
        db_table = "reviews_review"
        unique_together = [("user", "book")]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(rating__range=(1, 5)),
                name="review_rating_1_to_5",
            )
        ]
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["book", "-created_at"], name="review_book_date_idx")]
        verbose_name_plural = "Отзывы"

    def __str__(self):
        return f"{self.user} — {self.book} ({self.rating}/5)"


# Сигналы работают и при изменениях через админку, и при каскадном удалении читателя.
@receiver(post_save, sender=Review)
@receiver(post_delete, sender=Review)
def update_rating(sender, instance, **kwargs):
    reviews = Review.objects.filter(book_id=instance.book_id)
    average = reviews.aggregate(value=Avg("rating"))["value"] or 0
    Book.objects.filter(pk=instance.book_id).update(avg_rating=round(average, 2))
