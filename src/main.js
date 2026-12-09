import './style.css';
import { supabase, supabaseConfigured } from './supabase.js';
import { CATALOG, displayTitle, buildHints, revealDesc, revealFact } from './data.js';

const HINT_MS = 12000;                 // un nouvel indice toutes les 12 s
const HINTS = 5;
const ROUND_MS = HINT_MS * HINTS;      // 60 s par manche
const REVEAL_MS = 8000;
const RES_STEPS = [9, 15, 24, 38, 64]; // résolution de la boîte pixelisée par indice
const POINTS = [1000, 800, 600, 400, 250];
const DIFFS = {
  facile: { label: 'Facile', size: 150, hint: 'Les 150 jeux ultra-célèbres.' },
  moyen: { label: 'Moyen', size: 400, hint: 'Les 400 jeux les plus connus.' },
  expert: { label: 'Expert', size: 1000, hint: 'Les 1 000 jeux de l’étagère.' },
};
const app = document.getElementById('app');
const clientId = localStorage.getItem('capyshelf-client-id') || (() => {
  const id = crypto.randomUUID();
  localStorage.setItem('capyshelf-client-id', id);
  return id;
})();

let room = null, players = [], answers = [], channel = null;
let renderedKey = '', starting = false;
let solo = null; // {diff, rounds:[game], idx, score, results, startedAt, phase, revealAt, wrong, found}
let roundState = { key: '', wrong: 0, done: false, composite: null, imgId: null };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const me = () => players.find((p) => p.client_id === clientId);
const isHost = () => room && room.host_client_id === clientId;
const state = () => room?.state || { phase: 'lobby' };
const gameById = (id) => CATALOG.find((g) => g.i === id);

/* ---------- Réponses tolérantes ---------- */
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/^(les|le|la|l|the)\s+/, '').replace(/[^a-z0-9]/g, '');
function lev(a, b) {
  const m = Array.from({ length: b.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= a.length; j++) m[0][j] = j;
  for (let i = 1; i <= b.length; i++) for (let j = 1; j <= a.length; j++)
    m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (b[i - 1] === a[j - 1] ? 0 : 1));
  return m[b.length][a.length];
}
function isCorrect(input, g) {
  const n = norm(input);
  if (n.length < 3) return false;
  const targets = [displayTitle(g), g.t, ...(g.al || [])].map(norm).filter((x) => x.length >= 2);
  return targets.some((t) => n === t || (t.length >= 6 && lev(n, t) <= 2)
    || (t.startsWith(n) && n.length >= Math.max(4, t.length - 3)));
}

/* ---------- Mascotte / marque ---------- */
// Petite mascotte SVG, comme CapyBaraoke : capybara simple, orange sur la tête, ondulations de rivière.
function mascotSvg(cls = 'mascot') {
  return `<svg class="${cls}" viewBox="0 0 220 190" role="img" aria-label="Mascotte capybara de CapyShelf, une orange sur la tête" xmlns="http://www.w3.org/2000/svg">
    <circle cx="66" cy="52" r="17" fill="#b97a3f"/><circle cx="66" cy="52" r="8" fill="#6f421d"/>
    <circle cx="154" cy="52" r="17" fill="#b97a3f"/><circle cx="154" cy="52" r="8" fill="#6f421d"/>
    <rect x="48" y="44" width="124" height="104" rx="46" fill="#c98a4b"/>
    <ellipse cx="110" cy="122" rx="42" ry="30" fill="#e3b078"/>
    <ellipse cx="110" cy="108" rx="17" ry="11" fill="#5b3a1e"/>
    <path d="M110 119v8M110 127c-6 7-16 7-22 1M110 127c6 7 16 7 22 1" fill="none" stroke="#5b3a1e" stroke-width="4" stroke-linecap="round"/>
    <circle cx="78" cy="88" r="7" fill="#241207"/><circle cx="142" cy="88" r="7" fill="#241207"/>
    <circle cx="80.5" cy="85.5" r="2.4" fill="#fff"/><circle cx="144.5" cy="85.5" r="2.4" fill="#fff"/>
    <ellipse cx="62" cy="108" rx="11" ry="7" fill="#ff8a1e" opacity=".45"/>
    <ellipse cx="158" cy="108" rx="11" ry="7" fill="#2dd4bf" opacity=".45"/>
    <circle cx="110" cy="34" r="19" fill="#ff8a1e"/>
    <path d="M110 16c2-8 10-12 18-11-1 9-8 14-18 11Z" fill="#4d9f6b"/>
    <path d="M18 164c14-10 28 4 42-4s28 4 42-4 28 4 42-4 28 4 42-4 14 2 16 4" fill="none" stroke="#2dd4bf" stroke-width="6" stroke-linecap="round" opacity=".9"/>
    <path d="M38 180c12-8 24 3 36-3s24 3 36-3 24 3 36-3 24 3 36-3" fill="none" stroke="#4d9f6b" stroke-width="5" stroke-linecap="round" opacity=".75"/>
  </svg>`;
}
const brandHtml = () => `<header class="brand">${mascotSvg()}
  <h1 class="logo">Capy<span>Shelf</span></h1>
  <p class="tagline">Devine la boîte de jeu, les pattes dans la rivière</p></header>`;
const brandBarHtml = () => `<div class="brand-bar">${mascotSvg('mascot mascot-small')}<span class="logo logo-small">Capy<span>Shelf</span></span></div>`;
function leaderboardHtml() {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return `<ol class="leaderboard">${sorted.map((p) =>
    `<li><span>${p.is_host ? '👑 ' : ''}${esc(p.pseudo)}${p.client_id === clientId ? ' (toi)' : ''}</span><strong>${p.score} pts</strong></li>`).join('')}</ol>`;
}

/* ---------- Boîte pixelisée ---------- */
function loadCover(game) {
  if (roundState.imgId === game.i && roundState.composite) return;
  roundState.imgId = game.i; roundState.composite = null;
  const img = new Image();
  img.onload = () => {
    const S = 560, comp = document.createElement('canvas');
    comp.width = S; comp.height = S;
    const x = comp.getContext('2d');
    x.fillStyle = '#160a2b'; x.fillRect(0, 0, S, S);
    const sc = Math.min(S / img.naturalWidth, S / img.naturalHeight);
    x.drawImage(img, (S - img.naturalWidth * sc) / 2, (S - img.naturalHeight * sc) / 2,
      img.naturalWidth * sc, img.naturalHeight * sc);
    roundState.composite = comp;
    drawCover(currentHintIndex());
  };
  img.src = `/covers/${game.i}.webp`; // une seule boîte chargée par manche
}
function drawCover(hintIdx, full = false) {
  const canvas = document.getElementById('cover');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#160a2b'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!roundState.composite) return;
  if (full) { ctx.imageSmoothingEnabled = true; ctx.drawImage(roundState.composite, 0, 0, canvas.width, canvas.height); return; }
  const res = RES_STEPS[Math.min(hintIdx, HINTS - 1)];
  const off = document.createElement('canvas'); off.width = res; off.height = res;
  off.getContext('2d').drawImage(roundState.composite, 0, 0, res, res);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
}
function currentHintIndex() {
  const startedAt = solo ? solo.startedAt : state().startedAt;
  if (!startedAt) return 0;
  return Math.max(0, Math.min(HINTS - 1, Math.floor((Date.now() - startedAt) / HINT_MS)));
}
function pointsNow() {
  const startedAt = solo ? solo.startedAt : state().startedAt;
  const idx = currentHintIndex();
  const intoStep = Math.max(0, Math.min(1, (Date.now() - startedAt - idx * HINT_MS) / HINT_MS));
  return Math.max(50, Math.round(POINTS[idx] * (1 - 0.3 * intoStep)) - 50 * roundState.wrong);
}

/* ---------- Accueil ---------- */
function renderHome(error = '') {
  renderedKey = 'home'; solo = null;
  const diffOpts = Object.entries(DIFFS).map(([id, d]) =>
    `<option value="${id}">${d.label} — ${d.hint}</option>`).join('');
  app.innerHTML = `<section class="card">
    ${brandHtml()}
    <p>Une boîte de jeu culte, pixelisée à mort. Un indice toutes les 12 secondes, la boîte se dépixelise… trouve avant les autres !</p>
    ${error ? `<p class="warn">${esc(error)}</p>` : ''}
    <h2>🎮 Solo</h2>
    <label>Niveau <select id="solo-diff">${diffOpts}</select></label>
    <label>Manches <select id="solo-rounds">${[5, 10, 15].map((n) => `<option ${n === 10 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <button id="solo-start" class="primary">Jouer en solo</button>
    <hr><h2>👥 Multijoueur</h2>
    ${supabaseConfigured ? `
    <label>Ton pseudo <input id="pseudo" maxlength="20" placeholder="Ex. Hakken" value="${esc(localStorage.getItem('capyshelf-pseudo') || '')}"></label>
    <button id="create" class="primary">Créer une room</button>
    <label>Code de la room <input id="code" maxlength="6" placeholder="ABC123" style="text-transform:uppercase"></label>
    <button id="join">Rejoindre</button>`
    : `<p class="warn">⚠️ Configuration Supabase manquante : le multijoueur ne peut pas démarrer.</p>
       <p>Définis <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code> (voir le README), puis redéploie. Le solo marche sans.</p>`}
  </section>`;
  document.getElementById('solo-start').onclick = () => startSolo(
    document.getElementById('solo-diff').value, Number(document.getElementById('solo-rounds').value));
  if (supabaseConfigured) {
    document.getElementById('create').onclick = () => enterRoom(true);
    document.getElementById('join').onclick = () => enterRoom(false);
  }
}

/* ---------- Solo ---------- */
function pickGames(diff, count) {
  const pool = CATALOG.slice(0, DIFFS[diff].size).slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, count);
}
function startSolo(diff, count) {
  solo = { diff, rounds: pickGames(diff, count), idx: 0, score: 0, results: [], phase: 'playing', startedAt: Date.now() + 1500, revealAt: 0 };
  roundState = { key: '', wrong: 0, done: false, composite: null, imgId: null };
  renderedKey = ''; render();
}

/* ---------- Rooms Supabase ---------- */
// Tables partagées avec CapyBaraoke : les codes CapyShelf commencent par « S »
// et la room est marquée category='capyshelf' pour ne jamais se mélanger.
const makeCode = () => 'S' + Array.from({ length: 5 }, () =>
  'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');
async function enterRoom(create) {
  const pseudo = document.getElementById('pseudo').value.trim();
  if (!pseudo) return renderHome('Choisis un pseudo d’abord.');
  localStorage.setItem('capyshelf-pseudo', pseudo);
  try {
    let code;
    if (create) {
      code = makeCode();
      const { error } = await supabase.from('rooms').insert({ code, host_client_id: clientId, category: 'capyshelf' });
      if (error) throw error;
    } else {
      code = document.getElementById('code').value.trim().toUpperCase();
      if (code.length !== 6) return renderHome('Le code fait 6 caractères.');
      const { data, error } = await supabase.from('rooms').select('*').eq('code', code).maybeSingle();
      if (error) throw error;
      if (!data || data.category !== 'capyshelf') return renderHome('Room introuvable, vérifie le code.');
    }
    const { error: pErr } = await supabase.from('players')
      .upsert({ room_code: code, client_id: clientId, pseudo, is_host: create }, { onConflict: 'room_code,client_id' });
    if (pErr) throw pErr;
    await loadRoom(code); subscribe(code); renderedKey = ''; render();
  } catch (e) { renderHome(`Erreur : ${e.message || e}`); }
}
async function loadRoom(code) {
  const [{ data: r }, { data: ps }] = await Promise.all([
    supabase.from('rooms').select('*').eq('code', code).single(),
    supabase.from('players').select('*').eq('room_code', code).order('created_at'),
  ]);
  room = r; players = ps || [];
  await loadAnswers();
}
async function loadAnswers() {
  if (!room) return;
  const { data } = await supabase.from('answers').select('*')
    .eq('room_code', room.code).eq('round_index', state().roundIndex ?? -1);
  answers = data || [];
}
function subscribe(code) {
  if (channel) supabase.removeChannel(channel);
  channel = supabase.channel(`shelf-room-${code}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `code=eq.${code}` },
      (payload) => { room = payload.new; loadAnswers().then(() => render(true)); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `room_code=eq.${code}` },
      async () => {
        const { data } = await supabase.from('players').select('*').eq('room_code', code).order('created_at');
        players = data || []; render(true);
      })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'answers', filter: `room_code=eq.${code}` },
      async () => { await loadAnswers(); render(true); })
    .subscribe();
}
async function updateRoom(patch) {
  const { data, error } = await supabase.from('rooms')
    .update({ ...patch, updated_at: new Date().toISOString() }).eq('code', room.code).select().single();
  if (error) throw error;
  room = data;
}
function renderLobby() {
  renderedKey = 'lobby';
  const host = isHost();
  app.innerHTML = `<section class="card">
    ${brandBarHtml()}
    <h1>Room <span class="code">${esc(room.code)}</span></h1>
    <p>Partage ce code à tes potes pour qu’ils rejoignent.</p>
    <h2>Joueurs (${players.length})</h2>${leaderboardHtml()}
    <label>Niveau <select id="set-diff" ${host ? '' : 'disabled'}>
      ${Object.entries(DIFFS).map(([id, d]) => `<option value="${id}" ${room.difficulty === id ? 'selected' : ''}>${d.label} — ${d.hint}</option>`).join('')}
    </select></label>
    <label>Nombre de manches <select id="set-rounds" ${host ? '' : 'disabled'}>
      ${[5, 10, 15].map((n) => `<option value="${n}" ${room.rounds_count === n ? 'selected' : ''}>${n}</option>`).join('')}
    </select></label>
    ${host ? `<button id="start" class="primary" ${starting ? 'disabled' : ''}>Lancer la partie</button>`
      : '<p>En attente de l’hôte…</p>'}
    <p id="lobby-error" class="warn"></p>
  </section>`;
  if (!host) return;
  document.getElementById('set-diff').onchange = async (e) => { await updateRoom({ difficulty: e.target.value }); render(); };
  document.getElementById('set-rounds').onchange = async (e) => { await updateRoom({ rounds_count: Number(e.target.value) }); render(); };
  document.getElementById('start').onclick = startMulti;
}
async function startMulti() {
  if (starting) return;
  starting = true;
  try {
    const rounds = pickGames(room.difficulty, room.rounds_count).map((g) => g.i);
    await supabase.from('answers').delete().eq('room_code', room.code);
    await supabase.from('players').update({ score: 0 }).eq('room_code', room.code);
    players = players.map((p) => ({ ...p, score: 0 })); answers = [];
    roundState = { key: '', wrong: 0, done: false, composite: null, imgId: null };
    await updateRoom({ state: { phase: 'playing', roundIndex: 0, rounds, startedAt: Date.now() + 3000 } });
  } catch (e) {
    const el = document.getElementById('lobby-error');
    if (el) el.textContent = `Impossible de lancer : ${e.message || e}`;
  } finally { starting = false; renderedKey = ''; render(); }
}

/* ---------- Manche (solo + multi) ---------- */
function currentGame() {
  if (solo) return solo.rounds[solo.idx];
  const s = state();
  return s.rounds ? gameById(s.rounds[s.roundIndex]) : null;
}
function myAnswer() { return answers.find((a) => a.client_id === clientId); }
function renderPlaying() {
  const game = currentGame();
  if (!game) return;
  const idx = solo ? solo.idx : state().roundIndex;
  const total = solo ? solo.rounds.length : state().rounds.length;
  const done = solo ? roundState.done : Boolean(myAnswer());
  const key = `playing-${solo ? 'solo' : room.code}-${idx}-${done}`;
  if (renderedKey === key) { updateDynamic(); return; }
  renderedKey = key;
  if (roundState.key !== key.split('-').slice(0, 3).join('-')) {
    roundState = { key: key.split('-').slice(0, 3).join('-'), wrong: 0, done: false, composite: null, imgId: null };
  }
  const hints = buildHints(game);
  app.innerHTML = `<section class="card">
    <header class="row"><span>Manche ${idx + 1}/${total}</span>
      <span>${esc(DIFFS[solo ? solo.diff : room.difficulty].label)}${solo ? ` · ${solo.score} pts` : ''}</span></header>
    <div class="cover-wrap"><canvas id="cover" width="560" height="560" aria-label="Boîte de jeu pixelisée"></canvas>
      ${mascotSvg('mascot mascot-corner')}</div>
    <div class="timer"><div id="timer-bar"></div></div>
    <p id="countdown" class="hint"></p>
    <ol class="hints">${hints.map((h, i) => `<li data-hint="${i}" class="hidden-hint">${esc(h)}</li>`).join('')}</ol>
    ${done
      ? `<p class="ok">Trouvé ! +${solo ? solo.results[solo.results.length - 1]?.points ?? 0 : myAnswer().points} pts. ${solo ? '' : 'En attente des autres…'}</p>`
      : `<label>Ta réponse <input id="guess" autocomplete="off" placeholder="Nom du jeu…"></label>
         <button id="guess-btn" class="primary">Valider</button>
         <p id="feedback" class="warn"></p>
         <p class="hint">Récompense actuelle : <strong id="reward">${POINTS[0]}</strong> pts · −50 par erreur</p>`}
    ${solo ? '' : `<p class="hint">${answers.length}/${players.length} joueur(s) ont trouvé</p><h2>Classement</h2><div id="board">${leaderboardHtml()}</div>`}
  </section>`;
  loadCover(game);
  drawCover(currentHintIndex());
  if (!done) {
    const submit = () => submitGuess(game);
    document.getElementById('guess-btn').onclick = submit;
    document.getElementById('guess').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    document.getElementById('guess').focus();
  }
  updateDynamic();
}
async function submitGuess(game) {
  const input = document.getElementById('guess');
  const val = input.value.trim();
  if (!val) return;
  if (!isCorrect(val, game)) {
    roundState.wrong++;
    const fb = document.getElementById('feedback');
    const known = CATALOG.some((g) => isCorrect(val, g));
    if (fb) fb.textContent = known
      ? `« ${val} » est bien sur l’étagère… mais ce n’est pas cette boîte. −50 pts.`
      : `« ${val} » ? Le capybara secoue la tête. −50 pts.`;
    input.value = ''; input.focus();
    updateDynamic();
    return;
  }
  const points = pointsNow();
  if (solo) {
    solo.score += points;
    solo.results.push({ game, points });
    roundState.done = true;
    solo.phase = 'reveal'; solo.revealAt = Date.now();
    renderedKey = ''; render();
    return;
  }
  const player = me();
  if (!player || myAnswer()) return;
  const { error } = await supabase.from('answers').insert({
    room_code: room.code, round_index: state().roundIndex, player_id: player.id,
    client_id: clientId, answer: { guess: val }, points,
  });
  if (error) return;
  answers = [...answers, { client_id: clientId, player_id: player.id, points, round_index: state().roundIndex }];
  const newScore = player.score + points;
  players = players.map((p) => (p.id === player.id ? { ...p, score: newScore } : p));
  await supabase.from('players').update({ score: newScore }).eq('id', player.id);
  renderedKey = ''; render();
}
function renderReveal() {
  const game = currentGame();
  if (!game) return;
  const idx = solo ? solo.idx : state().roundIndex;
  const total = solo ? solo.rounds.length : state().rounds.length;
  const key = `reveal-${solo ? 'solo' : room.code}-${idx}-${answers.length}`;
  if (renderedKey === key) return;
  renderedKey = key;
  const nameOf = (a) => players.find((p) => p.id === a.player_id)?.pseudo || '?';
  app.innerHTML = `<section class="card">
    ${brandBarHtml()}
    <h1>Manche ${idx + 1}/${total}</h1>
    <div class="cover-wrap"><canvas id="cover" width="560" height="560" aria-label="Boîte du jeu"></canvas></div>
    <p class="answer"><strong>${esc(displayTitle(game))}</strong>${displayTitle(game) !== game.t ? `<br><span class="hint">${esc(game.t)}</span>` : ''}</p>
    <p>${esc(revealDesc(game))}</p>
    <p class="hint">${[game.y, game.p && `${game.p} joueurs`, game.d, game.des && `signé ${game.des}`,
      game.rk && `${game.rk}ᵉ mondial BGG`].filter(Boolean).map(esc).join(' · ')}</p>
    <p class="fact">💡 ${esc(revealFact(game))}</p>
    ${solo
      ? `<p class="ok">+${solo.results[solo.results.length - 1]?.points ?? 0} pts · Score : ${solo.score} pts</p>
         <button id="next" class="primary">${idx + 1 >= total ? 'Voir les résultats' : 'Manche suivante'}</button>`
      : `<ul class="round-answers">${answers.map((a) =>
          `<li><span>${esc(nameOf(a))}</span><strong>+${a.points} pts</strong></li>`).join('') || '<li>Personne n’a trouvé</li>'}</ul>
         <h2>Classement</h2>${leaderboardHtml()}`}
  </section>`;
  loadCover(game);
  drawCover(HINTS - 1, true);
  if (solo) document.getElementById('next').onclick = () => {
    if (solo.idx + 1 >= solo.rounds.length) { solo.phase = 'finished'; }
    else {
      solo.idx++; solo.phase = 'playing'; solo.startedAt = Date.now() + 1500;
      roundState = { key: '', wrong: 0, done: false, composite: null, imgId: null };
    }
    renderedKey = ''; render();
  };
}
function renderFinished() {
  const rounds = solo ? solo.rounds : (state().rounds || []).map(gameById).filter(Boolean);
  const key = `finished-${solo ? solo.score : players.map((p) => p.score).join(',')}`;
  if (renderedKey === key) return;
  renderedKey = key;
  const rank = solo
    ? (solo.score >= 7000 ? '🏆 Gardien légendaire de l’étagère' : solo.score >= 4500 ? '🦫 Capybara ludophile confirmé'
      : solo.score >= 2500 ? '📚 Amateur d’étagère' : '🌱 Découvreur en herbe')
    : '';
  app.innerHTML = `<section class="card">
    ${brandBarHtml()}
    <h1>🏆 Résultats</h1>
    ${solo ? `<p class="answer"><strong>${solo.score} pts</strong><br>${rank}</p>` : leaderboardHtml()}
    <h2>Les jeux</h2>
    <ol class="recap">${rounds.map((g, i) =>
      `<li><strong>${esc(displayTitle(g))}</strong>${solo ? ` — +${solo.results[i]?.points ?? 0} pts` : ''}</li>`).join('')}</ol>
    ${solo || isHost()
      ? `<button id="again" class="primary">${solo ? 'Rejouer' : 'Rejouer (retour au lobby)'}</button>`
      : '<p>En attente de l’hôte pour rejouer…</p>'}
    <button id="home">Accueil</button>
  </section>`;
  document.getElementById('home').onclick = () => { room = null; renderHome(); };
  const again = document.getElementById('again');
  if (again) again.onclick = async () => {
    if (solo) return renderHome();
    await supabase.from('players').update({ score: 0 }).eq('room_code', room.code);
    await updateRoom({ state: { phase: 'lobby' } });
    renderedKey = ''; render();
  };
}

/* ---------- Horloge ---------- */
function updateDynamic() {
  const startedAt = solo ? solo.startedAt : state().startedAt;
  const phase = solo ? solo.phase : state().phase;
  if (phase !== 'playing' || !startedAt) return;
  const left = startedAt + ROUND_MS - Date.now();
  const bar = document.getElementById('timer-bar');
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, (left / ROUND_MS) * 100))}%`;
  const cd = document.getElementById('countdown');
  const hintIdx = currentHintIndex();
  if (cd) cd.textContent = left > ROUND_MS
    ? `Ça commence dans ${Math.ceil((left - ROUND_MS) / 1000)}…`
    : `Indice ${hintIdx + 1}/${HINTS} · ${Math.max(0, Math.ceil(left / 1000))} s`;
  document.querySelectorAll('[data-hint]').forEach((el) => {
    el.classList.toggle('hidden-hint', Number(el.dataset.hint) > hintIdx || left > ROUND_MS);
  });
  const reward = document.getElementById('reward');
  if (reward) reward.textContent = pointsNow();
  drawCover(hintIdx);
  const board = document.getElementById('board');
  if (board) board.innerHTML = leaderboardHtml();
}
function render(soft = false) {
  if (solo) {
    if (solo.phase === 'playing') renderPlaying();
    else if (solo.phase === 'reveal') renderReveal();
    else renderFinished();
  } else if (!room) return renderHome();
  else {
    const phase = state().phase;
    if (phase === 'lobby') renderLobby();
    else if (phase === 'playing') renderPlaying();
    else if (phase === 'reveal') renderReveal();
    else if (phase === 'finished') renderFinished();
  }
  if (soft) updateDynamic();
}
async function tick() {
  updateDynamic();
  const now = Date.now();
  if (solo) {
    if (solo.phase === 'playing' && now > solo.startedAt + ROUND_MS && !roundState.done) {
      solo.results.push({ game: solo.rounds[solo.idx], points: 0 });
      solo.phase = 'reveal'; solo.revealAt = now; renderedKey = ''; render();
    }
    return;
  }
  if (!room || !isHost()) return;
  const s = state();
  try {
    if (s.phase === 'playing' && (now > s.startedAt + ROUND_MS
      || (players.length > 0 && answers.length >= players.length && now > s.startedAt))) {
      await loadAnswers();
      await updateRoom({ state: { ...s, phase: 'reveal', revealAt: now } });
      renderedKey = ''; render();
    } else if (s.phase === 'reveal' && now > (s.revealAt || 0) + REVEAL_MS) {
      const next = s.roundIndex + 1;
      if (next >= s.rounds.length) await updateRoom({ state: { ...s, phase: 'finished' } });
      else {
        answers = [];
        roundState = { key: '', wrong: 0, done: false, composite: null, imgId: null };
        await updateRoom({ state: { ...s, phase: 'playing', roundIndex: next, startedAt: now + 2500 } });
      }
      renderedKey = ''; render();
    }
  } catch { /* réessai au prochain tick */ }
}
setInterval(tick, 250);
renderHome();
