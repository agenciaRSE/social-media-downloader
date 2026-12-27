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
    video.dispatchEvent(new CustomEvent('lvd-response', { detail: JSON.stringify([...new Set(urls)]) }));
  }, true);
})();
