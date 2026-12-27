const MEDIA_DOMAINS = ['licdn.com', 'twimg.com', 'cdninstagram.com', 'fbcdn.net'];

const isKnownMedia = (url) => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && MEDIA_DOMAINS.some((d) => hostname.endsWith(`.${d}`));
  } catch {
    return false;
  }
};

async function getInfo(url) {
  try {
    const res = await fetch(url, { method: 'HEAD', credentials: 'omit' });
    return res.ok
      ? { url, size: Number(res.headers.get('content-length')) || 0, mime: res.headers.get('content-type') ?? '' }
      : null;
  } catch {
    return null;
  }
}

const IMAGE_EXTENSIONS = { 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/heic': 'heic' };

function toFilename(name, fallback, extension) {
  const clean = String(name ?? '')
    .normalize('NFKC') // las «negritas» Unicode pasan a letras normales
    .replace(/[\\/:*?"<>|~%\p{C}\p{Extended_Pictographic}\u{FE0F}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const short = Array.from(clean).slice(0, 110).join('').replace(/^[. ]+|[. ]+$/g, '');
  return `${short || chrome.i18n.getMessage(fallback)}.${extension}`;
}

async function download({ urls, name, type }) {
  const isImage = type === 'image';
  const files = (await Promise.all(urls.filter(isKnownMedia).map(getInfo))).filter(Boolean);
  if (!files.length) return { error: chrome.i18n.getMessage('expired') };
  // Las fotos llegan ordenadas de mejor a peor. De los vídeos, que vienen en varias
  // calidades, el que más pesa es el mejor.
  const { url, mime } = isImage ? files[0] : files.reduce((best, f) => (f.size > best.size ? f : best));
  const extension = isImage ? IMAGE_EXTENSIONS[mime.split(';')[0]] ?? 'jpg' : 'mp4';
  const fallback = isImage ? 'fallbackImageName' : 'fallbackName';
  const options = { url, conflictAction: 'uniquify' };
  try {
    await chrome.downloads.download({ ...options, filename: toFilename(name, fallback, extension) });
  } catch {
    await chrome.downloads.download({ ...options, filename: toFilename('', fallback, extension) });
  }
  return {};
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  download(message).then(sendResponse, () => sendResponse({ error: chrome.i18n.getMessage('failed') }));
  return true;
});
