"""Настройка встроенного раздела /admin/."""

from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from .models import Author, Book, Genre, Review, ShelfItem, User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ("id", "username", "email", "role", "is_staff", "is_active")
    list_filter = ("role", "is_staff", "is_active")

    # В стандартной форме редактирования уже есть почта, поэтому добавляем только роль.
    fieldsets = list(BaseUserAdmin.fieldsets or ())
    fieldsets.append(("Роль в LitHub", {"fields": ("role",)}))

    add_fieldsets = list(BaseUserAdmin.add_fieldsets)
    add_fieldsets.append(("Роль в LitHub", {"fields": ("email", "role")}))


@admin.register(Author)
class AuthorAdmin(admin.ModelAdmin):
    list_display = ("id", "first_name", "last_name", "birth_date")
    search_fields = ("first_name", "last_name")


@admin.register(Genre)
class GenreAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "slug")
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Book)
class BookAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "isbn", "published_year", "pages", "avg_rating")
    list_filter = ("published_year", "language")
    search_fields = ("title", "isbn")
    # Рейтинг пересчитывается по оценкам читателей.
    readonly_fields = ("avg_rating",)
    filter_horizontal = ("authors", "genres")


@admin.register(Review)
class ReviewAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "book", "rating", "created_at")
    list_filter = ("rating", "created_at")
    search_fields = ("user__username", "book__title", "comment")

    def get_readonly_fields(self, request, obj=None):
        # У опубликованного отзыва нельзя менять книгу и автора.
        if obj:
            return "book", "user"
        return ()


@admin.register(ShelfItem)
class ShelfItemAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "book", "added_at")
    list_filter = ("added_at",)
    search_fields = ("user__username", "book__title")
