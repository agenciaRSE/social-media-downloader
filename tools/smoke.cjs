// Prueba la extensión con publicaciones públicas reales, sin sesión.
// Uso: node tools/smoke.cjs [--fallback | --wrong]
//   (Bluesky no usa page.js: no tiene búsqueda de reserva y se salta en los dos modos.)
//   --fallback  anula los lectores normales: tiene que funcionar la búsqueda de reserva.
//   --wrong     además falsea la duración: tiene que negarse a descargar.
// Sale con 1 si algo falla. Si la red no enseña la publicación sin sesión, lo cuenta aparte.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), os = require('os'), path = require('path');

const CASES = [
  { name: 'LinkedIn vídeo', kind: 'video', url: 'https://www.linkedin.com/company/nasa' },
  { name: 'LinkedIn foto', kind: 'image', url: 'https://www.linkedin.com/company/nasa' },
  { name: 'X vídeo', kind: 'video', url: 'https://x.com/NASA/status/2137153412240441487', post: 'closing the hatch' },
  { name: 'X foto', kind: 'image', url: 'https://x.com/NASA/status/2136484613333627248' },
  { name: 'Instagram vídeo', kind: 'video', url: 'https://www.instagram.com/astro_anil/reel/DhXkmilv2MU/' },
  { name: 'Instagram foto', kind: 'image', url: 'https://www.instagram.com/natgeo/p/DhbvcukDTfI/' },
  { name: 'Bluesky vídeo', kind: 'video', url: 'https://bsky.app/profile/esa.int/post/3n4sbm54st224', noFallback: true },
  { name: 'Bluesky foto', kind: 'image', url: 'https://bsky.app/profile/esa.int/post/3n4ugt6qah22q' },
];
const mode = process.argv[2] ?? '';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smd-'));
const ext = path.join(tmp, 'ext');
fs.cpSync(path.join(__dirname, '..', 'extension'), ext, { recursive: true });

function patch(file, from, to) {
  const full = path.join(ext, file);
  const code = fs.readFileSync(full, 'utf8');
  if (!code.includes(from)) throw new Error(`No encuentro «${from}» en ${file}`);
  fs.writeFileSync(full, code.replace(from, to));
}
if (mode) patch('page.js', 'of readers) {', 'of []) {');
if (mode === '--wrong') patch('content.js', 'guessed ? media.duration : null', 'guessed ? media.duration + 5 : null');

async function run(context, { url, kind, post }) {
  const page = await context.newPage();
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch((error) => {
      if (/ERR_HTTP_RESPONSE_CODE_FAILURE/.test(String(error))) return null;
      throw error;
    });
    // X rechaza los navegadores automáticos. No se disfraza: se prueba a mano.
    if (!response || response.status() >= 400) return { state: 'sin contenido', title: 'la red rechaza la visita automática' };
    const selector = kind === 'video' ? 'video' : 'img';
    // Las fotos de LinkedIn cargan al bajar.
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(1000);
      const ready = await page.evaluate(([sel, text]) => {
        const button = [...document.querySelectorAll('.lvd-button')].find((b) => {
          const isVideo = !!b.parentElement.querySelector('video');
          return isVideo === (sel === 'video') && (!text || b.closest('article')?.innerText.includes(text));
        });
        if (!button) {
          if (location.hostname.includes('linkedin')) window.scrollBy(0, 1200);
          return false;
        }
        button.dataset.smoke = '1';
        const video = sel === 'video' && button.parentElement.querySelector('video');
        button.scrollIntoView({ block: 'center' });
        return !video || Number.isFinite(video.duration);
      }, [selector, post]);
      if (ready) break;
    }
    return await page.evaluate(async () => {
      const button = document.querySelector('[data-smoke]');
      if (!button) return { state: document.querySelector('video, article img, main img, img[src*="/feed_"]') ? 'sin botón' : 'sin contenido', title: location.pathname };
      button.click();
      for (let i = 0; i < 80 && !['done', 'error'].includes(button.dataset.state); i++) await new Promise((r) => setTimeout(r, 250));
      return { state: button.dataset.state, title: button.title };
    });
  } catch (error) {
    return { state: 'excepción', title: String(error).split('\n')[0] };
  } finally {
    await page.close();
  }
}

(async () => {
  const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }),
    headless: true,
    locale: 'en-US',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const cases = CASES.filter((c) => !mode || (c.kind === 'video' && !c.noFallback));
  const results = await Promise.all(cases.map((c) => run(context, c)));
  await context.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  const wanted = mode === '--wrong' ? 'error' : 'done';
  let failed = 0;
  cases.forEach((c, i) => {
    const r = results[i];
    const status = r.state === wanted ? 'OK' : r.state === 'sin contenido' ? 'SIN VER' : 'FALLO';
    if (status === 'FALLO') failed++;
    console.log(`${status}\t${c.name}\t${r.state}\t${r.title ?? ''}`);
  });
  process.exitCode = failed ? 1 : 0;
})();
