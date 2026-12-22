# LitHub

Python 3.13, Django, SQLite. Рабочая папка: `online_library`.

## Первый запуск

```sh
python -m pip install -r backend/requirements.txt
python backend/manage.py migrate
```

Для пустой базы есть демонстрационный каталог из 32 книг.

```sh
python backend/seed_demo.py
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
