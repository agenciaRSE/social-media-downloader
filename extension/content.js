// Pone el botón sobre cada vídeo o foto y pide la descarga a background.js.
(() => {
  const ICONS = {
    idle: 'M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14',
    busy: 'M12 4a8 8 0 1 0 8 8',
    done: 'm5 12.5 4.5 4.5L19 7.5',
    error: 'M12 6v7m0 4v.5',
  };
  // Los textos se leen al empezar: si la extensión se actualiza con la pestaña abierta, chrome.i18n
  // deja de responder y las publicaciones nuevas se quedarían sin botón y sin el aviso de recargar.
  const TEXTS = Object.fromEntries(
    ['download', 'downloadImage', 'preparing', 'started', 'noMp4', 'playFirst', 'reload'].map((key) => [key, chrome.i18n.getMessage(key)])
  );
  const t = (key) => TEXTS[key];
  const isVideo = (media) => media.tagName === 'VIDEO';
  const getLabel = (media) => t(isVideo(media) ? 'download' : 'downloadImage');

  function getUrls(video) {
    let found = { urls: [], guessed: false };
    video.addEventListener('lvd-response', (e) => { found = JSON.parse(e.detail); }, { once: true });
    video.dispatchEvent(new CustomEvent('lvd-request'));
    return found;
  }

  const firstLine = (el) => (el?.innerText ?? '').split('\n').map((s) => s.trim()).find(Boolean) ?? '';

  const LINKEDIN_POST = '[role="listitem"], [role="article"], article, .feed-shared-update-v2';

  const LINKEDIN = {
    profile: /^\/(?:in|company|showcase|school)\/[^/]+/,
    getCard: (media) =>
      media.closest(LINKEDIN_POST) ?? media.closest('[role="dialog"], dialog') ?? document.querySelector('main'),
    getText: (card) =>
      firstLine(card.querySelector(
        '[data-testid="expandable-text-box"], [data-test-id="main-feed-activity-card__commentary"], .update-components-text, .update-components-article-first-party__title'
      )),
    getHost: (media) =>
      isVideo(media) ? media.parentElement?.closest('[data-vjs-player], .video-js') ?? media.parentElement : getOuterBox(media),
    // Fuera logos, cabeceras, portadas de vídeo y miniaturas de artículos y enlaces. En la página
    // de una newsletter las portadas de los artículos son el contenido: ahí sí llevan botón.
    getImages: () => [...document.querySelectorAll('img[src*=".licdn.com/dms/image/"]')].filter((img) =>
      img.offsetWidth >= 100 &&
      img.closest(`${LINKEDIN_POST}, [role="dialog"], dialog`) &&
      !/\/(?:videocover|profile|company|articleshare|event|group)-/.test(img.src) &&
      (location.pathname.startsWith('/newsletters/') || !img.closest('a[href*="/pulse/"]')) &&
      !isUnderVideo(img)),
    getImageUrls: getBySize,
  };

  const X = {
    profile: /^\/\w+$/,
    getCard: (media) => media.closest('article') ?? media.closest('[role="dialog"]')?.querySelector('article'),
    getText: (card) => firstLine(card.querySelector('[lang]')),
    getHost: getOuterBox,
    // En la pestaña Multimedia no hay publicación alrededor: el usuario sale del enlace.
    getFallbackName: (media) =>
      (media.closest('a[href*="/status/"]')?.pathname ?? location.pathname).match(/^\/(\w+)\/status\//)?.[1] ?? '',
    getImages: () => [...document.querySelectorAll('img[src*="//pbs.twimg.com/media/"]')].filter((img) => img.offsetWidth >= 100),
    // «orig» es el archivo que subió el autor y solo existe en su formato.
    getImageUrls: ({ src }) => {
      const base = src.split('?')[0].replace(/\.\w+$/, '');
      return [`${base}?format=jpg&name=orig`, `${base}?format=png&name=orig`, src];
    },
  };

  const INSTAGRAM = {
    profile: /^\/(?!(?:explore|reels|direct|stories|p)\/)[\w.]+(?=\/(?:reels\/)?$)/,
    getCard: getCardAround,
    getText: getInstagramText,
    getHost: getOuterBox,
    // Las fotos con enlace son miniaturas de otras publicaciones o portadas de reels.
    getImages: () => [...document.querySelectorAll('main img, article img, [role="dialog"] img')]
      .filter((img) => !img.closest('a[href]') && img.offsetWidth >= 200 && !isUnderVideo(img)),
    getImageUrls: getBySize,
  };

  // Bluesky guarda el archivo que subió el autor en el servidor de su cuenta. Las direcciones
  // de la foto y de la carátula del vídeo llevan la cuenta (did) y el archivo (cid).
  function getBlueskyBlob(media) {
    const [, did, cid] = decodeURIComponent(media.poster || media.src).match(/\/(?:plain|watch)\/(did:[^/]+)\/(\w+)/) ?? [];
    return cid ? { did, cid } : null;
  }

  const BLUESKY_POST = 'div[role="link"], [data-testid^="postThreadItem-by-"], [data-testid^="feedItem-by-"]';

  const BLUESKY = {
    profile: /^\/profile\/[^/]+$/,
    getCard: (media) => {
      const card = media.closest(BLUESKY_POST);
      if (card || isVideo(media)) return card;
      // La foto ampliada se abre fuera de la publicación, que sigue debajo.
      const { cid } = getBlueskyBlob(media) ?? {};
      return cid && [...document.querySelectorAll(`img[src*="${cid}"]`)].map((img) => img.closest(BLUESKY_POST)).find(Boolean);
    },
    getText: (card) => firstLine(card.querySelector('[data-testid="postText"]') ?? card.querySelector('[data-word-wrap]')),
    getHost: getOuterBox,
    // En las publicaciones citadas el autor no lleva enlace, pero su nombre va primero.
    getAuthorName: firstLine,
    // Los GIF no son archivos de la cuenta: traen su propio MP4.
    getVideo: (video) => ({
      urls: [...video.querySelectorAll('source[type="video/mp4"]')].map((s) => s.src),
      blob: getBlueskyBlob(video),
    }),
    // Las fotos con enlace a otra web son miniaturas de artículos.
    getImages: () => [...document.querySelectorAll('img[src*="//cdn.bsky.app/img/feed_"]')]
      .filter((img) => img.offsetWidth >= 100 && !img.closest('a[href^="http"]')),
    getImageUrls: ({ src }) => [src.replace('/feed_thumbnail/', '/feed_fullsize/')],
    getBlob: getBlueskyBlob,
  };

  const isSite = (domain) => location.hostname === domain || location.hostname.endsWith(`.${domain}`);
  const site = isSite('x.com') ? X : isSite('instagram.com') ? INSTAGRAM : isSite('bsky.app') ? BLUESKY : LINKEDIN;

  // La publicación o, donde no hay <article>, el primer contenedor que ya incluye al autor.
  function getCardAround(video) {
    const article = video.closest('article');
    if (article) return article;
    for (let el = video.parentElement; el && el !== document.body; el = el.parentElement) {
      if (getAuthor(el).name) return el;
      if (el.matches('main, [role="dialog"]')) break;
    }
    return null;
  }

  // Las direcciones de la foto, de la más grande a la más pequeña.
  function getBySize(img) {
    const sizes = img.srcset
      .split(/,\s+/)
      .map((s) => s.trim().split(/\s+/))
      .filter(([url]) => url)
      .sort((a, b) => parseFloat(b[1]) - parseFloat(a[1]));
    return [...sizes.map(([url]) => url), img.currentSrc || img.src];
  }

  function isUnderVideo(img) {
    const a = img.getBoundingClientRect();
    const x = a.left + a.width / 2;
    const y = a.top + a.height / 2;
    return [...document.querySelectorAll('video')].some((video) => {
      const b = video.getBoundingClientRect();
      return x > b.left && x < b.right && y > b.top && y < b.bottom;
    });
  }

  // X, Instagram y Bluesky tapan vídeos y fotos con capas transparentes: el botón va en el contenedor
  // más externo que mide lo mismo, sin salir de la diapositiva de un carrusel.
  function getOuterBox(media) {
    let host = media.parentElement;
    const same = (a, b) => Math.abs(a - b) <= 4;
    while (host && media.offsetWidth && !host.matches('li, article')) {
      const next = host.parentElement;
      if (!next || !same(next.offsetWidth, media.offsetWidth) || !same(next.offsetHeight, media.offsetHeight)) break;
      if (next.querySelectorAll('video').length > 1) break;
      host = next;
    }
    return host;
  }

  // El pie va detrás del nombre del autor, que en feed y publicaciones sale dos veces.
  function getInstagramText(card, author) {
    const links = author.links.filter((a) => firstLine(a));
    const start = links[1] ?? links[0];
    if (!start) return '';
    for (const el of card.querySelectorAll('h1, span, div')) {
      if (!(start.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) || el.closest('a, button, time')) continue;
      const ownText = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.data).join('').trim();
      // En el visor de reels el propio pie es un botón; «Seguir» o «Siguiendo» también, pero cortos.
      if (ownText.length > (el.closest('[role="button"]') ? 20 : 6)) return firstLine(el);
    }
    return '';
  }

  // El autor es el primer perfil enlazado dos veces (foto y nombre); así no se
  // confunde con el «A Fulano le gusta esto» o el «Fulano reposteó» de encima.
  function getAuthor(card) {
    const profiles = new Map();
    for (const a of card.querySelectorAll('a[href]')) {
      const id = new URL(a.href, location.href).pathname.match(site.profile)?.[0];
      if (!id) continue;
      const p = profiles.get(id) ?? { links: [], name: '' };
      p.links.push(a);
      p.name ||= firstLine(a).split('•')[0].trim();
      profiles.set(id, p);
    }
    const named = [...profiles.values()].filter((p) => p.name);
    return named.find((p) => p.links.length > 1) ?? named[0] ?? { links: [], name: '' };
  }

  function getName(media) {
    const card = site.getCard(media);
    if (!card) return site.getFallbackName?.(media) ?? '';
    const author = getAuthor(card);
    return [author.name || site.getAuthorName?.(card), site.getText(card, author)].filter(Boolean).join(' - ');
  }

  function setState(button, state, label) {
    button.dataset.state = state;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.querySelector('path').setAttribute('d', ICONS[state]);
    button.querySelector('span').textContent = state === 'error' ? label : '';
  }

  async function download(media, button) {
    if (button.dataset.state === 'busy') return;
    clearTimeout(button.resetTimer);
    setState(button, 'busy', t('preparing'));
    let error;
    try {
      const video = isVideo(media);
      const { urls, guessed = false, blob = null } = video
        ? (site.getVideo ?? getUrls)(media)
        : { urls: site.getImageUrls(media), blob: site.getBlob?.(media) };
      if (guessed && urls.length && !Number.isFinite(media.duration)) {
        // Sin duración no se puede comprobar que el archivo es el de este vídeo.
        error = t('playFirst');
      } else if (urls.length || blob) {
        ({ error } = await chrome.runtime.sendMessage({ urls, blob, name: getName(media), type: video ? 'video' : 'image', duration: guessed ? media.duration : null }));
      } else {
        error = t('noMp4');
      }
    } catch {
      // Pasa al actualizar la extensión con la pestaña abierta.
      error = t('reload');
    }
    setState(button, error ? 'error' : 'done', error || t('started'));
    button.resetTimer = setTimeout(() => setState(button, 'idle', getLabel(media)), error ? 6000 : 2500);
  }

  function place(button, host) {
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(button);
  }

  const buttons = new WeakMap();
  const withButton = new Set(); // fotos que tienen botón

  function addButton(media) {
    const host = site.getHost(media);
    if (!host) return;
    // El reproductor envuelve el vídeo después de cargarlo: el botón se muda con él.
    const existing = buttons.get(media);
    if (existing) {
      if (existing.parentElement !== host) place(existing, host);
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = site === INSTAGRAM && isVideo(media) && !media.closest('li') ? 'lvd-button lvd-instagram' : 'lvd-button';
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg><span role="status"></span>';
    if (site === BLUESKY) button.classList.add('lvd-bluesky');
    setState(button, 'idle', getLabel(media));
    // Que el clic no llegue al reproductor (pausaría el vídeo o abriría la publicación).
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keyup']) {
      button.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    }
    button.addEventListener('click', (e) => {
      e.preventDefault();
      download(media, button);
    });
    buttons.set(media, button);
    place(button, host);
  }

  function scan() {
    const images = new Set(site.getImages());
    // La portada de un reel es una foto suelta hasta que aparece su vídeo.
    for (const img of withButton) {
      if (images.has(img)) continue;
      buttons.get(img)?.remove();
      buttons.delete(img);
      withButton.delete(img);
    }
    for (const img of images) withButton.add(img);
    [...document.querySelectorAll('video'), ...images].forEach(addButton);
  }

  // Las redes cargan y reciclan publicaciones al hacer scroll.
  let pending = false;
  const scheduleScan = () => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; scan(); }, 300);
  };
  new MutationObserver(scheduleScan).observe(document.documentElement, { childList: true, subtree: true });
  // Las fotos no tienen tamaño hasta que cargan.
  document.addEventListener('load', scheduleScan, true);
  scan();
})();
