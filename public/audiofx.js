// WEB v3.0 Studio Audio FX Engine (Dual-Deck A/B)
// - 8-Band Parametric Equalizer + 6 Presets
// - Transparent Loudness Leveler (DynamicsCompressorNode)
// - Procedural Soft Reverb (ConvolverNode with damped stereo impulse, zero external files)
// - Subtle Binaural Headphone Crossfeed (strictly natural speaker staging, NO 8D)
// - Per-Track Gain Offset (-6dB .. +6dB) + Smooth Auto-Duck Gain (for Windows WASAPI)
// Lazily initializes on user gesture so WebView2 never mutes audio.

(function () {
  const BAND_FREQS = [60, 170, 350, 1000, 3000, 6000, 12000, 16000];

  const EQ_PRESETS = {
    flat:       [0, 0, 0, 0, 0, 0, 0, 0],
    bass:       [6.5, 4.5, 1.5, 0, -0.5, 0.5, 1.5, 1],
    vocal:      [-2, -1, 1.5, 4.5, 4, 2, 0, -1],
    rock:       [4, 2, -1, 0.5, 3, 4.5, 3.5, 2],
    electronic: [5.5, 3, -0.5, -1, 1.5, 4, 5, 4.5],
    night:      [2.5, 1, 0, -1, -1.5, -2.5, -3.5, -4]
  };

  function buildSoftReverbImpulse(ctx, seconds = 2.1, decay = 3.2) {
    const rate = ctx.sampleRate || 48000;
    const length = Math.floor(rate * seconds);
    const buffer = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        // Soft low-passed noise for warm velvet studio room tail (zero metallic harshness)
        const white = Math.random() * 2 - 1;
        lp = lp * 0.72 + white * 0.28;
        // Brief 18ms pre-delay keeps vocal clarity intact
        const preDelay = i < rate * 0.018 ? (i / (rate * 0.018)) * 0.15 : 1;
        data[i] = lp * env * preDelay * 0.52;
      }
    }
    return buffer;
  }

  class AudioFxEngine {
    constructor(audioElements) {
      this.elements = audioElements.filter(Boolean);
      this.ctx = null;
      this.filters = [];
      this.initialized = false;

      this.eqEnabled = false;
      this.normalizeEnabled = false;
      this.reverbEnabled = false;
      this.crossfeedEnabled = false;
      this.trackGainDb = 0;
      this.duckMultiplier = 1.0;
      this.gains = [0, 0, 0, 0, 0, 0, 0, 0];
    }

    needsProcessing() {
      return this.eqEnabled
        || this.normalizeEnabled
        || this.reverbEnabled
        || this.crossfeedEnabled
        || Math.abs(this.trackGainDb) > 0.05
        || this.duckMultiplier < 0.99;
    }

    ensureInit() {
      if (this.initialized) {
        if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return true;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        const ctx = new AC();
        this.ctx = ctx;

        // 1. Input bus
        this.masterIn = ctx.createGain();
        this.masterIn.gain.value = 1.0;

        // 2. 8-Band Parametric EQ
        this.filters = BAND_FREQS.map((freq, idx) => {
          const f = ctx.createBiquadFilter();
          f.type = idx === 0 ? 'lowshelf' : (idx === BAND_FREQS.length - 1 ? 'highshelf' : 'peaking');
          f.frequency.value = freq;
          f.Q.value = 1.15;
          f.gain.value = 0;
          return f;
        });

        let chain = this.masterIn;
        for (const f of this.filters) {
          chain.connect(f);
          chain = f;
        }

        // 3. Soft Binaural Headphone Crossfeed (natural speaker imaging, zero 8D panning)
        this.cfBypass = ctx.createGain();
        this.cfWet = ctx.createGain();
        this.cfSum = ctx.createGain();

        chain.connect(this.cfBypass);
        this.cfBypass.connect(this.cfSum);

        const splitter = ctx.createChannelSplitter(2);
        const merger = ctx.createChannelMerger(2);
        const directL = ctx.createGain();
        const directR = ctx.createGain();
        directL.gain.value = 0.84;
        directR.gain.value = 0.84;

        const bleedL2R = ctx.createGain();
        const bleedR2L = ctx.createGain();
        bleedL2R.gain.value = 0.24;
        bleedR2L.gain.value = 0.24;

        const lpL = ctx.createBiquadFilter();
        lpL.type = 'lowpass';
        lpL.frequency.value = 720;
        const lpR = ctx.createBiquadFilter();
        lpR.type = 'lowpass';
        lpR.frequency.value = 720;

        const delL = ctx.createDelay(0.01);
        delL.delayTime.value = 0.00028; // ~280us interaural time difference
        const delR = ctx.createDelay(0.01);
        delR.delayTime.value = 0.00028;

        chain.connect(splitter);
        // Direct L/R
        splitter.connect(directL, 0);
        splitter.connect(directR, 1);
        directL.connect(merger, 0, 0);
        directR.connect(merger, 0, 1);
        // Subtle low-passed delayed cross-bleed L->R and R->L
        splitter.connect(lpL, 0);
        lpL.connect(delL);
        delL.connect(bleedL2R);
        bleedL2R.connect(merger, 0, 1);

        splitter.connect(lpR, 1);
        lpR.connect(delR);
        delR.connect(bleedR2L);
        bleedR2L.connect(merger, 0, 0);

        merger.connect(this.cfWet);
        this.cfWet.connect(this.cfSum);

        // 4. Procedural Soft Reverb (parallel dry/wet)
        this.revDry = ctx.createGain();
        this.revWet = ctx.createGain();
        this.revSum = ctx.createGain();
        this.convolver = ctx.createConvolver();
        this.convolver.buffer = buildSoftReverbImpulse(ctx, 2.1, 3.2);

        this.cfSum.connect(this.revDry);
        this.revDry.connect(this.revSum);
        this.cfSum.connect(this.convolver);
        this.convolver.connect(this.revWet);
        this.revWet.connect(this.revSum);

        // 5. Transparent Loudness Leveler (DynamicsCompressorNode)
        this.compressor = ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -18;
        this.compressor.knee.value = 24;
        this.compressor.ratio.value = 3.2;
        this.compressor.attack.value = 0.006;
        this.compressor.release.value = 0.22;

        this.makeupGain = ctx.createGain();
        this.makeupGain.gain.value = 1.0;

        this.normDry = ctx.createGain();
        this.normWet = ctx.createGain();
        this.normSum = ctx.createGain();

        this.revSum.connect(this.normDry);
        this.normDry.connect(this.normSum);
        this.revSum.connect(this.compressor);
        this.compressor.connect(this.makeupGain);
        this.makeupGain.connect(this.normWet);
        this.normWet.connect(this.normSum);

        // 6. Per-Track Gain Offset (-6dB..+6dB) -> Auto-Duck Gain -> Destination
        this.trackGainNode = ctx.createGain();
        this.trackGainNode.gain.value = 1.0;

        this.duckGainNode = ctx.createGain();
        this.duckGainNode.gain.value = 1.0;

        this.normSum.connect(this.trackGainNode);
        this.trackGainNode.connect(this.duckGainNode);
        this.duckGainNode.connect(ctx.destination);

        // 7. Subtle low-overhead beat analyser tapped in parallel (zero coloration to audio path)
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.82;
        this._freqBins = new Uint8Array(this.analyser.frequencyBinCount);
        this._beatSmooth = 0;
        this.normSum.connect(this.analyser);

        for (const el of this.elements) {
          const src = ctx.createMediaElementSource(el);
          src.connect(this.masterIn);
        }

        this.initialized = true;
        this._applyParams();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        return true;
      } catch (err) {
        try { if (this.ctx) this.ctx.close(); } catch {}
        this.ctx = null;
        this.initialized = false;
        console.warn('[AudioFX] init skipped:', err);
        return false;
      }
    }

    setConfig({ eqEnabled, normalizeEnabled, reverbEnabled, crossfeedEnabled, trackGainDb, gains, allowInit = true } = {}) {
      if (typeof eqEnabled === 'boolean') this.eqEnabled = eqEnabled;
      if (typeof normalizeEnabled === 'boolean') this.normalizeEnabled = normalizeEnabled;
      if (typeof reverbEnabled === 'boolean') this.reverbEnabled = reverbEnabled;
      if (typeof crossfeedEnabled === 'boolean') this.crossfeedEnabled = crossfeedEnabled;
      if (typeof trackGainDb === 'number' && Number.isFinite(trackGainDb)) {
        this.trackGainDb = Math.max(-6, Math.min(6, trackGainDb));
      }
      if (Array.isArray(gains) && gains.length === BAND_FREQS.length) {
        this.gains = gains.map(v => Math.max(-12, Math.min(12, Number(v) || 0)));
      }
      if (allowInit && this.needsProcessing() && !this.initialized) {
        this.ensureInit();
      }
      if (this.initialized) this._applyParams();
    }

    setDuckMultiplier(mult, timeConstant = 0.08) {
      const m = Math.max(0.15, Math.min(1.0, Number(mult) || 1.0));
      this.duckMultiplier = m;
      // Never auto-init AudioContext from a background event (without user gesture WebView2 may leave it suspended!)
      if (this.initialized && this.duckGainNode && this.ctx && this.ctx.state === 'running') {
        this.duckGainNode.gain.setTargetAtTime(m, this.ctx.currentTime, timeConstant);
        return true;
      }
      return false;
    }

    resumeIfNeeded() {
      if (this.initialized && this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    getBeatEnergy() {
      if (!this.initialized || !this.analyser || !this.ctx || this.ctx.state !== 'running') {
        this._beatSmooth = (this._beatSmooth || 0) * 0.85;
        return this._beatSmooth;
      }
      this.analyser.getByteFrequencyData(this._freqBins);
      // Sample sub-bass & kick bins (~40Hz–220Hz)
      let sum = 0;
      const n = Math.min(8, this._freqBins.length);
      for (let i = 0; i < n; i++) sum += this._freqBins[i];
      const raw = sum / (n * 255);
      // Gentle onset shaping so pulse stays delicate (1–3% scale)
      const shaped = Math.max(0, (raw - 0.28) / 0.72);
      const target = shaped * shaped;
      this._beatSmooth = this._beatSmooth + (target - this._beatSmooth) * (target > this._beatSmooth ? 0.32 : 0.12);
      return this._beatSmooth;
    }

    _applyParams() {
      if (!this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;

      this.filters.forEach((f, i) => {
        const target = this.eqEnabled ? (this.gains[i] || 0) : 0;
        f.gain.setTargetAtTime(target, now, 0.025);
      });

      this.cfBypass.gain.setTargetAtTime(this.crossfeedEnabled ? 0 : 1, now, 0.035);
      this.cfWet.gain.setTargetAtTime(this.crossfeedEnabled ? 1 : 0, now, 0.035);

      this.revDry.gain.setTargetAtTime(this.reverbEnabled ? 0.82 : 1.0, now, 0.05);
      this.revWet.gain.setTargetAtTime(this.reverbEnabled ? 0.34 : 0.0, now, 0.05);

      this.normDry.gain.setTargetAtTime(this.normalizeEnabled ? 0 : 1, now, 0.04);
      this.normWet.gain.setTargetAtTime(this.normalizeEnabled ? 1 : 0, now, 0.04);
      this.makeupGain.gain.setTargetAtTime(this.normalizeEnabled ? 1.24 : 1.0, now, 0.04);

      const linearTrackGain = Math.pow(10, this.trackGainDb / 20);
      this.trackGainNode.gain.setTargetAtTime(linearTrackGain, now, 0.03);
      this.duckGainNode.gain.setTargetAtTime(this.duckMultiplier, now, 0.06);
    }
  }

  window.WEB_EQ_FREQS = BAND_FREQS;
  window.WEB_EQ_PRESETS = EQ_PRESETS;
  window.AudioFxEngine = AudioFxEngine;
})();
