    const STORAGE_KEY = 'taithai_movie_memory_v2';
    const FILTER_STORAGE_KEY = 'mm_filter_settings_v1';
    const API_KEY = 'a7ee9f0641a8225ed2d6f0693de8507d';
    const BASE_URL = 'https://api.themoviedb.org/3';
    const IMG_URL = 'https://image.tmdb.org/t/p/w500';

    const $ = id => document.getElementById(id);
    const ui = (key, fallback, variables = {}) => window.MovieMemoryPreferences?.t(key, variables) || fallback;

    let movies = loadMoviesFromStorage();
    let currentViewMode = localStorage.getItem('mm_view_mode') || 'grid';
    let catalogMoviesList = [];
    let catalogPage = 1;
    let catalogQuery = '';
    let isCatalogLoading = false;
    let tmdbDebounceTimer = null;
    let inspectingMovieId = null;
    let editingViewingId = null;
    let posterChoices = [];
    let pendingDeleteMovieId = null;
    let pendingDeleteTimer = null;
    let ticketAnalysisController = null;
    let latestTicketAnalysisImage = '';
    const watchProviderCache = new Map();
    let watchProviderRenderVersion = 0;
    let storyEditorState = {
      movie: null,
      shareDetails: null,
      averageColor: '#1d110a',
      backgroundColor: '#1d110a',
      previewBlob: null,
      previewUrl: '',
      renderTimer: null,
      renderVersion: 0
    };
    const IS_FILE_MODE = window.location.protocol === 'file:';
    const APP_HOME = IS_FILE_MODE ? './index.html' : '/Movie-Memory/';
    const APP_ROUTES = '/Movie-Memory';
    const currentRoute = () => {
      const path = window.location.pathname.replace(/\/+$/, '');
      if (path.endsWith('/Movie-Memory/add')) return 'add';
      if (path.endsWith('/Movie-Memory/movie')) return 'movie';
      if (path.endsWith('/Movie-Memory/posters')) return 'posters';
      if (path.endsWith('/Movie-Memory/rewatch')) return 'rewatch';
      if (path.endsWith('/Movie-Memory/review')) return 'review';
      if (path.endsWith('/Movie-Memory/account')) return 'account';
      return 'home';
    };
    const openAsPage = dialog => {
      document.body.classList.add('route-page');
      const backButton = dialog.querySelector('.close-modal-btn');
      if (backButton) {
        backButton.textContent = '←';
        backButton.title = 'กลับ';
      }
      if (!dialog.open) dialog.show();
    };
    const goHome = () => { window.location.href = APP_HOME; };
    const closeLocalPage = dialog => {
      dialog.close();
      document.body.classList.remove('route-page');
    };

    function safeText(value, maxLength = 500) {
      return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
    }

    function safeImage(value) {
      const image = safeText(value, 1500000);
      return /^(https:\/\/|data:image\/(?:jpeg|png|webp);base64,)/i.test(image) ? image : '';
    }

    // The account's own name for a ticket picture. It stays when a link to the picture
    // could not be made, so that saving does not lose the picture.
    // A function, because movies are loaded before constants down here exist.
    function isStoredTicket(value) {
      return String(value || '').startsWith('taithai-ticket:');
    }

    function safeTicket(value) {
      const image = safeText(value, 1500000);
      return isStoredTicket(image) ? image : safeImage(image);
    }

    // What the browser can load.
    function visibleImage(value) {
      return isStoredTicket(value) ? '' : value || '';
    }

    function normalizeViewing(raw, fallback = {}, index = 0) {
      const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : '';
      const allowedFormats = ['โรงภาพยนตร์', 'Streaming', 'แผ่น / Digital', 'เทศกาลหนัง', 'อื่น ๆ'];
      const rawId = safeText(value.id, 80);
      const watchDate = validDate(value.watchDate)
        ? value.watchDate
        : validDate(fallback.watchDate)
          ? fallback.watchDate
          : new Date().toISOString().slice(0, 10);
      return {
        id: /^[a-zA-Z0-9_-]+$/.test(rawId) ? rawId : `v_${Date.now()}_${index}`,
        watchDate,
        format: allowedFormats.includes(value.format)
          ? value.format
          : allowedFormats.includes(fallback.format)
            ? fallback.format
            : 'โรงภาพยนตร์',
        cinema: safeText(value.cinema ?? fallback.cinema, 80),
        seat: safeText(value.seat ?? fallback.seat, 40),
        companion: safeText(value.companion ?? fallback.companion, 80),
        memory: safeText(value.memory, 800),
        ticketImg: safeTicket(value.ticketImg ?? fallback.ticketImg),
        createdAt: safeText(value.createdAt, 40)
      };
    }

    function latestViewing(movie) {
      const viewings = Array.isArray(movie?.viewings) ? movie.viewings : [];
      return viewings.reduce((latest, viewing) => {
        if (!latest) return viewing;
        const latestKey = `${latest.watchDate || ''}|${latest.createdAt || ''}|${latest.id || ''}`;
        const viewingKey = `${viewing.watchDate || ''}|${viewing.createdAt || ''}|${viewing.id || ''}`;
        return viewingKey > latestKey ? viewing : latest;
      }, null);
    }

    function normalizeMovie(raw, index = 0) {
      const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const rawId = safeText(value.id, 80);
      const id = /^[a-zA-Z0-9_-]+$/.test(rawId) ? rawId : `m_${Date.now()}_${index}`;
      const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : '';
      const allowedFormats = ['โรงภาพยนตร์', 'Streaming', 'แผ่น / Digital', 'เทศกาลหนัง', 'อื่น ๆ'];
      const format = allowedFormats.includes(value.format) ? value.format : 'โรงภาพยนตร์';
      const rating = Math.min(5, Math.max(0, Math.round((Number(value.rating) || 0) * 2) / 2));

      const rawViewings = Array.isArray(value.viewings) && value.viewings.length
        ? value.viewings
        : [{
            id: `v_legacy_${id}`,
            watchDate: value.watchDate,
            format: value.format,
            cinema: value.cinema,
            seat: value.seat,
            companion: value.companion,
            ticketImg: value.ticketImg,
            createdAt: value.updatedAt
          }];
      const viewings = rawViewings.map((viewing, viewingIndex) => normalizeViewing(viewing, value, viewingIndex));
      const latest = latestViewing({ viewings }) || normalizeViewing({}, value, 0);

      return {
        id,
        tmdbId: Number.isInteger(Number(value.tmdbId)) && Number(value.tmdbId) > 0 ? Number(value.tmdbId) : null,
        title: safeText(value.title, 100) || 'บันทึกความทรงจำภาพยนตร์',
        watchDate: latest.watchDate,
        releaseDate: validDate(value.releaseDate) ? value.releaseDate : '',
        format: latest.format || format,
        cinema: latest.cinema,
        seat: latest.seat,
        companion: latest.companion,
        rating,
        note: safeText(value.note, 1000),
        posterImg: safeImage(value.posterImg || value.image),
        ticketImg: latest.ticketImg,
        viewings,
        updatedAt: safeText(value.updatedAt, 40)
      };
    }

    function loadMoviesFromStorage() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('taithai_movie_memory_v1');
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.map(normalizeMovie) : [];
      } catch (e) {
        return [];
      }
    }

    // What to go back to when a change cannot be stored.
    let storedMovies = JSON.stringify(movies);

    // False when the browser has no room. The change is undone then, and the page must stay open.
    function saveMoviesToStorage() {
      const next = JSON.stringify(movies);
      const previous = localStorage.getItem(STORAGE_KEY);
      try {
        localStorage.setItem(STORAGE_KEY, next);
        localStorage.setItem('movie_memory_local_dirty', '1');
      } catch (e) {
        if (localStorage.getItem(STORAGE_KEY) !== previous) {
          if (previous === null) localStorage.removeItem(STORAGE_KEY);
          else localStorage.setItem(STORAGE_KEY, previous);
        }
        movies = JSON.parse(storedMovies);
        showToast('⚠️ พื้นที่จัดเก็บเต็ม ยังไม่ได้บันทึก ลองลดขนาดหรือเอารูปออก');
        return false;
      }
      storedMovies = next;
      window.dispatchEvent(new CustomEvent('movie-memory:changed', { detail: movies }));
      return true;
    }

    // The account must hear about a deletion, or the movie would come back from it.
    function deleteMovie(id) {
      movies = movies.filter(movie => movie.id !== id);
      if (!saveMoviesToStorage()) return false;
      try {
        const deleted = JSON.parse(localStorage.getItem('movie_memory_deleted') || '[]');
        localStorage.setItem('movie_memory_deleted', JSON.stringify([...deleted, id]));
      } catch {}
      return true;
    }

    window.addEventListener('movie-memory:replace', event => {
      const incoming = Array.isArray(event.detail) ? event.detail : [];
      movies = incoming.map(normalizeMovie);
      storedMovies = JSON.stringify(movies);
      try {
        localStorage.setItem(STORAGE_KEY, storedMovies);
      } catch (error) {
        showToast('ซิงก์ข้อมูลสำเร็จ แต่พื้นที่เก็บข้อมูลในเครื่องไม่เพียงพอ');
      }
      if (document.readyState === 'loading') return;
      renderCollection();
      // The account sends fresh links to the ticket pictures.
      const inspected = movies.find(movie => movie.id === inspectingMovieId);
      if (inspected && $('inspectModal').open) renderWatchHistory(inspected);
    });

    // Another tab saved.
    window.addEventListener('storage', event => {
      if (event.key !== STORAGE_KEY) return;
      movies = loadMoviesFromStorage();
      storedMovies = JSON.stringify(movies);
      renderCollection();
    });

    function showToast(msg) {
      const toast = $('toast');
      toast.textContent = msg;
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 2600);
    }

    function formatDate(dateStr) {
      if (!dateStr) return ui('date.unspecified', 'ไม่ระบุวันที่');
      try {
        const d = new Date(dateStr + 'T12:00:00');
        const locale = window.MovieMemoryPreferences?.get().language === 'en' ? 'en-GB' : 'th-TH';
        return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
      } catch {
        return dateStr;
      }
    }

    function formatStars(rating) {
      const num = Math.min(5, Math.max(0, Math.round((Number(rating) || 0) * 2) / 2));
      const full = Math.floor(num);
      const half = num % 1 !== 0;
      return `${'★'.repeat(full)}${half ? '½' : ''}${'☆'.repeat(5 - Math.ceil(num))}`;
    }

    function movieWatchCount(movie) {
      return Math.max(1, Array.isArray(movie?.viewings) ? movie.viewings.length : 0);
    }

    function allViewings() {
      return movies.flatMap(movie => Array.isArray(movie.viewings) ? movie.viewings : []);
    }

    function normalizeCatalogTitle(value) {
      return safeText(value, 120).toLocaleLowerCase('th').replace(/[^\p{L}\p{N}]+/gu, '');
    }

    function alreadyInCollection(item, excludeMovieId = '') {
      const tmdbId = Number(item?.id || item?.tmdbId) || null;
      if (tmdbId && movies.some(movie => movie.id !== excludeMovieId && Number(movie.tmdbId) === tmdbId)) return true;
      const title = normalizeCatalogTitle(item?.title);
      const releaseYear = safeText(item?.release_date || item?.releaseDate, 10).slice(0, 4);
      return Boolean(title) && movies.some(movie => {
        if (movie.id === excludeMovieId) return false;
        if (normalizeCatalogTitle(movie.title) !== title) return false;
        const savedYear = safeText(movie.releaseDate, 10).slice(0, 4);
        return !releaseYear || !savedYear || releaseYear === savedYear;
      });
    }

    function getFilteredMovies() {
      const q = $('searchInput').value.trim().toLowerCase();
      const yr = $('yearFilter').value;
      const fmt = $('formatFilter').value;
      const sort = $('sortSelect').value;

      let list = movies.filter(m => {
        const viewingText = (Array.isArray(m.viewings) ? m.viewings : [])
          .flatMap(viewing => [viewing.cinema, viewing.seat, viewing.companion, viewing.memory, viewing.format]);
        const combinedText = [m.title, m.note, ...viewingText].join(' ').toLowerCase();
        const matchQuery = !q || combinedText.includes(q);
        const matchYear = yr === 'all' || (Array.isArray(m.viewings) ? m.viewings : []).some(viewing => (viewing.watchDate || '').startsWith(yr));
        const matchFormat = fmt === 'all' || (Array.isArray(m.viewings) ? m.viewings : []).some(viewing => (viewing.format || '').includes(fmt));
        return matchQuery && matchYear && matchFormat;
      });

      list.sort((a, b) => {
        if (sort === 'oldest') return (a.watchDate || '').localeCompare(b.watchDate || '');
        if (sort === 'release-newest') {
          if (!a.releaseDate) return 1;
          if (!b.releaseDate) return -1;
          return b.releaseDate.localeCompare(a.releaseDate);
        }
        if (sort === 'release-oldest') {
          if (!a.releaseDate) return 1;
          if (!b.releaseDate) return -1;
          return a.releaseDate.localeCompare(b.releaseDate);
        }
        if (sort === 'rating') return (Number(b.rating) || 0) - (Number(a.rating) || 0);
        if (sort === 'title') return (a.title || '').localeCompare(b.title || '', 'th');
        return (b.watchDate || '').localeCompare(a.watchDate || '');
      });

      return list;
    }

    function updateYearFilterOptions() {
      const yearFilter = $('yearFilter');
      const selectedYear = yearFilter.value;
      const years = [...new Set(allViewings().map(viewing => (viewing.watchDate || '').slice(0, 4)).filter(Boolean))].sort().reverse();
      
      const language = window.MovieMemoryPreferences?.get().language || 'th';
      yearFilter.innerHTML = `<option value="all">${ui('home.allYears', 'ทุกปี')}</option>` + years.map(y => `<option value="${y}">${language === 'en' ? y : Number(y) + 543}</option>`).join('');
      if (years.includes(selectedYear) || selectedYear === 'all') {
        yearFilter.value = selectedYear;
      }
    }

    function persistFilterSettings() {
      try {
        if (window.MovieMemoryPreferences?.get().rememberFilters === false) {
          localStorage.removeItem(FILTER_STORAGE_KEY);
          return;
        }
        localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify({
          search: $('searchInput').value,
          year: $('yearFilter').value,
          format: $('formatFilter').value,
          sort: $('sortSelect').value
        }));
      } catch {}
    }

    function restoreFilterSettings() {
      try {
        if (window.MovieMemoryPreferences?.get().rememberFilters === false) {
          resetFilterSettings();
          return;
        }
        const saved = JSON.parse(localStorage.getItem(FILTER_STORAGE_KEY) || '{}');
        const setIfAvailable = (element, value, fallback) => {
          const hasOption = [...element.options].some(option => option.value === value);
          element.value = hasOption ? value : fallback;
        };
        $('searchInput').value = typeof saved.search === 'string' ? saved.search.slice(0, 200) : '';
        setIfAvailable($('yearFilter'), saved.year, 'all');
        setIfAvailable($('formatFilter'), saved.format, 'all');
        setIfAvailable($('sortSelect'), saved.sort, 'newest');
      } catch {
        localStorage.removeItem(FILTER_STORAGE_KEY);
      }
    }

    function resetFilterSettings() {
      $('searchInput').value = '';
      $('yearFilter').value = 'all';
      $('formatFilter').value = 'all';
      $('sortSelect').value = 'newest';
      try {
        localStorage.removeItem(FILTER_STORAGE_KEY);
      } catch {}
      document.querySelector('.toolbar').classList.remove('filters-open');
      $('mobileFilterToggle').setAttribute('aria-expanded', 'false');
    }


    // Only actual saved movies appear here. The illustrated ticket does not create data.
    let featuredId = null;
    let lastMovies = [];
    function renderReel(offset = 0) {
      const newest = movies.reduce((a,b)=> !a || b.watchDate > a.watchDate ? b : a,null);
      if (!offset) {
        lastMovies = [...movies].sort((a,b)=>(b.watchDate||'').localeCompare(a.watchDate||'')).slice(0,5);
        featuredId = newest?.id;
      }
      const n = lastMovies.length;
      const i = n ? (Math.max(0,lastMovies.findIndex(m=>m.id===featuredId))+offset+n)%n : 0;
      const m = lastMovies[i];
      featuredId = m?.id;
      $('reelNav').hidden = n<2;
      $('filmPosition').textContent = n ? (i+1)+' / '+n : '';
      $('filmKicker').textContent = m ? ui('film.last','ดูล่าสุด') : 'MOVIE MEMORY';
      $('filmTitle').textContent = m ? m.title : ui('film.welcome','เรื่องแรกของคุณ');
      $('filmMeta').textContent = m ? [formatDate(m.watchDate),m.cinema || m.format,m.seat].filter(Boolean).join('  ·  ') : ui('film.intro','เก็บตั๋ว ให้ดาว แล้วเขียนถึงวันที่ไปดูหนัง');
      $('filmOpen').textContent = m ? ui('film.view','เปิดบันทึก')+'  ↗' : '＋ '+ui('film.first','บันทึกหนังเรื่องแรก');
      $('filmOpen').onclick = ()=>m ? openInspectDialog(m.id) : openAddDialog();
      $('filmStub').classList.toggle('is-blank', !m);
      const details = $('stubDetails');
      details.replaceChildren();
      if (m) {
        for (const [label,value] of [[ui('film.count','ครั้ง'),movieWatchCount(m)], [ui('film.rating','คะแนน'),m.rating ? m.rating+' / 5' : '—']]) {
          const cell = document.createElement('div');
          const small = document.createElement('small');
          small.textContent = label;
          cell.append(small, String(value)); details.append(cell);
        }
      } else {
        const mark = document.createElement('b');
        mark.textContent = 'ADMIT ONE';
        details.append(mark);
      }
    }

    function renderCollection() {
      if (currentRoute() === 'home') renderReel();
      for (const [id,mode] of [['viewGridBtn','grid'],['viewListBtn','list'],['viewTicketBtn','ticket']]) {
        $(id).setAttribute('aria-pressed',String(currentViewMode===mode));
      }
      document.querySelector('main.shell').classList.toggle('is-empty', !movies.length);
      const grid = $('collectionGrid');
      updateYearFilterOptions();
      const filtered = getFilteredMovies();
      const filtersActive = Boolean(
        $('searchInput').value.trim() ||
        $('yearFilter').value !== 'all' ||
        $('formatFilter').value !== 'all' ||
        $('sortSelect').value !== 'newest'
      );
      const advancedFilterCount = Number($('yearFilter').value !== 'all') +
        Number($('formatFilter').value !== 'all') +
        Number($('sortSelect').value !== 'newest');
      $('mobileFilterLabel').textContent = advancedFilterCount
        ? ui('collection.filterCount', `ตัวกรอง · ${advancedFilterCount}`, { count: advancedFilterCount })
        : ui('home.filter', 'ตัวกรอง');
      $('mobileFilterToggle').classList.toggle('active', advancedFilterCount > 0);

      $('resultSummary').textContent = movies.length
        ? filtersActive
          ? ui('collection.found', `พบ ${filtered.length} จาก ${movies.length} เรื่อง`, { shown: filtered.length, total: movies.length })
          : ui('collection.saved', `${movies.length} เรื่อง · เก็บไว้เป็นความทรงจำแล้ว`, { total: movies.length })
        : ui('collection.none', 'ยังไม่มีหนังในคอลเลกชัน');
      $('clearFiltersBtn').disabled = !filtersActive;

      grid.className = 'collection-grid';
      if (currentViewMode === 'list') grid.classList.add('list-view');
      if (currentViewMode === 'ticket') grid.classList.add('ticket-view');

      $('viewGridBtn').classList.toggle('active', currentViewMode === 'grid');
      $('viewListBtn').classList.toggle('active', currentViewMode === 'list');
      $('viewTicketBtn').classList.toggle('active', currentViewMode === 'ticket');

      if (filtered.length === 0) {
        grid.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></svg></div>
            <h3>${movies.length ? ui('collection.search.none', 'ไม่พบหนังที่ค้นหา') : ui('collection.empty.title', 'ยังไม่มีความทรงจำภาพยนตร์')}</h3>
            <p>${movies.length ? ui('collection.search.copy', 'ลองเปลี่ยนคำค้นหา หรือล้างตัวกรองเพื่อดูหนังทั้งหมด') : ui('collection.empty.copy', 'เริ่มบันทึกหนังเรื่องแรก แล้วค่อย ๆ สร้างคอลเลกชันความทรงจำของคุณ')}</p>
            <button class="btn btn-primary" type="button" data-empty-action="${movies.length ? 'clear' : 'add'}">${movies.length ? ui('collection.search.clear', 'ล้างตัวกรอง') : ui('collection.empty.add', '✨ ＋ เพิ่มหนังเรื่องแรก')}</button>
          </div>
        `;
        return;
      }

      if (currentViewMode === 'ticket') {
        grid.innerHTML = filtered.map(m => {
          const displayImg = visibleImage(m.ticketImg) || m.posterImg || '';
          return `
            <div class="ticket-stub-card" onclick="openInspectDialog('${m.id}')" role="link" tabindex="0" data-movie-id="${m.id}" aria-label="${ui('film.open','เปิดรายละเอียด')} ${escapeHtml(m.title)}">
              <div class="ticket-stub-top">
                <span class="ticket-cinema-badge">${escapeHtml(m.cinema || m.format || 'CINEMA')}</span>
                <span style="font-size:11px; color:var(--gold); font-weight:700">${ui('film.watches', 'ดู '+movieWatchCount(m)+' ครั้ง',{count:movieWatchCount(m)})}</span>
              </div>
              <div class="ticket-stub-body">
                <div class="ticket-thumb">
                  ${displayImg ? `<img src="${escapeHtml(displayImg)}" class="vertical-aspect" alt="${escapeHtml(m.title)}" loading="lazy" decoding="async">` : `<div style="width:100%;height:100%;display:grid;place-items:center;font-size:28px"><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4M7 12h10"/></svg></div>`}
                </div>
                <div class="ticket-info">
                  <div class="ticket-title">${escapeHtml(m.title || 'ไม่มีชื่อ')}</div>
                  <div class="ticket-details">
                    <span>SEAT: ${escapeHtml(m.seat || '-')}</span>
                    <span>WITH: ${escapeHtml(m.companion || '-')}</span>
                  </div>
                  <div style="color:var(--gold); font-size:13px">${formatStars(m.rating)}</div>
                  <div class="ticket-barcode"></div>
                </div>
              </div>
            </div>
          `;
        }).join('');
      } else {
        grid.innerHTML = filtered.map(m => {
          const displayImg = m.posterImg || visibleImage(m.ticketImg);
          return `
            <div class="movie-card" onclick="openInspectDialog('${m.id}')" role="link" tabindex="0" data-movie-id="${m.id}" aria-label="${ui('film.open','เปิดรายละเอียด')} ${escapeHtml(m.title)}">
              <div class="poster-bg">
                ${displayImg ? `<img src="${escapeHtml(displayImg)}" alt="${escapeHtml(m.title)}" loading="lazy" decoding="async">` : `<div class="no-poster-fill" aria-hidden="true"></div>`}
                <div class="poster-overlay"></div>
              </div>
              <div class="card-header">
                <span class="badge-format">${escapeHtml(m.format || 'โรงภาพยนตร์')}</span>
                <span class="badge-watch-count">${ui('film.watches', 'ดู '+movieWatchCount(m)+' ครั้ง',{count:movieWatchCount(m)})}</span>
                ${m.releaseDate ? `<span class="badge-release">ฉาย ${escapeHtml(m.releaseDate.slice(0, 4))}</span>` : ''}
              </div>
              <div class="card-content">
                <div class="watch-date-chip">${escapeHtml(formatDate(m.watchDate))}</div>
                <h3>${escapeHtml(m.title || 'ไม่มีชื่อหนัง')}</h3>
                <div class="card-meta-pills">
                  ${m.cinema ? `<span class="meta-pill">${escapeHtml(m.cinema)}</span>` : ''}
                  ${m.seat ? `<span class="meta-pill">${escapeHtml(m.seat)}</span>` : ''}
                  ${m.companion ? `<span class="meta-pill">${escapeHtml(m.companion)}</span>` : ''}
                </div>
                <div class="card-stars">${formatStars(m.rating)}</div>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    function escapeHtml(str) {
      if (!str) return '';
      return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // Dialog & Wizard Controls
    function openAddDialog(asRoute = false) {
      if (!IS_FILE_MODE && !asRoute && currentRoute() !== 'add') {
        window.location.href = `${APP_ROUTES}/add/`;
        return;
      }
      resetForm();
      $('modalHeaderTitle').textContent = ui('film.add','เพิ่มหนัง');
      $('deleteEntryBtn').style.display = 'none';
      $('saveMovieBtn').textContent = ui('film.save','บันทึก');
      $('wizardStepsBar').style.display = 'flex';
      switchWizardStep(1);
      openAsPage($('addEditModal'));
    }

    function closeAddDialog() {
      const editingId = $('formMovieId').value;
      if (IS_FILE_MODE) {
        closeLocalPage($('addEditModal'));
        if (editingId && movies.some(movie => movie.id === editingId)) openInspectDialog(editingId, true);
      } else if (currentRoute() === 'add') {
        if (editingId && movies.some(movie => movie.id === editingId)) {
          window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(editingId)}`;
        } else {
          goHome();
        }
      } else {
        $('addEditModal').close();
      }
    }

    function setFormImagePreview(value, hiddenInputId, previewImgId, overlayId, selectedCopy, emptyCopy) {
      const stored = safeTicket(value);
      const safeValue = visibleImage(stored);
      $(hiddenInputId).value = stored;
      const preview = $(previewImgId);
      const overlay = $(overlayId);
      if (safeValue) {
        preview.src = safeValue;
        preview.style.display = 'block';
        overlay.style.display = 'block';
        overlay.innerHTML = selectedCopy;
      } else {
        preview.removeAttribute('src');
        preview.style.display = 'none';
        overlay.style.display = 'block';
        overlay.innerHTML = emptyCopy;
      }
    }

    function openEditMovieDialog(movieId = inspectingMovieId, asRoute = false) {
      const movie = movies.find(item => item.id === movieId);
      if (!movie) {
        if (asRoute) goHome();
        return;
      }
      if (!IS_FILE_MODE && !asRoute) {
        window.location.href = `${APP_ROUTES}/add/?edit=${encodeURIComponent(movie.id)}`;
        return;
      }

      if ($('inspectModal').open) $('inspectModal').close();
      inspectingMovieId = movie.id;
      resetForm();

      const viewing = latestViewing(movie) || normalizeViewing({}, movie);
      $('formMovieId').value = movie.id;
      $('formViewingId').value = viewing.id || '';
      $('formTmdbId').value = movie.tmdbId || '';
      $('formReleaseDate').value = movie.releaseDate || '';
      $('formTitleInput').value = movie.title || '';
      $('formWatchDateInput').value = viewing.watchDate || movie.watchDate || new Date().toISOString().split('T')[0];
      $('formFormatInput').value = viewing.format || movie.format || 'โรงภาพยนตร์';
      $('formCinemaInput').value = viewing.cinema || '';
      $('formSeatInput').value = viewing.seat || '';
      $('formCompanionInput').value = viewing.companion || '';
      $('formViewingNoteInput').value = viewing.memory || '';
      $('formRatingVal').value = movie.rating || 0;
      $('formNoteInput').value = movie.note || '';

      setFormImagePreview(
        movie.posterImg,
        'formPosterData',
        'posterPreviewImg',
        'posterOverlayInfo',
        '🎬<br><strong>โปสเตอร์ปัจจุบัน</strong><br><small style="color:var(--gold)">🔍 คลิกเพื่อเปลี่ยนโปสเตอร์</small>',
        '🎬<br><strong>เลือกโปสเตอร์หนัง</strong><br><small style="color:var(--gold)">🔍 ค้นหาและเลือกจากรายชื่อหนัง</small>'
      );
      setFormImagePreview(
        viewing.ticketImg,
        'formTicketData',
        'ticketPreviewImg',
        'ticketOverlayInfo',
        '🎟️<br><strong>รูปปัจจุบัน</strong><br><small style="color:var(--gold)">คลิกเพื่อเปลี่ยนรูป</small>',
        '🎟️<br><strong>อัปโหลดตั๋วหนัง</strong><br><small style="color:var(--muted)">คลิกเพื่อเพิ่มรูปถ่ายตั๋วจริง</small>'
      );

      $('selectedFilmTitleTxt').textContent = `🎬 ${movie.title || 'ไม่มีชื่อ'}`;
      $('selectedFilmSubTxt').textContent = movie.releaseDate ? `ปีฉาย: ${movie.releaseDate.slice(0, 4)}` : 'แก้ไขข้อมูลหนังและการดูล่าสุด';
      $('selectedFilmBanner').style.display = 'block';
      $('modalHeaderTitle').textContent = 'แก้ไขข้อมูลหนัง';
      $('deleteEntryBtn').style.display = '';
      $('saveMovieBtn').textContent = '✓ บันทึกการแก้ไข';
      $('wizardStepsBar').style.display = 'none';
      updateRatingStarsUI(movie.rating || 0);
      switchWizardStep(3);
      openAsPage($('addEditModal'));
    }

    function switchWizardStep(stepNum, skipCatalogFetch = false) {
      $('changeMethod').hidden = stepNum !== 3 || Boolean($('formMovieId').value);
      $('wizardStepsBar').dataset.step = String(stepNum);
      [1,2,3].forEach(i => $('stepIndicator'+i).setAttribute('aria-current', i===stepNum ? 'step' : 'false'));
      $('wizardStep1').style.display = stepNum === 1 ? 'grid' : 'none';
      $('wizardStep2').style.display = stepNum === 2 ? 'block' : 'none';
      $('movieForm').style.display = stepNum === 3 ? 'flex' : 'none';

      $('stepIndicator1').className = `wizard-step ${stepNum === 1 ? 'active' : stepNum > 1 ? 'done' : ''}`;
      $('stepIndicator2').className = `wizard-step ${stepNum === 2 ? 'active' : stepNum > 2 ? 'done' : ''}`;
      $('stepIndicator3').className = `wizard-step ${stepNum === 3 ? 'active' : ''}`;

      if (stepNum === 2 && !skipCatalogFetch) {
        fetchCatalogMovies(1, true);
      }
    }

    // Fetch movie catalog & search recommendations
    async function fetchCatalogMovies(page = 1, reset = false) {
      if (isCatalogLoading) return;
      isCatalogLoading = true;
      catalogPage = page;
      
      const query = $('catalogSearchInput').value.trim();
      catalogQuery = query;

      const listGrid = $('catalogResultsList');
      if (reset) {
        listGrid.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:40px; color:var(--muted)">กำลังโหลดรายชื่อหนัง...</div>';
      }

      $('catalogSectionLabel').textContent = query ? `🔍 ผลการค้นหา "${query}"` : '🔥 รายชื่อหนังแนะนำ';

      try {
        let url = `${BASE_URL}/movie/popular?api_key=${API_KEY}&language=th-TH&page=${page}`;
        if (query) {
          url = `${BASE_URL}/search/movie?api_key=${API_KEY}&language=th-TH&query=${encodeURIComponent(query)}&page=${page}`;
        }

        const res = await fetch(url);
        const data = await res.json();
        const editingMovieId = $('formMovieId').value;
        const results = (data.results || []).filter(item => !alreadyInCollection(item, editingMovieId));

        if (reset) catalogMoviesList = [];
        const knownCatalogIds = new Set(catalogMoviesList.map(item => item.id));
        catalogMoviesList = [...catalogMoviesList, ...results.filter(item => !knownCatalogIds.has(item.id))];

        if (catalogMoviesList.length === 0) {
          listGrid.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:40px; color:var(--muted)">
            ${query ? 'ไม่พบหนังเรื่องใหม่ หนังที่อยู่ในคอลเลกชันแล้วจะไม่แสดงที่นี่' : 'หนังในหน้านี้อยู่ในคอลเลกชันแล้ว ลองโหลดรายการเพิ่ม'}
          </div>`;
          isCatalogLoading = false;
          return;
        }

        listGrid.innerHTML = catalogMoviesList.map(item => {
          const poster = item.poster_path ? `${IMG_URL}${item.poster_path}` : '';
          const yr = item.release_date ? item.release_date.slice(0, 4) : '';
          return `
            <button class="catalog-item-card" type="button" data-tmdb-id="${item.id}" onclick="selectCatalogMovie(${item.id})">
              <div class="catalog-poster-thumb">
                ${poster ? `<img src="${poster}" class="vertical-aspect" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async">` : `<div style="width:100%;height:100%;display:grid;place-items:center;color:var(--muted);font-size:24px">🎬</div>`}
              </div>
              <div class="catalog-item-info">
                <strong>${escapeHtml(item.title)}</strong>
                <span>${yr ? `ปี ${yr}` : 'ภาพยนตร์'}</span>
              </div>
            </button>
          `;
        }).join('');

        if (data.page < data.total_pages) {
          const loadMoreDiv = document.createElement('div');
          loadMoreDiv.className = 'load-more-btn-wrap';
          loadMoreDiv.style.cssText = 'grid-column: 1 / -1; text-align: center; margin-top: 10px;';
          loadMoreDiv.innerHTML = `<button class="btn btn-ghost" type="button" onclick="fetchCatalogMovies(${page + 1}, false)">โหลดรายชื่อหนังเพิ่ม ＋</button>`;
          listGrid.appendChild(loadMoreDiv);
        }

      } catch (err) {
        if (reset) {
          listGrid.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:40px; color:var(--muted)">ไม่สามารถโหลดข้อมูลรายชื่อหนังได้ กรุณาลองใหม่อีกครั้ง</div>';
        }
      } finally {
        isCatalogLoading = false;
      }
    }

    function findCollectionMovieForCatalogItem(item) {
      const tmdbId = Number(item?.id || item?.tmdbId) || null;
      const title = normalizeCatalogTitle(item?.title || item?.original_title);
      return movies.find(movie => {
        if (tmdbId && Number(movie.tmdbId) === tmdbId) return true;
        return Boolean(title) && normalizeCatalogTitle(movie.title) === title;
      }) || null;
    }

    function applyCatalogMovieToForm(selected, { allowExisting = false, fromTicket = false } = {}) {
      if (!selected) return null;
      const currentMovieId = $('formMovieId').value;
      const duplicate = findCollectionMovieForCatalogItem(selected);
      if (duplicate && duplicate.id !== currentMovieId && !allowExisting) {
        showToast('หนังเรื่องนี้อยู่ในคอลเลกชันแล้ว กด “ดูอีกครั้ง” จากหน้ารายละเอียดได้เลย');
        return null;
      }

      const isNewViewing = Boolean(fromTicket && duplicate && duplicate.id !== currentMovieId);
      if (isNewViewing) {
        $('formMovieId').value = duplicate.id;
        $('formViewingId').value = '';
        $('formRatingVal').value = duplicate.rating || 0;
        $('formNoteInput').value = duplicate.note || '';
        updateRatingStarsUI(duplicate.rating || 0);
      }

      const title = isNewViewing ? duplicate.title : (selected.title || selected.original_title || '');
      const releaseDate = isNewViewing
        ? (duplicate.releaseDate || selected.release_date || '')
        : (selected.release_date || '');
      const tmdbId = Number(selected.id) || duplicate?.tmdbId || null;
      const poster = isNewViewing && duplicate.posterImg
        ? duplicate.posterImg
        : selected.poster_path
          ? `${IMG_URL}${selected.poster_path}`
          : '';

      $('formTmdbId').value = tmdbId || '';
      $('formTitleInput').value = title;
      $('formReleaseDate').value = releaseDate;
      if (poster) {
        setFormImagePreview(
          poster,
          'formPosterData',
          'posterPreviewImg',
          'posterOverlayInfo',
          '🎬<br><strong>เลือกโปสเตอร์นี้แล้ว</strong><br><small style="color:var(--gold)">🔍 คลิกเพื่อเปลี่ยนเรื่อง</small>',
          '🎬<br><strong>เลือกโปสเตอร์หนัง</strong><br><small style="color:var(--gold)">🔍 ค้นหาและเลือกจากรายชื่อหนัง</small>'
        );
      }

      $('selectedFilmTitleTxt').textContent = `🎬 ${title || 'ตรวจสอบชื่อภาพยนตร์'}`;
      $('selectedFilmSubTxt').textContent = isNewViewing
        ? `มีในคอลเลกชันแล้ว · กำลังเพิ่มการดูครั้งที่ ${movieWatchCount(duplicate) + 1}`
        : releaseDate
          ? `ปีฉาย: ${releaseDate.slice(0, 4)}`
          : fromTicket
            ? 'พบหนังจากข้อมูลบนตั๋ว'
            : '';
      $('selectedFilmBanner').style.display = 'block';

      if (isNewViewing) {
        $('modalHeaderTitle').textContent = 'เพิ่มการดูจากตั๋วหนัง';
        $('saveMovieBtn').textContent = '＋ บันทึกการดูครั้งใหม่';
      }
      return { duplicate, isNewViewing };
    }

    function selectCatalogMovie(movieId) {
      const selected = catalogMoviesList.find(movie => movie.id === movieId);
      if (!applyCatalogMovieToForm(selected)) return;
      switchWizardStep(3);
    }

    function setTicketAnalysisStatus(state = 'idle', title = '', description = '') {
      const panel = $('ticketAnalysisPanel');
      if (!panel) return;
      if (state === 'idle') {
        panel.hidden = true;
        panel.className = 'ticket-analysis-panel form-col-full';
        $('retryTicketAnalysisBtn').hidden = true;
        return;
      }

      const icons = { loading: '✦', success: '✓', warning: '!', error: '!' };
      panel.hidden = false;
      panel.className = `ticket-analysis-panel form-col-full is-${state}`;
      $('ticketAnalysisIcon').textContent = icons[state] || '✦';
      $('ticketAnalysisTitle').textContent = title;
      $('ticketAnalysisDescription').textContent = description;
      $('retryTicketAnalysisBtn').hidden = state === 'loading' || state === 'success';
    }

    function ticketMovieMatchScore(movie, ticket) {
      return window.MovieMemoryTicketResolver?.scoreMovie(movie, ticket).score || 0;
    }

    async function findTicketMovie(ticket, signal) {
      const resolver = window.MovieMemoryTicketResolver;
      if (!resolver) return null;
      const queries = resolver.buildSearchQueries(ticket);
      const resultMap = new Map();

      for (const query of queries) {
        const response = await fetch(
          `${BASE_URL}/search/movie?api_key=${API_KEY}&language=th-TH&include_adult=false&query=${encodeURIComponent(query)}&page=1`,
          { signal }
        );
        if (!response.ok) continue;
        const payload = await response.json();
        (payload.results || []).slice(0, 10).forEach((movie, searchRank) => {
          const existing = resultMap.get(movie.id);
          if (existing) {
            existing._ticketSearchRank = Math.min(existing._ticketSearchRank, searchRank);
            existing._ticketAlternativeTitles = [...new Set([
              ...(existing._ticketAlternativeTitles || []),
              movie.title,
              movie.original_title
            ].filter(Boolean))];
          } else {
            resultMap.set(movie.id, {
              ...movie,
              _ticketSearchRank: searchRank,
              _ticketAlternativeTitles: [movie.title, movie.original_title].filter(Boolean)
            });
          }
        });
        const currentBest = resolver.selectBestMovie([...resultMap.values()], ticket);
        if (currentBest?.titleScore >= 146) break;
      }

      const results = [...resultMap.values()];
      const enrichmentCandidates = resolver.rankMovies(results, ticket).slice(0, 5);
      await Promise.all(enrichmentCandidates.map(async ({ movie }) => {
        try {
          const response = await fetch(
            `${BASE_URL}/movie/${encodeURIComponent(movie.id)}/alternative_titles?api_key=${API_KEY}`,
            { signal }
          );
          if (!response.ok) return;
          const payload = await response.json();
          movie._ticketAlternativeTitles = [...new Set([
            ...(movie._ticketAlternativeTitles || []),
            ...(payload.titles || []).map(item => safeText(item?.title, 140)).filter(Boolean)
          ])];
        } catch (error) {
          if (error?.name === 'AbortError') throw error;
        }
      }));

      return resolver.selectBestMovie(results, ticket);
    }

    function applyTicketDetails(ticket, { includeTitle = false } = {}) {
      const detectedTitle = ticket.title || ticket.originalTitle;
      if (includeTitle && detectedTitle) $('formTitleInput').value = detectedTitle;
      if (ticket.watchDate) $('formWatchDateInput').value = ticket.watchDate;
      $('formFormatInput').value = 'โรงภาพยนตร์';
      if (ticket.cinema) $('formCinemaInput').value = ticket.cinema;

      const screeningDetails = [
        ticket.screen ? `โรง ${ticket.screen.replace(/^(?:โรง|cinema|screen|theatre)\s*/i, '')}` : '',
        ticket.seat ? `ที่นั่ง ${ticket.seat.replace(/^(?:ที่นั่ง|seat)\s*/i, '')}` : '',
        ticket.showtime ? `รอบ ${ticket.showtime}` : ''
      ].filter(Boolean);
      if (screeningDetails.length) $('formSeatInput').value = screeningDetails.join(' · ').slice(0, 50);
    }

    function ticketAnalysisErrorCopy(code) {
      if (code === 'TICKET_ANALYZER_NOT_CONFIGURED') {
        return ['ยังไม่ได้เปิดตัวอ่านตั๋ว', 'เพิ่ม OPENROUTER_API_KEY ใน Environment Variables แล้วลองใหม่ ภาพตั๋วยังถูกเก็บไว้ในแบบฟอร์มแล้ว'];
      }
      if (code === 'TICKET_ANALYZER_AUTH_FAILED') {
        return ['ตัวอ่านตั๋วยังเชื่อมต่อไม่ได้', 'ตรวจสอบ OPENROUTER_API_KEY ใน Environment Variables แล้วกด “ลองอ่านอีกครั้ง”'];
      }
      if (code === 'TICKET_ANALYZER_BUSY') {
        return ['ตัวอ่านตั๋วกำลังมีผู้ใช้งานมาก', 'รอสักครู่แล้วกด “ลองอ่านอีกครั้ง” หรือกรอกข้อมูลเองได้เลย'];
      }
      if (code === 'TICKET_IMAGE_TOO_LARGE') {
        return ['รูปตั๋วมีขนาดใหญ่เกินไป', 'ลองถ่ายใหม่ให้เห็นเฉพาะตั๋ว หรือเลือกรูปที่มีขนาดเล็กลง'];
      }
      if (code === 'FILE_MODE_UNAVAILABLE') {
        return ['เปิดรูปตั๋วแล้ว แต่ยังอ่านอัตโนมัติไม่ได้', 'การอ่านตั๋วใช้ได้เมื่อเปิด Movie Memory ผ่านเว็บไซต์หรือ localhost ภาพนี้ยังบันทึกได้ตามปกติ'];
      }
      return ['อ่านข้อมูลบนตั๋วยังไม่สำเร็จ', 'ภาพตั๋วถูกเพิ่มแล้ว คุณกรอกข้อมูลเองหรือกด “ลองอ่านอีกครั้ง” ได้'];
    }

    async function analyzeAndApplyTicket(imageDataUrl) {
      if (!imageDataUrl) return;
      latestTicketAnalysisImage = imageDataUrl;
      if (IS_FILE_MODE) {
        const [title, description] = ticketAnalysisErrorCopy('FILE_MODE_UNAVAILABLE');
        setTicketAnalysisStatus('warning', title, description);
        return;
      }

      ticketAnalysisController?.abort();
      const controller = new AbortController();
      ticketAnalysisController = controller;
      $('saveMovieBtn').disabled = true;
      setTicketAnalysisStatus(
        'loading',
        'กำลังอ่านข้อมูลบนตั๋ว…',
        'ระบบกำลังค้นหาชื่อหนัง วันที่ โรงภาพยนตร์ โรงและที่นั่ง'
      );

      try {
        const response = await fetch('/api/analyze-movie-ticket', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: imageDataUrl }),
          signal: controller.signal
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || 'TICKET_ANALYSIS_UNAVAILABLE');
        const ticket = payload.result || {};
        if (!ticket.isMovieTicket) {
          setTicketAnalysisStatus(
            'warning',
            'ยังไม่พบข้อมูลตั๋วหนังในภาพนี้',
            'ลองถ่ายให้ตั๋วเต็มภาพและตัวหนังสือชัดขึ้น ภาพเดิมยังถูกเพิ่มไว้แล้ว'
          );
          return;
        }

        applyTicketDetails(ticket, { includeTitle: false });
        const detectedTitle = ticket.title || ticket.originalTitle;
        if (!detectedTitle) {
          setTicketAnalysisStatus(
            'warning',
            'อ่านรายละเอียดบางส่วนได้แล้ว',
            'ยังอ่านชื่อหนังไม่ชัด กรุณาใส่ชื่อหนังเองก่อนบันทึก'
          );
          $('formTitleInput').focus();
          return;
        }

        setTicketAnalysisStatus(
          'loading',
          `อ่านข้อความบนตั๋วได้ว่า “${detectedTitle}”`,
          'กำลังตรวจชื่อจริง ชื่อทางเลือก ปีฉาย และโปสเตอร์กับ TMDB…'
        );
        const matchedMovieResult = await findTicketMovie(ticket, controller.signal);
        if (matchedMovieResult) {
          const matchedMovie = matchedMovieResult.movie;
          if (!catalogMoviesList.some(movie => movie.id === matchedMovie.id)) catalogMoviesList.push(matchedMovie);
          const applied = applyCatalogMovieToForm(matchedMovie, { allowExisting: true, fromTicket: true });
          applyTicketDetails(ticket, { includeTitle: false });
          const verifiedTitle = matchedMovie.title || matchedMovie.original_title;
          setTicketAnalysisStatus(
            'success',
            applied?.isNewViewing ? 'พบหนังเดิมและเตรียมเพิ่มการดูครั้งใหม่แล้ว' : 'อ่านตั๋วและยืนยันชื่อหนังแล้ว',
            `ยืนยันจาก TMDB ว่าเป็น “${verifiedTitle}” ตรวจสอบข้อมูลด้านล่างแล้วกดบันทึกได้เลย`
          );
        } else {
          $('formTmdbId').value = '';
          $('formTitleInput').value = '';
          $('formReleaseDate').value = '';
          $('selectedFilmTitleTxt').textContent = `🎟️ ข้อความบนตั๋ว: ${detectedTitle}`;
          $('selectedFilmSubTxt').textContent = 'ยังไม่ใส่เป็นชื่อหนัง เพราะผลค้นหายังไม่มั่นใจ';
          $('selectedFilmBanner').style.display = 'block';
          setTicketAnalysisStatus(
            'warning',
            'ยังยืนยันชื่อหนังจริงไม่ได้',
            'ระบบจะไม่เดาชื่อให้ผิด กรุณากดช่องโปสเตอร์แล้วเลือกหนังจากผลค้นหา TMDB'
          );
        }
      } catch (error) {
        if (error?.name === 'AbortError') return;
        const [title, description] = ticketAnalysisErrorCopy(error?.message);
        setTicketAnalysisStatus('error', title, description);
      } finally {
        if (ticketAnalysisController === controller) {
          ticketAnalysisController = null;
          $('saveMovieBtn').disabled = false;
        }
      }
    }

    async function loadSuggestedMovie(movieId) {
      const tmdbId = Number(movieId);
      if (!tmdbId) return;
      $('modalHeaderTitle').textContent = 'เตรียมหนังที่แนะนำ';
      $('catalogSectionLabel').textContent = '✦ กำลังโหลดข้อมูลหนังที่เลือก…';
      $('catalogResultsList').innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:40px; color:var(--muted)">กำลังเตรียมโปสเตอร์และข้อมูลภาพยนตร์…</div>';
      switchWizardStep(2, true);
      try {
        const response = await fetch(`${BASE_URL}/movie/${tmdbId}?api_key=${API_KEY}&language=th-TH`);
        if (!response.ok) throw new Error('MOVIE_LOAD_FAILED');
        const movie = await response.json();
        const duplicate = movies.find(item =>
          Number(item.tmdbId) === tmdbId
          || normalizeCatalogTitle(item.title) === normalizeCatalogTitle(movie.title)
        );
        if (duplicate) {
          showToast('หนังเรื่องนี้อยู่ในคอลเลกชันแล้ว');
          if (!IS_FILE_MODE) {
            window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(duplicate.id)}`;
          } else {
            closeLocalPage($('addEditModal'));
            openInspectDialog(duplicate.id, true);
          }
          return;
        }
        catalogMoviesList = [movie];
        $('modalHeaderTitle').textContent = 'เพิ่มความทรงจำหนังใหม่';
        selectCatalogMovie(tmdbId);
      } catch {
        $('modalHeaderTitle').textContent = 'เพิ่มความทรงจำหนังใหม่';
        $('catalogSectionLabel').textContent = 'ค้นหาหนังเรื่องอื่น';
        $('catalogResultsList').innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:40px; color:var(--muted)">โหลดหนังที่แนะนำไม่สำเร็จ<br><small>ค้นหาชื่อหนังจากช่องด้านบนได้เลย</small></div>';
        showToast('โหลดข้อมูลหนังที่แนะนำไม่สำเร็จ');
      }
    }

    function resetForm() {
      ticketAnalysisController?.abort();
      ticketAnalysisController = null;
      latestTicketAnalysisImage = '';
      $('formMovieId').value = '';
      $('formViewingId').value = '';
      $('formTmdbId').value = '';
      $('formReleaseDate').value = '';
      $('formPosterData').value = '';
      $('formTicketData').value = '';
      $('formTitleInput').value = '';
      const today = new Date();
      $('formWatchDateInput').value = new Date(today - today.getTimezoneOffset()*60000).toISOString().slice(0,10);
      $('formFormatInput').value = 'โรงภาพยนตร์';
      $('formCinemaInput').value = '';
      $('formSeatInput').value = '';
      $('formCompanionInput').value = '';
      $('formViewingNoteInput').value = '';
      $('formNoteInput').value = '';
      $('formRatingVal').value = '0';

      $('posterPreviewImg').src = '';
      $('posterPreviewImg').style.display = 'none';
      $('posterOverlayInfo').style.display = 'block';
      $('posterOverlayInfo').innerHTML = '🎬<br><strong>เลือกโปสเตอร์หนัง</strong><br><small style="color:var(--gold)">🔍 ค้นหาและเลือกจากรายชื่อหนัง</small>';

      $('ticketPreviewImg').src = '';
      $('ticketPreviewImg').style.display = 'none';
      $('ticketOverlayInfo').style.display = 'block';
      $('ticketOverlayInfo').innerHTML = '🎟️<br><strong>อัปโหลดตั๋วหนัง</strong><br><small style="color:var(--muted)">คลิกเพื่อเพิ่มรูปถ่ายตั๋วจริง</small>';
      $('ticketFileInput').value = '';

      $('selectedFilmBanner').style.display = 'none';
      $('saveMovieBtn').disabled = false;
      setTicketAnalysisStatus('idle');
      updateRatingStarsUI(0);
    }

    function updateRatingStarsUI(rating) {
      const value = Math.min(5, Math.max(0, Math.round((Number(rating) || 0) * 2) / 2));
      const btns = document.querySelectorAll('#ratingPicker .star-btn');
      btns.forEach((btn, idx) => {
        const star = idx + 1;
        const isFull = value >= star;
        const isHalf = value === star - 0.5;
        btn.classList.toggle('active', isFull);
        btn.classList.toggle('half', isHalf);
        btn.textContent = isFull || isHalf ? '★' : '☆';
        btn.setAttribute('aria-pressed', String(isFull || isHalf));
      });
      $('ratingValueLabel').textContent = `${value} / 5`;
    }

    function updateReviewRatingStarsUI(rating) {
      const value = Math.min(5, Math.max(0, Math.round((Number(rating) || 0) * 2) / 2));
      document.querySelectorAll('#reviewRatingPicker .star-btn').forEach((btn, idx) => {
        const star = idx + 1;
        const isFull = value >= star;
        const isHalf = value === star - 0.5;
        btn.classList.toggle('active', isFull);
        btn.classList.toggle('half', isHalf);
        btn.textContent = isFull || isHalf ? '★' : '☆';
        btn.setAttribute('aria-pressed', String(isFull || isHalf));
      });
      $('reviewRatingValueLabel').textContent = `${value} / 5`;
    }

    function syncLatestViewingFields(movie) {
      const latest = latestViewing(movie);
      if (!latest) return movie;
      movie.watchDate = latest.watchDate;
      movie.format = latest.format;
      movie.cinema = latest.cinema;
      movie.seat = latest.seat;
      movie.companion = latest.companion;
      movie.ticketImg = latest.ticketImg;
      return movie;
    }

    // Direct Save Function triggered by Save Button at Bottom
    function executeSaveMovie() {
      let title = $('formTitleInput').value.trim();
      if (!title) {
        $('formTitleInput').focus();
        $('formTitleInput').reportValidity();
        showToast('กรุณาใส่ชื่อภาพยนตร์');
        return;
      }

      const id = $('formMovieId').value || ('m_' + Date.now());
      const tmdbId = Number($('formTmdbId').value) || null;
      const releaseDate = $('formReleaseDate').value;
      const watchDate = $('formWatchDateInput').value || new Date().toISOString().split('T')[0];
      const format = $('formFormatInput').value;
      const cinema = $('formCinemaInput').value.trim();
      const seat = $('formSeatInput').value.trim();
      const companion = $('formCompanionInput').value.trim();
      const rating = Math.min(5, Math.max(0, Math.round((Number($('formRatingVal').value) || 0) * 2) / 2));
      const note = $('formNoteInput').value.trim();
      const viewingMemory = $('formViewingNoteInput').value.trim();
      const posterImg = $('formPosterData').value;
      const ticketImg = $('formTicketData').value;
      const duplicate = movies.find(movie => {
        if (tmdbId && Number(movie.tmdbId) === tmdbId) return true;
        return normalizeCatalogTitle(movie.title) === normalizeCatalogTitle(title)
          && (!releaseDate || !movie.releaseDate || movie.releaseDate.slice(0, 4) === releaseDate.slice(0, 4));
      });
      if (duplicate && duplicate.id !== id) {
        showToast('หนังเรื่องนี้มีอยู่แล้ว กด “ดูอีกครั้ง” จากหน้ารายละเอียด');
        return;
      }

      const existingIndex = movies.findIndex(m => m.id === id);
      const existing = existingIndex >= 0 ? movies[existingIndex] : null;
      const now = new Date().toISOString();
      const requestedViewingId = $('formViewingId').value;
      const existingViewing = existing && requestedViewingId
        ? (existing.viewings || []).find(item => item.id === requestedViewingId) || latestViewing(existing)
        : null;
      const viewing = normalizeViewing({
        ...existingViewing,
        id: existingViewing?.id || requestedViewingId || `v_${Date.now()}`,
        watchDate,
        format,
        cinema,
        seat,
        companion,
        memory: viewingMemory,
        ticketImg,
        createdAt: existingViewing?.createdAt || now
      });

      if (existingIndex >= 0) {
        const currentViewings = Array.isArray(existing.viewings) ? existing.viewings : [];
        const updatedViewings = currentViewings.some(item => item.id === viewing.id)
          ? currentViewings.map(item => item.id === viewing.id ? viewing : item)
          : [...currentViewings, viewing];
        const updatedMovie = {
          ...existing,
          tmdbId,
          title,
          releaseDate,
          rating,
          note,
          posterImg,
          viewings: updatedViewings,
          updatedAt: now
        };
        movies[existingIndex] = syncLatestViewingFields(updatedMovie);
      } else {
        movies.unshift({
          id,
          tmdbId,
          title,
          watchDate,
          releaseDate,
          format,
          cinema,
          seat,
          companion,
          rating,
          note,
          posterImg,
          ticketImg,
          viewings: [viewing],
          updatedAt: now
        });
      }

      if (!saveMoviesToStorage()) return;
      renderCollection();
      const wasEditing = existingIndex >= 0;
      const wasAddingViewing = wasEditing && !requestedViewingId;
      const message = wasAddingViewing
        ? '＋ เพิ่มการดูครั้งใหม่พร้อมรูปตั๋วแล้ว'
        : wasEditing
          ? '✓ แก้ไขข้อมูลหนังเรียบร้อยแล้ว'
          : ui('film.saved','บันทึกหนังแล้ว');
      if (!IS_FILE_MODE && currentRoute() === 'add') {
        sessionStorage.setItem('movie_memory_flash', message);
        if (wasEditing) {
          window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(id)}`;
        } else {
          goHome();
        }
        return;
      }
      closeAddDialog();
      showToast(message);
    }

    function renderWatchHistory(movie) {
      const viewings = [...(Array.isArray(movie.viewings) ? movie.viewings : [])]
        .sort((a, b) => `${b.watchDate || ''}|${b.createdAt || ''}|${b.id || ''}`.localeCompare(`${a.watchDate || ''}|${a.createdAt || ''}|${a.id || ''}`));
      $('inspectWatchHistory').innerHTML = viewings.map((viewing, index) => `
        <article class="watch-history-card">
          <div class="watch-history-index">${viewings.length - index}</div>
          <div class="watch-history-content">
            <div class="watch-history-top">
              <strong>${formatDate(viewing.watchDate)}</strong>
              <div class="watch-history-actions">
                <span>${escapeHtml(viewing.format || 'โรงภาพยนตร์')}</span>
                <button class="watch-history-edit" type="button" data-edit-viewing-id="${escapeHtml(viewing.id)}" aria-label="แก้ไขการดูครั้งนี้">แก้ไข</button>
              </div>
            </div>
            <div class="watch-history-meta">
              ${viewing.cinema ? `<span>📍 ${escapeHtml(viewing.cinema)}</span>` : ''}
              ${viewing.seat ? `<span>💺 ${escapeHtml(viewing.seat)}</span>` : ''}
              <span>👥 ${escapeHtml(viewing.companion || 'ดูคนเดียว')}</span>
            </div>
            ${viewing.memory ? `<p>${escapeHtml(viewing.memory)}</p>` : ''}
            ${visibleImage(viewing.ticketImg) ? `<img src="${escapeHtml(viewing.ticketImg)}" alt="ภาพความทรงจำจากการดูครั้งนี้" loading="lazy" decoding="async">` : ''}
          </div>
        </article>
      `).join('');
    }

    // Inspector modal
    function openInspectDialog(id, asRoute = false) {
      if (!IS_FILE_MODE && !asRoute && currentRoute() !== 'movie') {
        window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(id)}`;
        return;
      }
      const movie = movies.find(m => m.id === id);
      if (!movie) {
        if (asRoute) goHome();
        return;
      }

      inspectingMovieId = id;
      resetDeleteConfirmation();
      const bgImg = movie.posterImg || visibleImage(movie.ticketImg);
      
      for (const image of [$('inspectBgImg'), $('inspectCoverImg')]) {
        image.onerror = () => image.removeAttribute('src');
        if (bgImg) image.src = bgImg;
        else image.removeAttribute('src');
      }
      $('inspectFormatBadge').textContent = movie.format || 'โรงภาพยนตร์';
      $('inspectWatchCount').textContent = `ดูแล้ว ${movieWatchCount(movie)} ครั้ง`;
      $('inspectTitleTxt').textContent = movie.title || 'ไม่มีชื่อ';
      $('inspectStarsTxt').textContent = formatStars(movie.rating);
      $('inspectNoteTxt').textContent = movie.note || (document.documentElement.lang === 'en' ? 'No review yet.' : 'ยังไม่มีรีวิวสำหรับหนังเรื่องนี้');
      renderWatchHistory(movie);
      loadWatchProviders(movie);

      openAsPage($('inspectModal'));
    }

    async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 4500) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        if (!response.ok) throw new Error('REQUEST_FAILED');
        return await response.json();
      } finally {
        clearTimeout(timeout);
      }
    }

    function setWatchProviderStatus(message, { loading = false, retry = false } = {}) {
      const content = $('inspectWatchProviders');
      if (!content) return;
      content.innerHTML = `
        <div class="watch-provider-status${loading ? ' is-loading' : ''}">
          <span>${loading ? '<i aria-hidden="true"></i>' : '🎞️'}</span>
          <strong>${escapeHtml(message)}</strong>
          ${retry ? `<button class="watch-provider-retry" type="button" data-retry-watch-providers>${escapeHtml(ui('watch.retry', 'ลองอีกครั้ง'))}</button>` : ''}
        </div>`;
    }

    function trustedWatchProviderLink(value) {
      try {
        const link = new URL(String(value || ''));
        return link.protocol === 'https:' ? link.href : '';
      } catch {
        return '';
      }
    }

    function uniqueWatchProviders(items) {
      const providers = new Map();
      (Array.isArray(items) ? items : []).forEach(provider => {
        const id = Number(provider?.provider_id);
        const name = safeText(provider?.provider_name, 80);
        if (!id || !name || providers.has(id)) return;
        providers.set(id, {
          id,
          name,
          logoPath: safeText(provider?.logo_path, 160),
          priority: Number(provider?.display_priority) || 999
        });
      });
      return [...providers.values()].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
    }

    function watchProviderGroupHtml(providers, label) {
      const available = uniqueWatchProviders(providers);
      if (!available.length) return '';
      return `
        <article class="watch-provider-group">
          <strong>${escapeHtml(label)}</strong>
          <div class="watch-provider-list">
            ${available.map(provider => {
              const hasLogo = provider.logoPath.startsWith('/') && !provider.logoPath.includes('..');
              return `
                <span class="watch-provider-pill" title="${escapeHtml(provider.name)}">
                  ${hasLogo
                    ? `<img src="https://image.tmdb.org/t/p/w92${escapeHtml(provider.logoPath)}" alt="" loading="lazy" decoding="async">`
                    : '<span class="watch-provider-logo-fallback" aria-hidden="true">▶</span>'}
                  <span>${escapeHtml(provider.name)}</span>
                </span>`;
            }).join('')}
          </div>
        </article>`;
    }

    async function resolveWatchProviderMovieId(movie) {
      const savedId = Number(movie?.tmdbId);
      if (savedId > 0) return savedId;
      const title = safeText(movie?.title, 100);
      if (!title) return null;

      const params = new URLSearchParams({
        api_key: API_KEY,
        language: 'th-TH',
        query: title,
        page: '1',
        include_adult: 'false'
      });
      const releaseYear = safeText(movie?.releaseDate, 10).slice(0, 4);
      if (/^\d{4}$/.test(releaseYear)) params.set('year', releaseYear);

      let search = await fetchJsonWithTimeout(`${BASE_URL}/search/movie?${params.toString()}`, {}, 5500);
      if (!search.results?.length && params.has('year')) {
        params.delete('year');
        search = await fetchJsonWithTimeout(`${BASE_URL}/search/movie?${params.toString()}`, {}, 5500);
      }
      const candidates = Array.isArray(search.results) ? search.results : [];
      const normalizedTitle = normalizeCatalogTitle(title);
      const exactTitleMatches = candidates.filter(candidate =>
        normalizeCatalogTitle(candidate.title) === normalizedTitle
        || normalizeCatalogTitle(candidate.original_title) === normalizedTitle
      );
      const exactYearMatch = exactTitleMatches.find(candidate =>
        !releaseYear || String(candidate.release_date || '').startsWith(releaseYear)
      );
      return Number(exactYearMatch?.id || exactTitleMatches[0]?.id || candidates[0]?.id) || null;
    }

    async function loadWatchProviders(movie) {
      const content = $('inspectWatchProviders');
      const detailLink = $('inspectProviderLink');
      if (!content || !detailLink || !movie) return;

      const renderVersion = ++watchProviderRenderVersion;
      detailLink.hidden = true;
      detailLink.removeAttribute('href');
      setWatchProviderStatus(ui('watch.loading', 'กำลังค้นหาช่องทางรับชม…'), { loading: true });

      try {
        const tmdbId = await resolveWatchProviderMovieId(movie);
        if (!tmdbId) {
          if (renderVersion === watchProviderRenderVersion && inspectingMovieId === movie.id) {
            setWatchProviderStatus(ui('watch.noInfo', 'ยังไม่พบช่องทางรับชมออนไลน์ในประเทศไทย'));
          }
          return;
        }
        const cacheKey = `movie:${tmdbId}`;
        let availability;
        if (watchProviderCache.has(cacheKey)) {
          availability = watchProviderCache.get(cacheKey);
        } else {
          const response = await fetchJsonWithTimeout(
            `${BASE_URL}/movie/${encodeURIComponent(tmdbId)}/watch/providers?api_key=${API_KEY}`,
            {},
            5500
          );
          availability = response.results?.TH || null;
          watchProviderCache.set(cacheKey, availability);
        }
        if (renderVersion !== watchProviderRenderVersion || inspectingMovieId !== movie.id) return;

        const groups = [
          watchProviderGroupHtml(availability?.flatrate, ui('watch.category.stream', 'สตรีมมิง')),
          watchProviderGroupHtml(availability?.free, ui('watch.category.free', 'ดูฟรี')),
          watchProviderGroupHtml(availability?.ads, ui('watch.category.ads', 'ดูฟรีพร้อมโฆษณา')),
          watchProviderGroupHtml(availability?.rent, ui('watch.category.rent', 'เช่า')),
          watchProviderGroupHtml(availability?.buy, ui('watch.category.buy', 'ซื้อ'))
        ].filter(Boolean);
        const providerLink = trustedWatchProviderLink(availability?.link);
        if (providerLink) {
          detailLink.href = providerLink;
          detailLink.hidden = false;
        }
        if (!groups.length) {
          setWatchProviderStatus(ui('watch.noInfo', 'ยังไม่พบช่องทางรับชมออนไลน์ในประเทศไทย'));
          return;
        }
        content.innerHTML = groups.join('');
      } catch (error) {
        if (renderVersion !== watchProviderRenderVersion || inspectingMovieId !== movie.id) return;
        console.warn('Watch provider lookup failed:', error);
        setWatchProviderStatus(ui('watch.error', 'ค้นหาช่องทางรับชมไม่สำเร็จ'), { retry: true });
      }
    }

    function decodeShareImage(src, useCors = false, timeoutMs = 4500) {
      return new Promise(resolve => {
        if (!src) return resolve(null);
        const image = new Image();
        let settled = false;
        const finish = value => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          image.onload = null;
          image.onerror = null;
          resolve(value);
        };
        const timeout = setTimeout(() => finish(null), timeoutMs);
        if (useCors) image.crossOrigin = 'anonymous';
        image.onload = () => finish(image);
        image.onerror = () => finish(null);
        image.src = src;
      });
    }

    async function loadShareImage(src) {
      if (!src) return null;
      if (/^data:image\//i.test(src)) return decodeShareImage(src);
      const candidates = [];
      try {
        const sourceUrl = new URL(src);
        if (sourceUrl.hostname === 'image.tmdb.org' && sourceUrl.pathname.startsWith('/t/p/')) {
          const proxyBases = window.location.protocol === 'file:'
            ? ['http://localhost:3000', 'https://taithai.app']
            : [''];
          proxyBases.forEach(proxyBase => {
            candidates.push({
              url: `${proxyBase}/api/movie-poster?url=${encodeURIComponent(sourceUrl.href)}`,
              useCors: Boolean(proxyBase)
            });
          });
          candidates.push({ url: sourceUrl.href, useCors: true });
        } else {
          candidates.push({ url: src, useCors: true });
        }
      } catch {
        candidates.push({ url: src, useCors: true });
      }
      for (const candidate of candidates) {
        const image = await decodeShareImage(candidate.url, candidate.useCors);
        if (image) return image;
      }
      return null;
    }

    async function resolveShareDetails(movie) {
      let englishTitle = movie.title || 'Untitled Movie';
      let tmdbPoster = '';
      const detailsPromise = (async () => {
        try {
          let details = null;
          if (movie.tmdbId) {
            details = await fetchJsonWithTimeout(`${BASE_URL}/movie/${encodeURIComponent(movie.tmdbId)}?api_key=${API_KEY}&language=en-US`);
          } else if (movie.title) {
            const search = await fetchJsonWithTimeout(`${BASE_URL}/search/movie?api_key=${API_KEY}&language=en-US&query=${encodeURIComponent(movie.title)}&page=1`);
            details = search.results?.[0] || null;
          }
          return details;
        } catch {
          return null;
        }
      })();

      const primaryPoster = movie.posterImg || visibleImage(movie.ticketImg);
      let poster = await loadShareImage(primaryPoster);
      const details = await detailsPromise;
      if (details) {
        englishTitle = details.title || details.original_title || englishTitle;
        if (details.poster_path) tmdbPoster = `${IMG_URL}${details.poster_path}`;
      }
      const posterCandidates = [...new Set([tmdbPoster, visibleImage(movie.ticketImg)].filter(candidate => candidate && candidate !== primaryPoster))];
      for (const candidate of posterCandidates) {
        if (poster) break;
        poster = await loadShareImage(candidate);
      }
      return {
        title: englishTitle,
        poster
      };
    }

    function wrapShareText(context, text, maxWidth, maxLines = 3) {
      const source = String(text || '');
      const segments = source.includes(' ') ? source.split(/(\s+)/) : Array.from(source);
      const lines = [];
      let line = '';
      for (const segment of segments) {
        const candidate = line + segment;
        if (line && context.measureText(candidate).width > maxWidth) {
          lines.push(line.trim());
          line = segment.trimStart();
          if (lines.length === maxLines) break;
        } else {
          line = candidate;
        }
      }
      if (line && lines.length < maxLines) lines.push(line.trim());
      return lines;
    }

    function formatStoryDate(dateString) {
      if (!dateString) return 'Date not specified';
      try {
        return new Intl.DateTimeFormat('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        }).format(new Date(`${dateString}T12:00:00`));
      } catch {
        return dateString;
      }
    }

    function roundedCanvasRect(context, x, y, width, height, radius) {
      const r = Math.min(radius, width / 2, height / 2);
      context.beginPath();
      context.moveTo(x + r, y);
      context.arcTo(x + width, y, x + width, y + height, r);
      context.arcTo(x + width, y + height, x, y + height, r);
      context.arcTo(x, y + height, x, y, r);
      context.arcTo(x, y, x + width, y, r);
      context.closePath();
    }

    function englishStoryPlace(movie) {
      if (movie.cinema) return movie.cinema;
      const formats = {
        'โรงภาพยนตร์': 'Cinema',
        'Streaming': 'Streaming',
        'แผ่น / Digital': 'Disc / Digital',
        'เทศกาลหนัง': 'Film Festival',
        'อื่น ๆ': 'Other'
      };
      return formats[movie.format] || movie.format || 'Not specified';
    }

    function getStoryOwnerId() {
      const accountId = $('userEmail')?.textContent?.trim() || '';
      if (/^@[a-zA-Z0-9._]{3,24}$/.test(accountId)) return accountId;
      return '@guest';
    }

    async function createMovieStory(movie, shareDetails, options = {}) {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const context = canvas.getContext('2d');
      const poster = shareDetails.poster;

      const baseColor = normalizeStoryColor(options.backgroundColor || '#1d110a');
      const background = context.createLinearGradient(0, 0, 1080, 1920);
      background.addColorStop(0, mixStoryColor(baseColor, '#ffffff', 0.12));
      background.addColorStop(0.45, mixStoryColor(baseColor, '#000000', 0.18));
      background.addColorStop(1, mixStoryColor(baseColor, '#000000', 0.52));
      context.fillStyle = background;
      context.fillRect(0, 0, 1080, 1920);

      context.strokeStyle = 'rgba(255,181,71,.32)';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(90, 92);
      context.lineTo(385, 92);
      context.moveTo(695, 92);
      context.lineTo(990, 92);
      context.stroke();
      context.textAlign = 'center';
      context.fillStyle = '#ffb547';
      context.font = '700 20px sans-serif';
      context.fillText('TAITHAI', 540, 100);
      context.fillStyle = '#f8f1e7';
      context.font = '700 45px sans-serif';
      context.fillText('MOVIE MEMORY', 540, 168);
      context.fillStyle = '#8d8075';
      context.font = '500 17px sans-serif';
      context.fillText('PERSONAL CINEMA ARCHIVE', 540, 202);

      const posterX = 150;
      const posterY = 242;
      const posterWidth = 780;
      const posterHeight = 1170;
      context.save();
      context.shadowColor = 'rgba(0,0,0,.72)';
      context.shadowBlur = 85;
      context.shadowOffsetY = 35;
      context.fillStyle = '#21160f';
      roundedCanvasRect(context, posterX, posterY, posterWidth, posterHeight, 32);
      context.fill();
      context.restore();

      context.save();
      roundedCanvasRect(context, posterX, posterY, posterWidth, posterHeight, 32);
      context.clip();
      if (poster) {
        const scale = Math.max(posterWidth / poster.width, posterHeight / poster.height);
        const width = poster.width * scale;
        const height = poster.height * scale;
        context.drawImage(poster, posterX + ((posterWidth - width) / 2), posterY + ((posterHeight - height) / 2), width, height);
      } else {
        context.fillStyle = '#24160f';
        context.fillRect(posterX, posterY, posterWidth, posterHeight);
        context.textAlign = 'center';
        context.font = '150px sans-serif';
        context.fillText('🎬', 540, 650);
      }
      context.restore();

      context.strokeStyle = 'rgba(255,181,71,.52)';
      context.lineWidth = 3;
      roundedCanvasRect(context, posterX, posterY, posterWidth, posterHeight, 32);
      context.stroke();

      const rating = Math.min(5, Math.max(0, Math.round((Number(movie.rating) || 0) * 2) / 2));
      if (poster?.shareObjectUrl) URL.revokeObjectURL(poster.shareObjectUrl);

      context.textAlign = 'center';
      context.fillStyle = '#f8f1e7';
      context.font = '700 27px sans-serif';
      context.fillText('WATCHED', 540, 1510);
      context.fillStyle = '#ffb547';
      context.font = '700 36px sans-serif';
      context.fillText(formatStoryDate(movie.watchDate).toUpperCase(), 540, 1562);
      context.fillStyle = '#ffb547';
      context.font = '700 22px sans-serif';
      context.fillText(`FROM ${getStoryOwnerId()}`, 540, 1607);
      context.fillStyle = '#8d8075';
      context.font = '600 18px sans-serif';
      context.fillText('AT', 540, 1645);
      context.fillStyle = '#f8f1e7';
      context.font = '600 27px sans-serif';
      const storyPlace = englishStoryPlace(movie);
      if (context.measureText(storyPlace).width > 820) context.font = '600 23px sans-serif';
      context.fillText(storyPlace, 540, 1690);

      const linkText = 'taithai.app/Movie-Memory';
      context.strokeStyle = 'rgba(255,181,71,.28)';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(78, 1725);
      context.lineTo(1002, 1725);
      context.stroke();

      context.textAlign = 'left';
      context.fillStyle = '#ffb547';
      context.font = '700 24px sans-serif';
      context.fillText(`↗  ${linkText}`, 78, 1788);

      context.textAlign = 'right';
      context.fillStyle = '#ffb547';
      context.font = '700 36px sans-serif';
      context.fillText(formatStars(rating), 1002, 1768);
      context.fillStyle = '#f8f1e7';
      context.font = '600 18px sans-serif';
      context.fillText(rating ? `${rating} / 5 STARS` : 'NOT RATED', 1002, 1803);

      return new Promise(resolve => canvas.toBlob(resolve, 'image/png', 0.96));
    }

    function normalizeStoryColor(color) {
      return /^#[0-9a-f]{6}$/i.test(color || '') ? color.toLowerCase() : '#1d110a';
    }

    function storyHexToRgb(color) {
      const value = normalizeStoryColor(color).slice(1);
      return {
        r: parseInt(value.slice(0, 2), 16),
        g: parseInt(value.slice(2, 4), 16),
        b: parseInt(value.slice(4, 6), 16)
      };
    }

    function storyRgbToHex(r, g, b) {
      return '#' + [r, g, b].map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('');
    }

    function mixStoryColor(first, second, amount) {
      const a = storyHexToRgb(first);
      const b = storyHexToRgb(second);
      return storyRgbToHex(
        a.r + ((b.r - a.r) * amount),
        a.g + ((b.g - a.g) * amount),
        a.b + ((b.b - a.b) * amount)
      );
    }

    function averagePosterColor(image) {
      if (!image) return '#1d110a';
      try {
        const sample = document.createElement('canvas');
        sample.width = 48;
        sample.height = 72;
        const context = sample.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0, sample.width, sample.height);
        const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
        let red = 0;
        let green = 0;
        let blue = 0;
        let weight = 0;
        for (let index = 0; index < pixels.length; index += 16) {
          if (pixels[index + 3] < 128) continue;
          const brightness = (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 765;
          const pixelWeight = 0.45 + (1 - Math.abs(brightness - 0.5)) * 0.55;
          red += pixels[index] * pixelWeight;
          green += pixels[index + 1] * pixelWeight;
          blue += pixels[index + 2] * pixelWeight;
          weight += pixelWeight;
        }
        if (!weight) return '#1d110a';
        const average = storyRgbToHex(red / weight, green / weight, blue / weight);
        return mixStoryColor(average, '#000000', 0.34);
      } catch {
        return '#1d110a';
      }
    }

    function setStoryBackground(color, source = 'custom') {
      const normalized = normalizeStoryColor(color);
      storyEditorState.backgroundColor = normalized;
      $('storyBackgroundColor').value = normalized;
      $('storyBackgroundHex').textContent = normalized.toUpperCase();
      $('storyAverageColorBtn').classList.toggle('active', source === 'average');
      document.querySelectorAll('[data-story-color]').forEach(button => {
        button.classList.toggle('active', button.dataset.storyColor.toLowerCase() === normalized);
      });
      scheduleStoryPreview();
    }

    function cleanupStoryPreview() {
      clearTimeout(storyEditorState.renderTimer);
      storyEditorState.renderVersion += 1;
      if (storyEditorState.previewUrl) URL.revokeObjectURL(storyEditorState.previewUrl);
      storyEditorState.previewUrl = '';
      storyEditorState.previewBlob = null;
    }

    async function renderStoryPreview() {
      const movie = storyEditorState.movie;
      const shareDetails = storyEditorState.shareDetails;
      if (!movie || !shareDetails) return;
      const version = ++storyEditorState.renderVersion;
      $('storyPreviewLoading').hidden = false;
      try {
        const blob = await createMovieStory(movie, shareDetails, {
          backgroundColor: storyEditorState.backgroundColor
        });
        if (!blob || version !== storyEditorState.renderVersion) return;
        if (storyEditorState.previewUrl) URL.revokeObjectURL(storyEditorState.previewUrl);
        storyEditorState.previewBlob = blob;
        storyEditorState.previewUrl = URL.createObjectURL(blob);
        $('storyPreviewImg').src = storyEditorState.previewUrl;
      } catch {
        showToast('สร้างตัวอย่างไม่สำเร็จ กรุณาลองใหม่');
      } finally {
        if (version === storyEditorState.renderVersion) $('storyPreviewLoading').hidden = true;
      }
    }

    function scheduleStoryPreview() {
      clearTimeout(storyEditorState.renderTimer);
      storyEditorState.renderTimer = setTimeout(renderStoryPreview, 120);
    }

    async function openStoryEditor() {
      const movie = movies.find(item => item.id === inspectingMovieId);
      if (!movie) return;
      const button = $('inspectShareBtn');
      button.disabled = true;
      button.textContent = 'กำลังเตรียมภาพ…';
      cleanupStoryPreview();
      $('storyPreviewImg').removeAttribute('src');
      $('storyPreviewLoading').hidden = false;
      try {
        const shareDetails = await resolveShareDetails(movie);
        const averageColor = averagePosterColor(shareDetails.poster);
        storyEditorState.movie = movie;
        storyEditorState.shareDetails = shareDetails;
        storyEditorState.averageColor = averageColor;
        $('storyAverageSwatch').style.background = averageColor;
        if (!$('storyEditorModal').open) $('storyEditorModal').showModal();
        setStoryBackground(averageColor, 'average');
      } catch {
        showToast('เตรียมภาพสำหรับแชร์ไม่สำเร็จ กรุณาลองใหม่');
      } finally {
        button.disabled = false;
        button.textContent = '✦ แชร์ลง IG Story';
      }
    }

    function closeStoryEditor() {
      if ($('storyEditorModal').open) $('storyEditorModal').close();
      cleanupStoryPreview();
      storyEditorState.movie = null;
      storyEditorState.shareDetails = null;
    }

    async function shareEditedStory() {
      const movie = storyEditorState.movie;
      const shareDetails = storyEditorState.shareDetails;
      if (!movie || !shareDetails) return;
      const button = $('confirmStoryShareBtn');
      button.disabled = true;
      button.textContent = 'กำลังสร้างภาพ…';
      try {
        const blob = storyEditorState.previewBlob || await createMovieStory(movie, shareDetails, {
          backgroundColor: storyEditorState.backgroundColor
        });
        if (!blob) throw new Error('STORY_FAILED');
        const fileName = `movie-memory-${String(movie.title).replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 45) || 'story'}.png`;
        const file = typeof File === 'function' ? new File([blob], fileName, { type: 'image/png' }) : null;
        const movieMemoryUrl = 'https://taithai.app/Movie-Memory';
        if (file && navigator.canShare?.({ files: [file] })) {
          const shareData = {
            files: [file],
            title: `${shareDetails.title} — ${Number(movie.rating) || 0}/5 stars`,
            text: `I watched: ${shareDetails.title}\n${movieMemoryUrl}`
          };
          if (navigator.canShare({ ...shareData, url: movieMemoryUrl })) shareData.url = movieMemoryUrl;
          await navigator.share(shareData);
        } else {
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = fileName;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          showToast('✓ บันทึกภาพแล้ว นำไปลง IG Story ได้เลย');
        }
      } catch (error) {
        if (error?.name !== 'AbortError') showToast('สร้างภาพสำหรับแชร์ไม่สำเร็จ กรุณาลองใหม่');
      } finally {
        button.disabled = false;
        button.textContent = '✦ แชร์ภาพนี้';
      }
    }

    async function openPosterPicker(asRoute = false) {
      const movie = movies.find(m => m.id === inspectingMovieId);
      if (!movie) {
        if (asRoute) goHome();
        return;
      }
      if (!IS_FILE_MODE && !asRoute && currentRoute() !== 'posters') {
        window.location.href = `${APP_ROUTES}/posters/?id=${encodeURIComponent(movie.id)}`;
        return;
      }

      $('posterPickerTitle').textContent = movie.title;
      $('posterPickerGrid').innerHTML = '<div class="poster-picker-status">กำลังค้นหาโปสเตอร์จาก TMDB…</div>';
      openAsPage($('posterPickerModal'));

      try {
        let tmdbId = Number(movie.tmdbId) || null;
        if (!tmdbId) {
          const searchUrl = `${BASE_URL}/search/movie?api_key=${API_KEY}&language=th-TH&query=${encodeURIComponent(movie.title)}&page=1`;
          const searchResponse = await fetch(searchUrl);
          if (!searchResponse.ok) throw new Error('SEARCH_FAILED');
          const searchData = await searchResponse.json();
          tmdbId = searchData.results?.[0]?.id || null;
          if (!tmdbId) throw new Error('MOVIE_NOT_FOUND');
          movie.tmdbId = tmdbId;
          saveMoviesToStorage();
        }

        const imageUrl = `${BASE_URL}/movie/${tmdbId}/images?api_key=${API_KEY}&include_image_language=th,en,null`;
        const response = await fetch(imageUrl);
        if (!response.ok) throw new Error('IMAGES_FAILED');
        const data = await response.json();
        const seen = new Set();
        posterChoices = (data.posters || [])
          .filter(item => item.file_path && !seen.has(item.file_path) && seen.add(item.file_path))
          .slice(0, 40);

        if (!posterChoices.length) {
          $('posterPickerGrid').innerHTML = '<div class="poster-picker-status">ยังไม่มีโปสเตอร์แบบอื่นสำหรับหนังเรื่องนี้</div>';
          return;
        }

        $('posterPickerGrid').innerHTML = posterChoices.map((poster, index) => {
          const src = `${IMG_URL}${poster.file_path}`;
          const current = movie.posterImg === src ? ' current' : '';
          return `<button class="poster-option${current}" type="button" data-poster-index="${index}" aria-label="เลือกโปสเตอร์แบบที่ ${index + 1}">
            <img src="${src}" alt="" loading="lazy" decoding="async">
          </button>`;
        }).join('');
      } catch (error) {
        $('posterPickerGrid').innerHTML = '<div class="poster-picker-status">ไม่สามารถโหลดโปสเตอร์ได้ในขณะนี้<br><small>กรุณาลองใหม่อีกครั้ง</small></div>';
      }
    }

    function applyPoster(index) {
      const movie = movies.find(m => m.id === inspectingMovieId);
      const poster = posterChoices[index];
      if (!movie || !poster) return;

      const posterUrl = `${IMG_URL}${poster.file_path}`;
      movie.posterImg = posterUrl;
      movie.updatedAt = new Date().toISOString();
      if (!saveMoviesToStorage()) return;
      renderCollection();
      $('inspectBgImg').src = posterUrl;
      $('inspectCoverImg').src = posterUrl;
      if (!IS_FILE_MODE && currentRoute() === 'posters') {
        window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(movie.id)}`;
        return;
      }
      $('posterPickerModal').close();
      showToast('เปลี่ยนโปสเตอร์เรียบร้อยแล้ว');
    }

    function openReviewEditor(asRoute = false) {
      if (!inspectingMovieId) {
        if (asRoute) goHome();
        return;
      }
      const movie = movies.find(m => m.id === inspectingMovieId);
      if (!movie) {
        if (asRoute) goHome();
        return;
      }

      if (!IS_FILE_MODE && !asRoute && currentRoute() !== 'review') {
        window.location.href = `${APP_ROUTES}/review/?id=${encodeURIComponent(movie.id)}`;
        return;
      }
      if ($('inspectModal').open) $('inspectModal').close();
      $('reviewMovieTitle').textContent = movie.title;
      $('reviewNoteInput').value = movie.note || '';
      $('reviewRatingVal').value = movie.rating || 0;
      updateReviewRatingStarsUI(movie.rating || 0);
      openAsPage($('reviewModal'));
    }

    function closeReviewEditor() {
      if (IS_FILE_MODE) {
        closeLocalPage($('reviewModal'));
        if (inspectingMovieId) openInspectDialog(inspectingMovieId, true);
      } else if (currentRoute() === 'review') {
        window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(inspectingMovieId || '')}`;
      } else {
        $('reviewModal').close();
      }
    }

    function saveReview(event) {
      event.preventDefault();
      const movie = movies.find(item => item.id === inspectingMovieId);
      if (!movie) return;
      movie.rating = Math.min(5, Math.max(0, Math.round((Number($('reviewRatingVal').value) || 0) * 2) / 2));
      movie.note = $('reviewNoteInput').value.trim();
      movie.updatedAt = new Date().toISOString();
      if (!saveMoviesToStorage()) return;
      renderCollection();
      if (!IS_FILE_MODE && currentRoute() === 'review') {
        sessionStorage.setItem('movie_memory_flash', '✓ แก้ไขรีวิวเรียบร้อยแล้ว');
        window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(movie.id)}`;
      } else {
        closeLocalPage($('reviewModal'));
        openInspectDialog(movie.id, true);
        showToast('✓ แก้ไขรีวิวเรียบร้อยแล้ว');
      }
    }

    function openRewatchDialog(asRoute = false, viewingId = null) {
      const movie = movies.find(item => item.id === inspectingMovieId);
      if (!movie) {
        if (asRoute) goHome();
        return;
      }
      const requestedViewingId = viewingId || (asRoute ? new URLSearchParams(window.location.search).get('viewing') : null);
      const viewing = requestedViewingId
        ? (Array.isArray(movie.viewings) ? movie.viewings : []).find(item => item.id === requestedViewingId)
        : null;
      if (!IS_FILE_MODE && !asRoute && currentRoute() !== 'rewatch') {
        const viewingQuery = requestedViewingId ? `&viewing=${encodeURIComponent(requestedViewingId)}` : '';
        window.location.href = `${APP_ROUTES}/rewatch/?id=${encodeURIComponent(movie.id)}${viewingQuery}`;
        return;
      }
      if ($('inspectModal').open) $('inspectModal').close();
      editingViewingId = viewing?.id || null;
      $('rewatchModalTitle').textContent = viewing ? 'แก้ไขข้อมูลการดู' : 'เพิ่มการดูอีกครั้ง';
      $('rewatchMovieTitle').textContent = movie.title;
      $('rewatchDateInput').value = viewing?.watchDate || new Date().toISOString().slice(0, 10);
      $('rewatchFormatInput').value = viewing?.format || movie.format || 'โรงภาพยนตร์';
      $('rewatchCinemaInput').value = viewing?.cinema || '';
      $('rewatchSeatInput').value = viewing?.seat || '';
      $('rewatchCompanionInput').value = viewing?.companion || '';
      $('rewatchMemoryInput').value = viewing?.memory || '';
      const storedTicket = safeTicket(viewing?.ticketImg);
      const ticketImg = visibleImage(storedTicket);
      $('rewatchTicketData').value = storedTicket;
      if (ticketImg) {
        $('rewatchTicketPreviewImg').src = ticketImg;
        $('rewatchTicketPreviewImg').hidden = false;
        $('rewatchTicketPreviewImg').style.display = 'block';
        $('rewatchTicketOverlay').style.display = 'none';
      } else {
        $('rewatchTicketPreviewImg').removeAttribute('src');
        $('rewatchTicketPreviewImg').hidden = true;
        $('rewatchTicketPreviewImg').style.display = 'none';
        $('rewatchTicketOverlay').style.display = 'block';
      }
      $('saveRewatchBtn').textContent = viewing ? '✓ บันทึกการแก้ไข' : '＋ บันทึกการดูครั้งนี้';
      openAsPage($('rewatchModal'));
    }

    function closeRewatchDialog() {
      if (IS_FILE_MODE) {
        closeLocalPage($('rewatchModal'));
        if (inspectingMovieId) openInspectDialog(inspectingMovieId, true);
      } else if (currentRoute() === 'rewatch') {
        window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(inspectingMovieId || '')}`;
      } else {
        $('rewatchModal').close();
      }
    }

    function saveRewatch(event) {
      event.preventDefault();
      const movie = movies.find(item => item.id === inspectingMovieId);
      if (!movie) return;
      const now = new Date().toISOString();
      const existingViewing = editingViewingId
        ? (Array.isArray(movie.viewings) ? movie.viewings : []).find(item => item.id === editingViewingId)
        : null;
      const viewing = normalizeViewing({
        ...existingViewing,
        id: existingViewing?.id || `v_${Date.now()}`,
        watchDate: $('rewatchDateInput').value,
        format: $('rewatchFormatInput').value,
        cinema: $('rewatchCinemaInput').value,
        seat: $('rewatchSeatInput').value,
        companion: $('rewatchCompanionInput').value,
        memory: $('rewatchMemoryInput').value,
        ticketImg: $('rewatchTicketData').value,
        createdAt: existingViewing?.createdAt || now
      });
      const wasEditing = Boolean(existingViewing);
      const currentViewings = Array.isArray(movie.viewings) ? movie.viewings : [];
      movie.viewings = wasEditing
        ? currentViewings.map(item => item.id === viewing.id ? viewing : item)
        : [...currentViewings, viewing];
      syncLatestViewingFields(movie);
      movie.updatedAt = now;
      if (!saveMoviesToStorage()) return;
      renderCollection();
      editingViewingId = null;
      const message = wasEditing
        ? '✓ แก้ไขข้อมูลการดูเรียบร้อยแล้ว'
        : `✓ บันทึกการดูครั้งที่ ${movieWatchCount(movie)} แล้ว`;
      if (!IS_FILE_MODE && currentRoute() === 'rewatch') {
        sessionStorage.setItem('movie_memory_flash', message);
        window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(movie.id)}`;
      } else {
        closeLocalPage($('rewatchModal'));
        openInspectDialog(movie.id, true);
        showToast(message);
      }
    }

    function deleteCurrentMovie() {
      const id = $('formMovieId').value;
      if (!id) return;
      const movie = movies.find(item => item.id === id);
      if (!movie || !confirmDeleteTap(movie, $('deleteEntryBtn'))) return;
      if (!deleteMovie(id)) return;
      renderCollection();
      resetDeleteConfirmation();
      if (currentRoute() === 'add') sessionStorage.setItem('movie_memory_flash', '🗑️ ลบบันทึกเรียบร้อยแล้ว');
      closeAddDialog();
      showToast('🗑️ ลบบันทึกเรียบร้อยแล้ว');
    }

    function resetDeleteConfirmation() {
      pendingDeleteMovieId = null;
      clearTimeout(pendingDeleteTimer);
      const inspectButton = $('inspectDeleteBtn');
      const editButton = $('deleteEntryBtn');
      if (inspectButton) {
        inspectButton.textContent = '🗑️ ลบหนัง';
        inspectButton.classList.remove('confirm-delete');
      }
      if (editButton) editButton.textContent = '🗑️ ลบบันทึกนี้';
    }

    function confirmDeleteTap(movie, button) {
      if (pendingDeleteMovieId === movie.id) return true;
      resetDeleteConfirmation();
      pendingDeleteMovieId = movie.id;
      button.textContent = 'ยืนยันลบหนัง';
      button.classList.add('confirm-delete');
      showToast('แตะ “ยืนยันลบหนัง” ภายใน 10 วินาที');
      pendingDeleteTimer = setTimeout(resetDeleteConfirmation, 10000);
      return false;
    }

    function deleteInspectedMovie() {
      const movie = movies.find(item => item.id === inspectingMovieId);
      if (!movie) return;
      if (!confirmDeleteTap(movie, $('inspectDeleteBtn'))) return;

      if (!deleteMovie(movie.id)) return;
      renderCollection();
      inspectingMovieId = null;
      resetDeleteConfirmation();

      if (!IS_FILE_MODE && currentRoute() === 'movie') {
        sessionStorage.setItem('movie_memory_flash', '🗑️ ลบหนังออกจากคอลเลกชันแล้ว');
        goHome();
      } else {
        if ($('inspectModal').open) $('inspectModal').close();
        document.body.classList.remove('route-page');
        showToast('🗑️ ลบหนังออกจากคอลเลกชันแล้ว');
      }
    }

    // Image Upload Handlers for Ticket Upload
    function handleImageFileSelect(file, targetHiddenInputId, targetPreviewImgId, targetOverlayId) {
      if (!file) return Promise.reject(new Error('NO_IMAGE'));
      if (file.type && !file.type.startsWith('image/')) return Promise.reject(new Error('INVALID_IMAGE'));
      if (file.size > 20 * 1024 * 1024) return Promise.reject(new Error('IMAGE_TOO_LARGE'));

      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('IMAGE_READ_FAILED'));
        reader.onload = event => {
          const image = new Image();
          image.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
          image.onload = () => {
            const maximumEdge = 1400;
            const initialScale = Math.min(1, maximumEdge / Math.max(image.width, image.height));
            const baseWidth = Math.max(1, Math.round(image.width * initialScale));
            const baseHeight = Math.max(1, Math.round(image.height * initialScale));
            const sizeScales = [1, 0.86, 0.72, 0.58];
            const qualities = [0.84, 0.76, 0.68];
            let compressedDataUrl = '';

            for (const sizeScale of sizeScales) {
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(baseWidth * sizeScale));
              canvas.height = Math.max(1, Math.round(baseHeight * sizeScale));
              const context = canvas.getContext('2d');
              context.fillStyle = '#ffffff';
              context.fillRect(0, 0, canvas.width, canvas.height);
              context.drawImage(image, 0, 0, canvas.width, canvas.height);
              for (const quality of qualities) {
                compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
                if (compressedDataUrl.length <= 720000) break;
              }
              if (compressedDataUrl.length <= 720000) break;
            }

            $(targetHiddenInputId).value = compressedDataUrl;
            $(targetPreviewImgId).src = compressedDataUrl;
            $(targetPreviewImgId).style.display = 'block';
            $(targetOverlayId).style.display = 'none';
            resolve(compressedDataUrl);
          };
          image.src = event.target.result;
        };
        reader.readAsDataURL(file);
      });
    }

    function setupFeatureScroller() {
      const shell = $('featureShortcutsShell');
      const scroller = $('featureShortcuts');
      const previousButton = $('featureScrollPrev');
      const nextButton = $('featureScrollNext');
      if (!shell || !scroller || !previousButton || !nextButton) return;

      let updateFrame = 0;
      const updateControls = () => {
        cancelAnimationFrame(updateFrame);
        updateFrame = requestAnimationFrame(() => {
          const maximumScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
          const hasOverflow = maximumScroll > 4;
          shell.classList.toggle('has-overflow', hasOverflow);
          previousButton.disabled = !hasOverflow || scroller.scrollLeft <= 3;
          nextButton.disabled = !hasOverflow || scroller.scrollLeft >= maximumScroll - 3;
        });
      };

      const scrollOneCard = direction => {
        const card = scroller.querySelector('.feature-shortcut-card');
        if (!card) return;
        const gap = Number.parseFloat(getComputedStyle(scroller).gap) || 0;
        const distance = card.getBoundingClientRect().width + gap;
        const reduceMotion = document.documentElement.dataset.mmMotion === 'reduced'
          || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        scroller.scrollBy({
          left: direction * distance,
          behavior: reduceMotion ? 'auto' : 'smooth'
        });
      };

      previousButton.addEventListener('click', () => scrollOneCard(-1));
      nextButton.addEventListener('click', () => scrollOneCard(1));
      scroller.addEventListener('scroll', updateControls, { passive: true });
      window.addEventListener('resize', updateControls, { passive: true });
      if ('ResizeObserver' in window) new ResizeObserver(updateControls).observe(scroller);
      updateControls();
    }

    // Event Listeners Setup
    document.addEventListener('DOMContentLoaded', () => {
      setupFeatureScroller();
      $('filmPrev').onclick = ()=>renderReel(-1);
      $('filmNext').onclick = ()=>renderReel(1);
      $('choiceManualBtn').onclick = () => {
        switchWizardStep(3);
        $('formTitleInput').focus();
      };
      $('changeMethod').onclick = () => {
        switchWizardStep(1);
        $('choiceManualBtn').focus();
      };
      $('movieForm').addEventListener('submit', e => { e.preventDefault(); executeSaveMovie(); });
      renderCollection();
      restoreFilterSettings();
      renderCollection();
      const flashMessage = sessionStorage.getItem('movie_memory_flash');
      if (flashMessage) {
        sessionStorage.removeItem('movie_memory_flash');
        setTimeout(() => showToast(flashMessage), 120);
      }

      const route = currentRoute();
      const routeParams = new URLSearchParams(window.location.search);
      if (route === 'add') {
        const editId = routeParams.get('edit');
        const suggestedTmdbId = routeParams.get('tmdb');
        if (editId) {
          openEditMovieDialog(editId, true);
        } else {
          openAddDialog(true);
          if (suggestedTmdbId) loadSuggestedMovie(suggestedTmdbId);
        }
      } else if (route === 'movie') {
        openInspectDialog(routeParams.get('id'), true);
      } else if (route === 'posters') {
        inspectingMovieId = routeParams.get('id');
        openPosterPicker(true);
      } else if (route === 'rewatch') {
        inspectingMovieId = routeParams.get('id');
        openRewatchDialog(true, routeParams.get('viewing'));
      } else if (route === 'review') {
        inspectingMovieId = routeParams.get('id');
        openReviewEditor(true);
      } else if (route === 'account') {
        document.body.classList.add('route-page');
      } else if (IS_FILE_MODE && routeParams.get('tmdb')) {
        openAddDialog(true);
        loadSuggestedMovie(routeParams.get('tmdb'));
      }

      // Modal Triggers
      $('openAddModalBtn').addEventListener('click', () => openAddDialog());
      $('mobileAddBtn').addEventListener('click', () => openAddDialog());
      $('closeModalBtn').addEventListener('click', closeAddDialog);
      $('cancelModalBtn').addEventListener('click', closeAddDialog);
      
      // Prominent Save Button Handler
      $('saveMovieBtn').addEventListener('click', executeSaveMovie);

      // Wizard Navigation
      $('choiceTmdbBtn').addEventListener('click', () => switchWizardStep(2));
      $('choiceCameraBtn').addEventListener('click', () => {
        switchWizardStep(3);
        $('ticketFileInput').click();
      });
      $('backToStep1Btn').addEventListener('click', () => switchWizardStep($('formMovieId').value ? 3 : 1));

      // Catalog Search Listener with Debounce
      $('catalogSearchInput').addEventListener('input', e => {
        clearTimeout(tmdbDebounceTimer);
        tmdbDebounceTimer = setTimeout(() => {
          fetchCatalogMovies(1, true);
        }, 350);
      });

      // Quick Chips Fillers
      document.querySelectorAll('[data-fill-cinema]').forEach(chip => {
        chip.addEventListener('click', () => {
          $('formCinemaInput').value = chip.dataset.fillCinema;
        });
      });

      document.querySelectorAll('[data-fill-companion]').forEach(chip => {
        chip.addEventListener('click', () => {
          $('formCompanionInput').value = chip.dataset.fillCompanion;
        });
      });

      // Interactive Rating Picker
      document.querySelectorAll('#ratingPicker .star-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const star = Number(btn.dataset.star);
          const current = Number($('formRatingVal').value) || 0;
          const r = current === star - 0.5 ? star : star - 0.5;
          $('formRatingVal').value = r;
          updateRatingStarsUI(r);
          const editingId = $('formMovieId').value;
          const editingMovie = movies.find(movie => movie.id === editingId);
          if (editingMovie) {
            editingMovie.rating = r;
            editingMovie.updatedAt = new Date().toISOString();
            saveMoviesToStorage();
            renderCollection();
            if (inspectingMovieId === editingMovie.id) $('inspectStarsTxt').textContent = formatStars(r);
          }
        });
      });
      document.querySelectorAll('#reviewRatingPicker .star-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const star = Number(btn.dataset.star);
          const current = Number($('reviewRatingVal').value) || 0;
          const rating = current === star - 0.5 ? star : star - 0.5;
          $('reviewRatingVal').value = rating;
          updateReviewRatingStarsUI(rating);
        });
      });

      // Poster Selection (Takes user to catalog search!)
      $('posterSelectZone').addEventListener('click', () => {
        switchWizardStep(2);
      });
      $('clearPosterBtn').addEventListener('click', () => {
        setFormImagePreview(
          '',
          'formPosterData',
          'posterPreviewImg',
          'posterOverlayInfo',
          '',
          '🎬<br><strong>เลือกโปสเตอร์หนัง</strong><br><small style="color:var(--gold)">🔍 ค้นหาและเลือกจากรายชื่อหนัง</small>'
        );
      });
      $('clearTicketBtn').addEventListener('click', () => {
        ticketAnalysisController?.abort();
        ticketAnalysisController = null;
        latestTicketAnalysisImage = '';
        $('ticketFileInput').value = '';
        $('saveMovieBtn').disabled = false;
        setTicketAnalysisStatus('idle');
        setFormImagePreview(
          '',
          'formTicketData',
          'ticketPreviewImg',
          'ticketOverlayInfo',
          '',
          '🎟️<br><strong>อัปโหลดตั๋วหนัง</strong><br><small style="color:var(--muted)">คลิกเพื่อเพิ่มรูปถ่ายตั๋วจริง</small>'
        );
      });

      // Ticket Image Upload
      $('ticketUploadZone').addEventListener('click', () => $('ticketFileInput').click());
      $('ticketFileInput').addEventListener('change', async event => {
        const file = event.target.files?.[0];
        if (!file) return;
        setTicketAnalysisStatus('loading', 'กำลังเตรียมรูปตั๋ว…', 'ปรับขนาดรูปให้ชัดและพร้อมบันทึก');
        try {
          const imageDataUrl = await handleImageFileSelect(
            file,
            'formTicketData',
            'ticketPreviewImg',
            'ticketOverlayInfo'
          );
          await analyzeAndApplyTicket(imageDataUrl);
        } catch {
          setTicketAnalysisStatus(
            'error',
            'เปิดรูปนี้ไม่สำเร็จ',
            'ลองถ่ายใหม่หรือเลือกรูป JPG, PNG หรือ WebP ที่มีขนาดไม่เกิน 20 MB'
          );
          showToast('เปิดรูปตั๋วไม่สำเร็จ');
        } finally {
          event.target.value = '';
        }
      });
      $('retryTicketAnalysisBtn').addEventListener('click', () => {
        if (latestTicketAnalysisImage) analyzeAndApplyTicket(latestTicketAnalysisImage);
        else $('ticketFileInput').click();
      });
      $('rewatchTicketUploadZone').addEventListener('click', () => $('rewatchTicketFileInput').click());
      $('rewatchTicketFileInput').addEventListener('change', async event => {
        if (event.target.files?.[0]) {
          try {
            await handleImageFileSelect(event.target.files[0], 'rewatchTicketData', 'rewatchTicketPreviewImg', 'rewatchTicketOverlay');
            $('rewatchTicketPreviewImg').hidden = false;
          } catch {
            showToast('เปิดรูปตั๋วไม่สำเร็จ');
          } finally {
            event.target.value = '';
          }
        }
      });
      $('clearRewatchTicketBtn').addEventListener('click', () => {
        $('rewatchTicketData').value = '';
        $('rewatchTicketPreviewImg').removeAttribute('src');
        $('rewatchTicketPreviewImg').hidden = true;
        $('rewatchTicketPreviewImg').style.display = 'none';
        $('rewatchTicketOverlay').style.display = 'block';
      });

      // Filter & Toolbar Controls
      $('searchInput').addEventListener('input', () => {
        persistFilterSettings();
        renderCollection();
      });
      $('mobileFilterToggle').addEventListener('click', () => {
        const toolbar = document.querySelector('.toolbar');
        const expanded = toolbar.classList.toggle('filters-open');
        $('mobileFilterToggle').setAttribute('aria-expanded', String(expanded));
      });
      ['yearFilter', 'formatFilter', 'sortSelect'].forEach(id => {
        $(id).addEventListener('change', () => {
          persistFilterSettings();
          renderCollection();
        });
      });
      $('clearFiltersBtn').addEventListener('click', () => {
        resetFilterSettings();
        renderCollection();
      });
      $('collectionGrid').addEventListener('click', event => {
        const action = event.target.closest('[data-empty-action]');
        if (!action) return;
        if (action.dataset.emptyAction === 'clear') {
          $('clearFiltersBtn').click();
        } else {
          openAddDialog();
        }
      });
      $('collectionGrid').addEventListener('keydown', event => {
        const card = event.target.closest('[data-movie-id]');
        if (!card || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        openInspectDialog(card.dataset.movieId);
      });

      // View Mode Toggle
      $('viewGridBtn').addEventListener('click', () => {
        currentViewMode = 'grid';
        if (window.MovieMemoryPreferences) window.MovieMemoryPreferences.update({ defaultView: 'grid' });
        else localStorage.setItem('mm_view_mode', 'grid');
        renderCollection();
      });
      $('viewListBtn').addEventListener('click', () => {
        currentViewMode = 'list';
        if (window.MovieMemoryPreferences) window.MovieMemoryPreferences.update({ defaultView: 'list' });
        else localStorage.setItem('mm_view_mode', 'list');
        renderCollection();
      });
      $('viewTicketBtn').addEventListener('click', () => {
        currentViewMode = 'ticket';
        if (window.MovieMemoryPreferences) window.MovieMemoryPreferences.update({ defaultView: 'ticket' });
        else localStorage.setItem('mm_view_mode', 'ticket');
        renderCollection();
      });

      // Inspector Controls
      $('inspectWatchProviders').addEventListener('click', event => {
        if (!event.target.closest('[data-retry-watch-providers]')) return;
        const movie = movies.find(item => item.id === inspectingMovieId);
        if (movie) loadWatchProviders(movie);
      });
      $('closeInspectBtn').addEventListener('click', () => IS_FILE_MODE ? closeLocalPage($('inspectModal')) : currentRoute() === 'movie' ? goHome() : $('inspectModal').close());
      $('inspectCloseBtn').addEventListener('click', () => IS_FILE_MODE ? closeLocalPage($('inspectModal')) : currentRoute() === 'movie' ? goHome() : $('inspectModal').close());
      $('inspectEditBtn').addEventListener('click', () => openEditMovieDialog());
      $('inspectReviewBtn')?.addEventListener('click', () => openReviewEditor());
      $('inspectRewatchBtn').addEventListener('click', () => openRewatchDialog());
      $('inspectWatchHistory').addEventListener('click', event => {
        const editButton = event.target.closest('[data-edit-viewing-id]');
        if (editButton) openRewatchDialog(false, editButton.dataset.editViewingId);
      });
      $('inspectDeleteBtn').addEventListener('click', deleteInspectedMovie);
      $('inspectShareBtn').addEventListener('click', openStoryEditor);
      $('closeStoryEditorBtn').addEventListener('click', closeStoryEditor);
      $('cancelStoryEditorBtn').addEventListener('click', closeStoryEditor);
      $('confirmStoryShareBtn').addEventListener('click', shareEditedStory);
      $('storyAverageColorBtn').addEventListener('click', () => setStoryBackground(storyEditorState.averageColor, 'average'));
      $('storyBackgroundColor').addEventListener('input', event => setStoryBackground(event.target.value, 'custom'));
      document.querySelectorAll('[data-story-color]').forEach(button => {
        button.addEventListener('click', () => setStoryBackground(button.dataset.storyColor, 'preset'));
      });
      $('storyEditorModal').addEventListener('cancel', event => {
        event.preventDefault();
        closeStoryEditor();
      });
      $('changePosterBtn').addEventListener('click', () => openPosterPicker());
      $('closePosterPickerBtn').addEventListener('click', () => {
        if (!IS_FILE_MODE && currentRoute() === 'posters' && inspectingMovieId) {
          window.location.href = `${APP_ROUTES}/movie/?id=${encodeURIComponent(inspectingMovieId)}`;
        } else {
          IS_FILE_MODE ? closeLocalPage($('posterPickerModal')) : $('posterPickerModal').close();
        }
      });
      $('posterPickerGrid').addEventListener('click', event => {
        const option = event.target.closest('[data-poster-index]');
        if (option) applyPoster(Number(option.dataset.posterIndex));
      });

      $('deleteEntryBtn').addEventListener('click', deleteCurrentMovie);
      $('rewatchForm').addEventListener('submit', saveRewatch);
      $('closeRewatchBtn').addEventListener('click', closeRewatchDialog);
      $('cancelRewatchBtn').addEventListener('click', closeRewatchDialog);
      $('reviewForm').addEventListener('submit', saveReview);
      $('closeReviewBtn').addEventListener('click', closeReviewEditor);
      $('cancelReviewBtn').addEventListener('click', closeReviewEditor);
    });
