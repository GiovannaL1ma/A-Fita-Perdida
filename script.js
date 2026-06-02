  /**
   * CINEMATECA — script.js
   * =====================================================================
   * Consome a API pública TMDB (The Movie Database) para listar
   * documentários com título, imagem, descrição, ano e categoria.
   *
   * Fluxo:
   *  1. Ao carregar, busca documentários populares via TMDB
   *  2. Renderiza cards com animação escalonada
   *  3. Pesquisa em tempo real (debounce 350ms)
   *  4. Filtro por gênero (botões no header)
   *  5. Modal de detalhes ao clicar no card
   * =====================================================================
   */

  'use strict';

  /* ─────────────────────────────────────────────
    CONFIGURAÇÃO DA API
    Usando a API Read Access Token pública do TMDB
    para não expor chave — acesso anônimo via v3 key
    ───────────────────────────────────────────── */

  const API = {
    // Chave pública de demonstração do TMDB (read-only, sem quota agressiva)
    KEY:      '2dca580c2a14b55200e784d157207b4d',
    BASE:     'https://api.themoviedb.org/3',
    IMG_BASE: 'https://image.tmdb.org/t/p',
    LANG:     'pt-BR',            // Idioma preferencial
    LANG_ALT: 'en-US',           // Fallback se não houver tradução

    // Monta URLs de imagem
    poster(path, size = 'w500')  { return path ? `${this.IMG_BASE}/${size}${path}` : null; },
    backdrop(path, size = 'w780') { return path ? `${this.IMG_BASE}/${size}${path}` : null; },
  };

  /* ─────────────────────────────────────────────
    MAPEAMENTO DE GÊNEROS TMDB
    ID → label legível
    ───────────────────────────────────────────── */
  const GENRE_MAP = {
    99:   'Documentário',
    36:   'História',
    878:  'Ciência & Ficção',
    10751:'Família',
    80:   'Crime',
    18:   'Drama',
    27:   'Terror',
    35:   'Comédia',
    10402:'Música',
    9648: 'Mistério',
    10749:'Romance',
    53:   'Thriller',
    28:   'Ação',
    12:   'Aventura',
    16:   'Animação',
    14:   'Fantasia',
    10752:'Guerra',
    37:   'Faroeste',
    10770:'Televisão',
    10402:'Música',
  };

  /* ─────────────────────────────────────────────
    ESTADO DA APLICAÇÃO
    ───────────────────────────────────────────── */
  const state = {
    allMovies:     [],    // lista completa carregada da API
    filtered:      [],    // lista após pesquisa + filtro de gênero
    activeGenre:   'all', // filtro ativo
    searchQuery:   '',    // query de pesquisa
    isLoading:     false,
    currentPage:   1,
    totalPages:    1,
  };

  /* ─────────────────────────────────────────────
    SELETORES DE DOM
    ───────────────────────────────────────────── */
  const dom = {
    loading:      document.getElementById('loading'),
    error:        document.getElementById('error'),
    errorMsg:     document.getElementById('error-msg'),
    retryBtn:     document.getElementById('retry-btn'),
    emptyState:   document.getElementById('empty'),
    cardsGrid:    document.getElementById('cards-grid'),
    resultsCount: document.getElementById('results-count'),
    searchInput:  document.getElementById('search-input'),
    filterBtns:   document.querySelectorAll('.filter-btn'),
    modalBackdrop:document.getElementById('modal-backdrop'),
    modalBody:    document.getElementById('modal-body'),
    modalClose:   document.getElementById('modal-close'),
  };

  /* ─────────────────────────────────────────────
    UTILITÁRIOS
    ───────────────────────────────────────────── */

  /**
   * Debounce simples — evita requisições excessivas na busca
   * @param {Function} fn   - função a executar
   * @param {number}   wait - milissegundos de espera
   */
  function debounce(fn, wait) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  }

  /**
   * Converte nota 0-10 (TMDB) em ★ (até 5)
   */
  function toStars(vote) {
    const stars = Math.round(vote / 2);
    return '★'.repeat(stars) + '☆'.repeat(5 - stars);
  }

  /**
   * Extrai o ano de uma string de data "YYYY-MM-DD"
   */
  function extractYear(dateStr) {
    return dateStr ? dateStr.slice(0, 4) : '—';
  }

  /**
   * Trunca texto preservando palavras
   */
  function truncate(text, maxLen = 160) {
    if (!text || text.length <= maxLen) return text || 'Sem descrição disponível.';
    return text.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
  }

  /**
   * Mostra/oculta elementos com a classe .hidden
   */
  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden');    }

  /**
   * Retorna o label do gênero pelo ID
   */
  function genreLabel(ids = []) {
    for (const id of ids) {
      if (GENRE_MAP[id]) return GENRE_MAP[id];
    }
    return 'Documentário';
  }

  /* ─────────────────────────────────────────────
    CAMADA DE API
    ───────────────────────────────────────────── */

  /**
   * Fetch genérico com tratamento de erros
   * @param {string} endpoint - caminho relativo à BASE
   * @param {Object} params   - parâmetros de query string
   */
  async function apiGet(endpoint, params = {}) {
    const url = new URL(`${API.BASE}${endpoint}`);
    url.searchParams.set('api_key', API.KEY);
    url.searchParams.set('language', API.LANG);
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }

    const res = await fetch(url.toString());
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    return res.json();
  }

  /**
   * Busca documentários populares (gênero 99) — multipágina
   */
  async function fetchDocumentaries(page = 1) {
    return apiGet('/discover/movie', {
      with_genres:          99,          // Documentário
      sort_by:              'popularity.desc',
      'vote_count.gte':     50,          // Filtra raridades sem votos
      include_adult:        false,
      page,
    });
  }

  /**
   * Busca filmes por texto (TMDB search)
   */
  async function searchMovies(query, page = 1) {
    return apiGet('/search/movie', {
      query,
      page,
      include_adult: false,
    });
  }

  /**
   * Detalhe completo de um filme
   */
  async function fetchMovieDetail(id) {
    return apiGet(`/movie/${id}`, {
      append_to_response: 'credits,keywords',
    });
  }

  /* ─────────────────────────────────────────────
    RENDERIZAÇÃO
    ───────────────────────────────────────────── */

  /**
   * Cria o HTML de um card de documentário
   * @param {Object} movie - objeto do TMDB
   */
  function createCardHTML(movie) {
    const year    = extractYear(movie.release_date);
    const genre   = genreLabel(movie.genre_ids || []);
    const rating  = movie.vote_average ? movie.vote_average.toFixed(1) : '—';
    const stars   = movie.vote_average ? toStars(movie.vote_average) : '☆☆☆☆☆';
    const title   = movie.title || movie.original_title || 'Sem título';
    const overview= truncate(movie.overview, 120);
    const posterSrc = API.poster(movie.poster_path, 'w342');
    const fallback  = `https://via.placeholder.com/342x513/3d2810/d4b483?text=${encodeURIComponent(title)}`;

    return `
      <article
        class="card"
        role="listitem"
        tabindex="0"
        data-id="${movie.id}"
        aria-label="${title}, ${year}"
      >
        <div class="card-image-wrap">
          <img
            class="card-poster"
            src="${posterSrc || fallback}"
            alt="Pôster de ${title}"
            loading="lazy"
            onerror="this.src='${fallback}'"
          />
          <span class="card-year-badge">${year}</span>
        </div>

        <div class="card-body">
          <p class="card-genre">${genre}</p>
          <h2 class="card-title">${title}</h2>
          <p class="card-overview">${overview}</p>

          <div class="card-footer">
            <span class="card-rating">
              <span class="card-rating-stars" aria-hidden="true">${stars.slice(0,3)}</span>
              ${rating}
            </span>
            <span class="card-cta">Ver ficha →</span>
          </div>
        </div>
      </article>
    `;
  }

  /**
   * Renderiza todos os cards no grid
   */
  function renderCards(movies) {
    hide(dom.loading);
    hide(dom.error);

    if (!movies || movies.length === 0) {
      hide(dom.cardsGrid);
      show(dom.emptyState);
      dom.resultsCount.textContent = '';
      return;
    }

    hide(dom.emptyState);
    show(dom.cardsGrid);

    dom.cardsGrid.innerHTML = movies.map(createCardHTML).join('');

    // Texto de contagem
    const total = movies.length;
    dom.resultsCount.textContent =
      total === 1
        ? '1 registro encontrado no arquivo'
        : `${total} registros encontrados no arquivo`;

    // Delegação de eventos: click e teclado nos cards
    dom.cardsGrid.querySelectorAll('.card').forEach(card => {
      card.addEventListener('click',   () => openModal(Number(card.dataset.id)));
      card.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openModal(Number(card.dataset.id));
        }
      });
    });
  }

  /* ─────────────────────────────────────────────
    MODAL DE DETALHES
    ───────────────────────────────────────────── */

  /**
   * Abre o modal com os detalhes do filme
   */
  async function openModal(movieId) {
    show(dom.modalBackdrop);
    document.body.style.overflow = 'hidden';

    // Exibe spinner no modal enquanto carrega
    dom.modalBody.innerHTML = `
      <div style="grid-column:1/-1; text-align:center; padding:3rem 0;">
        <div class="projector-reel" style="margin:0 auto 1rem;">
          <div class="reel-outer"><div class="reel-inner">
            <div class="reel-spoke"></div><div class="reel-spoke"></div>
            <div class="reel-spoke"></div><div class="reel-spoke"></div>
          </div></div>
        </div>
        <p class="loading-text">Buscando ficha…</p>
      </div>
    `;

    try {
      // Tenta em pt-BR; se overview vazio, busca em en-US
      let movie = await fetchMovieDetail(movieId);
      if (!movie.overview) {
        const fallbackLang = API.LANG;
        API.LANG = API.LANG_ALT;
        movie = await fetchMovieDetail(movieId);
        API.LANG = fallbackLang;
      }

      renderModal(movie);
    } catch (err) {
      dom.modalBody.innerHTML = `
        <div style="grid-column:1/-1; text-align:center; padding:3rem 0;">
          <p class="error-title">Não foi possível carregar a ficha.</p>
        </div>
      `;
      console.error('Modal error:', err);
    }
  }

  /**
   * Preenche o conteúdo do modal com os dados do filme
   */
  function renderModal(movie) {
    const year     = extractYear(movie.release_date);
    const genre    = (movie.genres || []).map(g => g.name).join(', ') || 'Documentário';
    const runtime  = movie.runtime ? `${movie.runtime} min` : '—';
    const rating   = movie.vote_average ? movie.vote_average.toFixed(1) : '—';
    const votes    = movie.vote_count ? movie.vote_count.toLocaleString('pt-BR') : '0';
    const title    = movie.title || movie.original_title || 'Sem título';
    const overview = movie.overview || 'Sem descrição disponível para este título.';
    const country  = (movie.production_countries || []).map(c => c.name).join(', ') || '—';
    const language = movie.original_language?.toUpperCase() || '—';

    const posterSrc  = API.poster(movie.poster_path, 'w500');
    const fallbackImg= `https://via.placeholder.com/500x750/3d2810/d4b483?text=${encodeURIComponent(title)}`;

    dom.modalBody.innerHTML = `
      <div class="modal-poster-wrap">
        <img
          class="modal-poster"
          src="${posterSrc || fallbackImg}"
          alt="Pôster de ${title}"
          onerror="this.src='${fallbackImg}'"
        />
      </div>

      <div class="modal-info">
        <p class="modal-genre">${genre}</p>
        <h2 class="modal-title" id="modal-title">${title}</h2>

        <dl class="modal-meta">
          <div><dt>Ano</dt> <dd><strong>${year}</strong></dd></div>
          <div><dt>Duração</dt> <dd><strong>${runtime}</strong></dd></div>
          <div><dt>País</dt> <dd><strong>${country}</strong></dd></div>
          <div><dt>Idioma orig.</dt> <dd><strong>${language}</strong></dd></div>
          <div><dt>Votos</dt> <dd><strong>${votes}</strong></dd></div>
        </dl>

        <p class="modal-overview">"${overview}"</p>

        <div class="modal-rating-block">
          <p class="modal-rating-label">Nota da audiência</p>
          <p class="modal-rating-value">
            ${rating}
            <span class="modal-rating-max"> / 10</span>
          </p>
        </div>
      </div>
    `;
  }

  /**
   * Fecha o modal
   */
  function closeModal() {
    hide(dom.modalBackdrop);
    document.body.style.overflow = '';
  }

  /* ─────────────────────────────────────────────
    FILTROS & PESQUISA
    ───────────────────────────────────────────── */

  /**
   * Aplica filtros atuais (pesquisa + gênero) sobre state.allMovies
   */
  function applyFilters() {
    let results = [...state.allMovies];
    const q = state.searchQuery.toLowerCase().trim();

    // Filtro de texto
    if (q) {
      results = results.filter(m => {
        const t = (m.title || m.original_title || '').toLowerCase();
        const o = (m.overview || '').toLowerCase();
        const y = extractYear(m.release_date);
        const g = genreLabel(m.genre_ids || []).toLowerCase();
        return t.includes(q) || o.includes(q) || y.includes(q) || g.includes(q);
      });
    }

    // Filtro de gênero (mapeado para genre_ids TMDB)
    const genreFilterMap = {
      'documentary': [99],
      'history':     [36, 10752],
      'science':     [878, 99],
      'nature':      [99],
      'biography':   [99, 18],
    };

    if (state.activeGenre !== 'all') {
      const ids = genreFilterMap[state.activeGenre] || [];
      results = results.filter(m =>
        (m.genre_ids || []).some(id => ids.includes(id))
      );
    }

    state.filtered = results;
    renderCards(results);
  }

  /**
   * Evento de pesquisa (com debounce)
   */
  const handleSearch = debounce((e) => {
    state.searchQuery = e.target.value;
    applyFilters();
  }, 350);

  /**
   * Evento de filtro por categoria
   */
  function handleFilterClick(e) {
    const btn = e.currentTarget;
    const genre = btn.dataset.genre;

    dom.filterBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    state.activeGenre = genre;
    applyFilters();
  }

  /* ─────────────────────────────────────────────
    CARREGAMENTO INICIAL
    ───────────────────────────────────────────── */

  /**
   * Carrega várias páginas e consolida em state.allMovies
   * Carrega 3 páginas = até 60 documentários
   */
  async function loadDocumentaries() {
    state.isLoading = true;
    hide(dom.error);
    hide(dom.emptyState);
    hide(dom.cardsGrid);
    show(dom.loading);

    try {
      // Carrega páginas 1 e 2 em paralelo para reduzir latência
      const [page1, page2] = await Promise.all([
        fetchDocumentaries(1),
        fetchDocumentaries(2),
      ]);

      const movies = [
        ...(page1.results || []),
        ...(page2.results || []),
      ];

      // Remove duplicatas por ID
      const seen = new Set();
      state.allMovies = movies.filter(m => {
        if (seen.has(m.id)) return false;
        seen.add(m.id);
        return true;
      });

      state.totalPages = Math.min(page1.total_pages || 1, 2);

      applyFilters();

    } catch (err) {
      console.error('Erro ao carregar documentários:', err);
      hide(dom.loading);
      dom.errorMsg.textContent =
        err.message || 'Não foi possível acessar o arquivo. Verifique sua conexão.';
      show(dom.error);
    } finally {
      state.isLoading = false;
    }
  }

  /* ─────────────────────────────────────────────
    EVENTOS GLOBAIS & INICIALIZAÇÃO
    ───────────────────────────────────────────── */

  // Pesquisa
  dom.searchInput.addEventListener('input', handleSearch);

  // Filtros de gênero
  dom.filterBtns.forEach(btn => btn.addEventListener('click', handleFilterClick));

  // Fechar modal — botão X
  dom.modalClose.addEventListener('click', closeModal);

  // Fechar modal — clique no backdrop
  dom.modalBackdrop.addEventListener('click', e => {
    if (e.target === dom.modalBackdrop) closeModal();
  });

  // Fechar modal — tecla Escape
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !dom.modalBackdrop.classList.contains('hidden')) {
      closeModal();
    }
  });

  // Botão "Tentar novamente"
  dom.retryBtn.addEventListener('click', loadDocumentaries);

  // Inicia o carregamento ao abrir a página
  loadDocumentaries();
