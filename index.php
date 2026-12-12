<!DOCTYPE html>
<html lang="id">

<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Spotifuck — Musik Viral Harian &amp; Streaming Lengkap</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link
    href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@600;700&display=swap"
    rel="stylesheet" />
  <link rel="stylesheet" href="assets/css/style.css?v=4" />
</head>

<body>
  <!-- Dynamic ambient background aura -->
  <div class="ambient-bg" id="ambientBg"></div>

  <div class="app-shell">
    <!-- Mobile Sidebar Backdrop -->
    <div class="sidebar-backdrop" id="sidebarBackdrop"></div>

    <!-- LEFT SIDEBAR -->
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        <div class="brand-logo">
          <span class="wave-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        </div>
        <div class="brand-text">
          <strong>Spotifuck</strong>
          <small>Musik Viral Harian</small>
        </div>
        <button class="icon-btn mobile-only" id="closeSidebarBtn" title="Tutup Menu" aria-label="Tutup Menu">✕</button>
      </div>

      <nav class="nav-scroll">
        <div class="nav-group">
          <div class="nav-label">Temukan</div>
          <button class="nav-item active" data-view="home">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path
                d="M12 2c1.5 3.5 5 5.5 5 10a5 5 0 1 1-10 0c0-2.2.9-4.1 2-5.5.4 1.6 1.5 2.5 2.5 2.5C11 7 11.2 4.3 12 2z" />
            </svg>
            <span>Beranda Viral</span>
          </button>
          <button class="nav-item" data-view="explore">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <span>Jelajah &amp; Cari</span>
          </button>
          <button class="nav-item" data-view="full">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            <span>Lagu Full Track</span>
            <span class="nav-pill">FULL</span>
          </button>
        </div>

        <div class="nav-group">
          <div class="nav-label">Koleksi Saya</div>
          <button class="nav-item" data-view="favorites">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path
                d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
            </svg>
            <span>Favorit Saya</span>
            <span class="nav-count" id="favCountBadge">0</span>
          </button>
          <button class="nav-item" data-view="history">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M12 7v5l4 2" />
            </svg>
            <span>Riwayat Putar</span>
          </button>
          <button class="nav-item" data-view="upload">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" x2="12" y1="3" y2="15" />
            </svg>
            <span>Upload MP3 Lokal</span>
          </button>
        </div>

        <div class="nav-group">
          <div class="nav-label-row">
            <span class="nav-label">Playlist Saya</span>
            <button class="mini-add-btn" id="openCreatePlaylistBtn" title="Buat Playlist Baru">+</button>
          </div>
          <div id="sidebarPlaylists" class="playlist-nav-list"></div>
        </div>
      </nav>

      <div class="sidebar-footer">
        <div class="daily-pulse-card">
          <div class="pulse-title">
            <span class="live-dot"></span> Statistik Hari Ini
          </div>
          <div class="pulse-metrics">
            <span><strong id="statPlaysToday">0</strong> Lagu</span>
            <span>·</span>
            <span><strong id="statMinsToday">0</strong> Menit</span>
          </div>
        </div>
      </div>
    </aside>

    <!-- MAIN CONTENT WORKSPACE -->
    <div class="workspace">
      <header class="topbar">
        <div class="topbar-left">
          <button class="icon-btn mobile-only" id="openSidebarBtn" title="Buka Menu" aria-label="Buka Menu">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <div class="nav-arrows">
            <button class="icon-btn" id="navBackBtn" title="Kembali" disabled>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <button class="icon-btn" id="navFwdBtn" title="Maju" disabled>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </div>

          <div class="search-box">
            <svg class="search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input type="text" id="globalSearchInput" placeholder="Cari lagu viral, artis, galau, DJ TikTok..."
              autocomplete="off" />
            <button class="clear-search hidden" id="clearSearchBtn" title="Hapus pencarian">✕</button>
            <kbd class="kbd-hint">/</kbd>
          </div>
        </div>

        <div class="topbar-right">
          <label class="switch-row" title="Tampilkan dan putar hanya lagu durasi penuh (tanpa preview 30 detik)"
            style="background:rgba(255,255,255,0.055);padding:6px 10px;border-radius:10px;border:1px solid var(--border)">
            <input type="checkbox" id="fullOnlyToggle" />
            <span class="switch-ui"></span>
            <span class="hide-sm">Hanya Full</span>
          </label>
          <div class="region-select-wrap" title="Pilih Negara Chart Viral">
            <select id="regionSelect" class="region-select" aria-label="Pilih Wilayah Chart">
              <option value="id">🇮🇩 Chart Indonesia</option>
              <option value="us">🌍 Chart Global / US</option>
              <option value="kr">🇰🇷 Chart Korea</option>
              <option value="jp">🇯🇵 Chart Jepang</option>
              <option value="gb">🇬🇧 Chart UK</option>
            </select>
          </div>
          <button class="btn-glass" id="refreshFeedBtn" title="Perbarui Daftar Lagu Viral">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            <span class="hide-sm">Perbarui</span>
          </button>
          <button class="btn-glass" id="toggleDrawerBtn" title="Buka Panel Antrean, Lirik &amp; Equalizer">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M4 6h16M4 12h10M4 18h7" />
              <circle cx="18" cy="16" r="3" />
            </svg>
            <span class="hide-sm">Panel Audio</span>
          </button>
        </div>
      </header>

      <!-- MAIN + RIGHT DRAWER WRAPPER -->
      <div class="stage-wrap">
        <main class="main-stage" id="mainStage">
          <!-- Dynamic views injected cleanly by JS -->
          <div class="loading-stage" id="initialLoader">
            <div class="spinner"></div>
            <p>Memuat daftar lagu viral hari ini...</p>
          </div>
        </main>

        <!-- RIGHT SIDE DRAWER (Queue / Synced Lyrics / 10-Band EQ) -->
        <aside class="side-drawer" id="sideDrawer">
          <div class="drawer-tabs">
            <button class="drawer-tab active" data-tab="queue">Antrean</button>
            <button class="drawer-tab" data-tab="lyrics">Lirik</button>
            <button class="drawer-tab" data-tab="eq">Equalizer</button>
            <button class="icon-btn drawer-close" id="closeDrawerBtn" title="Tutup Panel">✕</button>
          </div>

          <!-- TAB: QUEUE -->
          <div class="drawer-panel active" id="tab-queue">
            <div class="drawer-toolbar">
              <label class="switch-row" title="Otomatis memutar lagu viral berikutnya jika antrean habis">
                <input type="checkbox" id="autoRadioToggle" checked />
                <span class="switch-ui"></span>
                <span>Auto-Radio Viral</span>
              </label>
              <div style="display:flex;gap:10px;align-items:center">
                <button class="text-btn" id="shuffleQueueBtn" title="Acak Antrean Berikutnya">Acak</button>
                <button class="text-btn" id="clearQueueBtn">Kosongkan</button>
              </div>
            </div>
            <div class="queue-section-label">Sedang Diputar</div>
            <div id="nowPlayingQueueCard" class="queue-now-empty">Belum ada lagu diputar</div>
            <div class="queue-section-label">Berikutnya (<span id="queueCountLabel">0</span>)</div>
            <div id="queueList" class="queue-list"></div>
          </div>

          <!-- TAB: LYRICS -->
          <div class="drawer-panel" id="tab-lyrics">
            <div class="lyrics-header">
              <div>
                <div class="lyrics-song-title" id="lyricsTitle">Pilih lagu terlebih dahulu</div>
                <div class="lyrics-song-artist" id="lyricsArtist">Lirik tersinkronisasi otomatis muncul di sini</div>
              </div>
              <button class="icon-btn" id="reloadLyricsBtn" title="Cari Ulang Lirik">↻</button>
            </div>
            <div class="lyrics-search-row">
              <input type="text" id="manualLyricsInput" placeholder="Cari lirik manual (judul / artis)..." />
              <button class="btn-glass btn-sm" id="manualLyricsBtn" type="button">Cari</button>
            </div>
            <div class="lyrics-body" id="lyricsContainer">
              <div class="empty-mini">Putar lagu untuk menampilkan lirik karaoke otomatis. Klik baris lirik untuk
                melompat ke bagian lagu tersebut.</div>
            </div>
          </div>

          <!-- TAB: EQUALIZER & VISUALIZER -->
          <div class="drawer-panel" id="tab-eq">
            <div class="visualizer-box">
              <canvas id="eqVisualizerCanvas" width="300" height="86"></canvas>
            </div>
            <div class="eq-presets-row">
              <label for="eqPresetSelect">Preset Audio:</label>
              <select id="eqPresetSelect" class="eq-select">
                <option value="flat">Flat (Normal)</option>
                <option value="bass">Bass Boost Mantap</option>
                <option value="pop">Pop Viral Cerah</option>
                <option value="vocal">Vokal Jernih</option>
                <option value="club">Club / Jedag Jedug</option>
                <option value="lofi">Lo-Fi Hangat</option>
                <option value="acoustic">Akustik Natural</option>
              </select>
            </div>
            <div class="eq-sliders-grid" id="eqSlidersGrid"></div>
            <div class="eq-extras">
              <div class="eq-extra-row">
                <span>Kecepatan Putar</span>
                <div class="speed-pills" id="speedPills">
                  <button class="speed-pill" data-speed="0.75">0.75x</button>
                  <button class="speed-pill active" data-speed="1">1x</button>
                  <button class="speed-pill" data-speed="1.25">1.25x</button>
                  <button class="speed-pill" data-speed="1.5">1.5x</button>
                </div>
              </div>
              <div class="eq-extra-row">
                <span>Boost Volume (<strong id="boostValueLabel">100%</strong>)</span>
                <input type="range" id="boostSlider" min="50" max="150" value="100" />
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  </div>

  <!-- PERSISTENT BOTTOM MUSIC PLAYER -->
  <footer class="player-bar" id="playerBar">
    <!-- Top thin progress bar for mobile + desktop interactive scrubbing -->
    <div class="player-progress-row">
      <span class="time-label" id="currentTimeLabel">0:00</span>
      <div class="seek-wrap" id="seekWrap">
        <input type="range" id="seekBar" min="0" max="1000" value="0" aria-label="Posisi Lagu" />
        <div class="seek-fill" id="seekFill"></div>
      </div>
      <span class="time-label" id="totalTimeLabel">0:00</span>
    </div>

    <div class="player-controls-row">
      <!-- Track Meta -->
      <div class="player-track">
        <div class="player-cover-wrap" id="openFullscreenBtn" title="Buka Mode Fullscreen">
          <img id="playerCover" src="" alt="" class="hidden" />
          <div id="playerCoverFallback" class="cover-fallback">🎵</div>
          <span class="expand-hint">⤢</span>
        </div>
        <div class="player-meta">
          <div class="player-title-row">
            <span class="player-title" id="playerTitle">Siap Memutar Musik Viral</span>
            <span class="source-chip hidden" id="playerSourceChip"></span>
          </div>
          <div class="player-artist" id="playerArtist">Pilih lagu dari chart atau cari lagu favoritmu</div>
        </div>
        <button class="icon-btn fav-btn" id="playerFavBtn" title="Simpan ke Favorit" disabled>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path
              d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
          </svg>
        </button>
        <button class="icon-btn hide-sm" id="playerAddPlBtn" title="Tambah ke Playlist" disabled>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>

      <!-- Center Playback Controls -->
      <div class="player-center">
        <button class="icon-btn ctrl-sub" id="shuffleBtn" title="Acak Antrean (Shuffle)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="16 3 21 3 21 8" />
            <line x1="4" y1="20" x2="21" y2="3" />
            <polyline points="21 16 21 21 16 21" />
            <line x1="15" y1="15" x2="21" y2="21" />
            <line x1="4" y1="4" x2="9" y2="9" />
          </svg>
        </button>
        <button class="icon-btn ctrl-nav" id="prevBtn" title="Lagu Sebelumnya (P)">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
          </svg>
        </button>
        <button class="play-main-btn" id="playPauseBtn" title="Putar / Jeda (Spasi)">
          <svg class="ico-play" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5v14l11-7z" />
          </svg>
          <svg class="ico-pause hidden" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
          </svg>
          <span class="btn-spinner hidden" id="audioLoadingSpinner"></span>
        </button>
        <button class="icon-btn ctrl-nav" id="nextBtn" title="Lagu Berikutnya (N)">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
          </svg>
        </button>
        <button class="icon-btn ctrl-sub" id="repeatBtn" title="Mode Ulangi (Repeat)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="17 1 21 5 17 9" />
            <path d="M3 11V9a4 4 0 0 1 4-4h14" />
            <polyline points="7 23 3 19 7 15" />
            <path d="M21 13v2a4 4 0 0 1-4 4H3" />
          </svg>
          <span class="repeat-one-dot hidden" id="repeatOneDot">1</span>
        </button>
      </div>

      <!-- Right Utilities -->
      <div class="player-right">
        <canvas id="miniBarCanvas" class="mini-viz hide-md" width="54" height="24"></canvas>
        <button class="icon-btn timer-btn" id="sleepTimerBtn" title="Timer Tidur">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
          </svg>
          <span class="timer-badge hidden" id="sleepTimerBadge"></span>
        </button>
        <button class="icon-btn hide-sm" id="quickLyricsBtn" title="Tampilkan Lirik">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
        </button>
        <button class="icon-btn hide-sm" id="quickEqBtn" title="Equalizer &amp; Visualizer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="4" y1="21" x2="4" y2="14" />
            <line x1="4" y1="10" x2="4" y2="3" />
            <line x1="12" y1="21" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12" y2="3" />
            <line x1="20" y1="21" x2="20" y2="16" />
            <line x1="20" y1="12" x2="20" y2="3" />
            <line x1="1" y1="14" x2="7" y2="14" />
            <line x1="9" y1="8" x2="15" y2="8" />
            <line x1="17" y1="16" x2="23" y2="16" />
          </svg>
        </button>
        <div class="volume-wrap hide-sm">
          <button class="icon-btn" id="muteBtn" title="Bisu / Suara (M)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          </button>
          <input type="range" id="volumeSlider" min="0" max="100" value="85" aria-label="Volume" />
        </div>
        <button class="icon-btn" id="fullscreenBtn2" title="Mode Layar Penuh (F)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="15 3 21 3 21 9" />
            <polyline points="9 21 3 21 3 15" />
            <line x1="21" y1="3" x2="14" y2="10" />
            <line x1="3" y1="21" x2="10" y2="14" />
          </svg>
        </button>
      </div>
    </div>
  </footer>

  <!-- FULLSCREEN NOW PLAYING OVERLAY -->
  <div class="fullscreen-player hidden" id="fullscreenPlayer">
    <div class="fs-backdrop" id="fsBackdrop"></div>
    <div class="fs-inner">
      <div class="fs-topbar">
        <div class="fs-pill">SEDANG DIPUTAR · SPOTIFUCK STUDIO</div>
        <button class="icon-btn fs-close" id="closeFullscreenBtn" title="Tutup Layar Penuh">✕</button>
      </div>
      <div class="fs-grid">
        <div class="fs-left">
          <div class="fs-art-wrap">
            <img id="fsCover" src="" alt="" class="hidden" />
            <div id="fsCoverFallback" class="fs-cover-fallback">🎵</div>
          </div>
          <div class="fs-info">
            <h2 id="fsTitle">Judul Lagu</h2>
            <p id="fsArtist">Nama Artis</p>
          </div>
          <canvas id="fsVisualizerCanvas" width="480" height="84"></canvas>
          <div class="fs-seek-row">
            <span class="time-label" id="fsCurrTime">0:00</span>
            <input type="range" id="fsSeekBar" min="0" max="1000" value="0" aria-label="Posisi Lagu Layar Penuh" />
            <span class="time-label" id="fsTotalTime">0:00</span>
          </div>
          <div class="fs-controls">
            <button class="icon-btn" id="fsPrevBtn" title="Sebelumnya">⏮</button>
            <button class="play-main-btn lg" id="fsPlayBtn" title="Putar / Jeda">▶</button>
            <button class="icon-btn" id="fsNextBtn" title="Berikutnya">⏭</button>
          </div>
          <div class="fs-extra-actions">
            <button class="btn-glass" id="fsShareBtn">🔗 Salin Info Lagu</button>
            <button class="btn-glass" id="fsSearchVideoBtn">🎬 Tonton MV / Full di YouTube</button>
          </div>
        </div>
        <div class="fs-right">
          <div class="fs-lyrics-head">Lirik Tersinkronisasi</div>
          <div class="fs-lyrics-box" id="fsLyricsContainer"></div>
        </div>
      </div>
    </div>
  </div>

  <!-- MODAL: CREATE PLAYLIST -->
  <div class="modal-overlay hidden" id="createPlaylistModal">
    <div class="modal-card">
      <div class="modal-head">
        <h3>Buat Playlist Baru</h3>
        <button class="icon-btn modal-close" data-close-modal="createPlaylistModal">✕</button>
      </div>
      <form id="createPlaylistForm" class="modal-form">
        <label>
          <span>Nama Playlist</span>
          <input type="text" id="newPlName" required maxlength="120"
            placeholder="Misal: Lagu Jalan Sore, Galau 2026..." />
        </label>
        <label>
          <span>Deskripsi Singkat</span>
          <input type="text" id="newPlDesc" maxlength="200" placeholder="Opsional: suasana atau tema playlist..." />
        </label>
        <div class="form-row-2">
          <label>
            <span>Ikon Emoji</span>
            <select id="newPlEmoji">
              <option value="🔥">🔥 Viral</option>
              <option value="🎵">🎵 Musik</option>
              <option value="🌙">🌙 Malam</option>
              <option value="☀️">☀️ Pagi</option>
              <option value="💔">💔 Galau</option>
              <option value="🎧">🎧 Fokus</option>
              <option value="🚗">🚗 Jalan</option>
              <option value="⚡">⚡ Enerjik</option>
            </select>
          </label>
          <label>
            <span>Warna Aksen</span>
            <input type="color" id="newPlAccent" value="#ff3d71" />
          </label>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-glass" data-close-modal="createPlaylistModal">Batal</button>
          <button type="submit" class="btn-primary">Simpan Playlist</button>
        </div>
      </form>
    </div>
  </div>

  <!-- MODAL: ADD TO PLAYLIST -->
  <div class="modal-overlay hidden" id="addToPlaylistModal">
    <div class="modal-card">
      <div class="modal-head">
        <h3>Tambah ke Playlist</h3>
        <button class="icon-btn modal-close" data-close-modal="addToPlaylistModal">✕</button>
      </div>
      <div class="modal-track-preview" id="addPlTrackPreview"></div>
      <div id="addPlList" class="add-pl-list"></div>
      <div class="modal-actions">
        <button type="button" class="btn-glass" id="quickNewPlFromAdd">+ Buat Playlist Baru</button>
      </div>
    </div>
  </div>

  <!-- MODAL: SLEEP TIMER -->
  <div class="modal-overlay hidden" id="sleepTimerModal">
    <div class="modal-card modal-sm">
      <div class="modal-head">
        <h3>Timer Tidur (Sleep Timer)</h3>
        <button class="icon-btn modal-close" data-close-modal="sleepTimerModal">✕</button>
      </div>
      <p class="modal-sub">Musik akan berhenti otomatis saat waktu habis.</p>
      <div class="timer-options-grid">
        <button class="timer-opt" data-mins="5">5 Menit</button>
        <button class="timer-opt" data-mins="15">15 Menit</button>
        <button class="timer-opt" data-mins="30">30 Menit</button>
        <button class="timer-opt" data-mins="45">45 Menit</button>
        <button class="timer-opt" data-mins="60">60 Menit</button>
        <button class="timer-opt" data-mins="end">Akhir Lagu Ini</button>
        <button class="timer-opt danger" data-mins="0">Matikan Timer</button>
      </div>
    </div>
  </div>

  <!-- MODAL: EDIT PLAYLIST -->
  <div class="modal-overlay hidden" id="editPlaylistModal">
    <div class="modal-card">
      <div class="modal-head">
        <h3>Edit Playlist</h3>
        <button class="icon-btn modal-close" data-close-modal="editPlaylistModal">✕</button>
      </div>
      <form id="editPlaylistForm" class="modal-form">
        <input type="hidden" id="editPlId" />
        <label>
          <span>Nama Playlist</span>
          <input type="text" id="editPlName" required maxlength="120" />
        </label>
        <label>
          <span>Deskripsi Singkat</span>
          <input type="text" id="editPlDesc" maxlength="200" />
        </label>
        <div class="form-row-2">
          <label>
            <span>Ikon Emoji</span>
            <select id="editPlEmoji">
              <option value="🔥">🔥 Viral</option>
              <option value="🎵">🎵 Musik</option>
              <option value="🌙">🌙 Malam</option>
              <option value="☀️">☀️ Pagi</option>
              <option value="💔">💔 Galau</option>
              <option value="🎧">🎧 Fokus</option>
              <option value="🚗">🚗 Jalan</option>
              <option value="⚡">⚡ Enerjik</option>
            </select>
          </label>
          <label>
            <span>Warna Aksen</span>
            <input type="color" id="editPlAccent" value="#ff3d71" />
          </label>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-glass" data-close-modal="editPlaylistModal">Batal</button>
          <button type="submit" class="btn-primary">Simpan Perubahan</button>
        </div>
      </form>
    </div>
  </div>

  <!-- TOAST NOTIFICATION STACK -->
  <div class="toast-stack" id="toastStack"></div>

  <!-- HIDDEN HTML5 AUDIO ENGINES (WebAudio-enabled + Direct CORS Fallback) -->
  <audio id="audioEngine" preload="auto" crossorigin="anonymous"></audio>
  <audio id="audioFallback" preload="auto"></audio>

  <script src="assets/js/app.js?v=4"></script>
</body>

</html>