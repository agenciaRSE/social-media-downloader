const MEDIA_DOMAINS = ['licdn.com', 'twimg.com', 'cdninstagram.com', 'fbcdn.net', 'bsky.app'];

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

// Lee la cabecera del MP4: tiene que durar lo mismo que el vídeo y llevar imagen y audio.
async function isSameVideo(url, duration) {
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-1048575' }, credentials: 'omit' });
    if (!res.ok) return false;
    const reader = res.body.getReader();
    const chunks = [];
    for (let size = 0; size < 1048576; ) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => {});
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    const text = new TextDecoder('latin1').decode(bytes);
    const at = text.indexOf('mvhd');
    if (at < 0 || !/hdlr.{8}vide/s.test(text) || !/hdlr.{8}soun/s.test(text)) return false;
    const view = new DataView(bytes.buffer, at + 4);
    const isLong = view.getUint8(0) === 1;
    const timescale = view.getUint32(isLong ? 20 : 12);
    const length = isLong ? Number(view.getBigUint64(24)) : view.getUint32(16);
    return Math.abs(length / timescale - duration) <= 1;
  } catch {
    return false;
  }
}

// Bluesky: cada cuenta puede estar en un servidor distinto, que consta en su ficha pública.
async function getBlobUrl({ did, cid }) {
  try {
    const [, method, id] = did.match(/^did:(plc|web):([a-z0-9.-]+)$/i);
    const res = await fetch(method === 'plc' ? `https://plc.directory/${did}` : `https://${id}/.well-known/did.json`, { credentials: 'omit' });
    const { service } = await res.json();
    const url = new URL('/xrpc/com.atproto.sync.getBlob', service.find((s) => s.id.endsWith('#atproto_pds')).serviceEndpoint);
    url.search = new URLSearchParams({ did, cid });
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

async function download({ urls, blob, name, type, duration }) {
  const isImage = type === 'image';
  let known = urls.filter(isKnownMedia);
  if (duration) {
    const same = await Promise.all(known.map((url) => isSameVideo(url, duration)));
    known = known.filter((_, i) => same[i]);
    if (!known.length) return { error: chrome.i18n.getMessage('noMp4') };
  }
  // El archivo original va primero: es mejor que cualquier copia de la web.
  const original = blob && (await getBlobUrl(blob));
  if (original) known.unshift(original);
  const files = (await Promise.all(known.map(getInfo))).filter(Boolean);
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

// Se instala a mano y no se actualiza sola: una vez al día, como mucho, pregunta a
// GitHub cuál es la última versión y, si hay una nueva, lo marca en el icono.
const REPO = 'agenciaRSE/social-media-downloader';
const DAY = 24 * 60 * 60 * 1000;

function isNewer(latest, current) {
  const a = latest.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

async function checkUpdate() {
  let { checkedAt = 0, latest = '' } = await chrome.storage.local.get(['checkedAt', 'latest']);
  if (Date.now() - checkedAt > DAY) {
    await chrome.storage.local.set({ checkedAt: Date.now() });
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { credentials: 'omit' });
      const tag = res.ok ? (await res.json()).tag_name : '';
      if (/^v\d+\.\d+\.\d+$/.test(tag)) {
        latest = tag.slice(1);
        await chrome.storage.local.set({ latest });
      }
    } catch {
      // Sin conexión: se vuelve a mirar mañana.
    }
  }
  const hasUpdate = isNewer(latest, chrome.runtime.getManifest().version);
  await chrome.action.setBadgeBackgroundColor({ color: '#b24020' });
  await chrome.action.setBadgeText({ text: hasUpdate ? '1' : '' });
  await chrome.action.setTitle({
    title: hasUpdate ? chrome.i18n.getMessage('updateAvailable', [latest]) : chrome.i18n.getMessage('name'),
  });
  return hasUpdate;
}

chrome.runtime.onInstalled.addListener(() => { checkUpdate().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { checkUpdate().catch(() => {}); });
chrome.action.onClicked.addListener(async () => {
  const hasUpdate = await checkUpdate().catch(() => false);
  chrome.tabs.create({ url: `https://github.com/${REPO}${hasUpdate ? '/releases/latest' : ''}` });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  checkUpdate().catch(() => {});
  download(message).then(sendResponse, () => sendResponse({ error: chrome.i18n.getMessage('failed') }));
  return true;
});
