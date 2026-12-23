// --- Window controls (Tauri v2) ---
const winControls = document.querySelector('.win-controls');
const tauriInvoke = window.__TAURI__?.core?.invoke;
if (tauriInvoke) {
  document.getElementById('winMin').addEventListener('click', () => tauriInvoke('win_minimize'));
  document.getElementById('winMax').addEventListener('click', () => tauriInvoke('win_toggle_maximize'));
  document.getElementById('winClose').addEventListener('click', () => tauriInvoke('win_close'));
  document.querySelector('.titlebar-drag').addEventListener('mousedown', (e) => {
    if (e.buttons === 1) {
      if (e.detail === 2) tauriInvoke('win_toggle_maximize');
      else tauriInvoke('win_start_dragging');
    }
  });
} else {
  winControls.classList.add('hidden');
}

// Authentic macOS traffic-light focus/blur state
window.addEventListener('blur', () => document.body.classList.add('win-unfocused'));
window.addEventListener('focus', () => document.body.classList.remove('win-unfocused'));

// --- DOM refs (Dual-Deck Gapless Audio A/B) ---
const audioA = document.getElementById('audio');
const audioB = document.getElementById('audioB');
let audio = audioA;
const toast = document.getElementById('toast');
const toastIco = document.getElementById('toastIco');
const toastText = document.getElementById('toastText');
const coverFileInput = document.getElementById('coverFileInput');
const appShell = document.getElementById('appShell');
const workspaceEl = document.querySelector('.workspace');
const viewport = document.getElementById('viewport');
const railEl = document.getElementById('railEl');
const railPill = document.getElementById('railPill');
const railBottomEl = document.querySelector('.rail-bottom');

const views = {
  web: document.getElementById('viewWeb'),
  home: document.getElementById('viewHome'),
  search: document.getElementById('viewSearch'),
  collection: document.getElementById('viewCollection'),
  playlist: document.getElementById('viewPlaylist'),
  album: document.getElementById('viewAlbum'),
  settings: document.getElementById('viewSettings'),
  artist: document.getElementById('viewArtist')
};
const railBtns = document.querySelectorAll('.rail-btn');
const logoBtn = document.getElementById('logoBtn');

// Left Rail Playlists Dock
const railPlaylistsWrap = document.getElementById('railPlaylistsWrap');
const railPlPrimary = document.getElementById('railPlPrimary');
const railPlDrawer = document.getElementById('railPlDrawer');
const railPlList = document.getElementById('railPlList');
const railPlAddBtn = document.getElementById('railPlAddBtn');
const railPlToggle = document.getElementById('railPlToggle');
const railPlChevron = document.getElementById('railPlChevron');
const railPlPlus = document.getElementById('railPlPlus');

// WEB Vinyl + Lyrics Studio + Zen Eye
const webDeckLayout = document.getElementById('webDeckLayout');
const vinylStage = document.getElementById('vinylStage');
const webZenBtn = document.getElementById('webZenBtn');
const webZenEyeOpen = document.getElementById('webZenEyeOpen');
const webZenEyeClosed = document.getElementById('webZenEyeClosed');
const lyricsToolsBar = document.getElementById('lyricsToolsBar');
const webLyricsTrBtn = document.getElementById('webLyricsTrBtn');
const webShareCardBtn = document.getElementById('webShareCardBtn');
const swapBadge = document.getElementById('swapBadge');
const colHeroTitle = document.getElementById('colHeroTitle');

// Home Smart Auto-Mixes, Fresh Releases & Personal Shelves
const homeSmartWrap = document.getElementById('homeSmartWrap');
const homeSmartMixesRow = document.getElementById('homeSmartMixesRow');
const homeFreshWrap = document.getElementById('homeFreshWrap');
const homeFreshRow = document.getElementById('homeFreshRow');
const homeBecauseWrap = document.getElementById('homeBecauseWrap');
const homeNewArtistsWrap = document.getElementById('homeNewArtistsWrap');
const homeNewArtistsRow = document.getElementById('homeNewArtistsRow');

// Home
const wavePlayBtn = document.getElementById('wavePlayBtn');
const wavePlayIcon = document.getElementById('wavePlayIcon');
const homeArtistsRow = document.getElementById('homeArtistsRow');
const homeCardsRow = document.getElementById('homeCardsRow');
const homeTracksList = document.getElementById('homeTracksList');

// Search
const searchForm = document.getElementById('searchForm');
const searchInput = document.getElementById('searchInput');
const searchClear = document.getElementById('searchClear');
const urlDetectBadge = document.getElementById('urlDetectBadge');
const srcBtns = document.querySelectorAll('.src-btn');
const searchEmpty = document.getElementById('searchEmpty');
const recentSearchesWrap = document.getElementById('recentSearchesWrap');
const recentChips = document.getElementById('recentChips');
const searchTopSplit = document.getElementById('searchTopSplit');
const topResultCard = document.getElementById('topResultCard');
const searchTopTracks = document.getElementById('searchTopTracks');
const searchArtistsWrap = document.getElementById('searchArtistsWrap');
const searchArtistsRow = document.getElementById('searchArtistsRow');
const searchTracksWrap = document.getElementById('searchTracksWrap');
const searchTracksTitle = document.getElementById('searchTracksTitle');
const searchTracksList = document.getElementById('searchTracksList');

// Collection (Tracks + Artists + Playlists + History + Offline + Local)
const colTabs = document.querySelectorAll('#colTabs .seg-btn');
const colPanes = {
  tracks: document.getElementById('colPaneTracks'),
  artists: document.getElementById('colPaneArtists'),
  playlists: document.getElementById('colPanePlaylists'),
  history: document.getElementById('colPaneHistory'),
  offline: document.getElementById('colPaneOffline'),
  local: document.getElementById('colPaneLocal')
};
const historyTracksList = document.getElementById('historyTracksList');
const historyEmpty = document.getElementById('historyEmpty');
const offlineTracksList = document.getElementById('offlineTracksList');
const offlineEmpty = document.getElementById('offlineEmpty');
const localFolderInput = document.getElementById('localFolderInput');
const localAddFolderBtn = document.getElementById('localAddFolderBtn');
const localUploadBtn = document.getElementById('localUploadBtn');
const localAudioInput = document.getElementById('localAudioInput');
const localFoldersChips = document.getElementById('localFoldersChips');
const localTracksList = document.getElementById('localTracksList');
const localEmpty = document.getElementById('localEmpty');
const profileFileInput = document.getElementById('profileFileInput');
const trackCtxMenu = document.getElementById('trackCtxMenu');
const colFilterWrap = document.getElementById('colFilterWrap');
const colFilterInput = document.getElementById('colFilterInput');
const likedTracksList = document.getElementById('likedTracksList');
const likedEmpty = document.getElementById('likedEmpty');
const likedArtistsGrid = document.getElementById('likedArtistsGrid');
const likedArtistsEmpty = document.getElementById('likedArtistsEmpty');
const playlistsGrid = document.getElementById('playlistsGrid');
const colMeta = document.getElementById('colMeta');
const colPlayAll = document.getElementById('colPlayAll');

// Playlist View + Modal + Popover
const plBackBtn = document.getElementById('plBackBtn');
const plCoverWrap = document.getElementById('plCoverWrap');
const plTitle = document.getElementById('plTitle');
const plTitleInput = document.getElementById('plTitleInput');
const plMeta = document.getElementById('plMeta');
const plPlayAll = document.getElementById('plPlayAll');
const plShuffleBtn = document.getElementById('plShuffleBtn');
const plSilkBtn = document.getElementById('plSilkBtn');
const plMoreBtn = document.getElementById('plMoreBtn');
const plMoreMenu = document.getElementById('plMoreMenu');
const plImportWebplBtn = document.getElementById('plImportWebplBtn');
const plImportWebplInput = document.getElementById('plImportWebplInput');
const plCleanModal = document.getElementById('plCleanModal');
const plCleanCloseBtn = document.getElementById('plCleanCloseBtn');
const plCleanApplyBtn = document.getElementById('plCleanApplyBtn');
const plCleanBody = document.getElementById('plCleanBody');
const wrappedOpenBtn = document.getElementById('wrappedOpenBtn');
const wrappedModal = document.getElementById('wrappedModal');
const wrappedCloseBtn = document.getElementById('wrappedCloseBtn');
const wrappedRangeSeg = document.getElementById('wrappedRangeSeg');
const wrappedSub = document.getElementById('wrappedSub');
const wrappedBody = document.getElementById('wrappedBody');
const lyricCardModal = document.getElementById('lyricCardModal');
const lyricCardCloseBtn = document.getElementById('lyricCardCloseBtn');
const lyricCardCanvas = document.getElementById('lyricCardCanvas');
const lcLinesList = document.getElementById('lcLinesList');
const lcCopyBtn = document.getElementById('lcCopyBtn');
const lcDownloadBtn = document.getElementById('lcDownloadBtn');
const playlistTracksList = document.getElementById('playlistTracksList');
const playlistEmpty = document.getElementById('playlistEmpty');

const addToPlMenu = document.getElementById('addToPlMenu');
const playlistModal = document.getElementById('playlistModal');
const playlistModalForm = document.getElementById('playlistModalForm');
const plModalTabs = document.getElementById('plModalTabs');
const plModalPaneCreate = document.getElementById('plModalPaneCreate');
const plModalPaneImport = document.getElementById('plModalPaneImport');
const playlistNameInput = document.getElementById('playlistNameInput');
const playlistImportUrl = document.getElementById('playlistImportUrl');
const plImportBrandIco = document.getElementById('plImportBrandIco');
const plImportHint = document.getElementById('plImportHint');
const playlistModalCancel = document.getElementById('playlistModalCancel');
const plModalSubmitBtn = document.getElementById('plModalSubmitBtn');
const plModalSubmitIco = document.getElementById('plModalSubmitIco');
const plModalSpinner = document.getElementById('plModalSpinner');

// Flow Web Overlay + Dock Trigger
const dockFlowWebBtn = document.getElementById('dockFlowWebBtn');
const flowWebOverlay = document.getElementById('flowWebOverlay');
const flowWebCloseBtn = document.getElementById('flowWebCloseBtn');
const flowWebModeSeg = document.getElementById('flowWebModeSeg');
const flowMoodSeg = document.getElementById('flowMoodSeg');
const flowLangSeg = document.getElementById('flowLangSeg');
const fwSeedPill = document.getElementById('fwSeedPill');
const fwSeedText = document.getElementById('fwSeedText');
const fwSeedClearBtn = document.getElementById('fwSeedClearBtn');
const flowWebRefreshBtn = document.getElementById('flowWebRefreshBtn');
const flowWebStage = document.getElementById('flowWebStage');
const flowWebCanvas = document.getElementById('flowWebCanvas');
const flowWebNodes = document.getElementById('flowWebNodes');
const flowWebHoverPill = document.getElementById('flowWebHoverPill');
const flowWebHoverTag = document.getElementById('flowWebHoverTag');
const flowWebHoverTitle = document.getElementById('flowWebHoverTitle');
const flowWebHoverArtist = document.getElementById('flowWebHoverArtist');
const flowWebHoverReason = document.getElementById('flowWebHoverReason');

// Settings
const prefTabs = document.querySelectorAll('.prefs-tab');
const prefPanes = {
  bg: document.getElementById('prefTabBg'),
  frame: document.getElementById('prefTabFrame'),
  audio: document.getElementById('prefTabAudio'),
  net: document.getElementById('prefTabNet'),
  blacklist: document.getElementById('prefTabBlacklist')
};
const settingCloseToTray = document.getElementById('settingCloseToTray');
const settingDiscordRpc = document.getElementById('settingDiscordRpc');
const discordRpcDesc = document.getElementById('discordRpcDesc');
const discordClientIdRow = document.getElementById('discordClientIdRow');
const settingDiscordClientId = document.getElementById('settingDiscordClientId');
const settingLastfmApiKey = document.getElementById('settingLastfmApiKey');
const settingRestoreSession = document.getElementById('settingRestoreSession');
const settingAutoSilk = document.getElementById('settingAutoSilk');
const exportProfileBtn = document.getElementById('exportProfileBtn');
const importProfileBtn = document.getElementById('importProfileBtn');
const settingEqEnabled = document.getElementById('settingEqEnabled');
const eqPanelWrap = document.getElementById('eqPanelWrap');
const eqPresetsSeg = document.getElementById('eqPresetsSeg');
const eqBandsGrid = document.getElementById('eqBandsGrid');
const settingNormalizeAudio = document.getElementById('settingNormalizeAudio');
const settingPlaybackRate = document.getElementById('settingPlaybackRate');
const settingPlaybackRateVal = document.getElementById('settingPlaybackRateVal');
const resetRateBtn = document.getElementById('resetRateBtn');
const settingReverbEnabled = document.getElementById('settingReverbEnabled');
const settingCrossfeedEnabled = document.getElementById('settingCrossfeedEnabled');
const trackGainSlider = document.getElementById('trackGainSlider');
const trackGainVal = document.getElementById('trackGainVal');
const trackGainDesc = document.getElementById('trackGainDesc');
const resetTrackGainBtn = document.getElementById('resetTrackGainBtn');
const abTrimModeSeg = document.getElementById('abTrimModeSeg');
const abTrimResetBtn = document.getElementById('abTrimResetBtn');
const abEditorWrap = document.getElementById('abEditorWrap');
const abTimeline = document.getElementById('abTimeline');
const abTlCutLeft = document.getElementById('abTlCutLeft');
const abTlCutRight = document.getElementById('abTlCutRight');
const abTlRange = document.getElementById('abTlRange');
const abTlPlayhead = document.getElementById('abTlPlayhead');
const abTlHandleStart = document.getElementById('abTlHandleStart');
const abTlHandleEnd = document.getElementById('abTlHandleEnd');
const abSnapStartBtn = document.getElementById('abSnapStartBtn');
const abSnapEndBtn = document.getElementById('abSnapEndBtn');
const abStartTime = document.getElementById('abStartTime');
const abEndTime = document.getElementById('abEndTime');
const abRangeDur = document.getElementById('abRangeDur');
const abTrimDesc = document.getElementById('abTrimDesc');
const abLoopRange = document.getElementById('abLoopRange');
const trimStartZone = document.getElementById('trimStartZone');
const trimEndZone = document.getElementById('trimEndZone');
const settingAutoDuckEnabled = document.getElementById('settingAutoDuckEnabled');
const autoDuckControls = document.getElementById('autoDuckControls');
const settingAutoDuckBrowsers = document.getElementById('settingAutoDuckBrowsers');
const settingAutoDuckDepth = document.getElementById('settingAutoDuckDepth');
const settingAutoDuckDepthVal = document.getElementById('settingAutoDuckDepthVal');
const settingAutoDuckThreshold = document.getElementById('settingAutoDuckThreshold');
const settingAutoDuckThresholdVal = document.getElementById('settingAutoDuckThresholdVal');
const sleepTimerSeg = document.getElementById('sleepTimerSeg');
const sleepTimerDesc = document.getElementById('sleepTimerDesc');
const blTabSeg = document.getElementById('blTabSeg');
const blClearBtn = document.getElementById('blClearBtn');
const blList = document.getElementById('blList');
const blEmpty = document.getElementById('blEmpty');
const blSummaryDesc = document.getElementById('blSummaryDesc');
const flowModeSeg = document.getElementById('flowModeSeg');
const netModeSeg = document.getElementById('netModeSeg');
const netRelayRow = document.getElementById('netRelayRow');
const netProxyRow = document.getElementById('netProxyRow');
const netRelayInput = document.getElementById('netRelayInput');
const netProxyInput = document.getElementById('netProxyInput');
const netRefreshBtn = document.getElementById('netRefreshBtn');
const netStatusDesc = document.getElementById('netStatusDesc');
const netDotCatalog = document.getElementById('netDotCatalog');
const netDotMirrors = document.getElementById('netDotMirrors');
const netDotSc = document.getElementById('netDotSc');
const settingBgEnabled = document.getElementById('settingBgEnabled');
const shaderPickerWrap = document.getElementById('shaderPickerWrap');
const bgBehaviorGroup = document.getElementById('bgBehaviorGroup');
const shaderTiles = document.querySelectorAll('.shader-tile');
const npShaderBtns = document.querySelectorAll('.np-shader-btn');
const shapeTextRow = document.getElementById('shapeTextRow');
const shapeTextSeg = document.getElementById('shapeTextSeg');
const settingOnlyPlaying = document.getElementById('settingOnlyPlaying');
const settingIntensity = document.getElementById('settingIntensity');
const settingIntensityVal = document.getElementById('settingIntensityVal');
const bgSpeedSeg = document.getElementById('bgSpeedSeg');
const frameOpts = document.querySelectorAll('.frame-opt');
const dockStyleSeg = document.getElementById('dockStyleSeg');
const deckSideSeg = document.getElementById('deckSideSeg');
const lyricsColorSeg = document.getElementById('lyricsColorSeg');
const radiusSeg = document.getElementById('radiusSeg');
const settingBlur = document.getElementById('settingBlur');
const settingBlurVal = document.getElementById('settingBlurVal');
const crossfadeSeg = document.getElementById('crossfadeSeg');
const resetSettingsBtn = document.getElementById('resetSettingsBtn');

// Artist
const artistBackBtn = document.getElementById('artistBackBtn');
const artistAvatar = document.getElementById('artistAvatar');
const artistAvatarBloom = document.getElementById('artistAvatarBloom');
const artistBadge = document.getElementById('artistBadge');
const artistName = document.getElementById('artistName');
const artistStats = document.getElementById('artistStats');
const artistAltBtn = document.getElementById('artistAltBtn');
const artistHoverCard = document.getElementById('artistHoverCard');
const trackHoverCard = document.getElementById('trackHoverCard');
const artistPlayAll = document.getElementById('artistPlayAll');
const artistLikeBtn = document.getElementById('artistLikeBtn');
const artistBanBtn = document.getElementById('artistBanBtn');
const artistTracksList = document.getElementById('artistTracksList');
const artistAlbumsWrap = document.getElementById('artistAlbumsWrap');
const artistAlbumsRow = document.getElementById('artistAlbumsRow');

// Album View
const albumBackBtn = document.getElementById('albumBackBtn');
const albumCover = document.getElementById('albumCover');
const albumCoverBloom = document.getElementById('albumCoverBloom');
const albumBadge = document.getElementById('albumBadge');
const albumTitle = document.getElementById('albumTitle');
const albumMeta = document.getElementById('albumMeta');
const albumPlayAll = document.getElementById('albumPlayAll');
const albumShuffleBtn = document.getElementById('albumShuffleBtn');
const albumTracksList = document.getElementById('albumTracksList');

// Now Playing + Zen + Queue + Dock
const nowPlayingOverlay = document.getElementById('nowPlayingOverlay');
const npCloseBtn = document.getElementById('npCloseBtn');
const npZenBtn = document.getElementById('npZenBtn');
const zenEyeOpen = document.getElementById('zenEyeOpen');
const zenEyeClosed = document.getElementById('zenEyeClosed');
const npArtWrap = document.getElementById('npArtWrap');
const npCover = document.getElementById('npCover');
const npCoverBloom = document.getElementById('npCoverBloom');
const npSource = document.getElementById('npSource');
const npTitle = document.getElementById('npTitle');
const npArtist = document.getElementById('npArtist');
const npLikeBtn = document.getElementById('npLikeBtn');
const npAddPlBtn = document.getElementById('npAddPlBtn');
const npBanBtn = document.getElementById('npBanBtn');
const npSilkBtn = document.getElementById('npSilkBtn');
const coverExpandBtn = document.getElementById('coverExpandBtn');

const queueDrawer = document.getElementById('queueDrawer');
const queueList = document.getElementById('queueList');
const queueBtn = document.getElementById('queueBtn');
const queueClose = document.getElementById('queueClose');
const queueClearBtn = document.getElementById('queueClearBtn');

const playerCover = document.getElementById('playerCover');
const playerCoverBloom = document.getElementById('playerCoverBloom');
const playerTitle = document.getElementById('playerTitle');
const playerArtist = document.getElementById('playerArtist');
const playerLikeBtn = document.getElementById('playerLikeBtn');
const playerAddPlBtn = document.getElementById('playerAddPlBtn');
const playerBanBtn = document.getElementById('playerBanBtn');
const playBtn = document.getElementById('playBtn');
const playIco = document.getElementById('playIco');
const pauseIco = document.getElementById('pauseIco');
const playSpinner = document.getElementById('playSpinner');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const shuffleBtn = document.getElementById('shuffleBtn');
const repeatBtn = document.getElementById('repeatBtn');
const seekWrap = document.getElementById('seekWrap');
const seekBar = document.getElementById('seekBar');
const seekFill = document.getElementById('seekFill');
const seekTooltip = document.getElementById('seekTooltip');
const timeCurrent = document.getElementById('timeCurrent');
const timeTotal = document.getElementById('timeTotal');
const volumeBar = document.getElementById('volumeBar');
const muteBtn = document.getElementById('muteBtn');
const volIcoOn = document.getElementById('volIcoOn');
const volIcoOff = document.getElementById('volIcoOff');
const streamBadge = document.getElementById('streamBadge');

const FALLBACK_IMG = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" fill="#161616"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#3e3e3e" font-size="44" font-family="sans-serif">♪</text></svg>'
);
playerCover.src = FALLBACK_IMG;
playerCoverBloom.src = FALLBACK_IMG;

const PLAY_SVG_26 = '<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M9.8 5.25C8.35 4.41 6.5 5.46 6.5 7.14v9.72c0 1.68 1.85 2.73 3.3 1.89l8.42-4.86c1.45-.84 1.45-2.94 0-3.78L9.8 5.25z"/></svg>';
const PAUSE_SVG_26 = '<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.4" height="15" rx="2.1"/><rect x="13.6" y="4.5" width="4.4" height="15" rx="2.1"/></svg>';
const PLAY_SVG_14 = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style="margin-left:1.5px;"><path d="M9.8 5.25C8.35 4.41 6.5 5.46 6.5 7.14v9.72c0 1.68 1.85 2.73 3.3 1.89l8.42-4.86c1.45-.84 1.45-2.94 0-3.78L9.8 5.25z"/></svg>';
const PLUS_SVG_14 = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const REMOVE_SVG_13 = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const BAN_SVG_14 = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><line x1="6.2" y1="6.2" x2="17.8" y2="17.8"/></svg>';
const SILK_SVG_14 = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="2.5" x2="12" y2="21.5"/><line x1="3.8" y1="7.25" x2="20.2" y2="16.75"/><line x1="20.2" y1="7.25" x2="3.8" y2="16.75"/><path d="M12 3.6Q15.3 6.3 19.3 7.8Q18.5 12 19.3 16.2Q15.3 17.7 12 20.4Q8.7 17.7 4.7 16.2Q5.5 12 4.7 7.8Q8.7 6.3 12 3.6Z"/><path d="M12 8L15.5 10V14L12 16L8.5 14V10Z"/></svg>';
const CHECK_SVG_14 = '<svg class="pl-pop-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

const SPOTIFY_ICO = '<svg class="brand-ico sp" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm4.586 14.424c-.18.295-.563.387-.857.207-2.35-1.434-5.305-1.76-8.786-.963-.335.077-.67-.133-.746-.469-.077-.335.132-.67.469-.746 3.809-.87 7.076-.496 9.713 1.115.293.18.386.563.207.856zm1.223-2.723c-.226.367-.706.482-1.072.257-2.687-1.652-6.785-2.131-9.965-1.166-.413.127-.848-.106-.973-.517-.125-.413.108-.848.52-.973 3.632-1.102 8.147-.568 11.234 1.328.366.226.48.707.256 1.071zm.105-2.835C14.692 8.95 9.375 8.775 6.297 9.71c-.493.15-1.016-.128-1.166-.62-.149-.493.129-1.016.621-1.166 3.532-1.073 9.404-.865 13.115 1.338.445.264.59.838.327 1.282-.264.443-.839.59-1.28.322z"/></svg>';
const SOUNDCLOUD_ICO = '<svg class="brand-ico sc" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M1.175 12.222c-.082 0-.15.066-.162.148L.75 14.5l.263 2.087c.012.082.08.148.162.148s.15-.066.162-.148L1.64 14.5l-.303-2.13c-.012-.082-.08-.148-.162-.148zm1.98-.938c-.1 0-.18.08-.19.18l-.23 3.036.23 2.087c.01.1.09.18.19.18s.18-.08.19-.18l.26-2.087-.26-3.036c-.01-.1-.09-.18-.19-.18zm2.01-.434c-.11 0-.2.09-.21.2l-.2 3.45.2 2.08c.01.11.1.2.21.2s.2-.09.21-.2l.23-2.08-.23-3.45c-.01-.11-.1-.2-.21-.2zm2.04-1.35c-.12 0-.22.1-.23.22l-.18 4.78.18 2.07c.01.12.11.22.23.22s.22-.1.23-.22l.2-2.07-.2-4.78c-.01-.12-.11-.22-.23-.22zm2.07-.75c-.13 0-.24.11-.25.24l-.15 5.51.15 2.07c.01.13.12.24.25.24s.24-.11.25-.24l.17-2.07-.17-5.51c-.01-.13-.12-.24-.25-.24zm2.16-1.15c-.14 0-.26.12-.27.26l-.12 6.64.12 2.07c.01.14.13.26.27.26s.26-.12.27-.26l.14-2.07-.14-6.64c-.01-.14-.13-.26-.27-.26zm8.41 3.74c-.38 0-.75.08-1.08.22-.23-2.55-2.36-4.56-4.97-4.56-.64 0-1.26.13-1.82.35-.21.08-.27.17-.27.34v8.82c0 .18.14.32.32.33h7.82c1.54 0 2.79-1.25 2.79-2.75s-1.25-2.75-2.79-2.75z"/></svg>';

const LOCAL_ICO = '<svg class="brand-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5a2 2 0 012-2h4.2l2 2.2h6.8a2 2 0 012 2v7.8a2 2 0 01-2 2h-13a2 2 0 01-2-2V7.5z"/></svg>';
const sourceIconHtml = (s) => (s === 'soundcloud' ? SOUNDCLOUD_ICO : (s === 'local' ? LOCAL_ICO : SPOTIFY_ICO));

// --- Persistent User State (disk data/user-state.json + localStorage mirror) ---
const DEFAULT_SETTINGS = {
  bgMode: 'grainient',
  bgKind: 'shaders',
  onlyWhenPlaying: true,
  intensity: 0.52,
  bgSpeed: 1,
  shapeWavesText: true,
  bgPaletteSource: 'cover',
  customPalette: ['#0a0507', '#260810', '#7a1224', '#e0283c', '#ff7a7a'],
  customBg: {
    fileName: '',
    url: '',
    kind: '',
    label: '',
    filter: 'clean',
    strength: 0.55,
    blur: 0.08,
    dim: 0.34,
    grain: 0.14,
    tint: 0.18,
    parallax: true,
    beatPulse: false
  },
  bgPresets: [],
  framePos: 'top-left',
  dockStyle: 'floating',
  deckSide: 'left',
  deckStyle: 'vinyl',
  lyricsColor: 'white',
  radius: 'medium',
  theme: 'dark',
  atmosphere: {
    mode: 'off',
    density: 0.58,
    wind: 0.18,
    interact: true,
    onlyWhenPlaying: false
  },
  blur: 24,
  crossfadeSec: 0,
  flowMode: 'balance',
  flowMood: 'any',
  flowLang: 'any',
  closeToTray: true,
  discordRpc: true,
  discordClientId: '',
  lastfmApiKey: '',
  restoreSession: true,
  autoSilk: true,
  eqEnabled: false,
  eqPreset: 'flat',
  eqBands: [0, 0, 0, 0, 0, 0, 0, 0],
  normalizeAudio: false,
  playbackRate: 1.0,
  reverbEnabled: false,
  crossfeedEnabled: false,
  autoDuckEnabled: false,
  autoDuckBrowsers: false,
  autoDuckDepth: 0.55,
  autoDuckThreshold: 0.035,
  network: { mode: 'local', relayUrl: '', proxyUrl: '' }
};

let settings = { ...DEFAULT_SETTINGS };
let likedTracks = [];
let likedArtists = [];
let playlists = [];
let customCovers = {};
let trackAdjustments = {}; // { [trackId]: { gainDb: number, trimStart: number, trimEnd: number } }
let swapDisabledIds = []; // SC track IDs where user opted to keep original SC instead of Clean Swap
let abLoop = { trackId: null, a: null, b: null };
let recentSearches = [];
let blacklist = { tracks: [], artists: [] };
let currentBlTab = 'artists';
let recentlyPlayedList = [];
let offlineTracksListData = [];
let localTracksData = [];
let localFoldersData = [];
let savedVolume = 0.85;
let sessionRestoredOnce = false;
const audioFx = window.AudioFxEngine ? new window.AudioFxEngine([audioA, audioB]) : null;

let userHasInteracted = false;
window.addEventListener('pointerdown', () => { userHasInteracted = true; }, { once: true, capture: true });
window.addEventListener('keydown', () => { userHasInteracted = true; }, { once: true, capture: true });

try {
  const s = JSON.parse(localStorage.getItem('web_player_settings') || '{}');
  if (s && typeof s === 'object' && !Array.isArray(s)) {
    Object.assign(settings, s);
    settings.customBg = { ...DEFAULT_SETTINGS.customBg, ...(s.customBg || {}) };
    settings.atmosphere = { ...DEFAULT_SETTINGS.atmosphere, ...(s.atmosphere || {}) };
    if (!Array.isArray(settings.customPalette) || settings.customPalette.length < 3) settings.customPalette = [...DEFAULT_SETTINGS.customPalette];
    if (!Array.isArray(settings.bgPresets)) settings.bgPresets = [];
  }
} catch {}
try { const v = JSON.parse(localStorage.getItem('vanta_liked_tracks') || '[]'); if (Array.isArray(v)) likedTracks = v; } catch {}
try { const v = JSON.parse(localStorage.getItem('web_liked_artists') || '[]'); if (Array.isArray(v)) likedArtists = v; } catch {}
try { const v = JSON.parse(localStorage.getItem('web_playlists') || '[]'); if (Array.isArray(v)) playlists = v; } catch {}
try { const v = JSON.parse(localStorage.getItem('web_custom_covers') || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) customCovers = v; } catch {}
try { const v = JSON.parse(localStorage.getItem('web_track_adjustments') || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) trackAdjustments = v; } catch {}
try { const v = JSON.parse(localStorage.getItem('web_swap_disabled') || '[]'); if (Array.isArray(v)) swapDisabledIds = v; } catch {}
try { const v = JSON.parse(localStorage.getItem('vanta_recent_searches') || '[]'); if (Array.isArray(v)) recentSearches = v; } catch {}
try {
  const blSaved = JSON.parse(localStorage.getItem('web_blacklist') || 'null');
  if (blSaved && typeof blSaved === 'object') {
    blacklist = {
      tracks: Array.isArray(blSaved.tracks) ? blSaved.tracks : [],
      artists: Array.isArray(blSaved.artists) ? blSaved.artists : []
    };
  }
} catch {}

function getCachedImgUrl(url) {
  if (!url) return FALLBACK_IMG;
  if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) return url;
  if (/^https?:\/\//i.test(url)) return `/api/img?url=${encodeURIComponent(url)}`;
  return url;
}

function getTrackArtwork(track) {
  if (!track) return FALLBACK_IMG;
  if (customCovers[track.id]) return customCovers[track.id];
  return track.artwork ? getCachedImgUrl(track.artwork) : FALLBACK_IMG;
}

let diskSaveTimer = null;
function persistAllState(immediate = false) {
  try {
    localStorage.setItem('web_player_settings', JSON.stringify(settings));
    localStorage.setItem('vanta_liked_tracks', JSON.stringify(likedTracks));
    localStorage.setItem('web_liked_artists', JSON.stringify(likedArtists));
    localStorage.setItem('web_playlists', JSON.stringify(playlists));
    localStorage.setItem('web_custom_covers', JSON.stringify(customCovers));
    localStorage.setItem('web_track_adjustments', JSON.stringify(trackAdjustments));
    localStorage.setItem('web_swap_disabled', JSON.stringify(swapDisabledIds));
    localStorage.setItem('vanta_recent_searches', JSON.stringify(recentSearches));
    localStorage.setItem('web_blacklist', JSON.stringify(blacklist));
  } catch {}

  const send = () => {
    fetch('/api/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        settings,
        likedTracks,
        likedArtists,
        playlists,
        customCovers,
        trackAdjustments,
        swapDisabledIds,
        recentSearches,
        blacklist,
        volume: audio.volume
      })
    }).catch(() => {});
  };

  clearTimeout(diskSaveTimer);
  if (immediate) send();
  else diskSaveTimer = setTimeout(send, 240);
}

const saveSettings = () => persistAllState();

async function hydrateStateFromDisk() {
  try {
    const res = await fetch('/api/state');
    if (!res.ok) return;
    const disk = await res.json();
    const hasDiskData = Boolean(
      disk && (disk.settings || Array.isArray(disk.likedTracks) || Array.isArray(disk.likedArtists) || Array.isArray(disk.playlists) || disk.customCovers)
    );

    if (hasDiskData) {
      if (disk.settings && typeof disk.settings === 'object') {
        settings = {
          ...DEFAULT_SETTINGS,
          ...disk.settings,
          customBg: { ...DEFAULT_SETTINGS.customBg, ...(disk.settings.customBg || {}) },
          atmosphere: { ...DEFAULT_SETTINGS.atmosphere, ...(disk.settings.atmosphere || {}) },
          customPalette: Array.isArray(disk.settings.customPalette) && disk.settings.customPalette.length >= 3
            ? disk.settings.customPalette
            : [...DEFAULT_SETTINGS.customPalette],
          bgPresets: Array.isArray(disk.settings.bgPresets) ? disk.settings.bgPresets : []
        };
        if (settings.bgMode === 'custom') settings.bgKind = 'custom';
        lastActiveBgMode = settings.bgMode !== 'off' ? settings.bgMode : 'grainient';
        if (settings.bgMode !== 'off' && settings.bgMode !== 'custom') lastShaderBgMode = settings.bgMode;
      }
      if (Array.isArray(disk.likedTracks)) likedTracks = disk.likedTracks;
      if (Array.isArray(disk.likedArtists)) likedArtists = disk.likedArtists;
      if (Array.isArray(disk.playlists)) playlists = disk.playlists;
      if (disk.customCovers && typeof disk.customCovers === 'object') customCovers = disk.customCovers;
      if (disk.trackAdjustments && typeof disk.trackAdjustments === 'object') trackAdjustments = disk.trackAdjustments;
      if (Array.isArray(disk.swapDisabledIds)) swapDisabledIds = disk.swapDisabledIds;
      if (Array.isArray(disk.recentSearches)) recentSearches = disk.recentSearches;
      if (disk.blacklist && typeof disk.blacklist === 'object') {
        blacklist = {
          tracks: Array.isArray(disk.blacklist.tracks) ? disk.blacklist.tracks : [],
          artists: Array.isArray(disk.blacklist.artists) ? disk.blacklist.artists : []
        };
      }
      if (Array.isArray(disk.tasteSignals?.recentPlayed)) {
        recentlyPlayedList = disk.tasteSignals.recentPlayed;
      }
      if (Array.isArray(disk.offlineTracks)) {
        offlineTracksListData = disk.offlineTracks;
      }
      if (typeof disk.volume === 'number' && Number.isFinite(disk.volume)) {
        audio.volume = Math.max(0, Math.min(1, disk.volume));
        volumeBar.value = audio.volume;
        if (audio.volume > 0) savedVolume = audio.volume;
        syncVolumeUI();
      }
      applySettingsUI();
      renderRecentSearches();
      renderRailPlaylists();
      rebuildLookupSets();
      syncLikeIcons();
      renderBlacklistSettings();
      if (currentView === 'collection') renderCollection();
      if (currentView === 'playlist' && activePlaylistId) renderActivePlaylist();
    } else if (likedTracks.length || likedArtists.length || playlists.length || Object.keys(customCovers).length || localStorage.getItem('web_player_settings')) {
      persistAllState(true);
    }
    if (!sessionRestoredOnce) {
      sessionRestoredOnce = true;
      restoreLastSession();
    }
  } catch {}
}

let coverAccentHex = '#ffffff';
let lastCoverPalette = null;

