<div align="center">

<br />

<img src="docs/logo.png" width="76" height="76" alt="WEB" />

<h1>WEB</h1>

<p>Минималистичный музыкальный плеер для Windows — без аккаунтов, API-ключей и VPN.</p>

<p>
  <a href="https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-Setup-0.3.0.exe">
    <img src="https://img.shields.io/badge/%E2%AC%87%20%D0%A1%D0%BA%D0%B0%D1%87%D0%B0%D1%82%D1%8C%20%D0%B4%D0%BB%D1%8F%20Windows-v0.3.0-ffffff?style=for-the-badge&labelColor=09090b" alt="Download WEB" />
  </a>
  &nbsp;
  <a href="https://github.com/vizi1337/web-player/releases/download/v0.3.0/WEB-portable.zip">
    <img src="https://img.shields.io/badge/Portable-ZIP-27272a?style=for-the-badge&labelColor=09090b" alt="Portable ZIP" />
  </a>
</p>

<br />

<img src="docs/screenshots/home.png" alt="WEB" width="100%" />

</div>

<br />

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/lyrics.png" alt="Live Lyrics" />
      <br /><sub><strong>Live Lyrics + Винил</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/silk.png" alt="Silk" />
      <br /><sub><strong>Паутина Silk</strong></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/settings.png" alt="Shaders" />
      <br /><sub><strong>12 WebGL-шейдеров и пресеты</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/milk.png" alt="Milk Theme" />
      <br /><sub><strong>Dark · Milk · Light</strong></sub>
    </td>
  </tr>
</table>

<br />

- **Источники** — SoundCloud, каталог Spotify / Deezer, локальные `FLAC / MP3 / WAV / M4A`, импорт плейлистов и офлайн-кэш
- **Zero-VPN** — встроенный IPv4 DoH + адаптивный DPI-обход без драйверов и прав администратора
- **Silk** — интерактивная паутина рекомендаций, радио по треку, умные миксы и чёрный список
- **Звук** — Dual-Deck Gapless / Crossfade, 8-полосный EQ, скорость `0.75x–1.25x`, реверб, Crossfeed, A–B петля, Auto-Duck под Discord
- **Визуал** — Live Lyrics с переводом, 12 шейдеров, кастомные фото / GIF / видео (`.webbg`), снег / дождь, Discord RPC
- **Обновления** — автообновление через GitHub Releases прямо из настроек

<br />

<details>
<summary>Горячие клавиши</summary>

<br />

| Клавиши | Действие |
|---|---|
| `Space` | Плей / пауза |
| `←` / `→` | Перемотка `±5 сек` |
| `Ctrl + K` | Поиск |
| `Ctrl + Alt + Space` | Глобальный плей / пауза |
| `Ctrl + Alt + ←` / `→` | Глобальный пред / след трек |

</details>

<details>
<summary>Сборка из исходников и свой Relay</summary>

<br />

```powershell
npm install
npm run web              # локальный сервер http://127.0.0.1:3000
npm test                 # smoke-тесты
npm run build:installer  # сборка WEB-Setup.exe и WEB-portable.zip в dist\
```

Опциональный шаблон Cloudflare Worker для режима Relay лежит в [`worker/relay.js`](worker/relay.js).  
Все пользовательские данные хранятся только локально в `data\`.

</details>

<br />

<div align="center">
  <sub><a href="https://github.com/vizi1337/web-player/releases">Releases</a> · Windows 10 / 11 · Tauri v2 + Node.js</sub>
</div>
