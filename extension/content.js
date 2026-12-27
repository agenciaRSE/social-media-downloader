// Pone el botón sobre cada vídeo y pide la descarga a background.js.
(() => {
  const ICONS = {
    idle: 'M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14',
    busy: 'M12 4a8 8 0 1 0 8 8',
    done: 'm5 12.5 4.5 4.5L19 7.5',
    error: 'M12 6v7m0 4v.5',
  };
  const t = (key) => chrome.i18n.getMessage(key);
  const LABEL = t('download');

  function getUrls(video) {
    let urls = [];
    video.addEventListener('lvd-response', (e) => { urls = JSON.parse(e.detail); }, { once: true });
    video.dispatchEvent(new CustomEvent('lvd-request'));
    return urls;
  }

  const firstLine = (el) => (el?.innerText ?? '').split('\n').map((s) => s.trim()).find(Boolean) ?? '';

  const LINKEDIN = {
    profile: /^\/(?:in|company|showcase|school)\/[^/]+/,
    getCard: (video) =>
      video.closest('[role="listitem"], [role="article"], article, .feed-shared-update-v2') ?? document.querySelector('main'),
    getText: (card) =>
      firstLine(card.querySelector(
        '[data-testid="expandable-text-box"], [data-test-id="main-feed-activity-card__commentary"], .update-components-text'
      )),
    getHost: (video) => video.parentElement?.closest('[data-vjs-player], .video-js') ?? video.parentElement,
  };

  const X = {
    profile: /^\/\w+$/,
    getCard: getCardAround,
    getText: (card) => firstLine(card.querySelector('[lang]')),
    getHost: getOuterBox,
  };

  const INSTAGRAM = {
    profile: /^\/(?!(?:explore|reels|direct|stories|p)\/)[\w.]+(?=\/(?:reels\/)?$)/,
    getCard: getCardAround,
    getText: getInstagramText,
    getHost: getOuterBox,
  };

  const isSite = (domain) => location.hostname === domain || location.hostname.endsWith(`.${domain}`);
  const site = isSite('x.com') ? X : isSite('instagram.com') ? INSTAGRAM : LINKEDIN;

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

  // X e Instagram tapan el vídeo con capas transparentes: el botón va en el contenedor
  // más externo que mide lo mismo, sin salir de la diapositiva de un carrusel.
  function getOuterBox(video) {
    let host = video.parentElement;
    const same = (a, b) => Math.abs(a - b) <= 4;
    while (host && video.offsetWidth && !host.matches('li, article')) {
      const next = host.parentElement;
      if (!next || !same(next.offsetWidth, video.offsetWidth) || !same(next.offsetHeight, video.offsetHeight)) break;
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

  function getName(video) {
    const card = site.getCard(video);
    if (!card) return '';
    const author = getAuthor(card);
    return [author.name, site.getText(card, author)].filter(Boolean).join(' - ');
  }

  function setState(button, state, label = LABEL) {
    button.dataset.state = state;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.querySelector('path').setAttribute('d', ICONS[state]);
    button.querySelector('span').textContent = state === 'error' ? label : '';
  }

  async function download(video, button) {
    if (button.dataset.state === 'busy') return;
    clearTimeout(button.resetTimer);
    setState(button, 'busy', t('preparing'));
    let error;
    try {
      const urls = getUrls(video);
      if (urls.length) {
        ({ error } = await chrome.runtime.sendMessage({ urls, name: getName(video) }));
      } else {
        error = t('noMp4');
      }
    } catch {
      // Pasa al actualizar la extensión con la pestaña abierta.
      error = t('reload');
    }
    setState(button, error ? 'error' : 'done', error || t('started'));
    button.resetTimer = setTimeout(() => setState(button, 'idle'), error ? 6000 : 2500);
  }

  function place(button, host) {
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(button);
  }

  const buttons = new WeakMap();

  function addButton(video) {
    const host = site.getHost(video);
    if (!host) return;
    // El reproductor envuelve el vídeo después de cargarlo: el botón se muda con él.
    const existing = buttons.get(video);
    if (existing) {
      if (existing.parentElement !== host) place(existing, host);
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = site === INSTAGRAM ? 'lvd-button lvd-instagram' : 'lvd-button';
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg><span role="status"></span>';
    setState(button, 'idle');
    // Que el clic no llegue al reproductor (pausaría el vídeo o abriría la publicación).
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keyup']) {
      button.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    }
    button.addEventListener('click', (e) => {
      e.preventDefault();
      download(video, button);
    });
    buttons.set(video, button);
    place(button, host);
  }

  const scan = () => document.querySelectorAll('video').forEach(addButton);

  // Las tres redes cargan y reciclan publicaciones al hacer scroll.
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; scan(); }, 300);
  }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})();
