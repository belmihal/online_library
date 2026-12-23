function setupAuthForm() {
  // Вход и регистрация используют одинаковый формат ответа.
  const form = document.querySelector('form');
  const errorBox = document.querySelector('.alert');
  const submitButton = form.querySelector('button');
  const action = form.dataset.action;

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    errorBox.hidden = true;
    submitButton.disabled = true;
    try {
      const data = await apiFetch('/auth/' + action + '/', {
        method: 'POST',
        body: JSON.stringify(fields),
      });
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      location.href = 'index.html';
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    } finally {
      submitButton.disabled = false;
    }
  });
}

// Профиль читателя.
function ProfileApp() {
  const [user, setUser] = useState(currentUser);
  const [items, setItems] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadProfile() {
      try {
        const [me, shelf, mine] = await Promise.all([
          apiFetch('/auth/me/'), apiFetch('/shelf/'), apiFetch('/reviews/?mine=true'),
        ]);
        localStorage.setItem('user', JSON.stringify(me));
        setUser(me);
        setItems(shelf);
        setReviews(mine);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    loadProfile();
  }, []);

  async function removeItem(id) {
    try {
      await apiFetch('/shelf/' + id + '/', { method: 'DELETE' });
      setItems(list => list.filter(item => item.id !== id));
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeReview(id) {
    if (!confirm('Удалить отзыв?')) return;
    try {
      await apiFetch('/reviews/' + id + '/', { method: 'DELETE' });
      setReviews(list => list.filter(review => review.id !== id));
    } catch (err) {
      setError(err.message);
    }
  }

  function shelfRow(item) {
    const book = { isbn: item.book_isbn, title: item.book_title, cover_url: item.book_cover };
    const authors = item.book_authors.join(', ') || 'Автор не указан';
    const date = new Date(item.added_at).toLocaleDateString('ru-RU');
    return el('article', { key: item.id, className: 'shelf-row' },
      el('a', { className: 'shelf-book', href: 'book.html?id=' + item.book },
        el(BookCover, { book }), el('strong', null, book.title)
      ),
      el('div', null, authors, ' · ', date),
      el('button', { className: 'btn btn-outline', onClick: () => removeItem(item.id) }, 'Убрать с полки')
    );
  }

  if (loading) return el('p', null, 'Загрузка профиля…');
  let role = 'Читатель';
  if (user.role === 'admin') role = 'Администратор';
  return el('div', null,
    el('h1', { className: 'page-title' }, 'Моя полка и отзывы'),
    el('div', { className: 'card' },
      el('strong', null, user.username), ' · ', user.email, ' · ',
      role
    ),
    el(ErrorMessage, { message: error }),
    el('section', { className: 'card' },
      el('h2', { className: 'section-title' }, 'Моя книжная полка (', items.length, ')'),
      !items.length && el('p', null, 'На полке пока нет книг. ', el('a', { href: 'index.html' }, 'Открыть каталог')),
      el('div', { className: 'books-list' }, items.map(shelfRow))
    ),
    el('section', { className: 'card' },
      el('h2', { className: 'section-title' }, 'Мои отзывы (', reviews.length, ')'),
      !reviews.length && el('p', null, 'Вы ещё не оставляли отзывов.'),
      el('div', { className: 'books-list' },
        reviews.map(review => el(ReviewItem, { key: review.id, review, onDelete: removeReview, showBook: true }))
      )
    )
  );
}

// Формы и таблица уже есть в admin.html. В ячейки вставляем только текст.
function setupAdmin() {
  document.getElementById('admin-root').hidden = false;
  const form = document.getElementById('add-book');
  const upload = document.getElementById('upload');
  const message = document.getElementById('message');
  const table = document.getElementById('books');
  form.elements.published_year.defaultValue = new Date().getFullYear();

  function names(value) {
    const result = [];
    for (const part of value.split(',')) {
      const name = part.trim();
      if (name) result.push(name);
    }
    return result;
  }

  function fillSelect(id, input, items) {
    const select = document.getElementById(id);
    select.replaceChildren(new Option('Добавить из списка…', ''));
    for (const item of items) select.add(new Option(item.full_name || item.name));
    select.onchange = () => {
      const list = names(input.value);
      if (select.value && !list.includes(select.value)) list.push(select.value);
      input.value = list.join(', ');
      select.value = '';
    };
  }

  function addRow(book) {
    const row = table.insertRow();
    const link = document.createElement('a');
    link.href = 'book.html?id=' + book.id;
    link.textContent = book.title;
    row.insertCell().append(link);
    row.insertCell().textContent = formatBookAuthors(book) + ' · ' + book.isbn;
    function cell(label, value) {
      const td = row.insertCell();
      td.dataset.label = label;
      td.textContent = value;
    }
    cell('Год', book.published_year);
    cell('Страниц', book.pages);
    cell('Рейтинг', book.avg_rating.toFixed(1));
    const button = document.createElement('button');
    button.className = 'btn btn-danger';
    button.textContent = 'Удалить';
    button.onclick = async () => {
      if (!confirm('Удалить «' + book.title + '» вместе с отзывами и записями на полках?')) return;
      try {
        await apiFetch('/books/' + book.id + '/', { method: 'DELETE' });
        await refresh('Книга удалена.');
      } catch (err) {
        message.textContent = err.message;
      }
    };
    row.insertCell().append(button);
  }

  async function refresh(text) {
    message.textContent = text;
    const books = await loadAllBooks();
    table.replaceChildren();
    books.forEach(addRow);
    document.getElementById('count').textContent = 'Книги в каталоге (' + books.length + ')';
    const authors = await apiFetch('/authors/');
    fillSelect('authors', form.elements.author_names, authors);
    const genres = await apiFetch('/genres/');
    fillSelect('genres', form.elements.genre_names, genres);
  }

  async function submit(event) {
    event.preventDefault();
    const source = event.currentTarget;
    const button = source.querySelector('button');
    button.disabled = true;
    try {
      const data = new FormData(source);
      let text;
      if (source === upload) {
        const result = await apiFetch('/books/import-csv/', { method: 'POST', body: data });
        text = [result.detail, ...result.errors].join('\n');
      } else {
        const book = Object.fromEntries(data);
        book.author_names = names(book.author_names);
        book.genre_names = names(book.genre_names);
        if (!book.author_names.length || !book.genre_names.length) {
          throw new Error('Укажите автора и жанр.');
        }
        await apiFetch('/books/', { method: 'POST', body: JSON.stringify(book) });
        text = 'Добавлена книга «' + book.title + '».';
      }
      source.reset();
      await refresh(text);
    } catch (err) {
      message.textContent = err.message;
    } finally {
      button.disabled = false;
      message.scrollIntoView({ block: 'center' });
    }
  }

  form.onsubmit = submit;
  upload.onsubmit = submit;
  refresh('').catch(err => {
    message.textContent = err.message;
  });
}

if (currentFile === 'login.html' || currentFile === 'register.html') setupAuthForm();
if (currentFile === 'profile.html') {
  if (currentUser) showPage(ProfileApp);
  else location.replace('login.html');
}
if (currentFile === 'admin.html') {
  if (currentUser?.role === 'admin') setupAdmin();
  else location.replace('index.html');
}
