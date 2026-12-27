// Se ejecuta en el contexto de la página: es el único sitio desde el que se ven
// los datos del reproductor. Responde a content.js con las URL de los MP4.
(() => {
  const isMp4 = (s) =>
    s && typeof s.src === 'string' && s.src.startsWith('https://') && (!s.type || s.type.startsWith('video/mp4'));

  // LinkedIn, reproductor actual (React + video.js): las fuentes están en las props,
  // incluso antes de darle al play.
  function fromReact(video) {
    for (const el of [video, video.closest('[data-vjs-player]')]) {
      const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber'));
      let fiber = key && el[key];
      for (let i = 0; fiber && i < 40; i++, fiber = fiber.return) {
        const playlist = fiber.memoizedProps?.playerParams?.playlist;
        if (playlist) return playlist[0]?.sources ?? [];
      }
    }
    return [];
  }

  function* fibers(el, max) {
    while (el && !Object.keys(el).some((k) => k.startsWith('__reactFiber'))) el = el.parentElement;
    let fiber = el && el[Object.keys(el).find((k) => k.startsWith('__reactFiber'))];
    for (let i = 0; fiber && i < max; i++, fiber = fiber.return) yield fiber.memoizedProps;
  }

  // Busca en las props los objetos con «video_info», sin bajar a los componentes hijos.
  function findXMedia(value, depth = 0, seen = new Set()) {
    if (!value || typeof value !== 'object' || value instanceof Node || depth > 5 || seen.has(value)) return [];
    seen.add(value);
    if (Array.isArray(value.video_info?.variants)) return [value];
    return Object.keys(value)
      .filter((k) => k !== 'children' && k !== '_owner')
      .flatMap((k) => findXMedia(value[k], depth + 1, seen));
  }

  // X: el <video> solo tiene un blob; los MP4 están en los datos de la publicación.
  function fromX(video) {
    const poster = video.poster.split('?')[0];
    for (const props of fibers(video, 40)) {
      const media = findXMedia(props);
      // Con varios vídeos en la publicación, el bueno es el de la misma carátula.
      const found =
        media.find((m) => m.media_url_https && poster.startsWith(m.media_url_https.replace(/\.\w+$/, ''))) ??
        (new Set(media.map((m) => m.video_info.variants[0]?.url)).size === 1 ? media[0] : null);
      if (found) return found.video_info.variants.map((v) => ({ src: v.url, type: v.content_type }));
    }
    return [];
  }

  // Instagram: su reproductor lleva un MP4 completo de reserva junto al streaming.
  function fromInstagram(video) {
    for (const props of fibers(video, 40)) {
      if (!Array.isArray(props?.implementations)) continue;
      return props.implementations.flatMap(({ data }) => [{ src: data?.hdSrc }, { src: data?.sdSrc }]);
    }
    return [];
  }

  function fromPlayer(video) {
    const player = video.player ?? video.closest('[data-vjs-player]')?.player;
    return player?.currentSources?.() ?? [];
  }

  // LinkedIn, páginas públicas (sin sesión): las fuentes van en un atributo.
  function fromAttribute(video) {
    const raw = video.closest('[data-sources]')?.getAttribute('data-sources');
    return raw ? JSON.parse(raw) : [];
  }

  // Reserva por si la red cambia el nombre o el sitio de sus datos: cualquier dirección
  // de MP4 que haya en los componentes que envuelven solo a este vídeo. Aquí no se sabe
  // si es el vídeo correcto; background.js lo comprueba antes de descargar.
  function searchAnywhere(video) {
    const urls = new Set();
    const seen = new Set();
    const isMedia = (s) =>
      /^https:\/\/[^/]+\.(?:licdn\.com|twimg\.com|cdninstagram\.com|fbcdn\.net)\//.test(s) && /\.mp4(?:\?|$)|\/mp4-|\/playlist\/vid\//.test(s);
    const visit = (value, depth) => {
      if (typeof value === 'string') {
        if (value.length < 4000 && isMedia(value)) urls.add(value);
        return;
      }
      if (!value || typeof value !== 'object' || value instanceof Node || value === window) return;
      if (depth > 7 || seen.size > 20000 || seen.has(value)) return;
      seen.add(value);
      for (const key of Object.keys(value)) {
        if (key === 'children' || key === '_owner') continue;
        try {
          visit(value[key], depth + 1);
        } catch {
          // Propiedades que no se dejan leer.
        }
      }
    };
    for (let el = video; el && el !== document.body && el.querySelectorAll('video').length <= 1; el = el.parentElement) {
      // Las páginas públicas llevan los datos en atributos, a veces como JSON.
      for (const node of [el, ...el.querySelectorAll('video, source, [data-sources]')]) {
        for (const { value } of node.attributes) {
          for (const [url] of value.matchAll(/https:\/\/[^\s"'<>\\]+/g)) visit(url, 0);
        }
      }
      for (const key of Object.keys(el)) {
        if (key.startsWith('__reactProps')) visit(el[key], 0);
        if (!key.startsWith('__reactFiber')) continue;
        // Los componentes que hay entre este elemento y el siguiente de la página.
        let fiber = el[key];
        do {
          visit(fiber.memoizedProps, 0);
          fiber = fiber.return;
        } while (fiber && !(fiber.stateNode instanceof Element));
      }
      if (urls.size) break;
    }
    return [...urls].slice(0, 12);
  }

  const fromElement = (video) => [{ src: video.currentSrc || video.src }];

  const isSite = (domain) => location.hostname === domain || location.hostname.endsWith(`.${domain}`);
  const readers = isSite('x.com')
    ? [fromX, fromElement]
    : isSite('instagram.com')
      ? [fromInstagram, fromElement]
      : [fromReact, fromPlayer, fromAttribute, fromElement];

  document.addEventListener('lvd-request', (event) => {
    const video = event.target;
    let urls = [];
    for (const read of readers) {
      try {
        urls = read(video).filter(isMp4).map((s) => s.src);
      } catch {
        urls = [];
      }
      if (urls.length) break;
    }
    const guessed = !urls.length;
    if (guessed) {
      try {
        urls = searchAnywhere(video);
      } catch {
        urls = [];
      }
    }
    video.dispatchEvent(new CustomEvent('lvd-response', { detail: JSON.stringify({ urls: [...new Set(urls)], guessed }) }));
  }, true);
})();
