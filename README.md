<div align="center">

<br />

<img src="docs/logo.png" width="84" height="84" alt="WEB Logo" />

<h1>WEB</h1>

<p>
  <strong>Минималистичный десктопный музыкальный плеер для Windows</strong><br />
  SoundCloud · Spotify / Deezer · Локальные FLAC / MP3 · Паутина рекомендаций <strong>Silk</strong> · Live Lyrics<br />
  <em>Без регистрации, без API-ключей и без VPN.</em>
</p>

<p>
  <a href="https://github.com/vizi1337/web-player/releases/latest">
    <img src="https://img.shields.io/github/v/release/vizi1337/web-player?style=for-the-badge&label=RELEASE&color=18181b&labelColor=09090b" alt="Release" />
  </a>
  <img src="https://img.shields.io/badge/Windows-10%20%2F%2011-18181b?style=for-the-badge&labelColor=09090b" alt="Windows 10/11" />
  <img src="https://img.shields.io/badge/Zero--VPN-Built--in%20DoH%20%2B%20DPI-18181b?style=for-the-badge&labelColor=09090b" alt="Zero-VPN" />
  <img src="https://img.shields.io/badge/Tauri%20v2-Node.js-18181b?style=for-the-badge&labelColor=09090b" alt="Tauri v2 + Node.js" />
</p>

<p>
  <a href="https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-Setup-0.3.0.exe"><strong>Скачать установщик (WEB-Setup-0.3.0.exe)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-portable.zip">Портативная версия (ZIP)</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/vizi1337/web-player/releases">Все релизы</a>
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
      <strong>Live Lyrics + Винил</strong> — синхронизированный текст с переводом на русский и адаптивным фоном под обложку
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/silk.png" alt="Интерактивная паутина Silk" />
      <br />
      <strong>Silk</strong> — живая паутина рекомендаций с фильтрами настроения, языка и глубины открытий
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/settings.png" alt="12 WebGL-шейдеров и кастомные фоны" />
      <br />
      <strong>12 WebGL-шейдеров + Свои фоны</strong> — Grainient, Dither, Aurora, CRT Warp, ASCII, фото / GIF / видео и пресеты <code>.webbg</code>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/milk.png" alt="Светлая молочная тема Milk" />
      <br />
      <strong>3 темы оформления</strong> — <code>Dark</code>, <code>Milk</code> и <code>Light</code>, гибкая настройка рамок, дока и атмосферы (снег / дождь)
    </td>
  </tr>
</table>

<br />

## Установка

| Вариант | Файл | Особенности |
|---|---|---|
| **Установщик (рекомендуется)** | [`WEB-Setup-0.3.0.exe`](https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-Setup-0.3.0.exe) | Ставится в `%LOCALAPPDATA%\Programs\WEB` без прав администратора, создаёт ярлыки в Пуск и на Рабочем столе. При обновлении сохраняет всю библиотеку (`data\`). |
| **Портативная сборка** | [`WEB-portable.zip`](https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-portable.zip) | Распакуй в любую папку и запусти `WEB.exe`. `node.exe` и `yt-dlp.exe` уже встроены в `bin\`. |

> Встроенное **автообновление** проверяет новые релизы на GitHub и позволяет установить обновление в один клик прямо из **Настройки → Обновление WEB**.

<br />

## Ключевые возможности

### Работа без VPN и API-ключей из коробки
- **Локальный Zero-VPN движок** (`mode: local` по умолчанию): прямой IPv4 DoH (Cloudflare `1.1.1.1`, Google `8.8.8.8`, AdGuard `94.140.14.14`) с параллельной гонкой + адаптивная userland-фрагментация (`tcp-chunks`, `tcp-1byte`, `tlsrec-*`) без драйверов и прав администратора.
- **Автоматический подбор источников**: если провайдер режет YouTube, плеер без задержек переключается на прямые полные HLS-потоки SoundCloud и резервный CDN обложек.
- **Гибкие режимы сети**: в **Настройки → Сеть** можно в любой момент переключиться на **Локальный**, **Прямой** (для Zapret / VPN), внешний **HTTP/SOCKS5 Proxy** или собственный **Cloudflare Worker Relay** (`worker/relay.js`).

### Каталог и рекомендации Silk
- **Единый поиск** по SoundCloud и каталогу Spotify / Deezer, карточки артистов и альбомов, импорт плейлистов по ссылке, локальные папки **FLAC / MP3 / WAV / M4A** и офлайн-сохранение треков.
- **Silk v4**: граф рекомендаций на основе лайков, ко-встречаемости, BPM/тегов и радио по любому треку; режимы *Знакомое / Баланс / Открытия*, умные миксы на Главной, чёрный список артистов и треков.

### Аудиостудия (Dual-Deck)
- **Gapless и Crossfade** между треками с предзагрузкой в RAM.
- **8-полосный эквалайзер** с пресетами, выравнивание громкости, плавная скорость `0.75x–1.25x` (Slowed / Sped-up), студийный реверб, бинауральный Crossfeed, персональный Gain трека, **A–B петля и обрезка интро/аутро**.
- **Игровой Auto-Duck (WASAPI)**: мягко приглушает музыку, когда кто-то говорит в Discord.

### Визуал и интеграции
- **12 WebGL-фонов** с адаптацией палитры под обложку или ручным HSV-редактором + загрузка своих картинок, GIF и видео с экспортом/импортом пресетов `.webbg` и атмосферой (снег / дождь).
- **Live Lyrics**: синхронизированные тексты песен (LRCLIB / Musixmatch / NetEase) + мгновенный перевод на русский.
- **Discord Rich Presence**: отображение текущего трека, обложки и таймера прямо в профиле Discord.

<br />

## Горячие клавиши

| Комбинация | Действие |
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

Встроенный локальный режим работает без внешних серверов. Если хочешь дополнительно поднять свой бесплатный ретранслятор:

1. Создай Worker в Cloudflare и вставь код из [`worker/relay.js`](worker/relay.js).
2. Укажи URL воркера в **Настройки → Сеть → Relay** (или положи ссылку в локальный файл `relay.txt` рядом с `WEB.exe`).

</details>

<details>
<summary><strong>Сборка из исходников (Node.js 20+ и Rust)</strong></summary>

<br />

```powershell
# 1. Установка зависимостей
npm install

# 2. Запуск веб-бэкенда локально (http://127.0.0.1:3000)
npm run web

# 3. Прогон smoke-тестов
npm test

# 4. Сборка релизной Tauri-оболочки
cd src-tauri
cargo build --release
copy target\release\web-player.exe ..\WEB.exe
cd ..

# 5. Сборка установщика WEB-Setup-<ver>.exe и WEB-portable.zip в dist\
npm run build:installer
```

</details>

<br />

---

<div align="center">
  <sub>Все лайки, плейлисты, настройки, обложки и офлайн-треки хранятся только локально в папке <code>data\</code>. Никакой телеметрии и аккаунтов.</sub>
</div>
