<div align="center">

<br />

<img src="docs/logo.png" width="84" height="84" alt="WEB" />

<h1>WEB</h1>

<p>
  <strong>Минималистичный десктопный музыкальный плеер для Windows.</strong><br />
  SoundCloud · Spotify / Deezer · Локальные FLAC / MP3 · Рекомендации <strong>Silk</strong> · Live Lyrics
</p>

<p>
  <a href="https://github.com/vizi1337/web-player/releases/latest">
    <img src="https://img.shields.io/github/v/release/vizi1337/web-player?style=flat-square&label=release&color=18181b&labelColor=09090b" alt="Release" />
  </a>
  <a href="https://github.com/vizi1337/web-player/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/vizi1337/web-player/ci.yml?branch=main&style=flat-square&label=ci&labelColor=09090b" alt="CI" />
  </a>
  <img src="https://img.shields.io/badge/Windows-10%20%2F%2011-18181b?style=flat-square&labelColor=09090b" alt="Windows" />
  <img src="https://img.shields.io/badge/Zero--VPN-DoH%20%2B%20DPI-18181b?style=flat-square&labelColor=09090b" alt="Zero-VPN" />
  <img src="https://img.shields.io/badge/Tauri%20v2-Node.js-18181b?style=flat-square&labelColor=09090b" alt="Tauri v2" />
</p>

<br />

<p>
  <a href="https://github.com/vizi1337/web-player/releases/latest">
    <img src="https://img.shields.io/badge/%E2%AC%87%20%D0%A1%D0%BA%D0%B0%D1%87%D0%B0%D1%82%D1%8C%20%D0%B4%D0%BB%D1%8F%20Windows-WEB--Setup--0.3.0.exe-ffffff?style=for-the-badge&labelColor=09090b" alt="Download Installer" />
  </a>
  &nbsp;
  <a href="https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-portable.zip">
    <img src="https://img.shields.io/badge/Portable-ZIP-27272a?style=for-the-badge&labelColor=09090b" alt="Download Portable ZIP" />
  </a>
</p>

<br />

<img src="docs/screenshots/home.png" alt="WEB — Главный экран" width="100%" />

</div>

<br />

## Интерфейс

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/lyrics.png" alt="Live Lyrics и виниловая дека" />
      <br />
      <strong>Live Lyrics + Винил</strong><br />
      <sub>Синхронизированный текст с переводом на русский и адаптивным фоном под обложку</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/silk.png" alt="Интерактивная паутина Silk" />
      <br />
      <strong>Паутина Silk</strong><br />
      <sub>Интерактивный граф рекомендаций с фильтрами вайба, языка и глубины открытий</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/settings.png" alt="12 WebGL-шейдеров" />
      <br />
      <strong>12 WebGL-шейдеров и пресеты</strong><br />
      <sub>Aurora, Dither, Grainient, CRT Warp, ASCII, свои фото / GIF / видео и импорт <code>.webbg</code></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/milk.png" alt="Молочная тема Milk" />
      <br />
      <strong>Dark · Milk · Light</strong><br />
      <sub>Три темы, гибкая рамка окна, настройка дока, HSV-палитры и атмосфера (снег / дождь)</sub>
    </td>
  </tr>
</table>

<br />

## Что внутри

- **Работает без VPN и API-ключей** — встроенный локальный прокси с прямым IPv4 DoH (`1.1.1.1`, `8.8.8.8`, `94.140.14.14`) и адаптивной фрагментацией пакетов без драйверов и прав администратора. При желании в настройках доступны режимы *Прямой*, *Proxy* и свой *Cloudflare Worker Relay*.
- **SoundCloud + Spotify / Deezer + Локальные файлы** — единый поиск, страницы артистов и альбомов, импорт плейлистов по ссылке, локальные папки `FLAC / MP3 / WAV / M4A` и офлайн-сохранение треков.
- **Система рекомендаций Silk** — подбирает треки по лайкам, тегам, BPM и радио от любого трека; режимы *Знакомое / Баланс / Открытия*, умные миксы на Главной и чёрный список артистов и треков.
- **Dual-Deck аудиодвижок** — Gapless и Crossfade, 8-полосный EQ с пресетами, выравнивание громкости, скорость `0.75x–1.25x`, реверб, бинауральный Crossfeed, A–B петля, обрезка интро/аутро и игровой **Auto-Duck (WASAPI)** при голосе в Discord.
- **Живой визуал и Discord RPC** — синхронизированные тексты (`LRCLIB` / `Musixmatch` / `NetEase`), 12 шейдеров, кастомные фоны и отображение текущего трека в Discord.
- **Локальность и автообновление** — без регистрации и телеметрии: вся библиотека хранится локально в `data\`, а новые версии устанавливаются в один клик в **Настройки → Обновление WEB**.

<br />

## Установка

| Вариант | Файл | Как работает |
|---|---|---|
| **Установщик** *(рекомендуется)* | [`WEB-Setup-0.3.0.exe`](https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-Setup-0.3.0.exe) | Ставится в `%LOCALAPPDATA%\Programs\WEB` без прав администратора, создаёт ярлыки и сохраняет `data\` при обновлениях. |
| **Портативная версия** | [`WEB-portable.zip`](https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-portable.zip) | Распакуй в любую папку и запусти `WEB.exe` — `node.exe` и `yt-dlp.exe` уже встроены. |

<br />

<details>
<summary><strong>Горячие клавиши</strong></summary>

<br />

| Комбинация | Действие |
|---|---|
| `Space` | Плей / пауза |
| `←` / `→` | Перемотка `±5 сек` |
| `Ctrl + K` | Быстрый поиск |
| `Ctrl + Alt + Space` | Глобальный плей / пауза поверх игр и окон |
| `Ctrl + Alt + ←` / `→` | Глобальный предыдущий / следующий трек |

</details>

<details>
<summary><strong>Свой Cloudflare Worker Relay (опционально)</strong></summary>

<br />

Встроенный режим `Локальный` работает без внешних серверов. Если нужен собственный ретранслятор:

1. Создай Worker в Cloudflare и вставь код из [`worker/relay.js`](worker/relay.js).
2. Укажи URL в **Настройки → Сеть → Relay** (или положи ссылку в файл `relay.txt` рядом с `WEB.exe`).

</details>

<details>
<summary><strong>Сборка из исходников и выпуск релизов</strong></summary>

<br />

Требуется **Node.js 20+**, **Rust / Cargo** и **WebView2** (предустановлен в Windows 10/11).

```powershell
npm install
npm run web              # локальный сервер http://127.0.0.1:3000
npm test                 # smoke-тесты
npm run build:installer  # сборка WEB-Setup-<ver>.exe и WEB-portable.zip в dist\
```

**Автоматический релиз через GitHub Actions:** обнови версию в `package.json`, `src-tauri/tauri.conf.json` и `src-tauri/Cargo.toml`, поставь тег `vX.Y.Z` и запушь — workflow сам соберёт `WEB.exe`, `WEB-Setup-X.Y.Z.exe`, `WEB-portable.zip` и опубликует GitHub Release.

</details>

<br />

<div align="center">
  <sub><a href="https://vizi1337.github.io/web-player/">Сайт</a> · <a href="https://github.com/vizi1337/web-player/releases">Releases</a> · Windows 10 / 11 · Tauri v2 + Node.js</sub>
</div>
