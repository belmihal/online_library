# LitHub

Python 3.13, Django, SQLite. Рабочая папка: `online_library`.

## Первый запуск

```sh
python -m pip install -r backend/requirements.txt
python backend/manage.py migrate
```

В пустой базе после миграций 32 книги. Регистрация читателя на сайте.

Создание администратора при необходимости

```sh
python backend/manage.py createsuperuser
```

## Запуск

```sh
python backend/manage.py runserver
```

Сайт: http://127.0.0.1:8000/

Остановка: Ctrl+C в том же терминале.

## Тесты

```sh
python -m pytest
```

### Покрытие тестами

```sh
cd backend
python -m coverage run -m pytest
python -m coverage report
```
