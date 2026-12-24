// Карточка и страница чтения открывают одну книгу по параметру id.
function getBookId() {
  const id = new URLSearchParams(location.search).get('id');
  if (/^[1-9]\d{0,18}$/.test(id)) return id;
  return null;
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

  let label = 'Добавить на мою полку';
  if (item) label = 'Убрать с полки';
  return el('div', null,
    el('button', { className: 'btn btn-outline', onClick: toggleShelf, disabled: busy }, label),
    el(ErrorMessage, { message: error })
  );
}

function BookPreview({ book }) {
  const first = splitChapters(book.sample_text)[0];
  let preview = '';
  if (first) {
    preview = first.paragraphs[0] || first.title;
  }
  if (preview.length > 450) {
    let end = preview.lastIndexOf(' ', 450);
    if (end <= 0) end = 450;
    preview = preview.slice(0, end) + '…';
  }
  let shelfAction;
  if (currentUser) {
    shelfAction = el(ShelfButton, { bookId: book.id });
  } else {
    shelfAction = el('a', { href: 'login.html' }, 'Войдите, чтобы сохранить книгу на полке');
  }

  return el('section', { className: 'card' },
    el('h2', { className: 'section-title' }, 'Начало книги'),
    el('p', { className: 'book-preview' }, preview || 'Текст пока не добавлен.'),
    el('div', { className: 'actions' },
      preview && el('a', { className: 'btn btn-primary', href: 'reader.html?id=' + book.id },
        el(Icon, { name: 'book' }), 'Читать онлайн'
      ),
      shelfAction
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

// Каждая глава начинается с новой страницы. Абзацы при перелистывании не разрываем.
function splitPages(chapters) {
  const pages = [];
  const paragraphsPerPage = 2;
  for (const chapter of chapters) {
    const paragraphs = chapter.paragraphs;
    let start = 0;
    do {
      const page = {
        title: '',
        paragraphs: paragraphs.slice(start, start + paragraphsPerPage)
      };
      if (start === 0) page.title = chapter.title;
      pages.push(page);
      start += paragraphsPerPage;
    } while (start < paragraphs.length);
  }
  return pages;
}

function Reader({ book }) {
  const [size, setSize] = useState(19);
  const chapters = splitChapters(book.sample_text);
  const pages = splitPages(chapters);
  const [pageNumber, setPageNumber] = useState(1);

  useEffect(() => {
    function openPage() {
      const number = Number(location.hash.replace('#page-', ''));
      if (Number.isInteger(number) && number >= 1 && number <= pages.length) {
        setPageNumber(number);
      } else {
        setPageNumber(1);
      }
    }
    openPage();
    window.addEventListener('hashchange', openPage);
    return () => window.removeEventListener('hashchange', openPage);
  }, [pages.length]);

  useEffect(() => {
    if (location.hash) document.querySelector('.reader-content')?.scrollIntoView();
  }, [pageNumber]);

  const back = el('a', { className: 'btn btn-outline back-link', href: 'book.html?id=' + book.id },
    '← К описанию книги');

  if (!chapters.length) {
    return el('div', null, back, el('p', { className: 'card' }, 'Текст пока не добавлен.'));
  }

  const page = pages[pageNumber - 1];

  function turnPage(number) {
    location.hash = 'page-' + number;
  }

  const navigation = el('nav', { className: 'pagination', 'aria-label': 'Страницы книги' },
    el('button', {
      className: 'btn btn-outline', disabled: pageNumber === 1, onClick: () => turnPage(pageNumber - 1)
    }, 'Назад'),
    el('span', { 'aria-live': 'polite' }, pageNumber, ' из ', pages.length),
    el('button', {
      className: 'btn btn-primary', disabled: pageNumber === pages.length,
      onClick: () => turnPage(pageNumber + 1)
    }, 'Вперёд')
  );

  const contents = el('details', null,
    el('summary', null, 'Оглавление'),
    pages.map((item, i) => {
      if (!item.title && i > 0) return null;
      return el('a', { key: i, href: '#page-' + (i + 1) }, item.title || 'Начало');
    })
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
      el('h1', { className: 'page-title' }, book.title),
      el('p', { className: 'section-subtitle' }, formatBookAuthors(book)),
      el('div', { className: 'toolbar-row' }, contents, fontControls),
      el('div', { className: 'reader-content', style: { fontSize: size } },
        page.title && el('h2', null, page.title),
        page.paragraphs.map((text, i) => el('p', { key: i }, text))
      ),
      pages.length > 1 && navigation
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

  useEffect(() => {
    void loadBookData();
  }, [id]);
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
