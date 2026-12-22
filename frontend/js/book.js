// Карточка и страница чтения открывают одну книгу по параметру id.
function getBookId() {
  const id = new URLSearchParams(location.search).get('id');
  return /^[1-9]\d{0,18}$/.test(id) ? id : null;
}

// Заголовок занимает отдельную строку, например «Глава 1. Встреча».
function splitChapters(text) {
  const chapters = [];
  const heading = /^(Глава|Часть|Том|Книга|Запись|Рассказ) \S+(\. |$)/i;
  for (const line of text.split('\n')) {
    const paragraph = line.trim();
    if (!paragraph) continue;
    if (heading.test(paragraph)) {
      chapters.push({ title: paragraph, paragraphs: [] });
    } else {
      if (!chapters.length) chapters.push({ title: '', paragraphs: [] });
      chapters[chapters.length - 1].paragraphs.push(paragraph);
    }
  }
  return chapters;
}

// Данные книги.
function BookInfo({ book }) {
  return el('section', { className: 'card book-detail-layout' },
    el('div', { className: 'book-detail-cover' }, el(BookCover, { book })),
    el('div', { className: 'book-detail-info' },
      el('h1', { className: 'page-title' }, book.title),
      el('div', { className: 'badges-row' }, el(Rating, { book }), el(GenreLinks, { genres: book.genres })),
      el('p', null, el('strong', null, 'Авторы'), ' — ', formatBookAuthors(book)),
      el('p', null, 'ISBN ', book.isbn, ' · ', book.published_year, ' г. · ', book.pages, ' стр. · ', book.language),
      book.publisher && el('p', null, 'Издательство «', book.publisher, '»'),
      el('p', null, book.description || 'Описания пока нет.')
    )
  );
}

function ShelfButton({ bookId }) {
  const [item, setItem] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/shelf/?book=' + bookId)
      .then(items => setItem(items[0]))
      .catch(err => setError(err.message))
      .finally(() => setBusy(false));
  }, [bookId]);

  async function toggleShelf() {
    setBusy(true);
    setError('');
    try {
      if (item) {
        // Удаляем запись на полке по её ID. Сама книга остаётся в каталоге.
        await apiFetch('/shelf/' + item.id + '/', { method: 'DELETE' });
        setItem(null);
      } else {
        const created = await apiFetch('/shelf/', {
          method: 'POST',
          body: JSON.stringify({ book: bookId }),
        });
        setItem(created);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return el('div', null,
    el('button', { className: 'btn btn-outline', onClick: toggleShelf, disabled: busy },
      item ? 'Убрать с полки' : 'Добавить на мою полку'
    ),
    el(ErrorMessage, { message: error })
  );
}

function BookPreview({ book }) {
  const first = splitChapters(book.sample_text)[0];
  let preview = first?.paragraphs[0] || first?.title || '';
  if (preview.length > 450) {
    const space = preview.lastIndexOf(' ', 450);
    preview = preview.slice(0, space > 0 ? space : 450) + '…';
  }

  return el('section', { className: 'card' },
    el('h2', { className: 'section-title' }, 'Ознакомительный фрагмент'),
    el('p', { className: 'book-preview' }, preview || 'Фрагмент пока не добавлен.'),
    el('div', { className: 'actions' },
      preview && el('a', { className: 'btn btn-primary', href: 'reader.html?id=' + book.id },
        el(Icon, { name: 'book' }), 'Читать онлайн'
      ),
      currentUser
        ? el(ShelfButton, { bookId: book.id })
        : el('a', { href: 'login.html' }, 'Войдите, чтобы сохранить книгу на полке')
    )
  );
}

// Отправка оценки и текста отзыва.
function ReviewForm({ bookId, onSaved }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const review = {
      book: bookId,
      rating: Number(fields.get('rating')),
      comment: fields.get('comment').trim(),
    };
    if (!review.comment) {
      setError('Введите текст отзыва.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/reviews/', { method: 'POST', body: JSON.stringify(review) });
      await onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const ratings = ['Отлично', 'Хорошо', 'Нормально', 'Слабо', 'Плохо'];
  return el('form', { className: 'review-form', onSubmit: submit },
    el('div', { className: 'form-group' },
      el('label', { htmlFor: 'review-rating' }, 'Ваша оценка'),
      el('select', { id: 'review-rating', name: 'rating', className: 'select' },
        ratings.map((name, i) => el('option', { key: name, value: 5 - i }, 5 - i, ' — ', name))
      )
    ),
    el('div', { className: 'form-group' },
      el('label', { htmlFor: 'review-comment' }, 'Текст отзыва (до 2000 символов)'),
      el('textarea', {
        id: 'review-comment', name: 'comment', className: 'textarea', maxLength: 2000, required: true
      })
    ),
    el(ErrorMessage, { message: error }),
    el('button', { className: 'btn btn-primary', disabled: saving }, 'Опубликовать отзыв')
  );
}

function Reviews({ bookId, reviews, refresh }) {
  const [error, setError] = useState('');
  const hasReview = currentUser && reviews.some(review => review.user === currentUser.id);

  async function remove(id) {
    if (!confirm('Удалить отзыв?')) return;
    setError('');
    try {
      await apiFetch('/reviews/' + id + '/', { method: 'DELETE' });
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  return el('section', { className: 'card' },
    el('h2', { className: 'section-title' }, 'Отзывы читателей (', reviews.length, ')'),
    !currentUser && el('p', null, el('a', { href: 'login.html' }, 'Войдите'), ', чтобы оставить отзыв.'),
    hasReview && el('p', { className: 'section-subtitle' }, 'Вы уже оценили эту книгу.'),
    currentUser && !hasReview && el(ReviewForm, { bookId, onSaved: refresh }),
    el(ErrorMessage, { message: error }),
    el('div', { className: 'books-list' },
      reviews.map(review => el(ReviewItem, { key: review.id, review, onDelete: remove }))
    )
  );
}

// Чтение по главам и размер шрифта.
function Reader({ book }) {
  const [size, setSize] = useState(19);
  const chapters = splitChapters(book.sample_text);
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);

  const back = el('a', { className: 'btn btn-outline back-link', href: 'book.html?id=' + book.id },
    '← К описанию книги');

  if (!chapters.length) {
    return el('div', null, back, el('p', { className: 'card' }, 'Фрагмент пока не добавлен.'));
  }

  const contents = el('details', null,
    el('summary', null, 'Оглавление'),
    chapters.map((chapter, i) =>
      el('a', { key: i, href: '#chapter-' + i }, chapter.title || 'Начало фрагмента')
    )
  );

  const fontControls = el('div', { className: 'actions' },
    el('button', {
      className: 'btn btn-outline', 'aria-label': 'Уменьшить шрифт',
      disabled: size <= 13, onClick: () => setSize(size - 2)
    }, 'А−'),
    el('span', { 'aria-live': 'polite' }, size + ' px'),
    el('button', {
      className: 'btn btn-outline', 'aria-label': 'Увеличить шрифт',
      disabled: size >= 29, onClick: () => setSize(size + 2)
    }, 'А+')
  );

  return el('div', null,
    back,
    el('article', { className: 'card' },
      el('span', { className: 'badge' }, 'Ознакомительный фрагмент'),
      el('h1', { className: 'page-title' }, book.title),
      el('p', { className: 'section-subtitle' }, formatBookAuthors(book)),
      el('div', { className: 'toolbar-row' }, contents, fontControls),
      el('div', { className: 'reader-content', style: { fontSize: size } },
        chapters.map((chapter, i) =>
          el('section', { key: i, id: 'chapter-' + i },
            chapter.title && el('h2', null, chapter.title),
            chapter.paragraphs.map((text, j) => el('p', { key: j }, text))
          )
        )
      ),
      el('p', { className: 'reader-end' }, 'Конец ознакомительного фрагмента')
    ),
    back
  );
}

// На странице чтения достаточно одного запроса за книгой.
function BookPage() {
  const id = getBookId();
  const reading = currentFile === 'reader.html';
  const [book, setBook] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [error, setError] = useState('');

  async function loadBookData() {
    if (!id) {
      setError('Неверный номер книги.');
      return;
    }
    try {
      const details = await apiFetch('/books/' + id + '/');
      if (!reading) {
        const list = await apiFetch('/reviews/?book=' + id);
        setReviews(list);
      }
      setBook(details);
      document.title = 'LitHub — ' + details.title;
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { loadBookData(); }, [id]);
  if (error) return el(ErrorMessage, { message: error });
  if (!book) return el('p', null, 'Загрузка книги…');
  if (reading) return el(Reader, { book });
  return el('div', null,
    el('a', { className: 'btn btn-outline back-link', href: 'index.html' }, '← Назад в каталог'),
    el(BookInfo, { book }),
    el(BookPreview, { book }),
    el(Reviews, { bookId: book.id, reviews, refresh: loadBookData })
  );
}

showPage(BookPage);
