/* ═══════════════════════════════════════════════
   BOOKWISE — main.js
   Données chargées depuis /static/data/books.json
═══════════════════════════════════════════════ */

let BOOKS   = [];
let TOP2026 = [];

/* ── Chargement des données JSON ── */
async function loadData() {
  const res  = await fetch('/static/data/books.json');
  const data = await res.json();
  BOOKS   = data.books;
  TOP2026 = data.top2026;
  init();
}

/* ═══════════════════════════════════════════════
   PERSISTANCE localStorage
═══════════════════════════════════════════════ */
const STORAGE_KEY = 'bookwise_v3';

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch(e) {}
  return { liked: [], disliked: [], history: [], chatHistory: [], genreBrowse: {} };
}

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(STATE)); }
  catch(e) { console.warn('localStorage indisponible'); }
}

let STATE = loadState();
if (!STATE.liked)        STATE.liked = [];
if (!STATE.disliked)     STATE.disliked = [];
if (!STATE.history)      STATE.history = [];
if (!STATE.chatHistory)  STATE.chatHistory = [];
if (!STATE.genreBrowse)  STATE.genreBrowse = {};

let currentGenre = 'Tous';
let quickFilter  = 'all';
let currentModal = null;
let chatOpen     = false;

/* ═══════════════════════════════════════════════
   PROFIL UTILISATEUR — ANALYSE INTELLIGENTE
═══════════════════════════════════════════════ */
function buildUserProfile() {
  const likedBooks    = STATE.liked.map(id => BOOKS.find(b => b.id === id)).filter(Boolean);
  const dislikedBooks = STATE.disliked.map(id => BOOKS.find(b => b.id === id)).filter(Boolean);

  const genreScore = {};
  const tagScore   = {};

  likedBooks.forEach((b, i) => {
    const w = 1 + i * 0.05;
    genreScore[b.genre] = (genreScore[b.genre] || 0) + 3 * w;
    b.tags.forEach(t => { tagScore[t] = (tagScore[t] || 0) + 1.5 * w; });
  });

  Object.entries(STATE.genreBrowse).forEach(([g, count]) => {
    genreScore[g] = (genreScore[g] || 0) + count * 0.5;
  });

  dislikedBooks.forEach(b => {
    genreScore[b.genre] = (genreScore[b.genre] || 0) - 2;
    b.tags.forEach(t => { tagScore[t] = (tagScore[t] || 0) - 1; });
  });

  const sortedGenres = Object.entries(genreScore)
    .sort((a, b) => b[1] - a[1])
    .filter(([, s]) => s > 0);

  return { genreScore, tagScore, sortedGenres, likedBooks, dislikedBooks };
}

function getFavoriteGenre() {
  const p = buildUserProfile();
  return p.sortedGenres.length ? p.sortedGenres[0][0] : null;
}

/* ═══════════════════════════════════════════════
   JACCARD SIMILARITY
═══════════════════════════════════════════════ */
function jaccard(a, b) {
  const sa = new Set(a), sb = new Set(b);
  let inter = 0;
  sa.forEach(x => { if(sb.has(x)) inter++; });
  const union = sa.size + sb.size - inter;
  return union ? inter / union : 0;
}

/* ═══════════════════════════════════════════════
   MOTEUR DE SUGGESTION 60/40 INTELLIGENT
═══════════════════════════════════════════════ */
function computeSuggestions(total = 10) {
  const { genreScore, tagScore, sortedGenres, likedBooks, dislikedBooks } = buildUserProfile();
  const ratedIds = new Set([...STATE.liked, ...STATE.disliked]);
  const unrated  = BOOKS.filter(b => !ratedIds.has(b.id));

  if (!likedBooks.length && !Object.keys(STATE.genreBrowse).length) {
    const top = [...unrated].sort((a, b) => b.rating - a.rating).slice(0, total);
    return {
      similar: [],
      discover: top.map(b => ({ ...b, reason: `Très bien noté (${b.rating}★)`, type: 'discover' })),
      message: 'Aimez des livres pour des suggestions personnalisées ✨',
      has_profile: false
    };
  }

  const scored = unrated.map(b => {
    let score = 0;
    const reasons = [];

    const gs = genreScore[b.genre] || 0;
    score += gs * 2;
    if (gs > 0) reasons.push(`genre aimé : ${b.genre}`);

    let tagBoost = 0;
    const matchedTags = [];
    b.tags.forEach(t => {
      const tw = tagScore[t] || 0;
      tagBoost += tw;
      if (tw > 0) matchedTags.push(t);
    });
    score += tagBoost * 1.5;
    if (matchedTags.length) reasons.push(`thèmes : ${matchedTags.slice(0,2).join(', ')}`);

    const maxJ = likedBooks.length
      ? Math.max(...likedBooks.map(lb => jaccard(lb.tags, b.tags)))
      : 0;
    score += maxJ * 4;
    score += (b.rating - 4.2) * 1.5;
    if (gs < -1) score -= 3;

    const reason = reasons[0] || `note élevée : ${b.rating}★`;
    return { ...b, score, reason, maxJ };
  });

  scored.sort((a, b) => b.score - a.score);

  const N_SIMILAR  = Math.round(total * 0.6);
  const N_DISCOVER = total - N_SIMILAR;

  const likedGenres = new Set(likedBooks.map(b => b.genre));
  Object.entries(STATE.genreBrowse).forEach(([g, c]) => {
    if (c >= 2) likedGenres.add(g);
  });
  const allGenres  = new Set(BOOKS.map(b => b.genre));
  const unexplored = [...allGenres].filter(g => !likedGenres.has(g));

  const similar   = [];
  const remaining = [];
  for (const b of scored) {
    if (similar.length < N_SIMILAR && (likedGenres.has(b.genre) || b.maxJ > 0.25)) {
      similar.push({ ...b, type: 'similar' });
    } else {
      remaining.push(b);
    }
  }
  while (similar.length < N_SIMILAR && remaining.length) {
    similar.push({ ...remaining.shift(), type: 'similar' });
  }

  const discover = [];
  for (const b of remaining) {
    if (discover.length >= N_DISCOVER) break;
    if (unexplored.includes(b.genre)) {
      discover.push({ ...b, type: 'discover', reason: `nouveau genre à explorer : ${b.genre}` });
    }
  }
  const pool = remaining.filter(b => !discover.includes(b));
  for (const b of pool) {
    if (discover.length >= N_DISCOVER) break;
    discover.push({ ...b, type: 'discover', reason: `découverte recommandée (${b.rating}★)` });
  }

  const topGenre = sortedGenres.length ? sortedGenres[0][0] : '';
  const n = likedBooks.length;
  const message = topGenre
    ? `Basé sur votre passion pour ${topGenre} (${n} livre${n>1?'s':''} aimé${n>1?'s':''}) ✨`
    : `Basé sur vos préférences de navigation ✨`;

  return { similar, discover, message, has_profile: true };
}

/* ═══════════════════════════════════════════════
   RIBBON INTELLIGENT
═══════════════════════════════════════════════ */
function renderRibbon() {
  const { similar, discover, has_profile } = computeSuggestions(8);
  const label    = document.getElementById('ribbonLabel');
  const badge    = document.getElementById('ribbonProfileBadge');
  const ribbonEl = document.getElementById('ribbonRow');

  if (has_profile && (similar.length || discover.length)) {
    label.innerHTML = `— <span>basé sur vos goûts</span>`;
    badge.style.display = 'inline-block';
    const picks = [...similar.slice(0,5), ...discover.slice(0,3)];
    ribbonEl.innerHTML = picks.map(b => {
      const isSim = b.type === 'similar';
      return `<div class="ribbon-card ${isSim?'similar-rec':'discover-rec'}" onclick="openModal(${b.id})">
        <span class="ribbon-badge ${isSim?'sim':'dis'}">${isSim?'💚 Pour vous':'🔭 Découverte'}</span>
        <div class="rc-genre">${b.genre}</div>
        <div class="rc-title">${b.title}</div>
        <div class="rc-author">${b.author}</div>
        <div class="rc-stars">${stars(b.rating)}</div>
      </div>`;
    }).join('');
  } else {
    label.innerHTML = '— <span>sélection éditoriale</span>';
    badge.style.display = 'none';
    const rated = new Set([...STATE.liked, ...STATE.disliked]);
    const top = BOOKS.filter(b => !rated.has(b.id)).sort((a,b)=>b.rating-a.rating).slice(0,8);
    ribbonEl.innerHTML = top.map(b =>
      `<div class="ribbon-card" onclick="openModal(${b.id})">
        <span class="ribbon-badge top">✦ Top</span>
        <div class="rc-genre">${b.genre}</div>
        <div class="rc-title">${b.title}</div>
        <div class="rc-author">${b.author}</div>
        <div class="rc-stars">${stars(b.rating)}</div>
      </div>`
    ).join('');
  }
}

/* ═══════════════════════════════════════════════
   SUGGESTIONS PANEL
═══════════════════════════════════════════════ */
function showSuggestions() {
  const panel = document.getElementById('suggestPanel');
  panel.classList.add('show');
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const { similar, discover, message, has_profile } = computeSuggestions(10);

  document.getElementById('suggestMsg').textContent = message;

  const bd = document.getElementById('suggestBreakdown');
  if (has_profile) {
    bd.innerHTML =
      `<span class="suggest-pill similar">💚 ${similar.length} similaire${similar.length>1?'s':''} (60%)</span>` +
      `<span class="suggest-pill discover">🔭 ${discover.length} découverte${discover.length>1?'s':''} (40%)</span>`;
  } else { bd.innerHTML = ''; }

  const simSec  = document.getElementById('similarSection');
  const simGrid = document.getElementById('suggestSimilar');
  if (similar.length) {
    simGrid.innerHTML = similar.map(b =>
      `<div class="suggest-card similar-card" onclick="openModal(${b.id})">
        <span class="suggest-type-badge similar-badge">💚 Votre style</span>
        <div class="rc-genre">${b.genre}</div>
        <div class="rc-title">${b.title}</div>
        <div class="rc-author">${b.author}</div>
        <div class="rc-stars">${stars(b.rating)}</div>
        <div class="suggest-reason">↳ ${b.reason}</div>
      </div>`).join('');
    simSec.style.display = 'block';
  } else { simSec.style.display = 'none'; }

  const discSec  = document.getElementById('discoverSection');
  const discGrid = document.getElementById('suggestDiscover');
  if (discover.length) {
    discGrid.innerHTML = discover.map(b =>
      `<div class="suggest-card discover-card" onclick="openModal(${b.id})">
        <span class="suggest-type-badge discover-badge">🔭 Découverte</span>
        <div class="rc-genre">${b.genre}</div>
        <div class="rc-title">${b.title}</div>
        <div class="rc-author">${b.author}</div>
        <div class="rc-stars">${stars(b.rating)}</div>
        <div class="suggest-reason">↳ ${b.reason}</div>
      </div>`).join('');
    discSec.style.display = 'block';
  } else { discSec.style.display = 'none'; }

  document.getElementById('noSuggest').style.display =
    (!similar.length && !discover.length) ? 'block' : 'none';
}

function hideSuggestions() {
  document.getElementById('suggestPanel').classList.remove('show');
}

/* ═══════════════════════════════════════════════
   BANDEAU TOP
═══════════════════════════════════════════════ */
function renderBanner() {
  document.getElementById('topBanner').innerHTML = TOP2026.map(t =>
    `<div class="banner-item" onclick="openModal(${t.id})">
      <span class="banner-item-rank">#${t.rank}</span>
      <span class="banner-item-title">${t.title}</span>
      <span class="banner-item-genre">${t.genre}</span>
    </div>`).join('');
}

/* ═══════════════════════════════════════════════
   ONGLETS GENRES
═══════════════════════════════════════════════ */
function getGenres() {
  return ['Tous', ...[...new Set(BOOKS.map(b => b.genre))].sort()];
}

function renderTabs() {
  const favGenre = getFavoriteGenre();
  document.getElementById('genreTabs').innerHTML = getGenres().map(g => {
    const isFav = g !== 'Tous' && g === favGenre;
    return `<button class="gtab ${g === currentGenre ? 'active' : ''} ${isFav ? 'fav-genre' : ''}" onclick="filterGenre('${g}')">
      ${g}${isFav ? '<span class="genre-heart">♥</span>' : ''}
    </button>`;
  }).join('');
}

function filterGenre(g) {
  currentGenre = g;
  quickFilter  = 'all';
  if (g !== 'Tous') {
    STATE.genreBrowse[g] = (STATE.genreBrowse[g] || 0) + 1;
    saveState();
  }
  renderTabs();
  renderQuickFilters();
  renderGrid();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setQuickFilter(f) { quickFilter = f; renderQuickFilters(); renderGrid(); }

function renderQuickFilters() {
  const unrated = BOOKS.filter(b => !STATE.liked.includes(b.id) && !STATE.disliked.includes(b.id)).length;
  document.getElementById('qf-all-count').textContent      = BOOKS.length;
  document.getElementById('qf-liked-count').textContent    = STATE.liked.length;
  document.getElementById('qf-disliked-count').textContent = STATE.disliked.length;
  document.getElementById('qf-unrated-count').textContent  = unrated;
  ['all','liked','disliked','unrated'].forEach(f => {
    document.getElementById(`qf-${f}`).classList.toggle('active-filter', quickFilter === f);
  });
}

/* ═══════════════════════════════════════════════
   LIKE / DISLIKE
═══════════════════════════════════════════════ */
function toggleLike(id, event) {
  if (event) event.stopPropagation();
  if (STATE.liked.includes(id)) {
    STATE.liked = STATE.liked.filter(i => i !== id);
    removeFromHistory(id);
    showToast('Retiré des aimés');
  } else {
    STATE.liked    = [...STATE.liked, id];
    STATE.disliked = STATE.disliked.filter(i => i !== id);
    addToHistory(id, 'like');
    showToast('💚 Ajouté à vos aimés !');
  }
  saveState();
  refreshAll();
}

function toggleDislike(id, event) {
  if (event) event.stopPropagation();
  if (STATE.disliked.includes(id)) {
    STATE.disliked = STATE.disliked.filter(i => i !== id);
    removeFromHistory(id);
    showToast('Retiré de "pas pour moi"');
  } else {
    STATE.disliked = [...STATE.disliked, id];
    STATE.liked    = STATE.liked.filter(i => i !== id);
    addToHistory(id, 'dislike');
    showToast('👎 Noté "pas pour moi"');
  }
  saveState();
  refreshAll();
}

function refreshAll() {
  renderGrid();
  renderTabs();
  renderRibbon();
  updateModalButtons();
  if (document.getElementById('suggestPanel').classList.contains('show')) showSuggestions();
}

function addToHistory(id, action) {
  STATE.history = STATE.history.filter(h => h.id !== id);
  STATE.history.push({ id, action, ts: Date.now() });
  if (STATE.history.length > 300) STATE.history = STATE.history.slice(-300);
}
function removeFromHistory(id) { STATE.history = STATE.history.filter(h => h.id !== id); }

/* ═══════════════════════════════════════════════
   GRILLE
═══════════════════════════════════════════════ */
function renderGrid() {
  const q = (document.getElementById('searchInput').value || '').toLowerCase();
  let books = BOOKS;
  if (currentGenre !== 'Tous') books = books.filter(b => b.genre === currentGenre);
  if (quickFilter === 'liked')    books = books.filter(b => STATE.liked.includes(b.id));
  if (quickFilter === 'disliked') books = books.filter(b => STATE.disliked.includes(b.id));
  if (quickFilter === 'unrated')  books = books.filter(b => !STATE.liked.includes(b.id) && !STATE.disliked.includes(b.id));
  if (q) books = books.filter(b =>
    b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q) ||
    b.genre.toLowerCase().includes(q) || b.tags.some(t => t.toLowerCase().includes(q))
  );

  const likeIcon    = `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 48 48"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="4" d="M15 8C8.925 8 4 12.925 4 19c0 11 13 21 20 23.326C31 40 44 30 44 19c0-6.075-4.925-11-11-11c-3.72 0-7.01 1.847-9 4.674A10.99 10.99 0 0 0 15 8"/></svg>`;
  const likedIcon   = `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 48 48"><path fill="#4a7c59" d="M34 9c-4.2 0-7.9 2.1-10 5.4C21.9 11.1 18.2 9 14 9C7.4 9 2 14.4 2 21c0 11.9 22 24 22 24s22-12 22-24c0-6.6-5.4-12-12-12"/></svg>`;
  const dislikeIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12.438 21.222a.6.6 0 0 1-.438-.03a.52.52 0 0 1-.28-.33l-.476-1.834a8.4 8.4 0 0 0-.72-1.844c-.485-.907-1.218-1.604-1.898-2.19l-1.438-1.24a.92.92 0 0 1-.315-.774l.812-9.392a.916.916 0 0 1 .911-.838h4.649c3.136 0 5.779 2.182 6.286 5.113l.705 4.08a.916.916 0 0 1-.901 1.073h-5.181c-.977 0-1.72.876-1.562 1.84l.663 4.044c.09.554.065 1.12-.076 1.664a.89.89 0 0 1-.596.611z" clip-rule="evenodd"/></svg>`;
  const detailIcon  = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"><path fill="currentColor" d="M8.5 17.5h7v-1h-7zm0-4h7v-1h-7zM5 21V3h9.5L19 7.5V21zm9-13V4H6v16h12V8zM6 4v4zv16z"/></svg>`;

  document.getElementById('bookGrid').innerHTML = books.length
    ? books.map(b => `
      <div class="book-card ${STATE.liked.includes(b.id)?'liked':''} ${STATE.disliked.includes(b.id)?'disliked':''}" onclick="openModal(${b.id})">
        <div class="bc-genre">${b.genre}</div>
        <div class="bc-title">${b.title}</div>
        <div class="bc-author">${b.author}</div>
        <div class="bc-stars">${stars(b.rating)}</div>
        <div class="bc-actions">
          <button class="bc-btn ${STATE.liked.includes(b.id)?'active-like':''}" onclick="toggleLike(${b.id},event)" title="J'aime">${STATE.liked.includes(b.id)?likedIcon:likeIcon}</button>
          <button class="bc-btn ${STATE.disliked.includes(b.id)?'active-dislike':''}" onclick="toggleDislike(${b.id},event)" title="Pas pour moi">${dislikeIcon}</button>
          <button class="bc-btn" onclick="event.stopPropagation();openModal(${b.id})" title="Détails">${detailIcon}</button>
        </div>
      </div>`).join('')
    : `<div style="grid-column:1/-1;text-align:center;color:var(--muted);padding:32px">Aucun livre trouvé.</div>`;

  updateStats();
}

function updateStats() {
  const favGenre = getFavoriteGenre();
  document.getElementById('statBooks').textContent    = BOOKS.length;
  document.getElementById('statGenres').textContent   = getGenres().length - 1;
  document.getElementById('statLiked').textContent    = STATE.liked.length;
  document.getElementById('statDisliked').textContent = STATE.disliked.length;
  document.getElementById('statFavGenre').textContent = favGenre || '—';
  document.getElementById('footerSaved').textContent  = STATE.history.length;
}

/* ═══════════════════════════════════════════════
   UTILITAIRES
═══════════════════════════════════════════════ */
function stars(r) {
  const full = Math.round(r);
  return '★'.repeat(full) + '☆'.repeat(5 - full) + ' ' + r;
}

function showToast(msg, duration = 2200) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), duration);
}

function formatDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString('fr-FR', { day:'numeric', month:'short', year:'numeric' });
}

/* ═══════════════════════════════════════════════
   MODAL
═══════════════════════════════════════════════ */
function openModal(id) {
  const b = BOOKS.find(x => x.id === id);
  if (!b) return;
  currentModal = id;
  const yearStr = b.year < 0 ? `${Math.abs(b.year)} av. J.-C.` : b.year;
  document.getElementById('mGenre').textContent  = `${b.genre} · ${yearStr}`;
  document.getElementById('mTitle').textContent  = b.title;
  document.getElementById('mAuthor').textContent = '✍️ ' + b.author;
  document.getElementById('mStars').textContent  = stars(b.rating);
  document.getElementById('mDesc').textContent   = b.description;
  document.getElementById('mTags').innerHTML     = b.tags.map(t => `<span class="m-tag">${t}</span>`).join('');
  document.getElementById('mFind').href = `https://books.google.com/search?q=${encodeURIComponent(b.title + ' ' + b.author)}`;
  const hist = STATE.history.find(h => h.id === id);
  const histEl = document.getElementById('mHistory');
  if (hist) {
    const verb = hist.action === 'like' ? '💚 Aimé' : '👎 Marqué "pas pour moi"';
    histEl.innerHTML = `${verb} <span>le ${formatDate(hist.ts)}</span>`;
  } else { histEl.textContent = ''; }
  updateModalButtons();
  document.getElementById('modal').classList.add('show');
}

function updateModalButtons() {
  if (currentModal === null) return;
  const id = currentModal;
  const likeBtn    = document.getElementById('mLike');
  const dislikeBtn = document.getElementById('mDislike');
  likeBtn.textContent = STATE.liked.includes(id) ? '💚 Aimé' : '👍 J\'aime';
  likeBtn.classList.toggle('active', STATE.liked.includes(id));
  dislikeBtn.textContent = STATE.disliked.includes(id) ? '🚫 Marqué' : '👎 Pas pour moi';
  dislikeBtn.classList.toggle('active', STATE.disliked.includes(id));
}

function closeModal(e) { if (e.target === document.getElementById('modal')) closeModalDirect(); }
function closeModalDirect() { document.getElementById('modal').classList.remove('show'); currentModal = null; }
function modalLike()    { if (currentModal !== null) toggleLike(currentModal); }
function modalDislike() { if (currentModal !== null) toggleDislike(currentModal); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModalDirect(); });

/* ═══════════════════════════════════════════════
   CHAT
═══════════════════════════════════════════════ */
function toggleChat() {
  chatOpen = !chatOpen;
  document.getElementById('chatPanel').classList.toggle('collapsed', !chatOpen);
  document.getElementById('chatToggle').textContent = chatOpen ? '▼' : '▲';
  if (chatOpen) document.getElementById('chatInput').focus();
}
function openChat() { if (!chatOpen) toggleChat(); document.getElementById('chatInput').focus(); }
function clearChat() {
  STATE.chatHistory = []; saveState();
  document.getElementById('chatMsgs').innerHTML = '';
  addMsg('Historique effacé. Repartons à zéro ! 📚', 'bot');
}
function sendChip(text) { document.getElementById('chatInput').value = text; sendChat(); }

function sendChat() {
  const input = document.getElementById('chatInput');
  const msg   = input.value.trim();
  if (!msg) return;
  input.value = '';
  addMsg(msg, 'user');

  const m = msg.toLowerCase();
  const likedBooks = STATE.liked.map(id => BOOKS.find(b => b.id === id)).filter(Boolean);
  const favGenre   = getFavoriteGenre();
  const { similar, discover } = computeSuggestions(6);
  let reply = '';

  if (any(m, ['bonjour','salut','hello','hey','bonsoir'])) {
    reply = favGenre
      ? `Bonjour ! 📚 Je vois que vous adorez la ${favGenre} (${likedBooks.filter(b=>b.genre===favGenre).length} livre${likedBooks.filter(b=>b.genre===favGenre).length>1?'s':''} aimés). Je vous ai préparé des suggestions 60% ${favGenre} + 40% découvertes !`
      : 'Bonjour ! Je suis votre assistant BookWise 📚\nAimez des livres pour que je comprenne vos goûts et vous propose des suggestions personnalisées !';
  } else if (any(m, ['profil','genre favori','goût','préférence'])) {
    if (favGenre) {
      const { sortedGenres } = buildUserProfile();
      const top3 = sortedGenres.slice(0,3).map(([g]) => g).join(', ');
      reply = `🎯 Votre profil :\n• Genre favori : ${favGenre}\n• Top genres : ${top3}\n• Livres aimés : ${likedBooks.length}\n\nLes recommandations du jour sont adaptées à ce profil !`;
    } else {
      reply = 'Vous n\'avez pas encore de profil. Aimez des livres et parcourez des genres pour que je vous connaisse mieux !';
    }
  } else if (any(m, ['aimé','aime','mes livres'])) {
    if (!likedBooks.length) {
      reply = 'Vous n\'avez pas encore aimé de livre ! Cliquez sur 👍 dans le catalogue.';
    } else {
      reply = `Vos ${likedBooks.length} livre(s) aimé(s) :\n${likedBooks.map(b=>`• "${b.title}" (${b.genre})`).join('\n')}\n\n💚 Excellent goût !`;
    }
  } else if (any(m, ['recomm','sugg','conseil','pour moi','que lire'])) {
    if (!similar.length && !discover.length) {
      reply = 'Aimez quelques livres d\'abord pour des suggestions personnalisées !';
    } else {
      const all = [...similar.slice(0,3), ...discover.slice(0,2)];
      reply = (favGenre ? `Basé sur votre passion pour la ${favGenre} :\n\n` : 'Suggestions :\n\n') +
        all.map((b,i) => `${i+1}. "${b.title}" de ${b.author}\n   ↳ ${b.reason}`).join('\n\n') +
        '\n\nCliquez sur ✨ Pour moi pour tout voir !';
    }
  } else if (any(m, ['top','meilleur','mieux noté'])) {
    const top = [...BOOKS].sort((a,b)=>b.rating-a.rating).slice(0,5);
    reply = '⭐ Top 5 du catalogue :\n' + top.map((b,i)=>`${i+1}. "${b.title}" — ${b.rating}★`).join('\n');
  } else if (any(m, ['fantasy','sci-fi','science-fiction','classique','philosophie','histoire','policier','roman','biographie','developpement','psychologie'])) {
    const genreMap = {
      'fantasy':'Fantasy','sci-fi':'Science-fiction','science-fiction':'Science-fiction',
      'classique':'Classique','philosophie':'Philosophie','histoire':'Histoire',
      'policier':'Policier','roman':'Roman','biographie':'Biographie',
      'developpement':'Developpement','psychologie':'Psychologie'
    };
    const found = Object.entries(genreMap).find(([k]) => m.includes(k));
    if (found) {
      const genre = found[1];
      const top = BOOKS.filter(b=>b.genre===genre).sort((a,b)=>b.rating-a.rating).slice(0,4);
      reply = `📚 Top ${genre} :\n${top.map((b,i)=>`${i+1}. "${b.title}" de ${b.author} (${b.rating}★)`).join('\n')}`;
    }
  } else if (any(m, ['combien','statist','catalogue'])) {
    const genres = [...new Set(BOOKS.map(b=>b.genre))];
    reply = `📊 Catalogue BookWise 2026 :\n• ${BOOKS.length} livres\n• ${genres.length} genres\n• ${likedBooks.length} aimés par vous\n• Genre favori : ${favGenre||'non défini'}`;
  } else if (any(m, ['aide','help','comment'])) {
    reply = '💡 Je peux :\n• Recommander selon vos goûts (60% similaires + 40% découvertes)\n• Analyser votre profil littéraire\n• Afficher le top des livres par genre\n• Montrer vos livres aimés\n\nCliquez sur ✨ Pour moi !';
  } else {
    reply = 'Je n\'ai pas bien compris 📚 Essayez : "recommande-moi", "mon profil", "top fantasy", "mes livres aimés"…';
  }

  setTimeout(() => addMsg(reply, 'bot'), 300);
}

function any(str, words) { return words.some(w => str.includes(w)); }

function addMsg(text, cls) {
  const msgs = document.getElementById('chatMsgs');
  const div  = document.createElement('div');
  div.className = 'msg ' + cls;
  div.style.whiteSpace = 'pre-line';
  div.textContent = text;
  msgs.appendChild(div);
  msgs.scrollTop = msgs.scrollHeight;
}

/* ═══════════════════════════════════════════════
   EXPORT & RESET
═══════════════════════════════════════════════ */
function exportPreferences() {
  const data = {
    exportDate: new Date().toISOString(),
    liked: STATE.liked.map(id => BOOKS.find(b=>b.id===id)?.title).filter(Boolean),
    disliked: STATE.disliked.map(id => BOOKS.find(b=>b.id===id)?.title).filter(Boolean),
    favoriteGenre: getFavoriteGenre(),
    genreBrowse: STATE.genreBrowse,
    totalActions: STATE.history.length
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = 'bookwise_preferences.json'; a.click();
  URL.revokeObjectURL(url);
  showToast('📤 Préférences exportées !');
}

function resetAll() {
  if (!confirm('Réinitialiser toutes vos préférences ? Action irréversible.')) return;
  STATE = { liked: [], disliked: [], history: [], chatHistory: [], genreBrowse: {} };
  saveState();
  currentGenre = 'Tous';
  quickFilter  = 'all';
  renderTabs();
  renderQuickFilters();
  renderGrid();
  renderRibbon();
  showToast('🗑️ Tout a été réinitialisé.');
}

/* ═══════════════════════════════════════════════
   INIT — déclenché après chargement du JSON
═══════════════════════════════════════════════ */
function init() {
  renderBanner();
  renderRibbon();
  renderTabs();
  renderQuickFilters();
  renderGrid();

  if (STATE.chatHistory.length === 0) {
    const favGenre = getFavoriteGenre();
    const welcomeMsg = favGenre
      ? `Bon retour ! 📚 Je me souviens que vous aimez la ${favGenre}.\nLes recommandations du jour sont personnalisées pour vous (60% ${favGenre} + 40% découvertes) !`
      : 'Bonjour ! Je suis votre assistant BookWise 📚\nAimez des livres et parcourez des genres pour que je vous connaisse mieux. Plus vous interagissez, plus les suggestions deviennent précises !';
    addMsg(welcomeMsg, 'bot');
  } else {
    STATE.chatHistory.slice(-20).forEach(m => addMsg(m.content, m.role === 'user' ? 'user' : 'bot'));
  }
}

/* ── Point d'entrée ── */
loadData();
