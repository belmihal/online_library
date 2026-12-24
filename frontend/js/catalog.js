// Главная, поиск и подборки используют одну карточку книги.
function BookCard({ book, viewMode = 'grid', compact = false }) {
  const link = 'book.html?id=' + book.id;
  let description = book.description;
  if (description.length > 120) {
    description = description.slice(0, 120) + '…';
  }
  let className = 'book-card';
  if (viewMode === 'list') className += ' book-card-list';
  return el('article', { className },
    el('a', { href: link, className: 'book-card-cover-link' }, el(BookCover, { book })),
    el('div', { className: 'book-summary' },
      el('h3', { className: 'book-title' }, el('a', { href: link }, book.title)),
      el('div', { className: 'book-meta' }, formatBookAuthors(book), ' · ', book.published_year),
      el('div', { className: 'badges-row' }, el(GenreLinks, { genres: book.genres })),
      !compact && description && el('p', null, description),
      el('div', { className: 'badges-row' },
        el(Rating, { book }),
        el('span', { className: 'badge badge-digital' }, book.pages + ' стр.')
      )
    ),
    el('a', { href: link, className: 'btn btn-primary' }, el(Icon, { name: 'book' }), 'Открыть книгу')
  );
}

// Каталог и поиск получают одинаковый ответ с полями count, results, next и previous.
function BookList({ query = '' }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState(localStorage.getItem('catalogViewMode') || 'grid');

  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    const params = new URLSearchParams(query);
    params.set('page', page);
    apiFetch('/books/?' + params).then(result => {
      if (active) setData(result);
    }).catch(err => {
      if (active) setError(err.message);
    });
    // Запоздалый ответ не должен заменять результаты нового поиска.
    return () => {
      active = false;
    };
  }, [page, query]);

  function changeMode(value) {
    setMode(value);
    localStorage.setItem('catalogViewMode', value);
  }

  if (error) return el(ErrorMessage, { message: error });
  if (!data) return el('p', { role: 'status' }, 'Загрузка книг…');
  if (!data.count) return el('p', { className: 'card' }, 'Книги не найдены. Проверьте запрос и фильтры.');

  const hasPrevious = page > 1;
  let layout = 'books-list';
  if (mode === 'grid') layout = 'books-grid';

  function modeButton(value, text) {
    return el('button', {
      className: 'btn btn-outline', 'aria-pressed': mode === value, onClick: () => changeMode(value)
    }, el(Icon, { name: value }), text);
  }

  return el('section', null,
    el('div', { className: 'toolbar-row' },
      el('h2', { className: 'section-title' }, 'Найдено книг — ', data.count),
      el('div', { className: 'view-toggle' }, modeButton('grid', 'Плитка'), modeButton('list', 'Список'))
    ),
    el('div', { className: layout },
      data.results.map(book => el(BookCard, { key: book.id, book, viewMode: mode }))
    ),
    (hasPrevious || data.next) && el('div', { className: 'pagination' },
      el('button', {
        className: 'btn btn-outline', disabled: !hasPrevious, onClick: () => setPage(page - 1)
      }, 'Назад'),
      el('span', null, 'Страница ', page),
      el('button', {
        className: 'btn btn-outline', disabled: !data.next, onClick: () => setPage(page + 1)
      }, 'Вперёд')
    )
  );
}

// В каждой витрине показываем первые четыре книги из отсортированной выдачи.
function Showcase({ title, order, anchor, icon }) {
  const [books, setBooks] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/books/?page_size=4&ordering=' + order + ',-id')
      .then(data => setBooks(data.results))
      .catch(err => setError(err.message));
  }, [order]);

  if (error) return el(ErrorMessage, { message: error });
  if (!books.length) return null;
  return el('section', { className: 'showcase-section' },
    el('div', { className: 'section-header-row' },
      el('h2', { className: 'section-title' }, el(Icon, { name: icon }), title),
      el('a', { href: 'collections.html#' + anchor, className: 'btn btn-outline' }, 'К подборке →')
    ),
    el('div', { className: 'showcase-grid' },
      books.map(book => el(BookCard, { key: book.id, book, compact: true }))
    )
  );
}

function CatalogApp() {
  return el('div', null,
    el(Showcase, {
      title: 'Высокие оценки', order: '-avg_rating', anchor: 'bestsellers', icon: 'trophy'
    }),
    el(Showcase, {
      title: 'Самые обсуждаемые', order: '-reviews_count', anchor: 'most-discussed', icon: 'message'
    }),
    el(BookList)
  );
}

// В адресной строке сохраняем фильтры, чтобы ссылку на поиск можно было открыть заново.
const initial = new URLSearchParams(location.search);
const genreIcons = {
  classic: 'feather', dystopia: 'eye', 'self-development': 'brain', psychology: 'bulb',
  scifi: 'rocket', children: 'sparkles', detective: 'search', adventure: 'compass',
};

function SearchApp() {
  const [authors, setAuthors] = useState([]);
  const [genres, setGenres] = useState([]);
  const [error, setError] = useState('');
  const [text, setText] = useState((initial.get('q') || '').slice(0, 120));
  const [search, setSearch] = useState(text);
  const [genre, setGenre] = useState(initial.get('genre') || '');
  const [author, setAuthor] = useState(initial.get('author') || '');
  const [ordering, setOrdering] = useState(initial.get('ordering') || '-id');

  useEffect(() => {
    apiFetch('/authors/').then(setAuthors).catch(err => setError(err.message));
    apiFetch('/genres/').then(setGenres).catch(err => setError(err.message));
  }, []);

  useEffect(() => {
    // Пока читатель печатает, не отправляем запрос на каждую букву.
    const timer = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const params = new URLSearchParams();
  if (genre) params.set('genre', genre);
  if (author) params.set('author', author);
  if (ordering !== '-id') params.set('ordering', ordering);
  if (search) params.set('search', search);
  const query = params.toString();

  useEffect(() => {
    const url = new URLSearchParams(query);
    if (search) {
      url.delete('search');
      url.set('q', search);
    }
    let address = 'search.html';
    if (url.size) address = '?' + url;
    history.replaceState(null, '', address);
  }, [query, search]);

  function reset() {
    setText('');
    setSearch('');
    setAuthor('');
    setGenre('');
    setOrdering('-id');
  }

  function genreButton(item) {
    const active = genre === item.slug || genre === String(item.id);
    let nextGenre = item.slug;
    if (active) nextGenre = '';
    return el('button', {
      key: item.id, className: 'category-card', 'aria-pressed': active,
      onClick: () => setGenre(nextGenre)
    }, el(Icon, { name: genreIcons[item.slug] || 'book' }), el('span', null, item.name));
  }

  const authorSelect = el('select', {
    id: 'author-select', className: 'select', value: author, onChange: e => setAuthor(e.target.value)
  },
    el('option', { value: '' }, 'Все авторы'),
    authors.map(item => el('option', { key: item.id, value: item.id }, item.full_name))
  );

  const sortSelect = el('select', {
    id: 'sort-select', className: 'select', value: ordering, onChange: e => setOrdering(e.target.value)
  },
    el('option', { value: '-id' }, 'Сначала новые'),
    el('option', { value: '-avg_rating' }, 'По рейтингу'),
    el('option', { value: '-published_year' }, 'По году'),
    el('option', { value: 'title' }, 'По названию')
  );

  return el('div', null,
    el('h1', { className: 'page-title' }, 'Поиск и категории книг'),
    el(ErrorMessage, { message: error }),
    el('div', { className: 'card' },
      el('div', { className: 'form-group' },
        el('label', { htmlFor: 'search-query' }, 'Название, автор, описание или ISBN'),
        el('input', {
          id: 'search-query', type: 'search', className: 'input input-lg', value: text,
          maxLength: 120, placeholder: 'Например, Булгаков', onChange: e => setText(e.target.value)
        })
      ),
      el('div', { className: 'categories-grid' },
        el('button', {
          className: 'category-card', 'aria-pressed': !genre, onClick: () => setGenre('')
        }, 'Все категории'),
        genres.map(genreButton)
      ),
      el('div', { className: 'search-controls-row' },
        el('label', null, 'Автор', authorSelect),
        el('label', null, 'Сортировка', sortSelect),
        el('button', { className: 'btn btn-outline', onClick: reset }, 'Сбросить')
      )
    ),
    // Новый ключ при смене фильтров возвращает список на первую страницу.
    el(BookList, { key: query, query })
  );
}

// У одной книги может быть несколько жанров.
function hasAnyGenreSlug(book, slugs) {
  return book.genres.some((g) => slugs.includes(g.slug));
}

// Подборки по оценке, объёму и жанру.
function CollectionsApp() {
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    loadAllBooks()
      .then(setBooks)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!loading && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [loading]);

  if (error) return el(ErrorMessage, { message: error });
  if (loading) return el('p', null, 'Загрузка подборок…');

  function byGenre(...slugs) {
    return books.filter(book => hasAnyGenreSlug(book, slugs));
  }

  const best = books.filter(book => book.avg_rating >= 4.5);
  const short = books.filter(book => book.pages <= 250);
  const discussed = books.slice();
  discussed.sort((a, b) => b.reviews_count - a.reviews_count);
  best.sort((a, b) => b.avg_rating - a.avg_rating);
  short.sort((a, b) => a.pages - b.pages);

  const collections = [
    { id: 'bestsellers', icon: 'trophy', title: 'Высокие оценки', books: best, filter: 'ordering=-avg_rating' },
    { id: 'quick-read', icon: 'zap', title: 'Прочитать за вечер', books: short },
    { id: 'most-discussed', icon: 'message', title: 'Самые обсуждаемые', books: discussed },
    { id: 'dystopia', icon: 'eye', title: 'Антиутопии', books: byGenre('dystopia'), filter: 'genre=dystopia' },
    { id: 'scifi', icon: 'rocket', title: 'Фантастика', books: byGenre('scifi', 'sci-fi'), filter: 'genre=scifi' },
    { id: 'self-dev', icon: 'brain', title: 'Саморазвитие и психология',
      books: byGenre('self-development', 'psychology'), filter: 'genre=self-development' },
    { id: 'children', icon: 'sparkles', title: 'Для детей', books: byGenre('children'), filter: 'genre=children' }
  ];

  return el('div', null,
    el('h1', { className: 'page-title' }, 'Подборки книг LitHub'),
    el('nav', { className: 'anchor-nav', 'aria-label': 'Быстрый переход к подборкам' },
      collections.map(col => el('a', { key: col.id, href: '#' + col.id, className: 'anchor-pill' },
        el(Icon, { name: col.icon, size: 15 }), el('span', null, col.title)
      ))
    ),
    collections.map(col => el(Collection, { key: col.id, col }))
  );
}

function Collection({ col }) {
  let content;
  if (col.books.length === 0) {
    content = el('p', { className: 'section-subtitle' }, 'В этой подборке пока нет подходящих книг.');
  } else {
    const books = col.books.slice(0, 6);
    content = el('div', { className: 'books-grid' },
      books.map(book => el(BookCard, { key: book.id, book, compact: true }))
    );
  }
  return el('section', { id: col.id, className: 'showcase-section collection-block' },
    el('div', { className: 'section-header-row' },
      el('h2', { className: 'section-title' }, el(Icon, { name: col.icon, size: 18 }), col.title),
      col.filter && el('a', { href: 'search.html?' + col.filter, className: 'btn btn-outline' },
        'К поиску', el(Icon, { name: 'arrowRight', size: 15 })
      )
    ),
    content
  );
}

if (currentFile === 'index.html') showPage(CatalogApp, '#catalog-root');
if (currentFile === 'search.html') showPage(SearchApp);
if (currentFile === 'collections.html') showPage(CollectionsApp);
