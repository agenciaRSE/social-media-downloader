<div align="center">

<img src="docs/banner.png" width="100%" alt="Social Media Downloader. One click, videos and photos. A social post with a round download button on the video">

<br><br>

[![Download](https://img.shields.io/badge/Download-latest_version-0A66C2?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/agenciaRSE/social-media-downloader/releases/latest)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-34A853?style=for-the-badge)](extension/manifest.json)
[![No dependencies](https://img.shields.io/badge/dependencies-0-f0527a?style=for-the-badge)](extension)
[![License: MIT](https://img.shields.io/badge/license-MIT-a855f7?style=for-the-badge)](LICENSE)

**Save videos and photos from LinkedIn, X, Instagram and Bluesky.**<br>
No daily limit, no account, no watermark, nothing uploaded.

[Install](#-install) · [How it works](#-how-it-works) · [FAQ](#-faq) · [Español](#-en-español) · [Website](https://agenciarse.com/en/browser-extensions/linkedin-video-downloader/)

<br>

<img src="docs/demo.gif" width="640" alt="Demo: click the round button on the video, it spins, turns into a green tick and the MP4 is saved with the author's name and the first line of the post">

</div>

## 🎯 Why another downloader?

We were using one that allowed a couple of videos a day and saved them with the audio out of step. Its files turned out to be **recordings of the player**, re-encoded in the browser and renamed to `.mp4`.

LinkedIn, X, Instagram and Bluesky already serve complete MP4 files, picture and sound together. This extension simply downloads that file, and does the same with photos.

| | Recording the player | **This extension** |
|---|:---:|:---:|
| Audio and video in sync | Can drift | ✅ Same as the original |
| Quality | Re-encoded | ✅ Best complete MP4 on offer |
| Time needed | As long as the video | ✅ As long as the download |
| Daily limit | Depends | ✅ None |

## ✨ Features

- 🖱️ **One button on each video and photo**, in feeds, single posts, reels, carousels and, when signed in, LinkedIn newsletters.
- 🏆 **Best quality, chosen for you.** It takes the best file each site offers.
- 🏷️ **Files you can find later:** `Author - First line of the post.mp4`.
- 🔓 **Public posts too**, without signing in, wherever the site shows them.
- 🪶 **Tiny.** Three short scripts, no dependencies, no build step.
- 🔒 **Private.** No analytics, no server. See [PRIVACY.md](PRIVACY.md).
- 🌍 English and Spanish.

| | Videos | Photos |
|---|---|---|
| **LinkedIn** | Best MP4 on offer | Largest size on the page |
| **X** | Best MP4 on offer, up to 4K | Original file |
| **Instagram** | Complete MP4, usually 720p | Largest size on the page |
| **Bluesky** | Original file, GIFs as MP4 | Original file |

## 🚀 Install

1. Download the ZIP from the [latest release](https://github.com/agenciaRSE/social-media-downloader/releases/latest) and unzip it somewhere permanent.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `social-media-downloader` folder.
4. Reload any LinkedIn, X, Instagram or Bluesky tab you had open.

It needs Chrome 111 or later. The toolbar icon shows a **1** when there is a new version: click it to download it. To update, replace the folder with the new version and click the reload icon in `chrome://extensions`.

## 🧩 How it works

```mermaid
flowchart LR
    A["🖱️ Button<br><b>content.js</b>"] -->|which file?| B["🔎 Player data<br><b>page.js</b>"]
    B -->|addresses| A
    A --> C["🏆 Picks the best<br><b>background.js</b>"]
    C --> D["💾 Chrome<br>downloads"]
```

- [`page.js`](extension/page.js) runs in the page and reads the MP4 addresses from each site's own player.
- [`content.js`](extension/content.js) adds the button, finds the photos and builds the file name.
- [`background.js`](extension/background.js) picks the best file and hands it to Chrome. On Bluesky it first looks up the server that hosts the author's account, where the original is kept.

| Permission | What for |
|---|---|
| `linkedin.com`, `x.com`, `instagram.com`, `bsky.app` | Show the button and find the video |
| `licdn.com`, `video.twimg.com`, `pbs.twimg.com`, `cdninstagram.com`, `fbcdn.net`, `cdn.bsky.app`, `gifs.bsky.app` | Check each version of the file on their media servers |
| `downloads` | Save the file |
| `storage` | Remember the last update check |

## ❓ FAQ

**The button says there is no MP4.** The site does not offer a complete file for that video. It happens with live streams and their replays.

**It stopped working.** The site has probably changed its pages. The extension looks for the file elsewhere when that happens, and checks it is the right video before saving it, but it cannot cover every change. [Open an issue](https://github.com/agenciaRSE/social-media-downloader/issues) with the link to a public post.

**Can I download anything?** Technically, what you can already see. Legally, it still belongs to its author: download your own files, or those you have permission to use, and check each site's terms.

## 🛠️ Development

```sh
python tools/build-zip.py       # checks the manifest and languages, and builds dist/*.zip
node tools/smoke.cjs            # tries the extension on real public posts (needs playwright)
node docs/src/render.cjs        # redraws the images (needs playwright-core and ffmpeg)
```

Issues and pull requests are welcome.

## 🇪🇸 En español

**Guarda vídeos y fotos de LinkedIn, X, Instagram y Bluesky.** Sin límite diario, sin cuenta y sin subir nada a ningún servidor.

Usábamos una extensión que dejaba bajar un par de vídeos al día y los guardaba con el audio desfasado, porque los grababa mientras se reproducían. Las redes ya sirven un MP4 completo, con imagen y sonido juntos: esta extensión descarga ese archivo, y hace lo mismo con las fotos.

**Instalación:**

1. Baja el ZIP de la [última versión](https://github.com/agenciaRSE/social-media-downloader/releases/latest) y descomprímelo en una carpeta que no vayas a borrar.
2. Abre `chrome://extensions` y activa el **Modo de desarrollador**, arriba a la derecha.
3. Pulsa **Cargar descomprimida** y elige la carpeta `social-media-downloader`.
4. Recarga las pestañas de LinkedIn, X, Instagram y Bluesky que tengas abiertas.

Los vídeos y las fotos son de sus autores: descarga los tuyos o los que tengas permiso para usar. Más información en [agenciarse.com](https://agenciarse.com/extensiones-navegador/linkedin-video-downloader/).

## 📄 License

[MIT](LICENSE). Made by [AGENCIA RSE](https://agenciarse.com).

<sub>Independent project, not affiliated with or endorsed by LinkedIn, X, Instagram or Bluesky. Their names are trademarks of their respective owners.</sub>
