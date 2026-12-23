// WEB Studio — Pure Minimalist Vinyl Record + Clean Live Synced Lyrics

class WebDeckView {
  constructor(opts) {
    this.vinylEl = opts.vinylEl;
    this.vinylDisc = opts.vinylDisc;
    this.vinylLabel = opts.vinylLabel;
    this.vinylBloom = opts.vinylBloom;
    this.deckTitle = opts.deckTitle;
    this.deckArtist = opts.deckArtist;
    this.scrubHint = opts.scrubHint;
    this.lyricsBox = opts.lyricsBox;
    this.audio = opts.audio;
    this.onTogglePlay = opts.onTogglePlay;
    this.onArtistClick = opts.onArtistClick;

    this.active = false;
    this.angle = 0;
    this.angularVel = 0;
    this.isDragging = false;
    this.dragMoved = false;
    this.lastPointerAngle = 0;
    this.scrubAccumSec = 0;

    this.lines = [];
    this.isSynced = false;
    this.hasRichSync = false;
    this.activeIdx = -1;
    this.lastLoadedTrackId = null;
    this.currentTrack = null;
    this.showTranslation = false;
    this.translations = null;
    this.translatingKey = null;
    this.onTranslationState = opts.onTranslationState || null;
    this.userScrollingUntil = 0;
    this._raf = null;

    this.lineEls = [];
    this.wordElsByLine = [];
    this._lyricsAbort = null;
    this._trAbort = null;
    this._lastTs = 0;
    this._trAnimGen = 0;
    this._trHideTimer = null;
    this._onVisChange = () => {
      if (!document.hidden && this.active) this._ensureLoop();
    };
    document.addEventListener('visibilitychange', this._onVisChange);

    this._bindVinylInteraction();
    this._bindLyricsScroll();
  }

  setTranslationEnabled(enabled) {
    this.showTranslation = Boolean(enabled);
    if (this.showTranslation && this.lines.length && !this.translations) {
      this._fetchTranslations();
    } else {
      this._applyTranslationNodes();
    }
  }

  getLyricsSnapshot() {
    return {
      track: this.currentTrack,
      lines: this.lines.map((l, i) => ({
        index: i,
        time: l.time,
        text: l.text,
        tr: (this.translations && this.translations[i]) || ''
      })),
      activeIdx: this.activeIdx
    };
  }

  async _fetchTranslations() {
    if (!this.lines.length || !this.lastLoadedTrackId) return;
    const key = `${this.lastLoadedTrackId}_${this.lines.length}`;
    if (this.translatingKey === key) return;
    if (this._trAbort) { try { this._trAbort.abort(); } catch {} }
    this._trAbort = new AbortController();
    this.translatingKey = key;
    const trackIdAtStart = this.lastLoadedTrackId;
    try {
      const res = await fetch('/api/lyrics/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, lines: this.lines.map(l => l.text) }),
        signal: this._trAbort.signal
      });
      if (!res.ok || this.lastLoadedTrackId !== trackIdAtStart) return;
      const d = await res.json();
      if (this.lastLoadedTrackId !== trackIdAtStart) return;
      if (Array.isArray(d.translations)) {
        this.translations = d.translations;
        this._applyTranslationNodes();
      }
    } catch {}
    finally {
      if (this.translatingKey === key) this.translatingKey = null;
    }
  }

  _applyTranslationNodes() {
    this._trAnimGen = (this._trAnimGen || 0) + 1;
    const gen = this._trAnimGen;
    if (this._trHideTimer) {
      clearTimeout(this._trHideTimer);
      this._trHideTimer = null;
    }

    const lineEls = this.lyricsBox.querySelectorAll('.lyric-line');
    const pivot = this.activeIdx >= 0 ? this.activeIdx : 0;
    const toReveal = [];
    const toHide = [];

    lineEls.forEach((el, i) => {
      let trEl = el.querySelector('.lyric-tr');
      const txt = this.showTranslation && this.translations ? (this.translations[i] || '') : '';
      const dist = Math.min(10, Math.abs(i - pivot));
      if (txt) {
        if (!trEl) {
          trEl = document.createElement('span');
          trEl.className = 'lyric-tr';
          const inner = document.createElement('span');
          inner.className = 'lyric-tr-text';
          inner.textContent = txt;
          trEl.appendChild(inner);
          trEl.style.setProperty('--tr-delay', `${dist * 24}ms`);
          el.appendChild(trEl);
          toReveal.push(trEl);
        } else {
          const inner = trEl.querySelector('.lyric-tr-text');
          if (inner) inner.textContent = txt;
          else trEl.textContent = txt;
          trEl.style.setProperty('--tr-delay', `${dist * 18}ms`);
          if (!trEl.classList.contains('is-visible')) toReveal.push(trEl);
        }
      } else if (trEl) {
        trEl.style.setProperty('--tr-delay', `${Math.min(6, dist) * 14}ms`);
        trEl.classList.remove('is-visible');
        toHide.push(trEl);
      }
    });

    if (toReveal.length) {
      requestAnimationFrame(() => {
        if (this._trAnimGen !== gen) return;
        for (const node of toReveal) node.classList.add('is-visible');
      });
    }
    if (toHide.length) {
      this._trHideTimer = setTimeout(() => {
        if (this._trAnimGen !== gen) return;
        for (const node of toHide) {
          if (!node.classList.contains('is-visible')) node.remove();
        }
      }, 380);
    }
  }

  setActive(isActive) {
    this.active = isActive;
    if (isActive) {
      this._ensureLoop();
      if (this.isSynced && this.lines.length) {
        this._syncLyricsToTime(this.audio.currentTime, true);
      }
    }
  }

  _getCenter() {
    const r = this.vinylEl.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  }

  _pointerAngle(e) {
    const { cx, cy } = this._getCenter();
    return Math.atan2(e.clientY - cy, e.clientX - cx) * (180 / Math.PI);
  }

  _bindVinylInteraction() {
    this.vinylEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.vinylEl.setPointerCapture(e.pointerId);
      this.isDragging = true;
      this.dragMoved = false;
      this.lastPointerAngle = this._pointerAngle(e);
      this.scrubAccumSec = 0;
      this.vinylEl.classList.add('grabbing');
    });

    this.vinylEl.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const cur = this._pointerAngle(e);
      let delta = cur - this.lastPointerAngle;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      this.lastPointerAngle = cur;

      if (Math.abs(delta) > 0.6) this.dragMoved = true;
      this.angle = (this.angle + delta) % 360;
      this.vinylDisc.style.transform = `rotate(${this.angle}deg)`;

      if (this.audio.duration && Number.isFinite(this.audio.duration)) {
        const dtSec = (delta / 360) * 18;
        this.scrubAccumSec += dtSec;
        const nextT = Math.max(0, Math.min(this.audio.duration - 0.5, this.audio.currentTime + dtSec));
        this.audio.currentTime = nextT;
        if (this.scrubHint && Math.abs(this.scrubAccumSec) > 0.4) {
          const sign = this.scrubAccumSec >= 0 ? '+' : '−';
          this.scrubHint.textContent = `${sign}${Math.abs(this.scrubAccumSec).toFixed(0)}с`;
          this.scrubHint.classList.add('show');
        }
      }
    });

    const endDrag = () => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.vinylEl.classList.remove('grabbing');
      if (this.scrubHint) this.scrubHint.classList.remove('show');
      if (!this.dragMoved) this.onTogglePlay?.();
    };

    this.vinylEl.addEventListener('pointerup', endDrag);
    this.vinylEl.addEventListener('pointercancel', endDrag);
  }

  _bindLyricsScroll() {
    this.lyricsBox.addEventListener('wheel', () => {
      this.userScrollingUntil = Date.now() + 3200;
    }, { passive: true });
  }

  _ensureLoop() {
    if (this._raf || !this.active || document.hidden) return;
    this._lastTs = performance.now();
    const tick = (now) => {
      if (!this.active || document.hidden) { this._raf = null; return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTs) / 1000));
      this._lastTs = now;

      const playing = !this.audio.paused && !this.audio.ended && Boolean(this.audio.src);
      this.vinylEl.classList.toggle('is-playing', playing);

      if (!this.isDragging) {
        const targetVel = playing ? 33.0 : 0; // degrees per second (dt-normalized across 60/120/240Hz)
        const blend = 1 - Math.exp(-3.8 * dt);
        this.angularVel += (targetVel - this.angularVel) * blend;
        if (Math.abs(this.angularVel) > 0.08) {
          this.angle = (this.angle + this.angularVel * dt) % 360;
          this.vinylDisc.style.transform = `rotate(${this.angle.toFixed(2)}deg)`;
        }
      }

      if (this.isSynced && this.lines.length) {
        this._syncLyricsToTime(this.audio.currentTime);
      }

      if (!playing && !this.isDragging && Math.abs(this.angularVel) <= 0.08) {
        this.angularVel = 0;
        this._raf = null;
        return;
      }

      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  async setTrack(track, fallbackImg) {
    if (!track) {
      if (this._lyricsAbort) { try { this._lyricsAbort.abort(); } catch {} }
      if (this._trAbort) { try { this._trAbort.abort(); } catch {} }
      this.currentTrack = null;
      this.lastLoadedTrackId = null;
      this.activeIdx = -1;
      this.lines = [];
      this.lineEls = [];
      this.wordElsByLine = [];
      this.isSynced = false;
      this.hasRichSync = false;
      this.translations = null;
      this.vinylLabel.src = fallbackImg;
      this.vinylBloom.src = fallbackImg;
      this.deckTitle.textContent = 'Ничего не играет';
      this.deckArtist.textContent = 'Выбери трек или нажми на пластинку';
      this.deckArtist.disabled = true;
      this._renderEmptyLyrics('Включи любой трек — здесь появятся синхронизированные слова');
      this.onTranslationState?.(false);
      return;
    }

    const art = track.artwork || fallbackImg;
    this.vinylLabel.src = art;
    this.vinylBloom.src = art;
    this.deckTitle.textContent = track.title;
    this.deckArtist.textContent = track.artist;
    this.deckArtist.disabled = false;
    this.deckArtist.onclick = () => this.onArtistClick?.(track);

    this.currentTrack = track;
    if (this.lastLoadedTrackId === track.id) return;
    if (this._lyricsAbort) { try { this._lyricsAbort.abort(); } catch {} }
    if (this._trAbort) { try { this._trAbort.abort(); } catch {} }
    this._lyricsAbort = new AbortController();

    this.lastLoadedTrackId = track.id;
    this.activeIdx = -1;
    this.lines = [];
    this.lineEls = [];
    this.wordElsByLine = [];
    this.isSynced = false;
    this.hasRichSync = false;
    this.translations = null;
    this.translatingKey = null;
    this.lyricsBox.scrollTop = 0;
    this._renderEmptyLyrics('Ищу текст...');
    this.onTranslationState?.(false);

    try {
      const params = new URLSearchParams({
        artist: track.artist || '',
        title: track.title || '',
        duration: String(track.duration || 0)
      });
      const res = await fetch(`/api/lyrics?${params.toString()}`, { signal: this._lyricsAbort.signal });
      const data = await res.json();
      if (this.lastLoadedTrackId !== track.id) return;

      if (Array.isArray(data.richLyrics) && data.richLyrics.length) {
        this.lines = data.richLyrics.map(item => ({
          time: Number(item.time || 0),
          end: Number(item.end || (Number(item.time || 0) + 2.5)),
          text: String(item.text || ''),
          words: Array.isArray(item.words) ? item.words : null
        })).filter(l => l.text.trim().length > 0);
        this.isSynced = this.lines.length > 0;
        this.hasRichSync = this.lines.some(l => l.words && l.words.length > 0);
        if (this.isSynced) {
          this._renderLyricsLines();
          this.onTranslationState?.(true);
          if (this.showTranslation) this._fetchTranslations();
          this._syncLyricsToTime(this.audio.currentTime, true);
          return;
        }
      }
      if (data.syncedLyrics) {
        this.lines = this._parseLrc(data.syncedLyrics);
        this.isSynced = this.lines.length > 0;
        if (this.isSynced) {
          this._renderLyricsLines();
          this.onTranslationState?.(true);
          if (this.showTranslation) this._fetchTranslations();
          this._syncLyricsToTime(this.audio.currentTime, true);
          return;
        }
      }
      if (data.plainLyrics) {
        this.lines = data.plainLyrics.split('\n').map(l => ({ time: null, text: l.trim() })).filter(l => l.text);
        this.isSynced = false;
        this._renderLyricsLines();
        this.onTranslationState?.(this.lines.length > 0);
        if (this.showTranslation) this._fetchTranslations();
        return;
      }
      if (data.instrumental) {
        this._renderEmptyLyrics('Инструментальная композиция');
      } else {
        this._renderEmptyLyrics('Текст для этого трека не найден');
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (this.lastLoadedTrackId === track.id) {
        this._renderEmptyLyrics('Не удалось загрузить текст');
      }
    }
  }

  _parseLrc(lrc) {
    const out = [];
    for (const rawLine of lrc.split('\n')) {
      const matches = [...rawLine.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
      if (!matches.length) continue;
      const text = rawLine.replace(/\[(\d+):(\d+(?:\.\d+)?)\]/g, '').trim();
      if (!text) continue;
      for (const m of matches) {
        const time = Number(m[1]) * 60 + Number(m[2]);
        out.push({ time, text });
      }
    }
    return out.sort((a, b) => a.time - b.time);
  }

  _renderEmptyLyrics(msg) {
    this.lyricsBox.innerHTML = `<div class="lyrics-empty">${msg}</div>`;
  }

  _renderLyricsLines() {
    this.lyricsBox.innerHTML = '';
    this.lineEls = [];
    this.wordElsByLine = [];
    const frag = document.createDocumentFragment();
    const spacerTop = document.createElement('div');
    spacerTop.className = 'lyrics-spacer';
    frag.appendChild(spacerTop);

    this.lines.forEach((line, idx) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'lyric-line' + (this.isSynced ? ' synced' : ' plain') + (line.words?.length ? ' has-rich' : '');
      el.dataset.idx = String(idx);

      let wordNodes = null;
      if (line.words && line.words.length) {
        const textWrap = document.createElement('span');
        textWrap.className = 'lyric-rich-wrap';
        wordNodes = [];
        line.words.forEach((w, wi) => {
          const sp = document.createElement('span');
          sp.className = 'lyric-word';
          const wt = Number(w.time || 0);
          const we = line.words[wi + 1] ? Number(line.words[wi + 1].time || (wt + 0.35)) : Number(line.end || (wt + 0.45));
          sp.textContent = w.text;
          textWrap.appendChild(sp);
          wordNodes.push({ el: sp, wt, we });
        });
        el.appendChild(textWrap);
      } else {
        const mainSpan = document.createElement('span');
        mainSpan.className = 'lyric-main-text';
        mainSpan.textContent = line.text;
        el.appendChild(mainSpan);
      }

      if (this.isSynced && line.time !== null) {
        el.addEventListener('click', () => {
          this.audio.currentTime = line.time;
          if (this.audio.paused) this.audio.play().catch(() => {});
          this.userScrollingUntil = 0;
          this._syncLyricsToTime(line.time, true);
        });
      }
      frag.appendChild(el);
      this.lineEls.push(el);
      this.wordElsByLine.push(wordNodes);
    });

    const spacerBottom = document.createElement('div');
    spacerBottom.className = 'lyrics-spacer';
    frag.appendChild(spacerBottom);
    this.lyricsBox.appendChild(frag);
  }

  _syncLyricsToTime(t, forceScroll = false) {
    let idx = -1;
    for (let i = 0; i < this.lines.length; i++) {
      if (this.lines[i].time <= t + 0.14) idx = i;
      else break;
    }

    const lineEls = this.lineEls;

    if (idx !== this.activeIdx || forceScroll) {
      this.activeIdx = idx;
      for (let i = 0; i < lineEls.length; i++) {
        lineEls[i].classList.toggle('is-active', i === idx);
        lineEls[i].classList.toggle('is-past', idx >= 0 && i < idx);
      }

      if (idx >= 0 && lineEls[idx] && (forceScroll || Date.now() > this.userScrollingUntil)) {
        const target = lineEls[idx];
        const boxH = this.lyricsBox.clientHeight;
        const top = target.offsetTop - boxH * 0.36 + target.offsetHeight * 0.5;
        this.lyricsBox.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      }
    }

    // 60fps word-by-word richsync karaoke highlight on the active line (zero querySelectorAll!)
    const words = (this.hasRichSync && idx >= 0) ? this.wordElsByLine[idx] : null;
    if (words && words.length) {
      for (let w = 0; w < words.length; w++) {
        const { el, wt, we } = words[w];
        const dur = Math.max(0.08, we - wt);
        const prog = Math.max(0, Math.min(1, (t - wt + 0.06) / dur));
        el.classList.toggle('is-sung', prog >= 0.99);
        el.classList.toggle('is-singing', prog > 0.02 && prog < 0.99);
      }
    }
  }
}

window.WebDeckView = WebDeckView;
