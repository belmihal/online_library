/* global React, ReactDOM */
// Обмен данными с Django. Все пути ниже отсчитываются от /api/v1/.
const API_BASE_URL = '/api/v1';

function getCurrentUser() {
  if (!localStorage.getItem('token')) return null;
  try {
    return JSON.parse(localStorage.getItem('user'));
  } catch {
    return null;
  }
}

function clearSession() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
}

async function apiFetch(endpoint, options = {}) {
  const headers = {};
  const token = localStorage.getItem('token');
  if (token) headers.Authorization = 'Token ' + token;
  // Для FormData браузер сам указывает границу между частями запроса.
  if (typeof options.body === 'string') headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(API_BASE_URL + endpoint, { ...options, headers });
  } catch {
    throw new Error('Не удалось связаться с сервером. Проверьте запуск Django.');
  }
  if (response.status === 204) return null;
  if (response.status === 401 && token) {
    clearSession();
    location.reload();
    throw new Error('Войдите повторно.');
  }
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Сервер вернул код ' + response.status);
  }
  const data = await response.json();
  if (!response.ok) {
    const field = Object.keys(data)[0];
    const message = data[field];
    if (typeof message === 'string') throw new Error(message);
    let reason = message?.[0] || 'Проверьте введённые данные.';
    if (field !== 'non_field_errors') {
      reason = field + ' — ' + reason;
    }
    throw new Error(reason);
  }
  return data;
}

// Подборкам и таблице администратора нужны и книги за пределами первой страницы.
async function loadAllBooks() {
  const books = [];
  let page = 1;
  let data;
  do {
    data = await apiFetch('/books/?page_size=100&page=' + page);
    books.push(...data.results);
    page++;
  } while (data.next);
  return books;
}

// el(тег или компонент, свойства, содержимое) создаёт элемент React.
const el = React.createElement;
const { useState, useEffect } = React;

function Icon({ name, size = 16 }) {
  return el('svg', { className: 'ui-icon', width: size, height: size, 'aria-hidden': true },
    el('use', { href: 'icons.svg#' + name })
  );
}

function ErrorMessage({ message }) {
  if (!message) return null;
  return el('p', { className: 'alert alert-error', role: 'alert' }, message);
}

function formatBookAuthors(book) {
  if (!book.authors.length) return 'Автор не указан';
  const names = book.authors.map(author => author.full_name);
  return names.join(', ');
}

function BookCover({ book }) {
  const [failed, setFailed] = useState(false);
  let cover = 'covers/' + encodeURIComponent(book.isbn) + '.svg?v=2';
  if (/^https?:\/\//i.test(book.cover_url)) {
    cover = book.cover_url;
  }
  if (failed) {
    return el('div', { className: 'book-cover cover-fallback' }, el('span', null, book.title));
  }
  return el('img', {
    className: 'book-cover', src: cover,
    alt: book.title, loading: 'lazy', referrerPolicy: 'no-referrer',
    'onError': () => setFailed(true)
  });
}

function Rating({ book }) {
  return el('span', { className: 'badge' },
    el(Icon, { name: 'star', size: 14 }),
    book.avg_rating.toFixed(1) + ' (' + book.reviews_count + ' отз.)'
  );
}

function GenreLinks({ genres }) {
  return genres.map(genre => el('a', {
    key: genre.id, className: 'badge badge-link',
    href: 'search.html?genre=' + encodeURIComponent(genre.slug)
  }, genre.name));
}

// В профиле показываем название книги, на странице книги — автора отзыва.
function ReviewItem({ review, onDelete, showBook = false }) {
  const canDelete = currentUser && (currentUser.id === review.user || currentUser.role === 'admin');
  let heading = el('strong', null, review.username);
  if (showBook) {
    heading = el('a', { href: 'book.html?id=' + review.book }, review.book_title);
  }
  return el('article', { className: 'review-item' },
    el('div', null,
      heading,
      el('div', { className: 'book-meta' },
        'Оценка ', review.rating, '/5 · ', new Date(review.created_at).toLocaleDateString('ru-RU')
      ),
      el('p', null, review.comment)
    ),
    canDelete && el('button', { className: 'btn btn-danger', onClick: () => onDelete(review.id) },
      el(Icon, { name: 'trash' }), 'Удалить отзыв'
    )
  );
}

// Общее меню для всех страниц.
const currentFile = location.pathname.split('/').pop() || 'index.html';
const currentUser = getCurrentUser();

async function logout() {
  try {
    await apiFetch('/auth/logout/', { method: 'POST' });
  } catch {
    alert('Сервер недоступен. Выход выполнен только в этом браузере.');
  }
  clearSession();
  location.href = 'index.html';
}

function Header() {
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'light');
  useEffect(() => {
    document.body.dataset.theme = theme;
    localStorage.setItem('theme', theme);
  }, [theme]);

  function link(href, text) {
    let className = 'nav-link';
    if (currentFile === href) className += ' nav-link-active';
    return el('a', { href, className }, text);
  }

  let nextTheme = 'dark';
  let themeIcon = 'moon';
  let themeLabel = 'Тёмная тема';
  if (theme === 'dark') {
    nextTheme = 'light';
    themeIcon = 'sun';
    themeLabel = 'Светлая тема';
  }
  return el('div', { className: 'navbar-inner' },
    el('a', { className: 'navbar-brand', href: 'index.html' },
      el('span', { className: 'brand-lit' }, 'Lit'), el('span', { className: 'brand-hub' }, 'hub')
    ),
    el('nav', { className: 'navbar-links' },
      link('index.html', 'Каталог'),
      link('collections.html', 'Подборки'),
      link('search.html', 'Поиск и категории'),
      currentUser && link('profile.html', 'Моя полка и отзывы'),
      currentUser?.role === 'admin' && link('admin.html', 'Админ-панель'),
      el('button', {
        className: 'btn btn-outline', id: 'theme-toggle-btn',
        onClick: () => setTheme(nextTheme)
      }, el(Icon, { name: themeIcon }), themeLabel),
      !currentUser && el('a', { href: 'login.html', className: 'btn btn-outline' }, 'Вход'),
      !currentUser && el('a', { href: 'register.html', className: 'btn btn-primary' }, 'Регистрация'),
      currentUser && el('span', { id: 'username', className: 'badge' }, currentUser.username),
      currentUser && el('button', { className: 'btn btn-outline', onClick: logout }, 'Выйти')
    )
  );
}

showPage(Header, '#app-header');
document.getElementById('app-footer').innerHTML = `
  <div class="site-footer-inner">
    <h3 class="footer-title">Контакты администраторов</h3>
    <ul class="footer-contacts">
      <li>Администратор — <a href="mailto:admin@lithub.local">admin@lithub.local</a></li>
      <li>Поддержка — <a href="mailto:support@lithub.local">support@lithub.local</a></li>
    </ul>
  </div>`;

function showPage(component, selector = 'main') {
  const container = document.querySelector(selector);
  /** @type {{render: Function}} */
  const root = ReactDOM.createRoot(container);
  root.render(el(component));
}
