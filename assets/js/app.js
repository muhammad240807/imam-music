(() => {
  'use strict';

  const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const EQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
  const EQ_PRESETS = {
    flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bass: [7, 6, 4.5, 2.5, 0, -1, 0, 1, 2, 2],
    pop: [-1, 1.5, 3.5, 4, 2, -1, 1.5, 3, 3.5, 3],
    vocal: [-2, -1.5, 0, 2.5, 4.5, 5, 4, 2, 0.5, -1],
    club: [6, 5, 3, 0, -1.5, 1, 3.5, 4.5, 5, 4],
    lofi: [3, 4, 2.5, 1, 0, -1.5, -2.5, -3.5, -5, -6],
    acoustic: [2.5, 2, 1, 0.5, 1.5, 1.5, 2.5, 3.5, 3, 2],
  };

  const state = {
    region: localStorage.getItem('vn_region') || 'id',
    view: 'home',
    viewParams: {},
    navHistory: [],
    navIndex: -1,
    homeData: null,
    activeMood: 'all',
    moodTracks: null,
    tracksMap: new Map(),
    favorites: [],
    favKeys: new Set(),
    playlists: [],
    history: [],
    uploads: [],
    todayStats: { plays_count: 0, seconds_listened: 0 },

    currentTrack: null,
    queue: [],
    queueIndex: -1,
    isPlaying: false,
    isLoadingAudio: false,
    shuffle: localStorage.getItem('vn_shuffle') === '1',
    repeat: localStorage.getItem('vn_repeat') || 'off', // off | all | one
    autoRadio: localStorage.getItem('vn_autoradio') !== '0',
    fullOnly: localStorage.getItem('vn_full_only') !== '0',
    volume: parseFloat(localStorage.getItem('vn_volume') || '0.85'),
    muted: false,
    playbackRate: 1,
    boost: 1,
    eqGains: (() => {
      try {
        const saved = JSON.parse(localStorage.getItem('vn_eq_gains') || 'null');
        if (Array.isArray(saved) && saved.length === 10) return saved.map(Number);
      } catch (e) {}
      return [...EQ_PRESETS.flat];
    })(),
    eqPreset: localStorage.getItem('vn_eq_preset') || 'flat',
    searchHistory: (() => {
      try {
        return JSON.parse(localStorage.getItem('vn_search_history') || '[]');
      } catch (e) { return []; }
    })(),

    lyrics: { trackKey: '', synced: [], plain: '', activeIdx: -1 },
    sleepTimer: { mode: 'off', endsAt: 0, intervalId: null },
    drawerOpen: window.innerWidth > 1120,
    drawerTab: 'queue',
    pendingPlaylistTrack: null,
    retryCount: 0,
    consecutiveFailures: 0,
    listenedAccumulator: 0,
    useFallbackAudio: false,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const audioMain = $('audioEngine');
  const audioFallback = $('audioFallback');
  const getActiveAudio = () => (state.useFallbackAudio ? audioFallback : audioMain);

  // Web Audio Engine
  let audioCtx = null;
  let mediaSource = null;
  let eqFilters = [];
  let gainNode = null;
  let analyser = null;
  let vizRaf = null;
  let vizFreqData = null;

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTime(secs) {
    const s = Math.max(0, Math.floor(Number(secs) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
  }

  function toast(msg) {
    const stack = $('toastStack');
    while (stack.children.length >= 2) {
      stack.firstElementChild.remove();
    }
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = '0.2s';
      setTimeout(() => el.remove(), 220);
    }, 3000);
  }

  const IS_STATIC = Boolean(window.SPOTIFUCK_STATIC);

  const BUNDLED_LOCAL_TRACKS = [
    { track_key: 'local:midnight_lofi', source: 'local', external_id: 'midnight_lofi', title: 'Midnight Jakarta Lo-Fi', artist: 'Spotifuck Studio', album: 'Spotifuck Original Chill', cover: '', audio_url: 'assets/audio/midnight_lofi.wav', stream_url: 'assets/audio/midnight_lofi.wav', duration: 36, stream_type: 'local', genre: 'Lo-Fi Chill', viral_badge: 'Studio Beat' },
    { track_key: 'local:neon_senja', source: 'local', external_id: 'neon_senja', title: 'Neon Senja Synthwave', artist: 'Spotifuck Studio', album: 'Spotifuck Original Chill', cover: '', audio_url: 'assets/audio/neon_senja.wav', stream_url: 'assets/audio/neon_senja.wav', duration: 36, stream_type: 'local', genre: 'Synth Pop', viral_badge: 'Studio Beat' },
    { track_key: 'local:pagi_cerah', source: 'local', external_id: 'pagi_cerah', title: 'Pagi Cerah Acoustic Beat', artist: 'Spotifuck Studio', album: 'Spotifuck Original Chill', cover: '', audio_url: 'assets/audio/pagi_cerah.wav', stream_url: 'assets/audio/pagi_cerah.wav', duration: 36, stream_type: 'local', genre: 'Ambient Chill', viral_badge: 'Studio Beat' },
  ];

  function mapAudiusList(items, badge = 'Full Track') {
    return (items || []).filter((t) => t && t.id && t.title && (t.duration || 0) >= 15 && t.is_streamable !== false).map((t) => {
      const stream = `https://api.audius.co/v1/tracks/${t.id}/stream`;
      return {
        track_key: `audius:${t.id}`,
        source: 'audius',
        external_id: String(t.id),
        title: String(t.title).trim(),
        artist: String(t.user?.name || 'Independent Artist').trim(),
        album: String(t.genre || 'Audius Trending').trim(),
        cover: t.artwork?.['1000x1000'] || t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
        audio_url: stream,
        stream_url: stream,
        duration: Number(t.duration || 0),
        stream_type: 'full',
        genre: String(t.genre || 'Electronic').trim(),
        viral_badge: badge,
      };
    });
  }

  function lsGet(k, def) {
    try { return JSON.parse(localStorage.getItem(k) || 'null') ?? def; } catch (e) { return def; }
  }
  function lsSet(k, v) {
    localStorage.setItem(k, JSON.stringify(v));
  }

  function ensureStaticPlaylists() {
    let pls = lsGet('sf_playlists', null);
    if (!Array.isArray(pls)) {
      pls = [
        { id: 1, name: 'Mood Pagi Viral', description: 'Lagu hits ceria untuk memulai hari', emoji: '☀️', accent: '#ff7a45', tracks: [] },
        { id: 2, name: 'Galau Malam', description: 'Lagu santai & menyentuh', emoji: '🌙', accent: '#7c4dff', tracks: [] },
        { id: 3, name: 'Fokus & Santai', description: 'Beat chill & lo-fi kerja', emoji: '🎧', accent: '#00d2ff', tracks: [] },
      ];
      lsSet('sf_playlists', pls);
    }
    return pls;
  }

  async function staticApiGet(params) {
    const action = params.action || '';
    if (action === 'home') {
      const [trRes, elRes, popRes] = await Promise.all([
        fetch('https://api.audius.co/v1/tracks/trending?limit=24').then((r) => r.json()).catch(() => ({ data: [] })),
        fetch('https://api.audius.co/v1/tracks/trending?genre=Electronic&limit=12').then((r) => r.json()).catch(() => ({ data: [] })),
        fetch('https://api.audius.co/v1/tracks/trending?genre=Pop&limit=12').then((r) => r.json()).catch(() => ({ data: [] })),
      ]);
      const fullTracks = mapAudiusList(trRes.data, 'Full Track');
      const elecTracks = mapAudiusList(elRes.data, 'Electronic');
      const popTracks = mapAudiusList(popRes.data, 'Pop Full');
      const localTracks = [...(state.sessionUploads || []), ...BUNDLED_LOCAL_TRACKS];
      const hero = fullTracks[0] || localTracks[0] || null;
      return {
        ok: true,
        region: 'GLOBAL',
        updated_at: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
        hero,
        top_chart: fullTracks,
        tiktok_viral: elecTracks,
        indo_hits: popTracks,
        full_tracks: fullTracks,
        local_tracks: localTracks,
      };
    }
    if (action === 'full_tracks') {
      const q = (params.q || '').trim();
      const g = (params.genre || '').trim();
      const url = q
        ? `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&limit=24`
        : g
          ? `https://api.audius.co/v1/tracks/trending?genre=${encodeURIComponent(g)}&limit=24`
          : 'https://api.audius.co/v1/tracks/trending?limit=24';
      const data = await fetch(url).then((r) => r.json()).catch(() => ({ data: [] }));
      return { ok: true, tracks: mapAudiusList(data.data, 'Full Track') };
    }
    if (action === 'search') {
      const q = (params.q || '').trim();
      const data = await fetch(`https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&limit=24`).then((r) => r.json()).catch(() => ({ data: [] }));
      const full = mapAudiusList(data.data, 'Full Track');
      const local = [...(state.sessionUploads || []), ...BUNDLED_LOCAL_TRACKS].filter((t) => (`${t.title} ${t.artist} ${t.genre}`).toLowerCase().includes(q.toLowerCase()));
      return { ok: true, query: q, official: [], full, local };
    }
    if (action === 'lyrics') {
      const q = (params.q || `${params.artist || ''} ${params.title || ''}`).trim();
      const items = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`).then((r) => r.json()).catch(() => []);
      const best = Array.isArray(items) ? (items.find((x) => x.syncedLyrics) || items[0] || null) : null;
      return { ok: Boolean(best), syncedLyrics: best?.syncedLyrics || '', plainLyrics: best?.plainLyrics || '' };
    }
    if (action === 'library') {
      const playlists = ensureStaticPlaylists().map((p) => ({ ...p, track_count: (p.tracks || []).length }));
      const today = new Date().toISOString().slice(0, 10);
      const stats = lsGet('sf_daily_stats', { stat_date: today, plays_count: 0, seconds_listened: 0 });
      return {
        ok: true,
        favorites: lsGet('sf_favorites', []),
        playlists,
        history: lsGet('sf_history', []),
        uploads: [...(state.sessionUploads || []), ...BUNDLED_LOCAL_TRACKS],
        today_stats: stats.stat_date === today ? stats : { stat_date: today, plays_count: 0, seconds_listened: 0 },
      };
    }
    if (action === 'resolve_stream') {
      return { ok: true, stream_url: params.fallback_url || `https://api.audius.co/v1/tracks/${params.external_id}/stream` };
    }
    return { ok: true };
  }

  async function staticApiPost(action, payload) {
    if (action === 'toggle_favorite') {
      const t = payload.track;
      let favs = lsGet('sf_favorites', []);
      const exists = favs.some((x) => x.track_key === t.track_key);
      favs = exists ? favs.filter((x) => x.track_key !== t.track_key) : [t, ...favs];
      lsSet('sf_favorites', favs);
      return { ok: true, favorited: !exists };
    }
    if (action === 'create_playlist') {
      const pls = ensureStaticPlaylists();
      const pl = { id: Date.now(), name: payload.name, description: payload.description || '', emoji: payload.emoji || '🎵', accent: payload.accent || '#ff3d71', tracks: [], track_count: 0 };
      pls.push(pl);
      lsSet('sf_playlists', pls);
      return { ok: true, playlist: pl };
    }
    if (action === 'rename_playlist') {
      const pls = ensureStaticPlaylists().map((p) => p.id === payload.playlist_id ? { ...p, name: payload.name, description: payload.description || '', emoji: payload.emoji || '🎵', accent: payload.accent || '#ff3d71' } : p);
      lsSet('sf_playlists', pls);
      return { ok: true };
    }
    if (action === 'delete_playlist') {
      lsSet('sf_playlists', ensureStaticPlaylists().filter((p) => p.id !== payload.playlist_id));
      return { ok: true };
    }
    if (action === 'add_to_playlist') {
      let already = false;
      const pls = ensureStaticPlaylists().map((p) => {
        if (p.id !== payload.playlist_id) return p;
        const tracks = p.tracks || [];
        if (tracks.some((x) => x.track_key === payload.track.track_key)) { already = true; return p; }
        return { ...p, tracks: [payload.track, ...tracks] };
      });
      lsSet('sf_playlists', pls);
      return { ok: true, already };
    }
    if (action === 'remove_from_playlist') {
      const pls = ensureStaticPlaylists().map((p) => p.id === payload.playlist_id ? { ...p, tracks: (p.tracks || []).filter((x) => x.track_key !== payload.track_key) } : p);
      lsSet('sf_playlists', pls);
      return { ok: true };
    }
    if (action === 'record_play') {
      const today = new Date().toISOString().slice(0, 10);
      let stats = lsGet('sf_daily_stats', { stat_date: today, plays_count: 0, seconds_listened: 0 });
      if (stats.stat_date !== today) stats = { stat_date: today, plays_count: 0, seconds_listened: 0 };
      if (payload.track) {
        stats.plays_count += 1;
        const hist = [payload.track, ...lsGet('sf_history', []).filter((x) => x.track_key !== payload.track.track_key)].slice(0, 40);
        lsSet('sf_history', hist);
      }
      stats.seconds_listened += Number(payload.seconds || 0);
      lsSet('sf_daily_stats', stats);
      return { ok: true, today_stats: stats };
    }
    if (action === 'clear_history') {
      lsSet('sf_history', []);
      return { ok: true };
    }
    return { ok: true };
  }

  async function apiGet(params) {
    if (IS_STATIC) return staticApiGet(params);
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`api.php?${qs}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function apiPost(action, payload) {
    if (IS_STATIC) return staticApiPost(action, payload);
    const res = await fetch(`api.php?action=${encodeURIComponent(action)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.json();
  }

  function registerTracks(list) {
    if (!Array.isArray(list)) return;
    for (const t of list) {
      if (t && t.track_key) {
        state.tracksMap.set(t.track_key, t);
      }
    }
  }

  function getSourceBadgeText(track) {
    if (track.stream_type === 'full') return 'Full Track';
    if (track.stream_type === 'local') return track.viral_badge || 'Lokal';
    return 'Preview 30s';
  }

  function getSourceBadgeClass(track) {
    if (track.stream_type === 'full') return 'full';
    if (track.stream_type === 'local') return 'local';
    return '';
  }

  // ---------------- WEB AUDIO + EQUALIZER + VISUALIZER ----------------
  function initWebAudio() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => { });
      }
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;

    try {
      audioCtx = new Ctx();
      mediaSource = audioCtx.createMediaElementSource(audioMain);
      gainNode = audioCtx.createGain();
      gainNode.gain.value = state.boost;

      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      vizFreqData = new Uint8Array(analyser.frequencyBinCount);

      eqFilters = EQ_FREQS.map((freq, idx) => {
        const f = audioCtx.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.1;
        f.gain.value = state.eqGains[idx] || 0;
        return f;
      });

      let node = mediaSource;
      for (const f of eqFilters) {
        node.connect(f);
        node = f;
      }
      node.connect(gainNode);
      gainNode.connect(analyser);
      analyser.connect(audioCtx.destination);
      startVisualizerLoop();
    } catch (err) {
      console.warn('Web Audio fallback mode:', err);
    }
  }

  function applyEqPreset(presetName, saveGains = true) {
    const gains = EQ_PRESETS[presetName] || EQ_PRESETS.flat;
    state.eqPreset = presetName;
    if (saveGains) {
      state.eqGains = [...gains];
      localStorage.setItem('vn_eq_gains', JSON.stringify(state.eqGains));
    }
    localStorage.setItem('vn_eq_preset', presetName);
    state.eqGains.forEach((g, idx) => {
      if (eqFilters[idx]) eqFilters[idx].gain.value = g;
    });
    renderEqSliders();
  }

  function renderEqSliders() {
    const grid = $('eqSlidersGrid');
    grid.innerHTML = EQ_LABELS.map((lbl, idx) => {
      const val = state.eqGains[idx] ?? 0;
      return `
        <div class="eq-band">
          <span class="eq-band-val" id="eqVal_${idx}">${val > 0 ? '+' : ''}${val}dB</span>
          <input type="range" min="-12" max="12" step="0.5" value="${val}" data-eq-idx="${idx}" aria-label="${lbl}Hz" />
          <span class="eq-band-freq">${lbl}</span>
        </div>
      `;
    }).join('');

    grid.querySelectorAll('input[data-eq-idx]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const idx = parseInt(e.target.dataset.eqIdx, 10);
        const val = parseFloat(e.target.value);
        state.eqGains[idx] = val;
        localStorage.setItem('vn_eq_gains', JSON.stringify(state.eqGains));
        if (eqFilters[idx]) eqFilters[idx].gain.value = val;
        const lblEl = $(`eqVal_${idx}`);
        if (lblEl) lblEl.textContent = `${val > 0 ? '+' : ''}${val}dB`;
      });
    });
  }

  function drawCanvasBars(canvas, data, isIdle) {
    if (!canvas || canvas.offsetParent === null) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const bars = Math.min(36, Math.floor(w / 8));
    const step = Math.floor(data.length / bars);
    const barW = Math.max(2, (w - (bars - 1) * 3) / bars);
    const t = Date.now() * 0.004;

    const grad = ctx.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0, '#ff3d71');
    grad.addColorStop(0.55, '#7c4dff');
    grad.addColorStop(1, '#00d2ff');
    ctx.fillStyle = grad;

    for (let i = 0; i < bars; i++) {
      let amp = 0.08;
      if (!isIdle && data.length) {
        amp = Math.max(0.06, data[i * step] / 255);
      } else {
        amp = 0.08 + 0.05 * Math.sin(t + i * 0.45);
      }
      const bh = Math.max(3, amp * (h - 4));
      const x = i * (barW + 3);
      const y = h - bh;
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(x, y, barW, bh, 3);
      } else {
        ctx.rect(x, y, barW, bh);
      }
      ctx.fill();
    }
  }

  function startVisualizerLoop() {
    if (vizRaf) cancelAnimationFrame(vizRaf);
    const loop = () => {
      const activeEl = getActiveAudio();
      const isPlaying = !activeEl.paused && !activeEl.ended;
      if (analyser && vizFreqData && isPlaying && !state.useFallbackAudio) {
        analyser.getByteFrequencyData(vizFreqData);
      }
      const data = vizFreqData || new Uint8Array(32);
      drawCanvasBars($('eqVisualizerCanvas'), data, !isPlaying);
      drawCanvasBars($('miniBarCanvas'), data, !isPlaying);
      drawCanvasBars($('fsVisualizerCanvas'), data, !isPlaying);
      vizRaf = requestAnimationFrame(loop);
    };
    vizRaf = requestAnimationFrame(loop);
  }

  // ---------------- AUDIO PLAYBACK ENGINE ----------------
  function stopBothAudios() {
    audioMain.pause();
    audioFallback.pause();
  }

  async function playTrack(track, contextList = null, pushToQueue = true) {
    if (!track) return;
    registerTracks([track]);

    // Update queue context if clicked from a chart/grid/playlist
    if (Array.isArray(contextList) && contextList.length > 0 && pushToQueue) {
      registerTracks(contextList);
      state.queue = [...contextList];
      state.queueIndex = state.queue.findIndex((t) => t.track_key === track.track_key);
      if (state.queueIndex === -1) {
        state.queue.unshift(track);
        state.queueIndex = 0;
      }
    } else if (state.queueIndex === -1 || !state.queue.some((t) => t.track_key === track.track_key)) {
      if (pushToQueue) {
        state.queue.unshift(track);
        state.queueIndex = 0;
      }
    } else {
      state.queueIndex = state.queue.findIndex((t) => t.track_key === track.track_key);
    }

    state.currentTrack = track;
    state.retryCount = 0;
    state.useFallbackAudio = false;
    state.isLoadingAudio = true;
    stopBothAudios();
    updatePlayerUI();
    highlightPlayingItems();
    renderQueueDrawer();

    initWebAudio();

    let srcUrl = track.stream_url || track.audio_url || '';
    if (!srcUrl || (track.source === 'deezer' && !srcUrl.includes('exp='))) {
      try {
        const res = await apiGet({
          action: 'resolve_stream',
          source: track.source,
          external_id: track.external_id || '',
          fallback_url: track.audio_url || '',
        });
        if (res.ok && res.stream_url) {
          srcUrl = res.stream_url;
          track.stream_url = srcUrl;
        }
      } catch (e) {
        console.warn('Resolve stream error:', e);
      }
    }

    try {
      if (IS_STATIC && track.source !== 'local') {
        state.useFallbackAudio = true;
        audioFallback.src = srcUrl;
        audioFallback.playbackRate = state.playbackRate;
        audioFallback.volume = state.muted ? 0 : state.volume;
        await audioFallback.play();
      } else {
        audioMain.crossOrigin = 'anonymous';
        audioMain.src = srcUrl;
        audioMain.playbackRate = state.playbackRate;
        audioMain.volume = state.muted ? 0 : state.volume;
        await audioMain.play();
      }
      state.isPlaying = true;
      state.isLoadingAudio = false;
      updatePlayerUI();
      loadLyricsForTrack(track);
      recordTrackPlay(track);
      updateMediaSession(track);
    } catch (err) {
      console.warn('Playback attempt error:', err);
      await handleAudioFailure();
    }
  }

  async function handleAudioFailure() {
    const track = state.currentTrack;
    if (!track) return;
    state.retryCount++;

    if (state.retryCount === 1 && track.source !== 'local') {
      try {
        const res = await apiGet({
          action: 'resolve_stream',
          source: track.source,
          external_id: track.external_id || '',
          fallback_url: track.audio_url || '',
        });
        if (res.ok && res.stream_url) {
          track.stream_url = res.stream_url;
          audioMain.src = res.stream_url;
          audioMain.playbackRate = state.playbackRate;
          audioMain.volume = state.muted ? 0 : state.volume;
          await audioMain.play();
          state.isPlaying = true;
          state.isLoadingAudio = false;
          updatePlayerUI();
          return;
        }
      } catch (e) { }
    }

    if (state.retryCount === 2 && track.audio_url) {
      // Use clean non-WebAudio fallback element so Chrome CORS never mutes audio
      try {
        audioMain.pause();
        state.useFallbackAudio = true;
        audioFallback.src = track.audio_url;
        audioFallback.playbackRate = state.playbackRate;
        audioFallback.volume = state.muted ? 0 : state.volume;
        await audioFallback.play();
        state.isPlaying = true;
        state.isLoadingAudio = false;
        updatePlayerUI();
        loadLyricsForTrack(track);
        recordTrackPlay(track);
        return;
      } catch (e) { }
    }

    state.isLoadingAudio = false;
    state.isPlaying = false;
    state.consecutiveFailures = (state.consecutiveFailures || 0) + 1;
    updatePlayerUI();
    if (state.consecutiveFailures <= 3) {
      toast(`Lagu "${track.title}" tidak tersedia. Lanjut ke lagu berikutnya...`);
      setTimeout(() => {
        if (state.queue.length > 1 || state.autoRadio) playNext(true);
      }, 900);
    } else {
      state.consecutiveFailures = 0;
      toast('Beberapa lagu gagal dimuat. Silakan pilih lagu lain atau cek koneksi.');
    }
  }

  function togglePlayPause() {
    if (!state.currentTrack) {
      const first = state.homeData?.hero || state.homeData?.top_chart?.[0] || state.homeData?.local_tracks?.[0];
      if (first) playTrack(first, state.homeData?.top_chart || [first]);
      return;
    }
    const active = getActiveAudio();
    if (!state.useFallbackAudio) initWebAudio();
    if (active.paused) {
      active.play().then(() => {
        state.isPlaying = true;
        updatePlayerUI();
      }).catch(() => handleAudioFailure());
    } else {
      active.pause();
      state.isPlaying = false;
      updatePlayerUI();
    }
  }

  function playNext(fromEnded = false) {
    const active = getActiveAudio();
    if (state.repeat === 'one' && fromEnded && state.currentTrack) {
      active.currentTime = 0;
      active.play().catch(() => { });
      return;
    }

    // Sleep timer "end of track"
    if (fromEnded && state.sleepTimer.mode === 'end') {
      stopSleepTimer();
      state.isPlaying = false;
      updatePlayerUI();
      toast('Timer tidur aktif: Musik berhenti di akhir lagu.');
      return;
    }

    if (!state.queue.length) {
      if (state.autoRadio) refillAutoRadioAndPlay();
      return;
    }

    if (state.shuffle && state.queue.length > 1) {
      let nextIdx = state.queueIndex;
      while (nextIdx === state.queueIndex) {
        nextIdx = Math.floor(Math.random() * state.queue.length);
      }
      state.queueIndex = nextIdx;
      playTrack(state.queue[nextIdx], null, false);
      return;
    }

    const nextIdx = state.queueIndex + 1;
    if (nextIdx < state.queue.length) {
      state.queueIndex = nextIdx;
      playTrack(state.queue[nextIdx], null, false);
    } else if (state.repeat === 'all' && state.queue.length > 0) {
      state.queueIndex = 0;
      playTrack(state.queue[0], null, false);
    } else if (state.autoRadio) {
      refillAutoRadioAndPlay();
    } else {
      state.isPlaying = false;
      updatePlayerUI();
    }
  }

  function playPrev() {
    const active = getActiveAudio();
    if (active.currentTime > 3) {
      active.currentTime = 0;
      return;
    }
    if (!state.queue.length) return;
    const prevIdx = state.queueIndex - 1 >= 0 ? state.queueIndex - 1 : state.queue.length - 1;
    state.queueIndex = prevIdx;
    playTrack(state.queue[prevIdx], null, false);
  }

  function refillAutoRadioAndPlay() {
    const pool = [
      ...(state.homeData?.top_chart || []),
      ...(state.homeData?.tiktok_viral || []),
      ...(state.homeData?.indo_hits || []),
      ...(state.homeData?.full_tracks || []),
    ];
    if (!pool.length) return;
    const existingKeys = new Set(state.queue.map((t) => t.track_key));
    const candidates = pool.filter((t) => !existingKeys.has(t.track_key));
    const pickList = candidates.length ? candidates : pool;
    const nextTrack = pickList[Math.floor(Math.random() * pickList.length)];
    if (nextTrack) {
      state.queue.push(nextTrack);
      state.queueIndex = state.queue.length - 1;
      toast(`Auto-Radio Viral: Memutar ${nextTrack.title}`);
      playTrack(nextTrack, null, false);
    }
  }

  function addToQueue(track) {
    if (!track) return;
    registerTracks([track]);
    state.queue.push(track);
    renderQueueDrawer();
    toast(`Ditambahkan ke antrean: ${track.title}`);
  }

  function updateMediaSession(track) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || 'Spotifuck',
        artwork: track.cover ? [{ src: track.cover, sizes: '512x512', type: 'image/jpeg' }] : [],
      });
      navigator.mediaSession.setActionHandler('play', togglePlayPause);
      navigator.mediaSession.setActionHandler('pause', togglePlayPause);
      navigator.mediaSession.setActionHandler('nexttrack', () => playNext(false));
      navigator.mediaSession.setActionHandler('previoustrack', playPrev);
    } catch (e) { }
  }

  // ---------------- LYRICS (SYNCED LRC + PLAIN) ----------------
  function parseLrc(lrcText) {
    if (!lrcText) return [];
    const lines = lrcText.split(/\r?\n/);
    const out = [];
    const re = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    for (const raw of lines) {
      const matches = [...raw.matchAll(re)];
      if (!matches.length) continue;
      const text = raw.replace(re, '').trim();
      if (!text) continue;
      for (const m of matches) {
        const min = parseInt(m[1], 10);
        const sec = parseInt(m[2], 10);
        const ms = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) : 0;
        out.push({ time: min * 60 + sec + ms / 1000, text });
      }
    }
    return out.sort((a, b) => a.time - b.time);
  }

  async function loadLyricsForTrack(track, force = false, manualQuery = '') {
    if (!track && !manualQuery) return;
    if (!force && !manualQuery && state.lyrics.trackKey === track.track_key) return;
    state.lyrics = { trackKey: track?.track_key || 'manual', synced: [], plain: '', activeIdx: -1 };
    $('lyricsTitle').textContent = manualQuery || track.title;
    $('lyricsArtist').textContent = manualQuery ? 'Pencarian lirik manual' : track.artist;
    $('lyricsContainer').innerHTML = '<div class="empty-mini">Mencari lirik lagu...</div>';
    $('fsLyricsContainer').innerHTML = '<div class="empty-mini">Mencari lirik lagu...</div>';

    try {
      const params = manualQuery
        ? { action: 'lyrics', q: manualQuery }
        : { action: 'lyrics', title: track.title, artist: track.artist };
      const res = await apiGet(params);
      if (!manualQuery && state.currentTrack?.track_key !== track.track_key) return;
      const synced = parseLrc(res.syncedLyrics || '');
      state.lyrics = {
        trackKey: track?.track_key || 'manual',
        synced,
        plain: res.plainLyrics || '',
        activeIdx: -1,
      };
      renderLyricsBoxes();
    } catch (e) {
      $('lyricsContainer').innerHTML = '<div class="empty-mini">Lirik tidak tersedia saat ini.</div>';
      $('fsLyricsContainer').innerHTML = '<div class="empty-mini">Lirik tidak tersedia saat ini.</div>';
    }
  }

  function renderLyricsBoxes() {
    const targets = [$('lyricsContainer'), $('fsLyricsContainer')];
    const { synced, plain } = state.lyrics;

    let html = '';
    if (synced.length) {
      html = synced
        .map((line, i) => `<div class="lyric-line" data-lrc-idx="${i}" data-time="${line.time}">${escHtml(line.text)}</div>`)
        .join('');
    } else if (plain) {
      html = `<div class="plain-lyrics">${escHtml(plain)}</div>`;
    } else {
      html = '<div class="empty-mini">Lirik belum ditemukan untuk lagu ini.</div>';
    }

    for (const box of targets) {
      box.innerHTML = html;
      box.querySelectorAll('.lyric-line[data-time]').forEach((el) => {
        el.addEventListener('click', () => {
          const t = parseFloat(el.dataset.time);
          const active = getActiveAudio();
          if (!isNaN(t) && active.duration) {
            active.currentTime = Math.min(t, Math.max(0, active.duration - 0.3));
            if (active.paused) togglePlayPause();
          }
        });
      });
    }
  }

  function syncLyricsHighlight(currentTime) {
    const { synced } = state.lyrics;
    if (!synced.length) return;
    let idx = -1;
    for (let i = 0; i < synced.length; i++) {
      if (currentTime >= synced[i].time) idx = i;
      else break;
    }
    if (idx === state.lyrics.activeIdx) return;
    state.lyrics.activeIdx = idx;

    for (const box of [$('lyricsContainer'), $('fsLyricsContainer')]) {
      box.querySelectorAll('.lyric-line.active').forEach((el) => el.classList.remove('active'));
      if (idx >= 0) {
        const activeEl = box.querySelector(`.lyric-line[data-lrc-idx="${idx}"]`);
        if (activeEl) {
          activeEl.classList.add('active');
          if (box.offsetParent !== null) {
            activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      }
    }
  }

  // ---------------- PLAYER UI & QUEUE DRAWER ----------------
  function updatePlayerUI() {
    const t = state.currentTrack;
    const playIco = $('playPauseBtn').querySelector('.ico-play');
    const pauseIco = $('playPauseBtn').querySelector('.ico-pause');
    const spinner = $('audioLoadingSpinner');

    if (state.isLoadingAudio) {
      playIco.classList.add('hidden');
      pauseIco.classList.add('hidden');
      spinner.classList.remove('hidden');
    } else if (state.isPlaying) {
      spinner.classList.add('hidden');
      playIco.classList.add('hidden');
      pauseIco.classList.remove('hidden');
    } else {
      spinner.classList.add('hidden');
      pauseIco.classList.add('hidden');
      playIco.classList.remove('hidden');
    }

    $('fsPlayBtn').textContent = state.isPlaying ? '⏸' : '▶';

    $('shuffleBtn').classList.toggle('active', state.shuffle);
    $('repeatBtn').classList.toggle('active', state.repeat !== 'off');
    $('repeatOneDot').classList.toggle('hidden', state.repeat !== 'one');

    if (!t) return;

    $('playerTitle').textContent = t.title;
    $('playerArtist').textContent = t.artist;
    $('fsTitle').textContent = t.title;
    $('fsArtist').textContent = t.artist;
    document.title = `${state.isPlaying ? '▶ ' : ''}${t.title} — ${t.artist} | Spotifuck`;

    const chip = $('playerSourceChip');
    chip.textContent = getSourceBadgeText(t);
    chip.classList.remove('hidden');

    if (t.cover) {
      $('playerCover').src = t.cover;
      $('playerCover').classList.remove('hidden');
      $('playerCoverFallback').classList.add('hidden');
      $('fsCover').src = t.cover;
      $('fsCover').classList.remove('hidden');
      $('fsCoverFallback').classList.add('hidden');
      $('fsBackdrop').style.backgroundImage = `url("${t.cover}")`;
    } else {
      $('playerCover').classList.add('hidden');
      $('playerCoverFallback').classList.remove('hidden');
      $('fsCover').classList.add('hidden');
      $('fsCoverFallback').classList.remove('hidden');
      $('fsBackdrop').style.backgroundImage = 'none';
    }

    const liked = state.favKeys.has(t.track_key);
    $('playerFavBtn').disabled = false;
    $('playerAddPlBtn').disabled = false;
    $('playerFavBtn').classList.toggle('active', liked);
    $('playerFavBtn').innerHTML = liked
      ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>';
  }

  function highlightPlayingItems() {
    const key = state.currentTrack?.track_key || '';
    document.querySelectorAll('[data-track-card], [data-track-row]').forEach((el) => {
      el.classList.toggle('playing', el.dataset.trackKey === key);
    });
  }

  function renderQueueDrawer() {
    const nowBox = $('nowPlayingQueueCard');
    const qList = $('queueList');
    const t = state.currentTrack;

    if (t) {
      nowBox.className = 'q-item active';
      nowBox.innerHTML = `
        ${t.cover ? `<img class="q-art" src="${escHtml(t.cover)}" alt="" />` : '<div class="q-art art-placeholder" style="font-size:16px">🎵</div>'}
        <div class="q-meta">
          <div class="q-title">${escHtml(t.title)}</div>
          <div class="q-artist">${escHtml(t.artist)} · ${escHtml(getSourceBadgeText(t))}</div>
        </div>
      `;
    } else {
      nowBox.className = 'queue-now-empty';
      nowBox.textContent = 'Belum ada lagu diputar';
    }

    const upcoming = state.queue.slice(Math.max(0, state.queueIndex + 1));
    $('queueCountLabel').textContent = String(upcoming.length);

    if (!upcoming.length) {
      qList.innerHTML = '<div class="empty-mini">Antrean berikutnya kosong. Klik "+ Antrean" pada lagu manapun atau aktifkan Auto-Radio Viral.</div>';
      return;
    }

    qList.innerHTML = upcoming.map((item, offset) => {
      const absIdx = state.queueIndex + 1 + offset;
      return `
        <div class="q-item">
          ${item.cover ? `<img class="q-art" src="${escHtml(item.cover)}" alt="" />` : '<div class="q-art art-placeholder" style="font-size:15px">🎵</div>'}
          <div class="q-meta" data-play-qidx="${absIdx}">
            <div class="q-title">${escHtml(item.title)}</div>
            <div class="q-artist">${escHtml(item.artist)}</div>
          </div>
          <div class="q-controls">
            ${offset > 0 ? `<button class="mini-ico-btn" data-move-qidx="${absIdx}" data-dir="-1" title="Naikkan">↑</button>` : ''}
            ${offset < upcoming.length - 1 ? `<button class="mini-ico-btn" data-move-qidx="${absIdx}" data-dir="1" title="Turunkan">↓</button>` : ''}
            <button class="mini-ico-btn" data-remove-qidx="${absIdx}" title="Hapus dari antrean">✕</button>
          </div>
        </div>
      `;
    }).join('');

    qList.querySelectorAll('[data-play-qidx]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.playQidx, 10);
        if (state.queue[idx]) {
          state.queueIndex = idx;
          playTrack(state.queue[idx], null, false);
        }
      });
    });

    qList.querySelectorAll('[data-move-qidx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.moveQidx, 10);
        const dir = parseInt(btn.dataset.dir, 10);
        const swapIdx = idx + dir;
        if (swapIdx > state.queueIndex && swapIdx < state.queue.length) {
          [state.queue[idx], state.queue[swapIdx]] = [state.queue[swapIdx], state.queue[idx]];
          renderQueueDrawer();
        }
      });
    });

    qList.querySelectorAll('[data-remove-qidx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.removeQidx, 10);
        state.queue.splice(idx, 1);
        renderQueueDrawer();
      });
    });
  }

  // ---------------- LIBRARY & DATABASE ACTIONS ----------------
  async function loadLibrary() {
    try {
      const res = await apiGet({ action: 'library' });
      if (!res.ok) return;
      state.favorites = res.favorites || [];
      state.favKeys = new Set(state.favorites.map((t) => t.track_key));
      state.playlists = res.playlists || [];
      state.history = res.history || [];
      state.uploads = res.uploads || [];
      state.todayStats = res.today_stats || { plays_count: 0, seconds_listened: 0 };

      registerTracks([...state.favorites, ...state.history, ...state.uploads]);
      state.playlists.forEach((p) => registerTracks(p.tracks || []));

      updateSidebarLibraryUI();
      updatePlayerUI();
    } catch (e) {
      console.warn('Library fetch warning:', e);
    }
  }

  function updateSidebarLibraryUI() {
    $('favCountBadge').textContent = String(state.favorites.length);
    $('statPlaysToday').textContent = String(state.todayStats.plays_count || 0);
    $('statMinsToday').textContent = String(Math.floor((state.todayStats.seconds_listened || 0) / 60));

    const plBox = $('sidebarPlaylists');
    plBox.innerHTML = state.playlists.map((pl) => {
      const active = state.view === 'playlist' && state.viewParams.id === pl.id ? 'active' : '';
      return `
        <button class="pl-nav-item ${active}" data-open-pl="${pl.id}">
          <span class="pl-emoji" style="border: 1px solid ${escHtml(pl.accent)}44">${escHtml(pl.emoji)}</span>
          <span class="pl-nav-name">${escHtml(pl.name)}</span>
          <span class="nav-count">${pl.track_count ?? (pl.tracks?.length || 0)}</span>
        </button>
      `;
    }).join('');

    plBox.querySelectorAll('[data-open-pl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate('playlist', { id: parseInt(btn.dataset.openPl, 10) });
      });
    });
  }

  async function toggleFavorite(track) {
    if (!track) return;
    try {
      const res = await apiPost('toggle_favorite', { track });
      if (!res.ok) return;
      if (res.favorited) {
        state.favKeys.add(track.track_key);
        state.favorites.unshift(track);
        toast(`Disimpan ke Favorit: ${track.title}`);
      } else {
        state.favKeys.delete(track.track_key);
        state.favorites = state.favorites.filter((t) => t.track_key !== track.track_key);
        toast(`Dihapus dari Favorit: ${track.title}`);
      }
      updateSidebarLibraryUI();
      updatePlayerUI();
      document.querySelectorAll(`.fav-toggle[data-track-key="${CSS.escape(track.track_key)}"]`).forEach((btn) => {
        btn.classList.toggle('liked', res.favorited);
        btn.textContent = res.favorited ? '♥' : '♡';
      });
      if (state.view === 'favorites') renderFavoritesView();
    } catch (e) {
      toast('Gagal memperbarui favorit');
    }
  }

  async function recordTrackPlay(track) {
    try {
      const res = await apiPost('record_play', { track, seconds: 0 });
      if (res.ok && res.today_stats) {
        state.todayStats = res.today_stats;
        updateSidebarLibraryUI();
      }
      state.history = [track, ...state.history.filter((t) => t.track_key !== track.track_key)].slice(0, 40);
    } catch (e) { }
  }

  function openAddToPlaylistModal(track) {
    if (!track) return;
    state.pendingPlaylistTrack = track;
    $('addPlTrackPreview').innerHTML = `
      ${track.cover ? `<img src="${escHtml(track.cover)}" alt="" />` : '<div class="art-placeholder" style="width:42px;height:42px;border-radius:8px;font-size:18px">🎵</div>'}
      <div style="min-width:0">
        <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(track.title)}</div>
        <div style="font-size:12px;color:var(--text-dim)">${escHtml(track.artist)}</div>
      </div>
    `;
    const list = $('addPlList');
    if (!state.playlists.length) {
      list.innerHTML = '<div class="empty-mini">Belum ada playlist. Buat playlist baru terlebih dahulu.</div>';
    } else {
      list.innerHTML = state.playlists.map((pl) => `
        <button class="add-pl-btn" data-pick-pl="${pl.id}">
          <span>${escHtml(pl.emoji)} <strong>${escHtml(pl.name)}</strong></span>
          <span style="font-size:12px;color:var(--text-dim)">${pl.tracks?.length || pl.track_count || 0} lagu</span>
        </button>
      `).join('');
      list.querySelectorAll('[data-pick-pl]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const plId = parseInt(btn.dataset.pickPl, 10);
          const res = await apiPost('add_to_playlist', { playlist_id: plId, track });
          if (res.ok) {
            toast(res.already ? 'Lagu sudah ada di playlist ini.' : 'Berhasil ditambahkan ke playlist!');
            await loadLibrary();
            if (state.view === 'playlist' && state.viewParams.id === plId) renderPlaylistDetailView(plId);
            closeModal('addToPlaylistModal');
          }
        });
      });
    }
    openModal('addToPlaylistModal');
  }

  // ---------------- RENDER COMPONENTS ----------------
  function renderTrackCard(track, listContextKey) {
    const liked = state.favKeys.has(track.track_key);
    const isPlaying = state.currentTrack?.track_key === track.track_key;
    const badgeCls = getSourceBadgeClass(track);
    const badgeText = track.viral_badge || getSourceBadgeText(track);

    return `
      <article class="track-card ${isPlaying ? 'playing' : ''}" data-track-card data-track-key="${escHtml(track.track_key)}" data-ctx="${escHtml(listContextKey)}">
        <div class="card-art" data-action="play">
          ${track.cover
        ? `<img src="${escHtml(track.cover)}" loading="lazy" alt="${escHtml(track.title)}" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden')" /><div class="art-placeholder hidden">🎵</div>`
        : `<div class="art-placeholder">🎵</div>`}
          <span class="card-badge ${badgeCls}">${escHtml(badgeText)}</span>
          <button class="card-play-fab" title="Putar Lagu">▶</button>
        </div>
        <div class="card-title" data-action="play" title="${escHtml(track.title)}">${escHtml(track.title)}</div>
        <div class="card-artist" title="${escHtml(track.artist)}">${escHtml(track.artist)}</div>
        <div class="card-foot">
          <span class="card-dur">${formatTime(track.duration || 30)}</span>
          <div class="card-mini-btns">
            <button class="mini-ico-btn fav-toggle ${liked ? 'liked' : ''}" data-action="fav" data-track-key="${escHtml(track.track_key)}" title="Favorit">${liked ? '♥' : '♡'}</button>
            <button class="mini-ico-btn" data-action="queue" title="Tambah ke Antrean">+≡</button>
            <button class="mini-ico-btn" data-action="playlist" title="Simpan ke Playlist">+</button>
          </div>
        </div>
      </article>
    `;
  }

  function renderTrackRows(tracks, listContextKey, options = {}) {
    return `
      <div class="track-table">
        ${tracks.map((track, idx) => {
      const liked = state.favKeys.has(track.track_key);
      const isPlaying = state.currentTrack?.track_key === track.track_key;
      const rank = track.rank || idx + 1;
      const badgeCls = getSourceBadgeClass(track);
      return `
            <div class="track-row ${isPlaying ? 'playing' : ''}" data-track-row data-track-key="${escHtml(track.track_key)}" data-ctx="${escHtml(listContextKey)}">
              <div class="row-rank ${rank <= 3 ? 'top3' : ''}">${rank}</div>
              <div class="row-cover" data-action="play">
                ${track.cover
          ? `<img src="${escHtml(track.cover)}" loading="lazy" alt="" />`
          : `<div class="art-placeholder" style="font-size:18px">🎵</div>`}
                <div class="row-play-hover">▶</div>
              </div>
              <div class="row-info" data-action="play">
                <div class="row-title">${escHtml(track.title)}</div>
                <div class="row-sub">${escHtml(track.artist)}${track.album ? ' · ' + escHtml(track.album) : ''}</div>
              </div>
              <span class="source-tag ${badgeCls}">${escHtml(getSourceBadgeText(track))}</span>
              <div class="row-actions">
                <span class="row-dur">${formatTime(track.duration || 30)}</span>
                <button class="mini-ico-btn fav-toggle ${liked ? 'liked' : ''}" data-action="fav" data-track-key="${escHtml(track.track_key)}" title="Favorit">${liked ? '♥' : '♡'}</button>
                <button class="mini-ico-btn" data-action="queue" title="Tambah ke Antrean">+≡</button>
                <button class="mini-ico-btn" data-action="playlist" title="Tambah ke Playlist">+</button>
                ${(track.stream_type === 'local' || track.stream_type === 'full') && track.stream_url ? `<a class="mini-ico-btn" href="${escHtml(track.stream_url)}" download="${escHtml(track.title)}.mp3" title="Unduh Audio" onclick="event.stopPropagation()">⬇</a>` : ''}
                ${options.playlistId ? `<button class="mini-ico-btn" data-action="rm-pl" data-pl-id="${options.playlistId}" title="Keluarkan dari Playlist">🗑</button>` : ''}
                ${options.allowDeleteUpload && track.upload_id ? `<button class="mini-ico-btn" data-action="del-upload" data-upload-id="${track.upload_id}" title="Hapus Lagu Upload">🗑</button>` : ''}
              </div>
            </div>
          `;
    }).join('')}
      </div>
    `;
  }

  function bindTrackActions(container, contextMap) {
    container.querySelectorAll('[data-track-card], [data-track-row]').forEach((el) => {
      const key = el.dataset.trackKey;
      const ctxKey = el.dataset.ctx;
      const track = state.tracksMap.get(key);
      const list = contextMap[ctxKey] || (track ? [track] : []);

      el.querySelectorAll('[data-action]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const act = btn.dataset.action;
          if (!track) return;
          if (act === 'play') {
            playTrack(track, list);
          } else if (act === 'fav') {
            toggleFavorite(track);
          } else if (act === 'queue') {
            addToQueue(track);
          } else if (act === 'playlist') {
            openAddToPlaylistModal(track);
          } else if (act === 'rm-pl') {
            const plId = parseInt(btn.dataset.plId, 10);
            await apiPost('remove_from_playlist', { playlist_id: plId, track_key: track.track_key });
            toast('Lagu dihapus dari playlist.');
            await loadLibrary();
            renderPlaylistDetailView(plId);
          } else if (act === 'del-upload') {
            const upId = parseInt(btn.dataset.uploadId, 10);
            await apiPost('delete_upload', { upload_id: upId });
            toast('Lagu lokal berhasil dihapus.');
            await loadLibrary();
            renderUploadView();
          }
        });
      });
    });
  }

  // ---------------- NAVIGATION & VIEWS ----------------
  function navigate(view, params = {}, pushHistory = true) {
    state.view = view;
    state.viewParams = params;
    if (pushHistory) {
      state.navHistory = state.navHistory.slice(0, state.navIndex + 1);
      state.navHistory.push({ view, params });
      state.navIndex = state.navHistory.length - 1;
    }
    $('navBackBtn').disabled = state.navIndex <= 0;
    $('navFwdBtn').disabled = state.navIndex >= state.navHistory.length - 1;

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === view);
    });
    updateSidebarLibraryUI();

    // Close mobile sidebar if open
    $('sidebar').classList.remove('open');
    $('sidebarBackdrop').classList.remove('open');

    if (view === 'home') renderHomeView();
    else if (view === 'explore') renderExploreView(params.q || '');
    else if (view === 'full') renderFullTracksView(params.genre || '', params.q || '');
    else if (view === 'favorites') renderFavoritesView();
    else if (view === 'history') renderHistoryView();
    else if (view === 'upload') renderUploadView();
    else if (view === 'playlist') renderPlaylistDetailView(params.id);
  }

  async function loadHomeFeed(forceRefresh = false) {
    const stage = $('mainStage');
    if (state.view === 'home') {
      stage.innerHTML = '<div class="loading-stage"><div class="spinner"></div><p>Mengambil chart lagu viral terbaru...</p></div>';
    }
    try {
      const data = await apiGet({
        action: 'home',
        region: state.region,
        refresh: forceRefresh ? '1' : '',
      });
      state.homeData = data;
      registerTracks([
        data.hero,
        ...(data.top_chart || []),
        ...(data.tiktok_viral || []),
        ...(data.indo_hits || []),
        ...(data.global_buzz || []),
        ...(data.full_tracks || []),
        ...(data.local_tracks || []),
      ]);
      if (state.view === 'home') renderHomeView();
    } catch (e) {
      if (state.view === 'home') {
        stage.innerHTML = `<div class="empty-mini">Gagal memuat data viral. Periksa koneksi lalu klik <strong>Perbarui</strong>.</div>`;
      }
    }
  }

  function renderHomeView() {
    const stage = $('mainStage');
    const d = state.homeData;
    if (!d) {
      loadHomeFeed();
      return;
    }

    const hero = state.fullOnly ? (d.full_tracks?.[0] || d.local_tracks?.[0] || d.hero) : d.hero;
    const moods = [
      { id: 'all', label: '🔥 Semua Viral Hari Ini' },
      { id: 'tiktok', label: '🎵 TikTok Viral Indo', q: 'viral tiktok indonesia 2026' },
      { id: 'galau', label: '💔 Galau Pop Indo', q: 'bernadya mahalini tulus hindia' },
      { id: 'dj', label: '⚡ DJ & Remix Bass', q: 'dj remix viral tiktok bass' },
      { id: 'lofi', label: '🎧 Lo-Fi & Santai', q: 'lofi chill study beats' },
      { id: 'kpop', label: '🌟 K-Pop Viral', q: 'jennie aespa illit newjeans' },
      { id: 'full', label: '💿 Full Durasi (2-5 Menit)' },
    ];

    const ctxMap = {
      top_chart: d.top_chart || [],
      tiktok_viral: d.tiktok_viral || [],
      indo_hits: d.indo_hits || [],
      full_tracks: d.full_tracks || [],
      local_tracks: d.local_tracks || [],
      mood_tracks: state.moodTracks || [],
    };

    const heroHtml = hero ? `
      <section class="hero-card">
        ${hero.cover ? `<div class="hero-backdrop" style="background-image:url('${escHtml(hero.cover)}')"></div>` : ''}
        <div class="hero-cover">
          ${hero.cover ? `<img src="${escHtml(hero.cover)}" alt="${escHtml(hero.title)}" />` : '<div class="art-placeholder">🎵</div>'}
        </div>
        <div class="hero-body">
          <div class="hero-badge">🔥 VIRAL #1 ${escHtml(d.region || 'ID')} · UPDATE ${escHtml(d.updated_at || 'HARI INI')}</div>
          <h1 class="hero-title">${escHtml(hero.title)}</h1>
          <div class="hero-artist">${escHtml(hero.artist)} · ${escHtml(hero.genre || 'Viral Hits')} (${escHtml(getSourceBadgeText(hero))})</div>
          <div class="hero-actions">
            <button class="btn-primary" id="heroPlayBtn">▶ Putar Sekarang</button>
            <button class="btn-glass" id="heroRadioBtn">📻 Putar Radio Viral Nonstop</button>
            <button class="btn-glass" id="heroFavBtn">${state.favKeys.has(hero.track_key) ? '♥ Difavoritkan' : '♡ Favorit'}</button>
          </div>
        </div>
      </section>
    ` : '';

    const moodsHtml = `
      <div class="mood-strip">
        ${moods.map((m) => `
          <button class="mood-chip ${state.activeMood === m.id ? 'active' : ''}" data-mood="${m.id}" data-q="${escHtml(m.q || '')}">
            ${m.label}
          </button>
        `).join('')}
      </div>
    `;

    let moodSectionHtml = '';
    if (state.activeMood !== 'all' && state.moodTracks) {
      const mLabel = moods.find((m) => m.id === state.activeMood)?.label || 'Pilihan Mood';
      moodSectionHtml = `
        <section>
          <div class="sec-head">
            <div>
              <h2>${mLabel}</h2>
              <div class="sec-sub">${state.moodTracks.length} lagu siap diputar</div>
            </div>
            <button class="btn-glass" id="playAllMoodBtn">▶ Putar Semua</button>
          </div>
          <div class="cards-grid">
            ${state.moodTracks.map((t) => renderTrackCard(t, 'mood_tracks')).join('')}
          </div>
        </section>
      `;
    }

    const tiktokHtml = !state.fullOnly && d.tiktok_viral?.length ? `
      <section>
        <div class="sec-head">
          <div>
            <h2>🎵 Viral TikTok &amp; FYP Indonesia</h2>
            <div class="sec-sub">Lagu yang paling sering dipakai hari ini</div>
          </div>
          <button class="btn-glass" id="playAllTiktokBtn">▶ Putar Playlist</button>
        </div>
        <div class="cards-grid">
          ${d.tiktok_viral.slice(0, 12).map((t) => renderTrackCard(t, 'tiktok_viral')).join('')}
        </div>
      </section>
    ` : '';

    const fullHtml = d.full_tracks?.length ? `
      <section>
        <div class="sec-head">
          <div>
            <h2>💿 Lagu Full Durasi (Indie, Remix &amp; Chill)</h2>
            <div class="sec-sub">Streaming penuh 2–5 menit nonstop dengan Equalizer &amp; Visualizer</div>
          </div>
          <button class="btn-glass" id="goFullViewBtn">Lihat Semua Full Track →</button>
        </div>
        <div class="cards-grid">
          ${d.full_tracks.slice(0, 10).map((t) => renderTrackCard(t, 'full_tracks')).join('')}
        </div>
      </section>
    ` : '';

    const chartHtml = !state.fullOnly && d.top_chart?.length ? `
      <section>
        <div class="sec-head">
          <div>
            <h2>📈 Top ${d.top_chart.length} Chart Viral (${escHtml(d.region)})</h2>
            <div class="sec-sub">Tangga lagu resmi paling banyak diputar hari ini</div>
          </div>
          <button class="btn-glass" id="playAllChartBtn">▶ Putar Chart #1–#${d.top_chart.length}</button>
        </div>
        ${renderTrackRows(d.top_chart, 'top_chart')}
      </section>
    ` : '';

    const indoHtml = !state.fullOnly && d.indo_hits?.length ? `
      <section>
        <div class="sec-head">
          <div>
            <h2>🇮🇩 Hits Pop &amp; Galau Indonesia</h2>
            <div class="sec-sub">Lagu favorit sehari-hari pilihan harian</div>
          </div>
        </div>
        <div class="cards-grid">
          ${d.indo_hits.slice(0, 10).map((t) => renderTrackCard(t, 'indo_hits')).join('')}
        </div>
      </section>
    ` : '';

    const localHtml = d.local_tracks?.length ? `
      <section>
        <div class="sec-head">
          <div>
            <h2>🎙️ Musik Lokal &amp; Studio Beats</h2>
            <div class="sec-sub">Lagu unggahan kamu &amp; beat santai bawaan (putar penuh offline/online)</div>
          </div>
          <button class="btn-glass" id="goUploadBtn">+ Upload MP3 Kamu</button>
        </div>
        <div class="cards-grid">
          ${d.local_tracks.map((t) => renderTrackCard(t, 'local_tracks')).join('')}
        </div>
      </section>
    ` : '';

    const mixes = [
      { title: 'Radio TikTok FYP', sub: 'Hits FYP Indonesia', emoji: '🔥', bg: 'linear-gradient(135deg,#ff3d71,#ff7a45)', key: 'tiktok_viral' },
      { title: 'Pop & Galau Indo', sub: 'Teman santai & curhat', emoji: '💔', bg: 'linear-gradient(135deg,#7c4dff,#c04dff)', key: 'indo_hits' },
      { title: 'Top Viral Chart', sub: 'Tangga lagu populer', emoji: '📈', bg: 'linear-gradient(135deg,#00c6ff,#0072ff)', key: 'top_chart' },
      { title: 'Full Durasi Mix', sub: 'Indie, EDM & Lo-Fi', emoji: '💿', bg: 'linear-gradient(135deg,#1ed760,#0ea5e9)', key: 'full_tracks' },
    ];

    const mixesHtml = `
      <div class="sec-head" style="margin-top:8px">
        <div>
          <h2>📻 Mix Viral Harian (Sekali Klik Putar)</h2>
          <div class="sec-sub">Langsung putar playlist kurasi otomatis sesuai suasana hatimu</div>
        </div>
      </div>
      <div class="mixes-grid">
        ${mixes.map((m) => `
          <button class="mix-card" data-mix-key="${m.key}">
            <div class="mix-ico" style="background:${m.bg}">${m.emoji}</div>
            <div class="mix-meta">
              <div class="mix-title">${m.title}</div>
              <div class="mix-sub">${m.sub} · ${(d[m.key] || []).length} lagu</div>
            </div>
            <span style="font-size:13px;color:var(--accent)">▶</span>
          </button>
        `).join('')}
      </div>
    `;

    stage.innerHTML = heroHtml + mixesHtml + moodsHtml + moodSectionHtml + fullHtml + tiktokHtml + chartHtml + indoHtml + localHtml;
    bindTrackActions(stage, ctxMap);

    stage.querySelectorAll('[data-mix-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const list = d[btn.dataset.mixKey] || [];
        if (list.length) {
          const mixed = [...list].sort(() => Math.random() - 0.5);
          playTrack(mixed[0], mixed);
          toast(`Memutar Mix: ${btn.querySelector('.mix-title').textContent}`);
        } else {
          toast('Daftar lagu untuk mix ini belum tersedia.');
        }
      });
    });

    // Bind hero & section buttons
    if (hero) {
      $('heroPlayBtn')?.addEventListener('click', () => playTrack(hero, d.top_chart || [hero]));
      $('heroRadioBtn')?.addEventListener('click', () => {
        const mix = [...(d.top_chart || []), ...(d.tiktok_viral || []), ...(d.full_tracks || [])].sort(() => Math.random() - 0.5);
        state.autoRadio = true;
        $('autoRadioToggle').checked = true;
        playTrack(mix[0], mix);
        toast('Radio Viral Nonstop dimulai!');
      });
      $('heroFavBtn')?.addEventListener('click', async () => {
        await toggleFavorite(hero);
        $('heroFavBtn').textContent = state.favKeys.has(hero.track_key) ? '♥ Difavoritkan' : '♡ Favorit';
      });
    }

    $('playAllTiktokBtn')?.addEventListener('click', () => playTrack(d.tiktok_viral[0], d.tiktok_viral));
    $('playAllChartBtn')?.addEventListener('click', () => playTrack(d.top_chart[0], d.top_chart));
    $('playAllMoodBtn')?.addEventListener('click', () => state.moodTracks?.length && playTrack(state.moodTracks[0], state.moodTracks));
    $('goFullViewBtn')?.addEventListener('click', () => navigate('full'));
    $('goUploadBtn')?.addEventListener('click', () => navigate('upload'));

    stage.querySelectorAll('.mood-chip').forEach((chip) => {
      chip.addEventListener('click', async () => {
        const moodId = chip.dataset.mood;
        const q = chip.dataset.q;
        state.activeMood = moodId;
        if (moodId === 'all') {
          state.moodTracks = null;
          renderHomeView();
          return;
        }
        if (moodId === 'full') {
          state.moodTracks = d.full_tracks || [];
          renderHomeView();
          return;
        }
        chip.textContent = '⏳ Memuat...';
        try {
          const res = await apiGet({ action: 'search', q, mode: 'official' });
          const list = res.official || [];
          registerTracks(list);
          state.moodTracks = list;
        } catch (e) {
          state.moodTracks = [];
        }
        renderHomeView();
      });
    });
  }

  async function renderExploreView(query = '') {
    const stage = $('mainStage');
    if (!query) {
      const quickCats = [
        { title: 'Pop Galau Indonesia', q: 'lagu galau indonesia hits', color: '#ff3d71', emoji: '💔' },
        { title: 'TikTok FYP Viral 2026', q: 'viral tiktok indonesia', color: '#7c4dff', emoji: '🔥' },
        { title: 'DJ Remix Jedag Jedug', q: 'dj remix viral tiktok', color: '#00d2ff', emoji: '⚡' },
        { title: 'K-Pop & Korean Hits', q: 'kpop hits 2026', color: '#ff7a45', emoji: '🌟' },
        { title: 'Acoustic & Santai Pagi', q: 'acoustic indonesia santai', color: '#1ed760', emoji: '☕' },
        { title: 'Dangdut & Koplo Viral', q: 'koplo viral indonesia', color: '#f5b700', emoji: '🥁' },
        { title: 'Western Top Global', q: 'top hits global pop', color: '#4f8cff', emoji: '🌍' },
        { title: 'Lo-Fi & Fokus Kerja', q: 'lofi chill beats', color: '#a855f7', emoji: '🎧' },
      ];
      const histChipsHtml = state.searchHistory.length ? `
        <div class="sec-head" style="margin-top:0">
          <div><h3 style="margin:0;font-size:15px">🕒 Pencarian Terakhir</h3></div>
          <button class="text-btn" id="clearSearchHistBtn">Hapus</button>
        </div>
        <div class="search-history-chips">
          ${state.searchHistory.map((hq) => `<button class="hist-chip" data-quick-q="${escHtml(hq)}">🔍 ${escHtml(hq)}</button>`).join('')}
        </div>
      ` : '';

      stage.innerHTML = `
        <div class="sec-head">
          <div>
            <h2>🔍 Jelajah &amp; Cari Musik Viral</h2>
            <div class="sec-sub">Pilih kategori suasana atau ketik judul lagu / artis di kotak pencarian atas</div>
          </div>
        </div>
        ${histChipsHtml}
        <div class="cards-grid">
          ${quickCats.map((c) => `
            <button class="track-card" data-quick-q="${escHtml(c.q)}" style="text-align:left;background:linear-gradient(135deg, ${c.color}2b, rgba(255,255,255,0.03));border-color:${c.color}44;padding:18px;min-height:118px;justify-content:space-between">
              <div style="font-size:28px">${c.emoji}</div>
              <div style="font-weight:700;font-size:15px">${escHtml(c.title)}</div>
            </button>
          `).join('')}
        </div>
      `;
      $('clearSearchHistBtn')?.addEventListener('click', () => {
        state.searchHistory = [];
        localStorage.removeItem('vn_search_history');
        renderExploreView('');
      });
      stage.querySelectorAll('[data-quick-q]').forEach((btn) => {
        btn.addEventListener('click', () => {
          $('globalSearchInput').value = btn.dataset.quickQ;
          $('clearSearchBtn').classList.remove('hidden');
          navigate('explore', { q: btn.dataset.quickQ });
        });
      });
      return;
    }

    // Save search query into search history
    const trimmedQ = query.trim();
    if (trimmedQ) {
      state.searchHistory = [trimmedQ, ...state.searchHistory.filter((x) => x.toLowerCase() !== trimmedQ.toLowerCase())].slice(0, 8);
      localStorage.setItem('vn_search_history', JSON.stringify(state.searchHistory));
    }

    stage.innerHTML = `<div class="loading-stage"><div class="spinner"></div><p>Mencari "${escHtml(query)}"...</p></div>`;
    try {
      const res = await apiGet({ action: 'search', q: query });
      const official = res.official || [];
      const full = res.full || [];
      const local = res.local || [];
      registerTracks([...official, ...full, ...local]);
      const ctxMap = { official, full, local };

      stage.innerHTML = `
        <div class="sec-head">
          <div>
            <h2>Hasil Pencarian: "${escHtml(query)}"</h2>
            <div class="sec-sub">Ditemukan ${official.length} lagu resmi, ${full.length} full track, ${local.length} lokal</div>
          </div>
        </div>
        ${local.length ? `<h3 style="margin:14px 0 10px">🎙️ Lagu Lokal (Full)</h3>${renderTrackRows(local, 'local')}` : ''}
        ${full.length ? `<h3 style="margin:18px 0 10px">💿 Lagu Full Durasi (2–5+ Menit)</h3><div class="cards-grid">${full.map((t) => renderTrackCard(t, 'full')).join('')}</div>` : ''}
        ${!state.fullOnly && official.length ? `<h3 style="margin:18px 0 10px">🎵 Lagu Resmi &amp; Populer (Preview 30s)</h3>${renderTrackRows(official, 'official')}` : ''}
        ${((state.fullOnly ? (!full.length && !local.length) : (!official.length && !full.length && !local.length))) ? '<div class="empty-mini">Tidak ditemukan lagu yang cocok. Coba kata kunci lain.</div>' : ''}
      `;
      bindTrackActions(stage, ctxMap);
    } catch (e) {
      stage.innerHTML = '<div class="empty-mini">Pencarian gagal. Coba lagi sebentar.</div>';
    }
  }

  async function renderFullTracksView(genre = '', q = '') {
    const stage = $('mainStage');
    const genres = [
      { id: '', label: '🔥 Semua Trending' },
      { id: 'Electronic', label: '⚡ Electronic' },
      { id: 'Hip-Hop/Rap', label: '🎤 Hip-Hop / Rap' },
      { id: 'Pop', label: '🎵 Pop' },
      { id: 'Lo-Fi', label: '🎧 Lo-Fi' },
      { id: 'House', label: '🪩 House' },
      { id: 'Rock', label: '🎸 Rock / Indie' },
      { id: 'R&B/Soul', label: '✨ R&B / Soul' },
    ];
    stage.innerHTML = '<div class="loading-stage"><div class="spinner"></div><p>Memuat lagu full durasi...</p></div>';
    try {
      const res = await apiGet({ action: 'full_tracks', genre, q });
      const tracks = res.tracks || [];
      registerTracks(tracks);

      stage.innerHTML = `
        <div class="sec-head">
          <div>
            <h2>💿 Lagu Full Durasi (2–5+ Menit)</h2>
            <div class="sec-sub">Streaming penuh dari musisi independen, remix viral, EDM &amp; Lo-Fi</div>
          </div>
          ${tracks.length ? '<button class="btn-primary" id="playAllFullBtn">▶ Putar Semua</button>' : ''}
        </div>
        <div class="mood-strip">
          ${genres.map((g) => `<button class="mood-chip ${genre === g.id && !q ? 'active' : ''}" data-fgenre="${escHtml(g.id)}">${g.label}</button>`).join('')}
        </div>
        ${tracks.length ? `<div class="cards-grid">${tracks.map((t) => renderTrackCard(t, 'full_list')).join('')}</div>` : '<div class="empty-mini">Belum ada lagu di kategori ini.</div>'}
      `;
      bindTrackActions(stage, { full_list: tracks });
      $('playAllFullBtn')?.addEventListener('click', () => playTrack(tracks[0], tracks));
      stage.querySelectorAll('[data-fgenre]').forEach((btn) => {
        btn.addEventListener('click', () => navigate('full', { genre: btn.dataset.fgenre }));
      });
    } catch (e) {
      stage.innerHTML = '<div class="empty-mini">Gagal memuat lagu full track.</div>';
    }
  }

  function renderFavoritesView(filterText = '') {
    const stage = $('mainStage');
    const allFavs = state.favorites || [];
    const needle = filterText.trim().toLowerCase();
    const favs = needle
      ? allFavs.filter((t) => (`${t.title} ${t.artist} ${t.album || ''}`).toLowerCase().includes(needle))
      : allFavs;

    stage.innerHTML = `
      <div class="sec-head">
        <div>
          <h2>❤️ Favorit Saya</h2>
          <div class="sec-sub">${allFavs.length} lagu tersimpan permanen di koleksi kamu</div>
        </div>
        <div class="sec-actions">
          ${favs.length ? '<button class="btn-primary" id="playAllFavBtn">▶ Putar Semua</button>' : ''}
          ${favs.length > 1 ? '<button class="btn-glass" id="shuffleFavBtn">🔀 Putar Acak</button>' : ''}
        </div>
      </div>
      ${allFavs.length ? `
        <div class="fav-filter-row">
          <input type="text" id="favFilterInput" class="fav-filter-input" value="${escHtml(filterText)}" placeholder="Filter lagu favorit..." />
        </div>
      ` : ''}
      ${favs.length ? renderTrackRows(favs, 'favs') : `<div class="empty-mini">${allFavs.length ? 'Tidak ada lagu favorit yang cocok dengan filter.' : 'Belum ada lagu favorit. Klik ikon ♡ pada lagu mana saja untuk menyimpannya di sini!'}</div>`}
    `;
    bindTrackActions(stage, { favs });
    $('favFilterInput')?.addEventListener('input', (e) => {
      const val = e.target.value;
      const pos = e.target.selectionStart;
      renderFavoritesView(val);
      const inp = $('favFilterInput');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(pos, pos);
      }
    });
    $('playAllFavBtn')?.addEventListener('click', () => playTrack(favs[0], favs));
    $('shuffleFavBtn')?.addEventListener('click', () => {
      const sh = [...favs].sort(() => Math.random() - 0.5);
      playTrack(sh[0], sh);
    });
  }

  function renderHistoryView() {
    const stage = $('mainStage');
    const hist = state.history || [];
    stage.innerHTML = `
      <div class="sec-head">
        <div>
          <h2>🕒 Riwayat Putar Terakhir</h2>
          <div class="sec-sub">${hist.length} lagu terakhir yang kamu dengarkan</div>
        </div>
        <div class="sec-actions">
          ${hist.length ? '<button class="btn-glass" id="playHistBtn">▶ Putar Ulang Semua</button>' : ''}
          ${hist.length ? '<button class="btn-glass" id="clearHistBtn" style="color:#ff85a6">🗑 Hapus Riwayat</button>' : ''}
        </div>
      </div>
      ${hist.length ? renderTrackRows(hist, 'hist') : '<div class="empty-mini">Belum ada riwayat putar. Mulai putar lagu viral dari Beranda!</div>'}
    `;
    bindTrackActions(stage, { hist });
    $('playHistBtn')?.addEventListener('click', () => playTrack(hist[0], hist));
    $('clearHistBtn')?.addEventListener('click', async () => {
      await apiPost('clear_history', {});
      state.history = [];
      toast('Riwayat putar dibersihkan.');
      renderHistoryView();
    });
  }

  function renderPlaylistDetailView(playlistId) {
    const stage = $('mainStage');
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) {
      stage.innerHTML = '<div class="empty-mini">Playlist tidak ditemukan.</div>';
      return;
    }
    const tracks = pl.tracks || [];
    registerTracks(tracks);

    stage.innerHTML = `
      <section class="hero-card" style="background:linear-gradient(135deg, ${escHtml(pl.accent)}33, rgba(14,17,28,0.94))">
        <div class="hero-cover" style="font-size:64px;background:${escHtml(pl.accent)}33">${escHtml(pl.emoji)}</div>
        <div class="hero-body">
          <div class="hero-badge">PLAYLIST SAYA · ${tracks.length} LAGU</div>
          <h1 class="hero-title">${escHtml(pl.name)}</h1>
          <div class="hero-artist">${escHtml(pl.description || 'Playlist musik harian pilihanmu')}</div>
          <div class="hero-actions">
            ${tracks.length ? '<button class="btn-primary" id="playPlAllBtn">▶ Putar Semua</button>' : ''}
            ${tracks.length > 1 ? '<button class="btn-glass" id="shufflePlBtn">🔀 Putar Acak</button>' : ''}
            <button class="btn-glass" id="editPlBtn">✎ Edit</button>
            <button class="btn-glass" id="deletePlBtn" style="color:#ff85a6">🗑 Hapus Playlist</button>
          </div>
        </div>
      </section>
      ${tracks.length ? renderTrackRows(tracks, 'pl_tracks', { playlistId: pl.id }) : '<div class="empty-mini">Playlist ini masih kosong. Klik tombol <strong>+</strong> pada lagu manapun untuk menambahkannya ke sini!</div>'}
    `;
    bindTrackActions(stage, { pl_tracks: tracks });
    $('playPlAllBtn')?.addEventListener('click', () => playTrack(tracks[0], tracks));
    $('shufflePlBtn')?.addEventListener('click', () => {
      const sh = [...tracks].sort(() => Math.random() - 0.5);
      playTrack(sh[0], sh);
    });
    $('editPlBtn')?.addEventListener('click', () => {
      $('editPlId').value = String(pl.id);
      $('editPlName').value = pl.name;
      $('editPlDesc').value = pl.description || '';
      $('editPlEmoji').value = pl.emoji || '🎵';
      $('editPlAccent').value = pl.accent || '#ff3d71';
      openModal('editPlaylistModal');
    });
    $('deletePlBtn')?.addEventListener('click', async () => {
      await apiPost('delete_playlist', { playlist_id: pl.id });
      toast(`Playlist "${pl.name}" dihapus.`);
      await loadLibrary();
      navigate('home');
    });
  }

  function renderUploadView() {
    const stage = $('mainStage');
    const uploads = state.uploads || [];
    stage.innerHTML = `
      <div class="sec-head">
        <div>
          <h2>📤 Upload &amp; Putar MP3 Lokal</h2>
          <div class="sec-sub">Unggah lagu favoritmu (MP3, WAV, M4A, OGG, FLAC maks 40MB) untuk diputar full durasi kapan saja</div>
        </div>
      </div>

      <form id="uploadForm" class="upload-dropzone">
        <div style="font-size:34px;margin-bottom:8px">🎵</div>
        <div style="font-weight:700;font-size:16px">Tarik &amp; Lepas File Audio ke Sini atau Pilih File</div>
        <div style="font-size:12.5px;color:var(--text-dim);margin-top:4px" id="selectedAudioLabel">Belum ada file dipilih</div>
        <input type="file" id="uploadAudioInput" accept=".mp3,.wav,.m4a,.ogg,.aac,.flac,.webm,audio/*" style="margin-top:14px" required />

        <div class="upload-form-grid">
          <label><span>Judul Lagu</span><input type="text" id="upTitle" placeholder="Otomatis dari nama file..." required /></label>
          <label><span>Nama Artis</span><input type="text" id="upArtist" placeholder="Misal: Bernadya, DJ Lokal..." /></label>
          <label><span>Genre / Mood</span><input type="text" id="upGenre" value="Koleksi MP3" /></label>
          <label><span>Cover Gambar (Opsional)</span><input type="file" id="uploadCoverInput" accept=".jpg,.jpeg,.png,.webp,image/*" /></label>
        </div>
        <div style="margin-top:16px;display:flex;justify-content:center;gap:10px">
          <button type="submit" class="btn-primary" id="uploadSubmitBtn">⬆ Upload &amp; Simpan Lagu</button>
        </div>
      </form>

      <div class="sec-head">
        <div>
          <h2>Koleksi Audio Lokal &amp; Studio (${uploads.length})</h2>
        </div>
        ${uploads.length ? '<button class="btn-glass" id="playAllLocalBtn">▶ Putar Semua Lokal</button>' : ''}
      </div>
      ${renderTrackRows(uploads, 'uploads', { allowDeleteUpload: true })}
    `;

    bindTrackActions(stage, { uploads });
    $('playAllLocalBtn')?.addEventListener('click', () => playTrack(uploads[0], uploads));

    let detectedDuration = 0;
    const audioInp = $('uploadAudioInput');
    const dropzone = $('uploadForm');

    const inspectSelectedFile = (file) => {
      if (!file) return;
      $('selectedAudioLabel').textContent = `File terpilih: ${file.name} (${(file.size / 1048576).toFixed(2)} MB)`;
      const base = file.name.replace(/\.[^.]+$/, '');
      if (base.includes(' - ')) {
        const [art, ttl] = base.split(' - ');
        if (!$('upArtist').value) $('upArtist').value = art.trim();
        $('upTitle').value = ttl.trim();
      } else {
        $('upTitle').value = base;
      }
      const probe = document.createElement('audio');
      probe.preload = 'metadata';
      const url = URL.createObjectURL(file);
      probe.src = url;
      probe.onloadedmetadata = () => {
        detectedDuration = Math.round(probe.duration || 0);
        URL.revokeObjectURL(url);
      };
    };

    audioInp.addEventListener('change', () => inspectSelectedFile(audioInp.files[0]));
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer.files.length) {
        audioInp.files = e.dataTransfer.files;
        inspectSelectedFile(e.dataTransfer.files[0]);
      }
    });

    dropzone.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = audioInp.files[0];
      if (!file) return toast('Pilih file audio terlebih dahulu!');
      const btn = $('uploadSubmitBtn');
      btn.disabled = true;
      btn.textContent = '⏳ Mengunggah...';

      const fd = new FormData();
      fd.append('audio', file);
      fd.append('title', $('upTitle').value.trim());
      fd.append('artist', $('upArtist').value.trim() || 'Artis Lokal');
      fd.append('genre', $('upGenre').value.trim() || 'Lokal MP3');
      fd.append('duration', String(detectedDuration));
      if ($('uploadCoverInput').files[0]) {
        fd.append('cover', $('uploadCoverInput').files[0]);
      }

      try {
        if (IS_STATIC) {
          const objUrl = URL.createObjectURL(file);
          const localTrack = {
            track_key: `local:ses_${Date.now()}`,
            source: 'local',
            external_id: String(Date.now()),
            title: $('upTitle').value.trim() || file.name,
            artist: $('upArtist').value.trim() || 'Artis Lokal',
            album: 'File Perangkat',
            cover: $('uploadCoverInput').files[0] ? URL.createObjectURL($('uploadCoverInput').files[0]) : '',
            audio_url: objUrl,
            stream_url: objUrl,
            duration: detectedDuration,
            stream_type: 'local',
            genre: $('upGenre').value.trim() || 'Lokal MP3',
            viral_badge: 'Lokal',
          };
          state.sessionUploads = [localTrack, ...(state.sessionUploads || [])];
          toast(`Lagu "${localTrack.title}" siap diputar!`);
          await loadLibrary();
          renderUploadView();
          playTrack(localTrack, state.uploads);
          return;
        }
        const res = await fetch('api.php?action=upload_track', { method: 'POST', body: fd });
        const data = await res.json();
        if (!data.ok) {
          toast(data.error || 'Upload gagal.');
        } else {
          toast(`Lagu "${data.track.title}" berhasil diupload!`);
          await loadLibrary();
          renderUploadView();
          playTrack(data.track, state.uploads);
        }
      } catch (err) {
        toast('Terjadi kesalahan saat mengupload file.');
      } finally {
        btn.disabled = false;
        btn.textContent = '⬆ Upload & Simpan Lagu';
      }
    });
  }

  // ---------------- SLEEP TIMER & MODALS ----------------
  function startSleepTimer(mode) {
    stopSleepTimer(false);
    if (mode === '0' || mode === 0) {
      toast('Timer tidur dimatikan.');
      return;
    }
    if (mode === 'end') {
      state.sleepTimer.mode = 'end';
      $('sleepTimerBadge').textContent = '1L';
      $('sleepTimerBadge').classList.remove('hidden');
      $('sleepTimerBtn').classList.add('active');
      toast('Musik akan berhenti setelah lagu ini selesai.');
      return;
    }
    const mins = parseInt(mode, 10);
    state.sleepTimer.mode = 'countdown';
    state.sleepTimer.endsAt = Date.now() + mins * 60 * 1000;
    $('sleepTimerBadge').classList.remove('hidden');
    $('sleepTimerBtn').classList.add('active');

    const tick = () => {
      const rem = Math.max(0, Math.ceil((state.sleepTimer.endsAt - Date.now()) / 1000));
      const m = Math.ceil(rem / 60);
      $('sleepTimerBadge').textContent = `${m}m`;
      if (rem <= 0) {
        stopBothAudios();
        state.isPlaying = false;
        updatePlayerUI();
        stopSleepTimer(false);
        toast('Waktu habis — Musik dihentikan oleh Sleep Timer.');
      }
    };
    tick();
    state.sleepTimer.intervalId = setInterval(tick, 1000);
    toast(`Sleep Timer disetel: ${mins} menit.`);
  }

  function stopSleepTimer(notify = false) {
    if (state.sleepTimer.intervalId) clearInterval(state.sleepTimer.intervalId);
    state.sleepTimer = { mode: 'off', endsAt: 0, intervalId: null };
    $('sleepTimerBadge').classList.add('hidden');
    $('sleepTimerBtn').classList.remove('active');
    if (notify) toast('Timer tidur dimatikan.');
  }

  function openModal(id) { $(id)?.classList.remove('hidden'); }
  function closeModal(id) { $(id)?.classList.add('hidden'); }

  function setDrawerTab(tab, openDrawer = true) {
    state.drawerTab = tab;
    document.querySelectorAll('.drawer-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.drawer-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
    if (openDrawer) {
      state.drawerOpen = true;
      $('sideDrawer').classList.remove('collapsed');
    }
  }

  // ---------------- INIT & EVENT WIRING ----------------
  function init() {
    $('regionSelect').value = state.region;
    $('fullOnlyToggle').checked = state.fullOnly;
    $('volumeSlider').value = Math.round(state.volume * 100);
    $('autoRadioToggle').checked = state.autoRadio;
    $('eqPresetSelect').value = state.eqPreset;
    if (!state.drawerOpen) $('sideDrawer').classList.add('collapsed');

    applyEqPreset(state.eqPreset, false);
    startVisualizerLoop();

    // Navigation items
    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.view));
    });
    $('navBackBtn').addEventListener('click', () => {
      if (state.navIndex > 0) {
        state.navIndex--;
        const h = state.navHistory[state.navIndex];
        navigate(h.view, h.params, false);
      }
    });
    $('navFwdBtn').addEventListener('click', () => {
      if (state.navIndex < state.navHistory.length - 1) {
        state.navIndex++;
        const h = state.navHistory[state.navIndex];
        navigate(h.view, h.params, false);
      }
    });

    // Mobile Sidebar
    $('openSidebarBtn').addEventListener('click', () => {
      $('sidebar').classList.add('open');
      $('sidebarBackdrop').classList.add('open');
    });
    $('closeSidebarBtn').addEventListener('click', () => {
      $('sidebar').classList.remove('open');
      $('sidebarBackdrop').classList.remove('open');
    });
    $('sidebarBackdrop').addEventListener('click', () => {
      $('sidebar').classList.remove('open');
      $('sidebarBackdrop').classList.remove('open');
    });

    // Full-Only Mode Toggle
    $('fullOnlyToggle').addEventListener('change', (e) => {
      state.fullOnly = e.target.checked;
      localStorage.setItem('vn_full_only', state.fullOnly ? '1' : '0');
      toast(state.fullOnly ? 'Mode Hanya Lagu Full Aktif (tanpa preview 30s)' : 'Semua sumber lagu ditampilkan');
      if (state.view === 'home') renderHomeView();
      else if (state.view === 'explore' && state.viewParams.q) renderExploreView(state.viewParams.q);
    });

    // Region & Refresh
    $('regionSelect').addEventListener('change', (e) => {
      state.region = e.target.value;
      localStorage.setItem('vn_region', state.region);
      state.activeMood = 'all';
      state.moodTracks = null;
      loadHomeFeed(false);
    });
    $('refreshFeedBtn').addEventListener('click', () => {
      toast('Memperbarui chart lagu viral...');
      loadHomeFeed(true);
    });

    // Global Search
    let searchDebounce = null;
    const searchInp = $('globalSearchInput');
    searchInp.addEventListener('input', () => {
      const q = searchInp.value.trim();
      $('clearSearchBtn').classList.toggle('hidden', !q);
      clearTimeout(searchDebounce);
      if (!q) return;
      searchDebounce = setTimeout(() => {
        navigate('explore', { q });
      }, 420);
    });
    searchInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        clearTimeout(searchDebounce);
        const q = searchInp.value.trim();
        if (q) navigate('explore', { q });
      }
    });
    $('clearSearchBtn').addEventListener('click', () => {
      searchInp.value = '';
      $('clearSearchBtn').classList.add('hidden');
      navigate('explore', { q: '' });
    });

    // Side Drawer
    $('toggleDrawerBtn').addEventListener('click', () => {
      state.drawerOpen = !state.drawerOpen;
      $('sideDrawer').classList.toggle('collapsed', !state.drawerOpen);
    });
    $('closeDrawerBtn').addEventListener('click', () => {
      state.drawerOpen = false;
      $('sideDrawer').classList.add('collapsed');
    });
    document.querySelectorAll('.drawer-tab').forEach((b) => {
      b.addEventListener('click', () => setDrawerTab(b.dataset.tab, true));
    });
    $('autoRadioToggle').addEventListener('change', (e) => {
      state.autoRadio = e.target.checked;
      localStorage.setItem('vn_autoradio', state.autoRadio ? '1' : '0');
    });
    $('shuffleQueueBtn').addEventListener('click', () => {
      if (state.queue.length <= state.queueIndex + 2) return toast('Antrean masih sedikit untuk diacak.');
      const head = state.queue.slice(0, state.queueIndex + 1);
      const tail = state.queue.slice(state.queueIndex + 1).sort(() => Math.random() - 0.5);
      state.queue = [...head, ...tail];
      renderQueueDrawer();
      toast('Antrean berikutnya diacak!');
    });
    $('clearQueueBtn').addEventListener('click', () => {
      state.queue = state.currentTrack ? [state.currentTrack] : [];
      state.queueIndex = state.currentTrack ? 0 : -1;
      renderQueueDrawer();
      toast('Antrean berikutnya dikosongkan.');
    });
    $('reloadLyricsBtn').addEventListener('click', () => {
      if (state.currentTrack) loadLyricsForTrack(state.currentTrack, true);
    });
    const runManualLyrics = () => {
      const q = $('manualLyricsInput').value.trim();
      if (q) loadLyricsForTrack(state.currentTrack, true, q);
    };
    $('manualLyricsBtn').addEventListener('click', runManualLyrics);
    $('manualLyricsInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); runManualLyrics(); }
    });

    // Equalizer & FX controls
    $('eqPresetSelect').addEventListener('change', (e) => applyEqPreset(e.target.value, true));
    document.querySelectorAll('.speed-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sp = parseFloat(btn.dataset.speed);
        state.playbackRate = sp;
        getActiveAudio().playbackRate = sp;
        document.querySelectorAll('.speed-pill').forEach((p) => p.classList.toggle('active', p === btn));
      });
    });
    $('boostSlider').addEventListener('input', (e) => {
      const pct = parseInt(e.target.value, 10);
      state.boost = pct / 100;
      $('boostValueLabel').textContent = `${pct}%`;
      if (gainNode) gainNode.gain.value = state.boost;
    });

    // Player transport controls
    $('playPauseBtn').addEventListener('click', togglePlayPause);
    $('fsPlayBtn').addEventListener('click', togglePlayPause);
    $('nextBtn').addEventListener('click', () => playNext(false));
    $('fsNextBtn').addEventListener('click', () => playNext(false));
    $('prevBtn').addEventListener('click', playPrev);
    $('fsPrevBtn').addEventListener('click', playPrev);

    $('shuffleBtn').addEventListener('click', () => {
      state.shuffle = !state.shuffle;
      localStorage.setItem('vn_shuffle', state.shuffle ? '1' : '0');
      updatePlayerUI();
      toast(state.shuffle ? 'Mode Acak (Shuffle) Aktif' : 'Mode Acak Dimatikan');
    });
    $('repeatBtn').addEventListener('click', () => {
      const order = ['off', 'all', 'one'];
      state.repeat = order[(order.indexOf(state.repeat) + 1) % order.length];
      localStorage.setItem('vn_repeat', state.repeat);
      updatePlayerUI();
      const labels = { off: 'Repeat Dimatikan', all: 'Ulangi Semua Antrean', one: 'Ulangi 1 Lagu Terus' };
      toast(labels[state.repeat]);
    });

    $('playerFavBtn').addEventListener('click', () => state.currentTrack && toggleFavorite(state.currentTrack));
    $('playerAddPlBtn').addEventListener('click', () => state.currentTrack && openAddToPlaylistModal(state.currentTrack));

    $('quickLyricsBtn').addEventListener('click', () => setDrawerTab('lyrics', true));
    $('quickEqBtn').addEventListener('click', () => setDrawerTab('eq', true));

    // Volume & Seek
    $('volumeSlider').addEventListener('input', (e) => {
      state.volume = parseInt(e.target.value, 10) / 100;
      state.muted = state.volume === 0;
      getActiveAudio().volume = state.volume;
      localStorage.setItem('vn_volume', String(state.volume));
    });
    $('muteBtn').addEventListener('click', () => {
      state.muted = !state.muted;
      getActiveAudio().volume = state.muted ? 0 : state.volume;
      $('muteBtn').classList.toggle('active', state.muted);
    });

    const seekBar = $('seekBar');
    const fsSeekBar = $('fsSeekBar');
    let isSeeking = false;
    const handleSeekInput = (barEl) => {
      const active = getActiveAudio();
      const pct = parseFloat(barEl.value) / 10;
      $('seekFill').style.width = `${pct}%`;
      if (active.duration) {
        const label = formatTime((pct / 100) * active.duration);
        $('currentTimeLabel').textContent = label;
        $('fsCurrTime').textContent = label;
      }
    };
    const commitSeek = (barEl) => {
      const active = getActiveAudio();
      if (active.duration) {
        active.currentTime = (parseFloat(barEl.value) / 1000) * active.duration;
      }
      isSeeking = false;
    };
    [seekBar, fsSeekBar].forEach((bar) => {
      bar.addEventListener('mousedown', () => { isSeeking = true; });
      bar.addEventListener('touchstart', () => { isSeeking = true; }, { passive: true });
      bar.addEventListener('input', () => handleSeekInput(bar));
      bar.addEventListener('change', () => commitSeek(bar));
      bar.addEventListener('mouseup', () => { isSeeking = false; });
    });

    // Unified HTML5 Audio Events for primary WebAudio + direct fallback elements
    [audioMain, audioFallback].forEach((el) => {
      el.addEventListener('loadedmetadata', () => {
        if (el !== getActiveAudio()) return;
        const dStr = formatTime(el.duration);
        $('totalTimeLabel').textContent = dStr;
        $('fsTotalTime').textContent = dStr;
      });
      el.addEventListener('playing', () => {
        if (el !== getActiveAudio()) return;
        state.isPlaying = true;
        state.isLoadingAudio = false;
        state.consecutiveFailures = 0;
        updatePlayerUI();
      });
      el.addEventListener('pause', () => {
        if (el !== getActiveAudio()) return;
        state.isPlaying = false;
        updatePlayerUI();
      });
      el.addEventListener('waiting', () => {
        if (el !== getActiveAudio()) return;
        state.isLoadingAudio = true;
        updatePlayerUI();
      });
      el.addEventListener('timeupdate', () => {
        if (el !== getActiveAudio()) return;
        if (!isSeeking && el.duration) {
          const pct = (el.currentTime / el.duration) * 100;
          const val = Math.round(pct * 10);
          seekBar.value = val;
          fsSeekBar.value = val;
          $('seekFill').style.width = `${pct}%`;
          const curStr = formatTime(el.currentTime);
          const totStr = formatTime(el.duration);
          $('currentTimeLabel').textContent = curStr;
          $('totalTimeLabel').textContent = totStr;
          $('fsCurrTime').textContent = curStr;
          $('fsTotalTime').textContent = totStr;
        }
        syncLyricsHighlight(el.currentTime);
      });
      el.addEventListener('ended', () => {
        if (el !== getActiveAudio()) return;
        playNext(true);
      });
      el.addEventListener('error', () => {
        if (el !== getActiveAudio()) return;
        if (state.currentTrack) handleAudioFailure();
      });
    });

    // Periodic 10-second listening stats update
    setInterval(() => {
      const active = getActiveAudio();
      if (!active.paused && !active.ended && state.currentTrack) {
        state.listenedAccumulator += 10;
        if (state.listenedAccumulator >= 20) {
          const secs = state.listenedAccumulator;
          state.listenedAccumulator = 0;
          apiPost('record_play', { seconds: secs }).then((r) => {
            if (r.ok && r.today_stats) {
              state.todayStats = r.today_stats;
              updateSidebarLibraryUI();
            }
          }).catch(() => { });
        }
      }
    }, 10000);

    // Fullscreen Player & Extras
    const openFs = () => $('fullscreenPlayer').classList.remove('hidden');
    const closeFs = () => $('fullscreenPlayer').classList.add('hidden');
    $('openFullscreenBtn').addEventListener('click', openFs);
    $('fullscreenBtn2').addEventListener('click', openFs);
    $('closeFullscreenBtn').addEventListener('click', closeFs);
    $('fsShareBtn').addEventListener('click', async () => {
      const t = state.currentTrack;
      if (!t) return;
      const shareText = `🎧 Lagi dengerin "${t.title}" - ${t.artist} di Spotifuck!`;
      try {
        await navigator.clipboard.writeText(shareText);
        toast('Info lagu disalin ke clipboard!');
      } catch (e) {
        toast(shareText);
      }
    });
    $('fsSearchVideoBtn').addEventListener('click', () => {
      const t = state.currentTrack;
      if (!t) return;
      const url = `https://music.youtube.com/search?q=${encodeURIComponent(`${t.title} ${t.artist}`)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    });

    // Modals
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-overlay').forEach((ov) => {
      ov.addEventListener('click', (e) => {
        if (e.target === ov) ov.classList.add('hidden');
      });
    });

    $('openCreatePlaylistBtn').addEventListener('click', () => openModal('createPlaylistModal'));
    $('quickNewPlFromAdd').addEventListener('click', () => {
      closeModal('addToPlaylistModal');
      openModal('createPlaylistModal');
    });
    $('createPlaylistForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('newPlName').value.trim();
      if (!name) return;
      const res = await apiPost('create_playlist', {
        name,
        description: $('newPlDesc').value.trim(),
        emoji: $('newPlEmoji').value,
        accent: $('newPlAccent').value,
      });
      if (res.ok) {
        toast(`Playlist "${name}" berhasil dibuat!`);
        $('createPlaylistForm').reset();
        closeModal('createPlaylistModal');
        await loadLibrary();
        if (state.pendingPlaylistTrack) {
          await apiPost('add_to_playlist', { playlist_id: res.playlist.id, track: state.pendingPlaylistTrack });
          state.pendingPlaylistTrack = null;
          await loadLibrary();
        }
        navigate('playlist', { id: res.playlist.id });
      }
    });

    $('editPlaylistForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const plId = parseInt($('editPlId').value, 10);
      const name = $('editPlName').value.trim();
      if (!plId || !name) return;
      const res = await apiPost('rename_playlist', {
        playlist_id: plId,
        name,
        description: $('editPlDesc').value.trim(),
        emoji: $('editPlEmoji').value,
        accent: $('editPlAccent').value,
      });
      if (res.ok) {
        toast('Playlist berhasil diperbarui!');
        closeModal('editPlaylistModal');
        await loadLibrary();
        renderPlaylistDetailView(plId);
      }
    });

    // Sleep Timer
    $('sleepTimerBtn').addEventListener('click', () => openModal('sleepTimerModal'));
    document.querySelectorAll('.timer-opt[data-mins]').forEach((btn) => {
      btn.addEventListener('click', () => {
        startSleepTimer(btn.dataset.mins);
        closeModal('sleepTimerModal');
      });
    });

    // Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const active = getActiveAudio();
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === '/') {
        e.preventDefault();
        searchInp.focus();
      } else if (e.key === 'ArrowRight' && active.duration) {
        active.currentTime = Math.min(active.duration, active.currentTime + 5);
      } else if (e.key === 'ArrowLeft' && active.duration) {
        active.currentTime = Math.max(0, active.currentTime - 5);
      } else if (e.key.toLowerCase() === 'n') {
        playNext(false);
      } else if (e.key.toLowerCase() === 'p') {
        playPrev();
      } else if (e.key.toLowerCase() === 'm') {
        $('muteBtn').click();
      } else if (e.key.toLowerCase() === 'l' && state.currentTrack) {
        toggleFavorite(state.currentTrack);
      } else if (e.key.toLowerCase() === 'f') {
        $('fullscreenPlayer').classList.toggle('hidden');
      } else if (e.key === 'Escape') {
        closeFs();
      }
    });

    // Boot
    state.navHistory = [{ view: 'home', params: {} }];
    state.navIndex = 0;
    loadLibrary();
    loadHomeFeed(false);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
