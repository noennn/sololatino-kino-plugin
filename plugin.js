const BASE = "https://sololatino.net";
const UA = "Mozilla/5.0 (X11; Linux x86_64; rv:154.0) Gecko/20100101 Firefox/154.0";
const LANG = "es-MX,es;q=0.9,en-US;q=0.8,en;q=0.7";

function clean(s) {
  if (!s) return "";
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&#0?38;|&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/\\\//g, "/")
    .replace(/\s+/g, " ")
    .trim();
}

function absUrl(u) {
  if (!u) return u;
  u = clean(u);
  if (u.indexOf("//") === 0) return "https:" + u;
  if (u.indexOf("http") === 0) return u;
  return BASE + (u.charAt(0) === "/" ? u : "/" + u);
}

function originOf(url) {
  const m = String(url).match(/^https?:\/\/[^/]+/i);
  return m ? m[0] : BASE;
}

function hostOf(url) {
  const m = String(url).match(/^https?:\/\/([^/]+)/i);
  return m ? m[1].toLowerCase() : "";
}

function resolveAgainst(url, baseUrl) {
  url = clean(url);
  if (!url) return url;
  if (url.indexOf("//") === 0) return "https:" + url;
  if (url.indexOf("http") === 0) return url;
  const origin = originOf(baseUrl);
  return origin + (url.charAt(0) === "/" ? url : "/" + url);
}

async function fetchViaBrowser(url) {
  try {
    if (kino.browser && typeof kino.browser.page === "function") {
      const page = await kino.browser.page(url, { waitFor: "", timeoutMs: 15000 });
      if (page && page.html) return page.html;
    }
  } catch (e) {}
  return null;
}

function isChallengePage(text) {
  return /<title>[^<]*just a moment[^<]*<\/title>/i.test(text || "");
}

async function fetchText(pathOrUrl) {
  const url = absUrl(pathOrUrl);
  try {
    const r = await kino.fetch(url, {
      maxBytes: 2000000,
      headers: {
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": LANG,
        "Referer": BASE + "/",
      },
    });
    if (r.ok) {
      const text = r.text();
      if (!isChallengePage(text)) return text;
    }
  } catch (e) {}
  const viaBrowser = await fetchViaBrowser(url);
  if (viaBrowser) return viaBrowser;
  throw kino.error("unavailable", "page read failed");
}

async function fetchEmbed(url, referer) {
  try {
    const r = await kino.fetch(url, {
      maxBytes: 2000000,
      headers: {
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": LANG,
        "Referer": referer || BASE + "/",
      },
    });
    if (r.ok) {
      const text = r.text();
      if (!isChallengePage(text)) return text;
    }
  } catch (e) {}
  const viaBrowser = await fetchViaBrowser(url);
  if (viaBrowser) return viaBrowser;
  throw kino.error("unavailable", "embed read failed");
}

function streamHeaders(embedUrl) {
  return {
    "Referer": embedUrl,
    "User-Agent": UA,
    "Accept-Language": LANG,
  };
}

// ---------- Catálogo ----------

function parseCards(html) {
  const out = [];
  const seen = new Set();
  const blocks = html.split('<div class="card">').slice(1);
  for (const block of blocks) {
    const hrefM = block.match(/href="https:\/\/sololatino\.net\/(pelicula|serie)\/([^"/]+)"/i);
    if (!hrefM) continue;
    const kind = hrefM[1] === "pelicula" ? "movie" : "series";
    const slug = hrefM[2];
    const key = kind + "|" + slug;
    if (seen.has(key)) continue;
    seen.add(key);
    const titleM = block.match(/class="card__title">([^<]+)</i);
    const imgM = block.match(/src="(https:\/\/image\.tmdb\.org\/[^"]+)"/i);
    const yearM = block.match(/class="card__year">(\d{4})</i);
    const item = {
      id: slug,
      ref: "/" + hrefM[1] + "/" + slug,
      title: titleM ? clean(titleM[1]) : slug,
      kind,
    };
    if (imgM) item.poster = clean(imgM[1]);
    if (yearM) item.year = yearM[1];
    item.open = { screen: { route: "title", args: { ref: item.ref } } };
    out.push(item);
  }
  return out;
}

export async function search(query) {
  const q = query && typeof query === "object" ? query.q : query;
  if (!q || !String(q).trim()) return [];
  const html = await fetchText("/buscar?q=" + encodeURIComponent(String(q).trim()));
  return parseCards(html);
}

export async function home() {
  const html = await fetchText("/");
  const items = parseCards(html).slice(0, 24);
  return items.length ? [{ id: "latest", title: "Últimos agregados", ref: "/peliculas", items }] : [];
}

export async function categories() {
  return [
    { id: "peliculas", title: "Películas", ref: "/peliculas" },
    { id: "series", title: "Series", ref: "/series" },
    { id: "accion", title: "Acción", ref: "/genero/accion" },
    { id: "animacion", title: "Animación", ref: "/genero/animacion" },
    { id: "anime", title: "Anime", ref: "/genero/anime" },
    { id: "aventura", title: "Aventura", ref: "/genero/aventura" },
    { id: "comedia", title: "Comedia", ref: "/genero/comedia" },
    { id: "drama", title: "Drama", ref: "/genero/drama" },
    { id: "fantasia", title: "Fantasía", ref: "/genero/fantasia" },
    { id: "romance", title: "Romance", ref: "/genero/romance" },
    { id: "terror", title: "Terror", ref: "/genero/terror" },
  ];
}

export async function browse(ref, cursor) {
  let base = typeof ref === "string" && ref ? ref : "/peliculas";
  if (base.indexOf("http") === 0) {
    try {
      const u = new URL(base);
      base = u.pathname + u.search;
    } catch (e) {}
  }
  const cleanBase = base.replace(/([?&])page=\d+/i, "$1").replace(/[?&]$/, "");
  const p = cursor ? Math.max(1, parseInt(cursor)) : 1;
  const sep = cleanBase.indexOf("?") !== -1 ? "&" : "?";
  const html = await fetchText(cleanBase + (p > 1 ? sep + "page=" + p : ""));
  const items = parseCards(html);
  const next = new RegExp("[?&]page=" + (p + 1) + "(?![0-9])").test(html) ? String(p + 1) : null;
  return { items, next };
}

export async function episodes(ref) {
  let s = String(ref || "");
  if (s.indexOf("http") === 0) {
    try { s = new URL(s).pathname; } catch (e) {}
  }
  const slugM = s.match(/\/(?:serie)\/([^/]+)/i) || s.match(/^([^/]+)/);
  const slug = slugM ? slugM[1] : "";
  if (!slug) throw kino.error("unavailable", "no slug");
  const html = await fetchText("/serie/" + encodeURIComponent(slug));
  const titleM = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<meta property="og:title" content="([^"]+)"/i);
  const posterM = html.match(/<meta property="og:image" content="([^"]+)"/i);
  const series = {
    title: titleM ? clean(titleM[1]) : slug,
    poster: posterM ? clean(posterM[1]) : undefined,
  };
  const castNames = castFromJsonLd(html);
  if (castNames.length) {
    series.overview = "⭐ Actores: " + castNames.join(", ");
    series.title += " ⭐ " + castNames[0];
  }
  const byKey = new Map();
  const re = /<a href="https:\/\/sololatino\.net\/serie\/([^"/]+)\/temporada-(\d+)\/episodio-(\d+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const season = parseInt(m[2], 10);
    const number = parseInt(m[3], 10);
    const key = season + "x" + number;
    if (byKey.has(key)) continue;
    const block = m[4] || "";
    const imgM = block.match(/<img[^>]+src="([^"]+)"/i);
    const titleM2 = block.match(/class="text-sm font-semibold text-white leading-tight">([^<]+)</i);
    byKey.set(key, {
      season,
      number,
      ref: "/serie/" + m[1] + "/temporada-" + season + "/episodio-" + number,
      title: titleM2 ? clean(titleM2[1]) : "Episodio " + number,
      still: imgM ? clean(imgM[1]) : undefined,
    });
  }
  const list = Array.from(byKey.values()).sort((a, b) => a.season - b.season || a.number - b.number);
  return { series, episodes: list };
}

function castFromJsonLd(html) {
  const out = [];
  const seen = new Set();
  const actorIdx = html.indexOf('"actor"');
  if (actorIdx === -1) return out;
  const slice = html.slice(actorIdx, actorIdx + 3000);
  const re = /"@type":"Person","name":"([^"]+)"/g;
  let m;
  while ((m = re.exec(slice)) !== null) {
    const name = clean(m[1]);
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
    if (out.length >= 5) break;
  }
  return out;
}

function castItemsFromJsonLd(html) {
  const out = [];
  const seen = new Set();
  const actorIdx = html.indexOf('"actor"');
  if (actorIdx === -1) return out;
  const slice = html.slice(actorIdx, actorIdx + 4000);
  const re = /"@type":"Person","name":"([^"]+)","url":"https:\/\/sololatino\.net(\/persona\/[^"]+)"/g;
  let m;
  while ((m = re.exec(slice)) !== null) {
    const name = clean(m[1]);
    if (name && !seen.has(m[2])) {
      seen.add(m[2]);
      out.push({ name, ref: m[2] });
    }
    if (out.length >= 5) break;
  }
  return out;
}

export async function screen({ route, args } = {}) {
  const p = (route && route.params) || {};
  const ref =
    p.ref ||
    (p.args && p.args.ref) ||
    (args && args.ref) ||
    ((route && route.args && route.args.ref) || "");
  const html = await fetchText(ref);
  const titleM = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<meta property="og:title" content="([^"]+)"/i);
  const posterM = html.match(/<meta property="og:image" content="([^"]+)"/i);
  const title = titleM ? clean(titleM[1]) : ref;
  const kind = ref.indexOf("/pelicula/") !== -1 ? "movie" : "series";
  const slug = ref.split("/").filter(Boolean).pop() || "";
  const actors = castItemsFromJsonLd(html);
  const children = [{ type: "Text", text: title, style: "h1" }];
  if (posterM) children.push({ type: "Image", url: clean(posterM[1]), width: 320, height: 200, borderRadius: "small" });
  children.push({
    type: "Button",
    label: "▶ Abrir",
    variant: "primary",
    onTap: { go: { title: { ref, kind, id: slug, title } } },
  });
  if (actors.length) {
    children.push({ type: "Text", text: "⭐ Actores — toca uno para ver sus películas y series:", style: "h3" });
    for (const a of actors) {
      children.push({
        type: "Button",
        label: "⭐ " + a.name,
        onTap: { go: { browse: { ref: a.ref, title: a.name } } },
      });
    }
  }
  return { type: "SingleChildScrollView", children: [{ type: "Column", padding: 16, gap: 12, children }] };
}

export async function screenEvent() {
  return null;
}

export async function details(ref) {
  const html = await fetchText(ref);
  const titleM = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<meta property="og:title" content="([^"]+)"/i);
  const posterM = html.match(/<meta property="og:image" content="([^"]+)"/i);
  const names = castFromJsonLd(html);
  const out = {
    title: (titleM ? clean(titleM[1]) : "") + (names.length ? " ⭐ " + names[0] : ""),
    poster: posterM ? clean(posterM[1]) : undefined,
  };
  if (names.length) out.overview = "⭐ Actores: " + names.join(", ");
  return out;
}

// ---------- Sesión /api/player-url ----------

let session = null;

async function ensureSession(csrfMeta) {
  if (session) return session;
  let offset = 0;
  try {
    const r = await kino.fetch(BASE + "/sanctum/csrf-cookie", {
      headers: {
        "User-Agent": UA,
        "Accept": "*/*",
        "Accept-Language": LANG,
        "Referer": BASE + "/",
      },
    });
    try {
      const d = r.headers && (r.headers.date || r.headers.Date);
      if (d) {
        const t = Date.parse(d);
        if (!isNaN(t)) offset = t - Date.now();
      }
    } catch (e) {}
  } catch (e) {}
  let xsrf = null;
  try {
    xsrf = kino.cookies.get(BASE + "/", "XSRF-TOKEN");
    if (xsrf) xsrf = decodeURIComponent(String(xsrf));
  } catch (e) {}
  session = { xsrf, csrf: csrfMeta || "", offset };
  return session;
}

function renderShield(token) {
  const minute = Math.floor((Date.now() + (session ? session.offset || 0 : 0)) / 60000);
  const hex = kino.crypto.hash("sha256", token + ":" + minute + ":sololatino_render_shield_2026", { outputEncoding: "hex" });
  return String(hex).slice(0, 16);
}

async function playerUrl(token, pageRef, csrfMeta) {
  const s = await ensureSession(csrfMeta);
  const headers = {
    "User-Agent": UA,
    "Accept": "application/json",
    "Content-Type": "application/json",
    "Accept-Language": LANG,
    "X-Requested-With": "XMLHttpRequest",
    "Origin": BASE,
    "Sec-Fetch-Site": "same-origin",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Dest": "empty",
    "X-SL-Render": renderShield(token),
    "Referer": pageRef,
  };
  if (s.xsrf) headers["X-XSRF-TOKEN"] = s.xsrf;
  else if (s.csrf) headers["X-CSRF-TOKEN"] = s.csrf;
  const r = await kino.fetch(BASE + "/api/player-url", {
    method: "POST",
    maxBytes: 2000000,
    headers,
    body: JSON.stringify({ t: token }),
  });
  if (!r.ok) throw kino.error("unavailable", "player-url http " + r.status);
  const d = JSON.parse(r.text());
  if (!d || !d.url) throw kino.error("unavailable", "no player url");
  return clean(d.url);
}

function parseServers(html) {
  const out = [];
  const re = /<button[^>]*data-player-token="([^"]+)"[^>]*>([\s\S]*?)<\/button>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const label = clean(m[2]).replace(/^⭐\s*/, "").trim() || "Principal";
    out.push({ label, token: m[1] });
  }
  return out;
}

// ---------- Extractores de embeds ----------

function unpack(p, a, c, k) {
  while (c--) {
    if (k[c]) p = p.replace(new RegExp("\\b" + c.toString(a) + "\\b", "g"), k[c]);
  }
  return p;
}

function unpackedSource(html) {
  const packed = html.match(/\}\('((?:\\.|[^'\\])*)',(\d+),(\d+),'((?:\\.|[^'\\])*)'\.split\('\|'\)/);
  if (!packed) return html;
  const p = packed[1].replace(/\\'/g, "'").replace(/\\"/g, '"');
  const k = packed[4].replace(/\\'/g, "'").replace(/\\"/g, '"');
  return unpack(p, parseInt(packed[2], 10), parseInt(packed[3], 10), k.split("|"));
}

function packedMedia(html, embedUrl) {
  const source = unpackedSource(html);
  for (const key of ["hls4", "hls2", "hls3"]) {
    const m = source.match(new RegExp('"' + key + '"\\s*:\\s*"([^"]+)"'));
    if (m) return resolveAgainst(m[1], embedUrl);
  }
  const m = source.match(/https?:\/\/[^"'<>\\\s]+(?:\.m3u8|master\.txt)(?:\?[^"'<>\\\s]*)?/i);
  return m ? m[0] : null;
}

function rot13(s) {
  return s.replace(/[a-zA-Z]/g, (c) => {
    const o = c.charCodeAt(0);
    const b = o <= 90 ? 65 : 97;
    return String.fromCharCode(((o - b + 13) % 26) + b);
  });
}

function b64utf8(s) {
  const bin = atob(s);
  try { return decodeURIComponent(escape(bin)); } catch (e) { return bin; }
}

function voeDecode(raw) {
  let obf = raw;
  try {
    const d = JSON.parse(raw);
    if (Array.isArray(d) && typeof d[0] === "string") obf = d[0];
    else return d;
  } catch (e) {}
  let s = rot13(obf);
  for (const p of ["@$", "^^", "~@", "%?", "*~", "!!", "#&"]) s = s.split(p).join("");
  s = b64utf8(s);
  s = Array.from(s).map((c) => String.fromCharCode(c.charCodeAt(0) - 3)).join("");
  s = s.split("").reverse().join("");
  s = b64utf8(s);
  try { return JSON.parse(s); } catch (e) { return s; }
}

async function voeExtract(embedUrl) {
  let current = embedUrl;
  let html = await fetchEmbed(current, BASE + "/");
  const redir = html.match(/window\.location\.href\s*=\s*'([^']+)'/i) || html.match(/window\.location\.href\s*=\s*"([^"]+)"/i);
  if (redir) {
    current = resolveAgainst(redir[1], current);
    try { html = await fetchEmbed(current, BASE + "/"); } catch (e) {}
  }
  if (/confirme que es humano|verify (?:that )?you are human|are you human/i.test(html)) {
    throw kino.error("blocked", "human check");
  }
  let raw = null;
  const m = html.match(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/i);
  if (m) raw = m[1].trim();
  else {
    const m2 = html.match(/\["([^"]{40,})"\]/);
    if (m2) raw = '["' + m2[1] + '"]';
  }
  if (!raw) return null;
  const data = voeDecode(raw);
  if (data && typeof data === "object") {
    const u = data.source || data.direct_access_url || (data.sources && data.sources[0] && data.sources[0].url);
    if (u) return { url: u, headers: streamHeaders(current) };
  }
  return null;
}

function mediaScore(item) {
  const u = ((item && item.url) || "").toLowerCase();
  if (u.indexOf("master.m3u8") !== -1) return 0;
  if (u.indexOf(".m3u8") !== -1) return 1;
  if (u.indexOf("p.php") !== -1) return 2;
  if (u.indexOf("master.txt") !== -1) return 3;
  if (u.indexOf(".mp4") !== -1) return 4;
  if (u.indexOf(".bin") !== -1) return 5;
  return 6;
}

function mediaStream(page) {
  const media = (page && page.media) ? page.media : [];
  if (!media.length) throw kino.error("timeout", "no media");
  const first = media.slice().sort((a, b) => mediaScore(a) - mediaScore(b))[0];
  const stream = { url: first.url, headers: first.headers || {} };
  if (first.mime) stream.mime = first.mime;
  if (page.subtitles && page.subtitles.length) {
    stream.subtitles = page.subtitles.map((s) => ({ url: s.url, lang: s.lang || "es" }));
  }
  return stream;
}

async function captureEmbed(embedUrl, deadline, match) {
  if (!(kino.browser && typeof kino.browser.capture === "function")) {
    throw kino.error("browser_unavailable", "no browser");
  }
  const left = Math.max(1000, Math.min(25000, deadline - Date.now()));
  const opts = { timeoutMs: left, headers: { "Referer": BASE + "/" } };
  if (match) opts.match = match;
  return mediaStream(await kino.browser.capture(embedUrl, opts));
}

async function resolveDirectEmbed(servername, embedUrl, deadline) {
  const name = (servername || "").toLowerCase();
  const host = hostOf(embedUrl);
  if (name === "voe" || /(^|\.)voe\./i.test(host)) {
    return await voeExtract(embedUrl);
  }
  if (name === "streamwish" || name === "vidhide" || /streamwish|vidhide|ghbrisk|ryderjet/i.test(host)) {
    const html = await fetchEmbed(embedUrl, BASE + "/");
    const media = packedMedia(html, embedUrl);
    if (media) return { url: media, headers: streamHeaders(embedUrl), mime: "application/x-mpegURL" };
    return null;
  }
  return await captureEmbed(embedUrl, deadline, "\\.mp4|\\.bin|m3u8|master\\.txt|cloudatacdn|videoplayback");
}

function b64ToHex(b64) {
  const bin = atob(b64.replace(/\s+/g, ""));
  let hex = "";
  for (let i = 0; i < bin.length; i++) {
    const h = bin.charCodeAt(i).toString(16);
    hex += (h.length < 2 ? "0" : "") + h;
  }
  return hex;
}

async function aesDecryptLink(encB64, challenge, salt) {
  encB64 = String(encB64).replace(/\\\//g, "/");
  const keyHex = String(kino.crypto.hash("sha256", challenge + salt, { outputEncoding: "hex" }));
  const allHex = b64ToHex(encB64);
  const ivHex = allHex.slice(0, 32);
  const dataHex = allHex.slice(32);
  const plain = kino.crypto.decrypt("aes-256-cbc", {
    key: keyHex,
    keyEncoding: "hex",
    data: dataHex,
    inputEncoding: "hex",
    iv: ivHex,
    ivEncoding: "hex",
    outputEncoding: "utf8",
  });
  return String(plain).replace(/`/g, "").trim();
}

async function resolveEmbed69(embedUrl, deadline) {
  const html = await fetchEmbed(embedUrl, BASE + "/");
  const errors = [];

  // Enlaces cifrados (película): dataLink con AES-CBC
  const chalM = html.match(/LINK_CHALLENGE\s*=\s*'([^']+)'/);
  const saltM = html.match(/LINK_SALT\s*=\s*'([^']+)'/);
  if (chalM && saltM && html.indexOf("dataLink") !== -1) {
    const latIdx = html.indexOf('"video_language":"LAT"');
    const subIdx = latIdx >= 0 ? html.indexOf('"video_language":"SUB"', latIdx + 1) : -1;
    const slice = latIdx >= 0 ? html.slice(latIdx, subIdx > latIdx ? subIdx : undefined) : html;
    const entries = [];
    const re = /\{\s*"servername"\s*:\s*"([^"]+)"\s*,\s*"link"\s*:\s*"([^"]+)"\s*,\s*"type"\s*:\s*"(video|download)"\s*\}/g;
    let m;
    while ((m = re.exec(slice)) !== null) entries.push({ servername: m[1], link: m[2], type: m[3] });
    const prio = (n) => {
      const x = (n || "").toLowerCase();
      if (x === "streamwish") return 0;
      if (x === "vidhide") return 1;
      if (x === "voe") return 2;
      if (x === "doodstream") return 3;
      return 4;
    };
    entries.sort((a, b) => {
      const ta = a.type === "download" ? 10 : 0;
      const tb = b.type === "download" ? 10 : 0;
      return ta + prio(a.servername) - (tb + prio(b.servername));
    });
    for (const e of entries) {
      try {
        const plain = await aesDecryptLink(e.link, chalM[1], saltM[1]);
        if (!plain || plain.indexOf("http") !== 0) continue;
        const stream = await resolveDirectEmbed(e.servername, plain, deadline);
        if (stream) return stream;
      } catch (err) {
        errors.push(err);
      }
    }
  }

  // Enlaces directos (episodio): <li data-url="...">
  const plainEntries = [];
  const re2 = /<li[^>]*data-url="([^"]+)"[^>]*>([\s\S]*?)<\/li>/gi;
  let m2;
  while ((m2 = re2.exec(html)) !== null) {
    const url = clean(m2[1]);
    const label = clean(m2[2]);
    plainEntries.push({ url, label });
  }
  const prio2 = (e) => {
    const h = hostOf(e.url) + " " + (e.label || "").toLowerCase();
    if (h.indexOf("voe") !== -1) return 0;
    if (h.indexOf("dood") !== -1) return 1;
    return 2;
  };
  plainEntries.sort(prio2);
  for (const e of plainEntries) {
    try {
      const stream = await resolveDirectEmbed(e.label, e.url, deadline);
      if (stream) return stream;
    } catch (err) {
      errors.push(err);
    }
  }

  if (errors.length) throw errors[0];
  throw kino.error("unavailable", "embed69 no resolvable");
}

async function resolveEmbed(embedUrl, deadline) {
  const host = hostOf(embedUrl);
  if (host.indexOf("pelisserieshoy.com") !== -1) {
    return await captureEmbed(embedUrl, deadline, "p\\.php|\\.m3u8|master\\.txt|\\.mp4");
  }
  if (host.indexOf("embed69.org") !== -1 || host.indexOf("xupalace.org") !== -1) {
    return await resolveEmbed69(embedUrl, deadline);
  }
  return await captureEmbed(embedUrl, deadline, null);
}

export async function resolve(ref) {
  const deadline = Date.now() + 60000;
  let baseRef = String(ref || "");
  let chosen = null;
  const bar = baseRef.indexOf("|");
  if (bar !== -1) {
    chosen = parseInt(baseRef.slice(bar + 1), 10);
    baseRef = baseRef.slice(0, bar);
  }
  const pageRef = absUrl(baseRef);
  const html = await fetchText(pageRef);
  const csrfM = html.match(/<meta name="csrf-token" content="([^"]+)"/i);
  const servers = parseServers(html);
  if (!servers.length) throw kino.error("unavailable", "no servers");

  const tryServer = async (srv, idx) => {
    const embedUrl = await playerUrl(srv.token, pageRef, csrfM ? csrfM[1] : "");
    const stream = await resolveEmbed(embedUrl, deadline);
    const alternatives = servers
      .filter((s, j) => j !== idx)
      .slice(0, 12)
      .map((s, j) => ({ label: s.label, ref: ref + "|" + servers.indexOf(s) }));
    const ret = {
      url: stream.url,
      headers: stream.headers,
      label: srv.label,
      alternatives,
    };
    if (stream.mime) ret.mime = stream.mime;
    if (stream.subtitles) ret.subtitles = stream.subtitles;
    return ret;
  };

  if (chosen !== null && !isNaN(chosen)) {
    const srv = servers[chosen] || servers[0];
    return await tryServer(srv, servers.indexOf(srv));
  }

  const attempts = [];
  for (let i = 0; i < servers.length; i++) {
    try {
      const embedUrl = await playerUrl(servers[i].token, pageRef, csrfM ? csrfM[1] : "");
      attempts.push({ idx: i, embedUrl });
    } catch (e) {}
  }
  attempts.sort((a, b) => {
    const rank = (u) => (/embed69\.org|xupalace\.org/i.test(u) ? 0 : 1);
    return rank(a.embedUrl) - rank(b.embedUrl);
  });
  for (const att of attempts) {
    if (Date.now() >= deadline) break;
    try {
      const srv = servers[att.idx];
      const stream = await resolveEmbed(att.embedUrl, deadline);
      const alternatives = servers
        .filter((s, j) => j !== att.idx)
        .slice(0, 12)
        .map((s) => ({ label: s.label, ref: ref + "|" + servers.indexOf(s) }));
      const ret = { url: stream.url, headers: stream.headers, label: srv.label, alternatives };
      if (stream.mime) ret.mime = stream.mime;
      if (stream.subtitles) ret.subtitles = stream.subtitles;
      return ret;
    } catch (e) {}
  }
  throw kino.error("unavailable", "no server answered");
}
