<div align="center">

<br />

<img src="docs/logo.png" width="88" height="88" alt="WEB" />

<h1>WEB</h1>

<p>
  <strong>Минималистичный музыкальный плеер для Windows.</strong><br />
  SoundCloud · Spotify / Deezer · FLAC / MP3 · Паутина рекомендаций <strong>Silk</strong> · Live Lyrics
</p>

<p>
  <sub>Без аккаунтов · Без API-ключей · Работает без VPN из коробки</sub>
</p>

<p>
  <a href="https://github.com/vizi1337/web-player/releases/latest">
    <img src="https://img.shields.io/github/v/release/vizi1337/web-player?style=flat-square&label=version&color=18181b&labelColor=09090b" alt="Version" />
  </a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-18181b?style=flat-square&labelColor=09090b" alt="Windows" />
  <img src="https://img.shields.io/badge/engine-Tauri%20v2%20%2B%20Node.js-18181b?style=flat-square&labelColor=09090b" alt="Stack" />
  <img src="https://img.shields.io/badge/network-Zero--VPN-18181b?style=flat-square&labelColor=09090b" alt="Zero-VPN" />
</p>

<br />

<p>
  <a href="https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-Setup-0.3.0.exe">
    <img src="https://img.shields.io/badge/%E2%AC%87%20%D0%A1%D0%BA%D0%B0%D1%87%D0%B0%D1%82%D1%8C%20%D1%83%D1%81%D1%82%D0%B0%D0%BD%D0%BE%D0%B2%D1%89%D0%B8%D0%BA%20(Windows)-WEB--Setup--0.3.0.exe-ffffff?style=for-the-badge&labelColor=111114" alt="Download Installer" />
  </a>
  &nbsp;
  <a href="https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-portable.zip">
    <img src="https://img.shields.io/badge/Portable%20ZIP-62.9%20MB-27272a?style=for-the-badge&labelColor=111114" alt="Download Portable ZIP" />
  </a>
</p>

<br />

<img src="docs/screenshots/home.png" alt="WEB — Главный экран" width="100%" />

</div>

<br />

## Галерея

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/lyrics.png" alt="Live Lyrics + Винил" />
      <br />
      <strong>Live Lyrics + Винил</strong>
      <br />
      <sub>Синхронизированный текст, мгновенный перевод на русский и адаптивный фон</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/silk.png" alt="Паутина рекомендаций Silk" />
      <br />
      <strong>Паутина рекомендаций Silk</strong>
      <br />
      <sub>Интерактивный граф треков с настройкой вайба, языка и глубины открытий</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/settings.png" alt="12 WebGL-шейдеров и кастомные палитры" />
      <br />
      <strong>12 живых WebGL-шейдеров</strong>
      <br />
      <sub>Aurora, Dither, Grainient, CRT Warp, ASCII, свои фото / GIF / видео и пресеты <code>.webbg</code></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/milk.png" alt="Светлая тема Milk" />
      <br />
      <strong>Темы Dark · Milk · Light</strong>
      <br />
      <sub>Гибкая рамка окна, стили нижней панели, кастомный HSV-редактор и атмосфера (снег / дождь)</sub>
    </td>
  </tr>
</table>

<br />

## Почему WEB

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Работает без VPN из коробки</strong><br />
      Встроенный локальный прокси с прямым IPv4 DoH (<code>1.1.1.1</code> / <code>8.8.8.8</code> / <code>94.140.14.14</code>) и адаптивной фрагментацией пакетов без драйверов и прав администратора. При желании в Настройках доступен Прямой режим, Proxy или свой Cloudflare Worker.
    </td>
    <td width="50%" valign="top">
      <strong>Всё в одном окне</strong><br />
      Единый поиск по SoundCloud и каталогу Spotify / Deezer, карточки артистов и альбомов, импорт плейлистов по ссылке, локальные папки <code>FLAC / MP3 / WAV / M4A</code> и офлайн-сохранение треков.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Умные рекомендации Silk</strong><br />
      Строит граф схожести по твоим лайкам, тегам, BPM и радио по любому треку. Три режима (<em>Знакомое / Баланс / Открытия</em>), персональные полки на Главной и чёрный список артистов и треков.
    </td>
    <td width="50%" valign="top">
      <strong>Dual-Deck аудиостудия</strong><br />
      Плавный Gapless и Crossfade, 8-полосный эквалайзер, компрессор громкости, скорость <code>0.75x–1.25x</code>, студийный реверб, Crossfeed для наушников, A–B петля, обрезка интро/аутро и игровой <strong>Auto-Duck (WASAPI)</strong> под Discord.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Живой визуал и Live Lyrics</strong><br />
      12 WebGL-фонов под цвета обложки или свою палитру, поддержка кастомных фото / GIF / видео, синхронизированные тексты песен (LRCLIB / Musixmatch / NetEase) с переводом и Discord Rich Presence.
    </td>
    <td width="50%" valign="top">
      <strong>Локальность и автообновление</strong><br />
      Никакой регистрации и телеметрии — вся медиатека, плейлисты и обложки лежат у тебя в <code>data\</code>. Новые версии устанавливаются в один клик прямо из <strong>Настройки → Обновление WEB</strong>.
    </td>
  </tr>
</table>

<br />

## Быстрый старт

1. Скачай **[`WEB-Setup-0.3.0.exe`](https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-Setup-0.3.0.exe)** и запусти — плеер установится в `%LOCALAPPDATA%\Programs\WEB` без прав администратора, создаст ярлыки и сохранит твою библиотеку при будущих обновлениях.
2. Или скачай **[`WEB-portable.zip`](https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-portable.zip)**, распакуй в любую папку и запусти `WEB.exe` — `node.exe` и `yt-dlp.exe` уже внутри.

<br />

## Горячие клавиши

| Клавиши | Действие |
|---|---|
| `Space` | Плей / пауза |
| `←` / `→` | Перемотка `±5 сек` |
| `Ctrl + K` | Быстрый поиск |
| `Ctrl + Alt + Space` | Глобальный плей / пауза поверх игр и окон |
| `Ctrl + Alt + ←` / `→` | Глобальный предыдущий / следующий трек |

<br />

<details>
<summary><strong>Свой Cloudflare Worker Relay (опционально)</strong></summary>

<br />

По умолчанию WEB работает полностью локально без внешних серверов. Если хочешь поднять собственный бесплатный ретранслятор:

1. Создай Worker в Cloudflare и вставь код из [`worker/relay.js`](worker/relay.js).
2. Укажи URL воркера в **Настройки → Сеть → Relay** (или положи его в локальный файл `relay.txt` рядом с `WEB.exe`).

</details>

<details>
<summary><strong>Сборка из исходников (Node.js 20+ и Rust)</strong></summary>

<br />

```powershell
# Установка зависимостей
npm install

# Запуск локального бэкенда (http://127.0.0.1:3000)
npm run web

# Проверка тестами
npm test

# Сборка Tauri-оболочки
cd src-tauri
cargo build --release
copy target\release\web-player.exe ..\WEB.exe
cd ..

# Сборка установщика WEB-Setup-<ver>.exe и WEB-portable.zip в dist\
npm run build:installer
```

</details>

<br />

<div align="center">
  <sub>Сделано с вниманием к деталям · <a href="https://github.com/vizi1337/web-player/releases">Releases</a></sub>
</div>
