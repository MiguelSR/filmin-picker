/*
 * Filmin Picker — bookmarklet
 * ---------------------------
 * Se ejecuta DENTRO de www.filmin.es y reutiliza la sesión activa del navegador.
 * No contiene credenciales: todo se lee en tiempo de ejecución, igual que hace la web de Filmin:
 *   - X-Authorization-Session-Id   ← cookie `filmin_session`
 *   - X-Authorization-Remember-Me  ← cookie `remember_web_<hash>`
 *   - X-User-Profile-Id            ← window.USER_PROFILE_ID
 *   - X-Client-Id / -Version + URL ← config del bundle JS público de la propia web
 *
 * install.html carga este fichero y convierte la función en el enlace `javascript:` del marcador.
 */
function filminPicker() {
  const ROOT_ID = "filmin-picker-root";
  const CACHE_KEY = "filminPicker.cache.v2";
  const PREFS_KEY = "filminPicker.prefs.v1";
  const CACHE_TTL = 60 * 60 * 1000; // 1 hora

  // Si ya está abierto, el segundo clic lo cierra.
  const existing = document.getElementById(ROOT_ID);
  if (existing) { existing.remove(); return; }

  if (!/(^|\.)filmin\.(es|pt)$/.test(location.hostname)) {
    if (confirm("Filmin Picker funciona dentro de filmin.es con tu sesión iniciada.\n\n¿Abrir filmin.es ahora?")) {
      location.href = "https://www.filmin.es/";
    }
    return;
  }

  // ── Almacenamiento seguro ──────────────────────────────────────────────────
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  // ── Sesión (cookies + perfil) ──────────────────────────────────────────────
  function readCookie(re) {
    const m = document.cookie.match(re);
    return m ? decodeURIComponent(m[1]) : null;
  }
  function getSession() {
    return {
      sessionId: readCookie(/(?:^|;\s*)filmin_session=([^;]+)/),
      rememberMe: readCookie(/(?:^|;\s*)remember_web_[0-9a-f]+=([^;]+)/),
      profileId: window.USER_PROFILE_ID || null,
    };
  }

  // ── Config del cliente (clientId, versión y URL de la API) ─────────────────
  // Se extrae del bundle JS que la propia web ya ha cargado (sale de la caché HTTP).
  async function getClientConfig() {
    const urls = new Set();
    document.querySelectorAll('script[src], link[rel="modulepreload"][href]').forEach((el) => {
      const u = el.src || el.href;
      if (/\.js(\?|$)/.test(u) && u.startsWith(location.origin)) urls.add(u);
    });
    performance.getEntriesByType("resource").forEach((r) => {
      if (/\.js(\?|$)/.test(r.name) && r.name.startsWith(location.origin)) urls.add(r.name);
    });
    // El chunk de config suele ser pequeño; los de "logger"/"config"/"env" primero.
    const ordered = [...urls].sort((a, b) => score(b) - score(a));
    function score(u) { return /logger|config|env|constants/i.test(u) ? 2 : /uapi/i.test(u) ? 1 : 0; }

    let fallbackVersion = null;
    for (const url of ordered.slice(0, 60)) {
      let text;
      try { text = await (await fetch(url, { credentials: "same-origin" })).text(); } catch { continue; }
      const m = text.match(/[`"'](https:\/\/uapi\.[a-z0-9.-]+)[`"']([\s\S]{0,600})/);
      if (m) {
        const tail = m[2];
        const id = tail.match(/[`"']([A-Za-z0-9]{12,32})[`"']/);
        const ver = tail.match(/[`"']([0-9a-f]{40})[`"']/);
        if (id) return { apiBase: m[1], clientId: id[1], clientVersion: ver ? ver[1] : fallbackVersion };
      }
      if (!fallbackVersion) {
        const sv = text.match(/SENTRY_RELEASE=\{id:[`"'][\d.]+-([0-9a-f]{40})/);
        if (sv) fallbackVersion = sv[1];
      }
    }
    throw new Error("No he encontrado la configuración del cliente en el JS de Filmin. Puede que hayan cambiado la web.");
  }

  // ── API ────────────────────────────────────────────────────────────────────
  class AuthError extends Error {}

  async function fetchWatchlist(onProgress) {
    const s = getSession();
    if (!s.sessionId && !s.rememberMe) throw new AuthError("No hay sesión de Filmin en este navegador. Inicia sesión y vuelve a probar.");
    const cfg = await getClientConfig();

    const headers = {
      accept: "application/json",
      "X-Client-Id": cfg.clientId,
      "X-Device-Model": "See User Agent",
      "X-Device-OS-Version": "See User Agent",
    };
    if (cfg.clientVersion) headers["X-Client-Version"] = cfg.clientVersion;
    if (s.sessionId) headers["X-Authorization-Session-Id"] = s.sessionId;
    if (s.rememberMe) headers["X-Authorization-Remember-Me"] = s.rememberMe;
    if (s.profileId) headers["X-User-Profile-Id"] = s.profileId;

    const movies = [];
    let searchAfter = null;
    for (let page = 1; page <= 50; page++) {
      onProgress(`Cargando página ${page}…`);
      const qs = new URLSearchParams({ limit: "60" });
      if (searchAfter) qs.set("search_after", Array.isArray(searchAfter) ? searchAfter.join(",") : searchAfter);
      const r = await fetch(`${cfg.apiBase}/auth/watch-later?${qs}`, { headers });
      if (r.status === 401 || r.status === 403) throw new AuthError("La sesión ha caducado o no es válida. Recarga filmin.es (o vuelve a iniciar sesión).");
      if (!r.ok) throw new Error(`Error de la API: HTTP ${r.status}`);
      const body = await r.json();
      const items = body.data || [];
      if (!items.length) break;
      items.forEach((it) => { const m = parseItem(it); if (m) movies.push(m); });
      searchAfter = body.metadata && body.metadata.search_after;
      if (!searchAfter) break;
    }
    return movies;
  }

  function findImage(item) {
    // La forma exacta de las imágenes no está documentada: busca la primera URL de imagen
    // bajo una clave que parezca póster/imagen, prefiriendo las verticales.
    const found = [];
    (function walk(o, path, depth) {
      if (!o || depth > 5) return;
      if (typeof o === "string") {
        if (/^https?:\/\/.+\.(jpe?g|png|webp)(\?|$)/i.test(o) && /poster|image|card|cover/i.test(path)) found.push({ url: o, path });
        return;
      }
      if (typeof o === "object") for (const k in o) walk(o[k], path + "." + k, depth + 1);
    })(item, "", 0);
    const pick = found.find((f) => /poster|vertical/i.test(f.path)) || found[0];
    return pick ? pick.url : null;
  }

  // El `type` de la API va en inglés, pero las URLs públicas usan la ruta en español.
  const URL_SEGMENT = { film: "pelicula", short: "corto", serie: "serie", series: "serie", episode: "serie" };

  function parseItem(item) {
    const title = (item.title || "").trim();
    if (!title) return null;
    const type = item.type || "film";
    const avail = item.availability || {};
    return {
      id: item.id || title,
      title,
      type,
      duration: Number.isFinite(item.duration_in_minutes) ? item.duration_in_minutes : null,
      year: item.year ? String(item.year) : "",
      url: item.slug ? `https://www.filmin.es/${URL_SEGMENT[type] || "pelicula"}/${item.slug}` : "",
      directors: item.director_names || [],
      genres: (item.genres || []).map((g) => g && g.name).filter(Boolean),
      countries: (item.countries || []).map((c) => c && c.name).filter(Boolean),
      rating: item.avg_votes || null,
      quality: item.quality_code || "",
      nearExp: !!avail.is_near_expiration,
      comingSoon: !!avail.is_coming_soon,
      excerpt: (item.excerpt || "").trim(),
      image: findImage(item),
    };
  }

  // ── Lógica ─────────────────────────────────────────────────────────────────
  function parseDuration(raw) {
    raw = (raw || "").trim().toLowerCase();
    if (/^\d+$/.test(raw)) return parseInt(raw, 10);
    let h = 0, m = 0;
    const mh = raw.match(/(\d+)\s*h/);
    if (mh) h = +mh[1];
    let mm = raw.match(/(\d+)\s*min/) || raw.match(/(\d+)\s*m(?:[^a-z]|$)/);
    if (mm) m = +mm[1];
    else if (mh) { const t = raw.match(/h\s*(\d+)$/); if (t) m = +t[1]; }
    const total = h * 60 + m;
    return total > 0 ? total : null;
  }
  const fmtDur = (min) => { const h = Math.floor(min / 60), m = min % 60; return h ? `${h}h ${String(m).padStart(2, "0")}min` : `${m}min`; };
  const isShort = (m) => m.type === "short";
  const isSerie = (m) => /^(serie|series|episode)$/.test(m.type);
  const kindLabel = (m) => (isShort(m) ? "corto" : isSerie(m) ? "serie" : "película");
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // ── UI ─────────────────────────────────────────────────────────────────────
  const host = document.createElement("div");
  host.id = ROOT_ID;
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "open" });
  document.body.appendChild(host);

  root.innerHTML = `
  <style>
    :host { all: initial; }
    * { box-sizing: border-box; }
    .backdrop { position: fixed; inset: 0; background: rgba(8,8,10,.62); backdrop-filter: blur(3px);
      display: flex; align-items: flex-start; justify-content: center; padding: 6vh 16px 16px; overflow-y: auto;
      font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #eceae6; }
    .panel { width: 100%; max-width: 560px; background: #17171a; border: 1px solid #2c2c31; border-radius: 14px;
      box-shadow: 0 24px 60px rgba(0,0,0,.5); overflow: hidden; }
    header { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; border-bottom: 1px solid #26262b; }
    h1 { margin: 0; font-size: 17px; font-weight: 650; letter-spacing: .01em; }
    .muted { color: #9a979f; font-size: 13px; }
    .x { all: unset; cursor: pointer; width: 30px; height: 30px; border-radius: 8px; display: grid; place-items: center; color: #9a979f; font-size: 20px; }
    .x:hover { background: #26262b; color: #fff; }
    .body { padding: 18px 20px 20px; }
    form { display: grid; gap: 12px; }
    label.field { display: grid; gap: 6px; font-size: 13px; color: #b9b6bd; }
    .row { display: flex; gap: 8px; }
    input[type=text] { flex: 1; min-width: 0; background: #0f0f11; color: #fff; border: 1px solid #34343a; border-radius: 9px;
      padding: 10px 12px; font: inherit; outline: none; }
    input[type=text]:focus { border-color: #e8384f; box-shadow: 0 0 0 3px rgba(232,56,79,.25); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { all: unset; cursor: pointer; padding: 4px 10px; border: 1px solid #34343a; border-radius: 999px; font-size: 13px; color: #cfccd3; }
    .chip:hover { border-color: #5a5a62; color: #fff; }
    .chip.on { background: #e8384f; border-color: #e8384f; color: #fff; }
    .chip .n { opacity: .6; margin-left: 4px; font-size: 12px; }
    .filters { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .gbtn { all: unset; cursor: pointer; padding: 6px 12px; border: 1px solid #34343a; border-radius: 9px; font-size: 14px; color: #d6d3da; }
    .gbtn:hover, .gbtn[aria-expanded=true] { border-color: #5a5a62; color: #fff; }
    .gbtn.active { border-color: #e8384f; color: #fff; }
    .genres { display: grid; gap: 8px; padding: 12px; border: 1px solid #26262b; border-radius: 10px; background: #121214; }
    .genres[hidden] { display: none; }
    .genres .head { display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #9a979f; }
    .toggles { display: flex; gap: 18px; flex-wrap: wrap; }
    .toggle { display: flex; align-items: center; gap: 10px; cursor: pointer; user-select: none; font-size: 14px; color: #d6d3da; }
    .toggle input { appearance: none; width: 36px; height: 20px; border-radius: 999px; background: #34343a; position: relative; cursor: pointer; transition: background .15s; margin: 0; }
    .toggle input::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .15s; }
    .toggle input:checked { background: #e8384f; }
    .toggle input:checked::after { transform: translateX(16px); }
    .btn { all: unset; cursor: pointer; text-align: center; padding: 10px 16px; border-radius: 9px; font-weight: 600; background: #e8384f; color: #fff; }
    .btn:hover { background: #f04a60; }
    .btn.secondary { background: #26262b; color: #eceae6; font-weight: 500; }
    .btn.secondary:hover { background: #303036; }
    .btn[disabled] { opacity: .5; pointer-events: none; }
    .status { margin-top: 14px; font-size: 14px; color: #b9b6bd; }
    .error { margin-top: 14px; padding: 12px 14px; border-radius: 10px; background: rgba(232,56,79,.12); border: 1px solid rgba(232,56,79,.35); color: #ffc9d0; font-size: 14px; }
    .warn { color: #f3c969; }
    .card { margin-top: 18px; display: grid; grid-template-columns: 110px 1fr; gap: 16px; padding-top: 18px; border-top: 1px solid #26262b; }
    .card.noimg { grid-template-columns: 1fr; }
    .poster { width: 110px; aspect-ratio: 2/3; object-fit: cover; border-radius: 8px; background: #26262b; }
    .title { font-size: 19px; font-weight: 700; margin: 0 0 2px; color: #fff; text-decoration: none; display: inline; }
    a.title:hover { text-decoration: underline; }
    .meta { display: grid; gap: 3px; margin-top: 8px; font-size: 13.5px; color: #b9b6bd; }
    .dur { color: #fff; font-weight: 600; }
    .excerpt { margin-top: 10px; font-size: 13.5px; color: #cfccd3; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
    .actions { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
    footer { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 12px 20px; border-top: 1px solid #26262b; }
    .link { all: unset; cursor: pointer; color: #9a979f; font-size: 13px; text-decoration: underline; }
    .link:hover { color: #fff; }
    @media (max-width: 460px) { .card { grid-template-columns: 84px 1fr; } .poster { width: 84px; } }
  </style>
  <div class="backdrop">
    <div class="panel" role="dialog" aria-label="Filmin Picker">
      <header>
        <div><h1>🎬 Filmin Picker</h1><div class="muted" id="summary">Leyendo tu lista «Ver después»…</div></div>
        <button class="x" id="close" title="Cerrar (Esc)">×</button>
      </header>
      <div class="body">
        <form id="form">
          <label class="field">¿Cuánto tiempo tienes?
            <div class="row">
              <input type="text" id="time" placeholder="90 · 1h30 · 2h · 1h 45min" autocomplete="off">
              <button class="btn" id="go" type="submit" disabled>Elegir</button>
            </div>
          </label>
          <div class="chips" id="chips"></div>
          <div class="filters">
            <div class="toggles">
              <label class="toggle"><input type="checkbox" id="shorts"> Incluir cortos</label>
              <label class="toggle"><input type="checkbox" id="series"> Incluir series</label>
            </div>
            <button class="gbtn" id="gbtn" type="button" aria-expanded="false" disabled>🏷 Géneros: todos ▾</button>
          </div>
          <div class="genres" id="genres" hidden>
            <div class="head"><span>Elige uno o varios (vale cualquiera de ellos)</span><button class="link" id="gclear" type="button">Quitar filtro</button></div>
            <div class="chips" id="glist"></div>
          </div>
        </form>
        <div id="out"></div>
      </div>
      <footer>
        <span class="muted" id="cacheinfo"></span>
        <button class="link" id="refresh" type="button">Recargar lista</button>
      </footer>
    </div>
  </div>`;

  const $ = (sel) => root.querySelector(sel);
  const out = $("#out");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function close() { document.removeEventListener("keydown", onKey, true); host.remove(); }
  function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); close(); } }
  document.addEventListener("keydown", onKey, true);
  $("#close").onclick = close;
  $(".backdrop").addEventListener("click", (e) => { if (e.target === e.currentTarget) close(); });
  // Que las teclas no disparen atajos de la web de Filmin mientras escribes.
  $(".panel").addEventListener("keydown", (e) => { if (e.key !== "Escape") e.stopPropagation(); });

  const prefs = Object.assign({ includeShorts: false, includeSeries: true, genres: [] }, store.get(PREFS_KEY) || {});
  if (!Array.isArray(prefs.genres)) prefs.genres = [];
  $("#shorts").checked = !!prefs.includeShorts;
  $("#series").checked = !!prefs.includeSeries;

  // Tras cambiar cualquier filtro: guardar, refrescar la UI y, si ya había una búsqueda, volver a elegir.
  function filtersChanged() {
    store.set(PREFS_KEY, prefs);
    renderGenres();
    renderSummary();
    if (state.maxMin) pick(state.maxMin);
  }
  $("#shorts").onchange = () => { prefs.includeShorts = $("#shorts").checked; filtersChanged(); };
  $("#series").onchange = () => { prefs.includeSeries = $("#series").checked; filtersChanged(); };
  $("#gbtn").onclick = () => {
    const open = $("#genres").hidden;
    $("#genres").hidden = !open;
    $("#gbtn").setAttribute("aria-expanded", String(open));
  };
  $("#gclear").onclick = () => { prefs.genres = []; filtersChanged(); };

  ["45min", "1h", "1h30", "2h", "2h30"].forEach((t) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = t;
    b.onclick = () => { $("#time").value = t; pick(parseDuration(t)); };
    $("#chips").appendChild(b);
  });

  const state = { movies: null, maxMin: null, pool: [], seen: new Set() };

  function renderSummary() {
    const ms = state.movies || [];
    const shorts = ms.filter(isShort).length;
    const series = ms.filter(isSerie).length;
    const films = ms.length - shorts - series;
    const avail = ms.filter(passes).length;
    $("#summary").textContent = [`${films} película(s)`, shorts && `${shorts} corto(s)`, series && `${series} serie(s)`].filter(Boolean).join(" + ") + ` · ${avail} elegible(s)`;
  }

  // Filtros comunes salvo el de tiempo. Géneros: basta con que coincida uno de los elegidos.
  const basePasses = (m) => m.duration && !m.comingSoon && (prefs.includeShorts || !isShort(m)) && (prefs.includeSeries || !isSerie(m));
  const genrePasses = (m) => !prefs.genres.length || m.genres.some((g) => prefs.genres.includes(g));
  const passes = (m) => basePasses(m) && genrePasses(m);

  function renderGenres() {
    const counts = new Map();
    (state.movies || []).filter(basePasses).forEach((m) => m.genres.forEach((g) => counts.set(g, (counts.get(g) || 0) + 1)));
    // Los géneros elegidos se muestran siempre, aunque con el filtro actual no tengan títulos.
    prefs.genres.forEach((g) => { if (!counts.has(g)) counts.set(g, 0); });
    const list = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"));
    const glist = $("#glist");
    glist.replaceChildren(...list.map(([g, n]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip" + (prefs.genres.includes(g) ? " on" : "");
      b.setAttribute("aria-pressed", String(prefs.genres.includes(g)));
      b.innerHTML = `${esc(g)}<span class="n">${n}</span>`;
      b.onclick = () => {
        prefs.genres = prefs.genres.includes(g) ? prefs.genres.filter((x) => x !== g) : [...prefs.genres, g];
        filtersChanged();
      };
      return b;
    }));
    const sel = prefs.genres;
    $("#gbtn").textContent = "🏷 Géneros: " + (!sel.length ? "todos" : sel.length <= 2 ? sel.join(", ") : `${sel.length} elegidos`) + " ▾";
    $("#gbtn").classList.toggle("active", sel.length > 0);
    $("#gbtn").disabled = !list.length;
    $("#gclear").style.display = sel.length ? "" : "none";
  }

  async function load(force) {
    out.innerHTML = `<div class="status" id="st">Conectando con tu sesión…</div>`;
    $("#go").disabled = true;
    const cached = !force && store.get(CACHE_KEY);
    const session = getSession();
    // La caché solo vale para la misma sesión/perfil.
    const owner = (session.profileId || "") + "|" + (session.sessionId || session.rememberMe || "").slice(-8);
    if (cached && cached.owner === owner && Date.now() - cached.ts < CACHE_TTL) {
      state.movies = cached.movies;
      $("#cacheinfo").textContent = `Lista en caché (hace ${Math.round((Date.now() - cached.ts) / 60000)} min)`;
    } else {
      try {
        state.movies = await fetchWatchlist((msg) => { const st = root.getElementById("st"); if (st) st.textContent = msg; });
      } catch (e) {
        out.innerHTML = `<div class="error">❌ ${esc(e.message)}</div>`;
        $("#summary").textContent = e instanceof AuthError ? "Sin sesión" : "Error";
        return;
      }
      store.set(CACHE_KEY, { ts: Date.now(), owner, movies: state.movies });
      $("#cacheinfo").textContent = "Lista recién descargada";
    }
    out.innerHTML = state.movies.length ? "" : `<div class="status warn">⚠️ Tu lista «Ver después» está vacía.</div>`;
    renderGenres();
    renderSummary();
    $("#go").disabled = !state.movies.length;
    $("#time").focus();
  }

  function eligible(maxMin) {
    return state.movies.filter((m) => passes(m) && m.duration <= maxMin);
  }

  function pick(maxMin) {
    if (!state.movies) return;
    if (!maxMin) { out.innerHTML = `<div class="error">⚠️ No entendí eso. Prueba: 90, 1h30, 2h…</div>`; return; }
    state.maxMin = maxMin;
    state.pool = shuffle(eligible(maxMin));
    state.seen = new Set();
    next();
  }

  function next() {
    const m = state.pool.find((x) => !state.seen.has(x.id));
    if (!m) {
      if (state.seen.size) {
        out.innerHTML += `<div class="status warn">Ya te he mostrado todas las opciones para ${fmtDur(state.maxMin)}.</div>`;
        const more = root.getElementById("more"); if (more) more.remove();
      } else renderNone();
      return;
    }
    state.seen.add(m.id);
    renderMovie(m);
  }

  function renderNone() {
    const label = ["película", prefs.includeShorts && "corto", prefs.includeSeries && "serie"].filter(Boolean).join(" / ");
    const gtxt = prefs.genres.length ? ` de ${prefs.genres.join(" / ")}` : "";
    let html = `<div class="status warn">😔 Ninguna ${label}${esc(gtxt)} disponible en tu lista dura ≤ ${fmtDur(state.maxMin)}.</div>`;
    // Lo más corto que cumple los géneros elegidos (si hay filtro); si no hay ninguno, cualquier título.
    const inGenre = state.movies.filter((m) => m.duration && !m.comingSoon && genrePasses(m));
    const cands = inGenre.length ? inGenre : state.movies.filter((m) => m.duration && !m.comingSoon);
    if (prefs.genres.length && !inGenre.length) html += `<div class="status">No tienes ningún título disponible de esos géneros.</div>`;
    if (cands.length) {
      const s = cands.reduce((a, b) => (b.duration < a.duration ? b : a));
      const hint = isShort(s) && !prefs.includeShorts ? " — activa «Incluir cortos» para verlo." : isSerie(s) && !prefs.includeSeries ? " — activa «Incluir series» para verla." : ".";
      html += `<div class="status">Lo más corto disponible es <b>${esc(s.title)}</b> (${kindLabel(s)}, ${fmtDur(s.duration)}${isSerie(s) ? " por episodio" : ""})${hint}</div>`;
    }
    out.innerHTML = html;
  }

  function renderMovie(m) {
    const spare = state.maxMin - m.duration;
    const remaining = state.pool.filter((x) => !state.seen.has(x.id)).length;
    const head = m.url ? `<a class="title" href="${esc(m.url)}">${esc(m.title)}</a>` : `<span class="title">${esc(m.title)}</span>`;
    out.innerHTML = `
      <div class="card ${m.image ? "" : "noimg"}">
        ${m.image ? `<img class="poster" src="${esc(m.image)}" alt="">` : ""}
        <div>
          ${head} <span class="muted">${esc([m.year, m.quality].filter(Boolean).join(" · "))}${isShort(m) || isSerie(m) ? " · " + kindLabel(m) : ""}</span>
          <div class="meta">
            <div><span class="dur">⏱ ${fmtDur(m.duration)}${isSerie(m) ? " / episodio" : ""}</span> <span class="muted">· te sobran ${fmtDur(spare)}</span>${m.rating ? ` · ⭐ ${esc(m.rating)}/10` : ""}</div>
            ${m.directors.length ? `<div>🎥 ${esc(m.directors.join(", "))}</div>` : ""}
            ${m.countries.length ? `<div>🗺 ${esc(m.countries.join(" · "))}</div>` : ""}
            ${m.genres.length ? `<div>🏷 ${esc(m.genres.join(" · "))}</div>` : ""}
            ${m.nearExp ? `<div class="warn">⚠️ ¡Próxima a desaparecer del catálogo!</div>` : ""}
          </div>
          ${m.excerpt ? `<div class="excerpt">${esc(m.excerpt)}</div>` : ""}
          <div class="actions">
            ${m.url ? `<a class="btn" href="${esc(m.url)}">Ver ficha</a>` : ""}
            ${remaining ? `<button class="btn secondary" id="more" type="button">Otra sugerencia (${remaining})</button>` : ""}
          </div>
        </div>
      </div>`;
    const more = root.getElementById("more");
    if (more) more.onclick = next;
  }

  $("#form").onsubmit = (e) => { e.preventDefault(); pick(parseDuration($("#time").value)); };
  $("#refresh").onclick = () => { store.del(CACHE_KEY); state.maxMin = null; load(true); };

  load(false);
}
