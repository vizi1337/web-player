import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  Copy,
  Disc3,
  Download,
  Home,
  Layers,
  Moon,
  Network,
  Palette,
  Sun
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SpringTabs } from '@/components/heroui/spring-tabs';
import { Spotlight } from '@/components/aceternity/spotlight';
import { TextGenerateEffect } from '@/components/aceternity/text-generate-effect';
import { ContainerScroll } from '@/components/aceternity/container-scroll';
import { FloatingDock, type DockItem } from '@/components/aceternity/floating-dock';
import { TracingBeam } from '@/components/aceternity/tracing-beam';
import { Compare } from '@/components/aceternity/compare';
import { SilkWebCanvas } from '@/components/silk-web-canvas';
import { cn } from '@/lib/utils';

const REPO = 'vizi1337/web-player';

interface ReleaseInfo {
  tag: string;
  setupName: string;
  setupUrl: string;
  setupSize: string;
  zipUrl: string;
  zipSize: string;
  sha256: string;
}

const DEFAULT_RELEASE: ReleaseInfo = {
  tag: 'v0.3.0',
  setupName: 'WEB-Setup-0.3.0.exe',
  setupUrl: `https://github.com/${REPO}/releases/download/v0.3.0/WEB-Setup-0.3.0.exe`,
  setupSize: '47.9 МБ',
  zipUrl: `https://github.com/${REPO}/releases/download/v0.3.0/WEB-portable.zip`,
  zipSize: '62.9 МБ',
  sha256: 'DF73E8FFE17C7D78EE7CBC6AAB3ED52750D6FFC6C568D58DF214AF4CA21BAF09'
};

const SCREENS = [
  {
    id: 'home',
    label: 'Главная',
    src: './assets/screenshots/home.png',
    caption: 'Персональные полки, режимы Silk и чёрная рамка по всем четырём сторонам',
    icon: <Home />
  },
  {
    id: 'lyrics',
    label: 'Live Lyrics',
    src: './assets/screenshots/lyrics.png',
    caption: 'Синхронизированный текст с переводом на русский и виниловая дека',
    icon: <Disc3 />
  },
  {
    id: 'silk',
    label: 'Паутина Silk',
    src: './assets/screenshots/silk.png',
    caption: 'Интерактивный граф рекомендаций с фильтрами настроения и языка',
    icon: <Network />
  },
  {
    id: 'settings',
    label: 'Шейдеры',
    src: './assets/screenshots/settings.png',
    caption: '12 живых WebGL-фонов, палитры под обложку и пресеты .webbg',
    icon: <Layers />
  },
  {
    id: 'milk',
    label: 'Тема Milk',
    src: './assets/screenshots/milk.png',
    caption: 'Тёплая светлая тема Milk с контрастной нижней панелью',
    icon: <Palette />
  }
];

const NET_MODES: Record<
  string,
  { label: string; hop: string; detail: string; note: string; latency: string }
> = {
  local: {
    label: 'Локальный',
    hop: 'IPv4 DoH + TCP-split',
    detail: '127.0.0.1 · работает без VPN, драйверов и прав администратора',
    note: 'Обходит подмену DNS через 1.1.1.1 / 8.8.8.8 / 94.140.14.14 и сам подбирает фрагментацию под провайдера.',
    latency: '~110 мс DNS'
  },
  direct: {
    label: 'Прямой',
    hop: 'Прямое соединение',
    detail: 'Для систем с Zapret, GoodbyeDPI или активным VPN',
    note: 'Отправляет запросы напрямую без встроенного прокси — минимальная задержка при внешнем обходе.',
    latency: 'Напрямую'
  },
  proxy: {
    label: 'Proxy',
    hop: 'HTTP / SOCKS5',
    detail: 'Внешний прокси для API, обложек и yt-dlp',
    note: 'Подключается к твоему локальному или удалённому прокси (например, 127.0.0.1:10808).',
    latency: 'Твой узел'
  },
  relay: {
    label: 'Relay',
    hop: 'Cloudflare Worker',
    detail: 'Опциональный личный ретранслятор (worker/relay.js)',
    note: 'Бесплатный собственный воркер на Cloudflare, если хочется вынести сетевой шлюз на отдельный домен.',
    latency: 'Edge CDN'
  }
};

const EQ_BANDS = ['60', '170', '310', '600', '1k', '3k', '6k', '12k'];
const EQ_PRESETS: Record<string, { label: string; values: number[]; desc: string }> = {
  flat: { label: 'Ровный', values: [50, 50, 50, 50, 50, 50, 50, 50], desc: 'Чистый тракт без окрашивания' },
  bass: { label: 'Бас', values: [86, 78, 62, 50, 48, 52, 56, 54], desc: 'Плотный саб-бас и ударная основа' },
  vocal: { label: 'Вокал', values: [42, 46, 56, 72, 82, 76, 58, 48], desc: 'Читаемая середина и близкий голос' },
  electronic: { label: 'Электро', values: [82, 72, 48, 44, 58, 72, 80, 76], desc: 'V-образная подача с чётким верхом' },
  night: { label: 'Ночь', values: [40, 48, 60, 64, 60, 52, 42, 36], desc: 'Мягкий верх без утомления на тихой громкости' }
};

function WebMark({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="4.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 10H54V56" />
      <path d="M54 10L16 32" />
      <path d="M54 10L32 48" />
      <path d="M40 10C41 18 46 23 54 24" />
      <path d="M26 10C28 24 39 35 54 38" />
      <path d="M12 10C16 32 32 48 54 52" />
    </svg>
  );
}

export default function App() {
  const [isDark, setIsDark] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  const [activeScreenId, setActiveScreenId] = useState('home');
  const [netMode, setNetMode] = useState<string>('local');
  const [eqPreset, setEqPreset] = useState<string>('electronic');
  const [pressedKeys, setPressedKeys] = useState<Set<string>>(new Set());
  const [copiedSha, setCopiedSha] = useState(false);
  const [release, setRelease] = useState<ReleaseInfo>(DEFAULT_RELEASE);

  const heroRef = useRef<HTMLElement>(null);
  const touchStartX = useRef(0);

  // Persist & apply theme
  useEffect(() => {
    try {
      const saved = localStorage.getItem('web_site_dark');
      if (saved === '0') setIsDark(false);
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#060608' : '#F4F1EA');
    try {
      localStorage.setItem('web_site_dark', isDark ? '1' : '0');
    } catch {}
  }, [isDark]);

  // Sticky header transparency
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Live keyboard tester
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (['Space', 'ArrowLeft', 'ArrowRight', 'KeyK', 'ControlLeft', 'ControlRight'].includes(e.code)) {
        const key = e.code.startsWith('Control') ? 'Control' : e.code;
        setPressedKeys((prev) => new Set(prev).add(key));
      }
    };
    const up = (e: KeyboardEvent) => {
      const key = e.code.startsWith('Control') ? 'Control' : e.code;
      setPressedKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Live GitHub Releases hydration
  useEffect(() => {
    let cancelled = false;
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' }
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((rel) => {
        if (cancelled || !rel?.tag_name) return;
        const assets: Array<{ name?: string; size?: number; browser_download_url?: string; digest?: string }> =
          Array.isArray(rel.assets) ? rel.assets : [];
        const setup = assets.find((a) => /^web[-_.]?setup.*\.exe$/i.test(a.name || ''));
        const zip = assets.find((a) => /portable.*\.zip$/i.test(a.name || ''));
        const fmtMb = (b?: number) => `${(Number(b || 0) / 1048576).toFixed(1)} МБ`;

        setRelease((prev) => ({
          tag: String(rel.tag_name),
          setupName: setup?.name || prev.setupName,
          setupUrl: setup?.browser_download_url || prev.setupUrl,
          setupSize: setup?.size ? fmtMb(setup.size) : prev.setupSize,
          zipUrl: zip?.browser_download_url || prev.zipUrl,
          zipSize: zip?.size ? fmtMb(zip.size) : prev.zipSize,
          sha256: setup?.digest ? String(setup.digest).replace(/^sha256:/i, '').toUpperCase() : prev.sha256
        }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const activeScreenIdx = Math.max(0, SCREENS.findIndex((s) => s.id === activeScreenId));
  const activeScreen = SCREENS[activeScreenIdx] || SCREENS[0];
  const dockItems: DockItem[] = SCREENS.map((s) => ({ id: s.id, label: s.label, icon: s.icon }));
  const activeNet = NET_MODES[netMode] || NET_MODES.local;
  const activeEq = EQ_PRESETS[eqPreset] || EQ_PRESETS.electronic;

  const stepScreen = (delta: number) => {
    const next = (activeScreenIdx + delta + SCREENS.length) % SCREENS.length;
    setActiveScreenId(SCREENS[next].id);
  };

  const copySha = async () => {
    try {
      await navigator.clipboard.writeText(release.sha256);
      setCopiedSha(true);
      setTimeout(() => setCopiedSha(false), 1800);
    } catch {}
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Quiet Sticky Header */}
      <header
        className={cn(
          'fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,backdrop-filter] duration-300',
          scrolled
            ? 'border-b border-border bg-background/75 backdrop-blur-xl'
            : 'border-b border-transparent bg-transparent'
        )}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <a href="#top" className="group inline-flex items-center gap-2.5">
            <WebMark className="h-6 w-6 transition-transform duration-300 ease-out group-hover:-rotate-8" />
            <span className="text-[16px] font-semibold tracking-tight">WEB</span>
          </a>

          <nav className="hidden md:flex items-center gap-8 text-[14px] font-medium text-muted-foreground">
            <a href="#screens" className="transition-colors hover:text-foreground">
              Интерфейс
            </a>
            <a href="#network" className="transition-colors hover:text-foreground">
              Zero-VPN
            </a>
            <a href="#themes" className="transition-colors hover:text-foreground">
              Темы
            </a>
            <a href="#audio" className="transition-colors hover:text-foreground">
              Звук
            </a>
            <a
              href={`https://github.com/${REPO}`}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-foreground"
            >
              GitHub
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Button
              variant="bordered"
              size="icon"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Светлая тема' : 'Тёмная тема'}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button asChild size="sm">
              <a href={release.setupUrl}>Скачать</a>
            </Button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* HERO — Full-bleed Spotlight + Living Physics Corner Spider-Web + TextGenerateEffect */}
        <section
          ref={heroRef}
          className="relative flex min-h-[88vh] items-end overflow-hidden pt-28 pb-16 sm:pb-20"
        >
          <Spotlight
            className={cn(
              '-top-36 left-0 md:-top-24 md:left-48 transition-opacity duration-500',
              isDark ? 'text-white opacity-100' : 'text-white opacity-60'
            )}
            fill="currentColor"
          />
          <SilkWebCanvas isDark={isDark} containerRef={heroRef} />

          <div className="pointer-events-none relative z-20 mx-auto w-full max-w-7xl px-5 sm:px-8">
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="mb-7 inline-flex items-center gap-2.5 font-mono text-[12.5px] text-muted-foreground"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>
                {release.tag} · Windows 10 / 11 · {release.setupSize}
              </span>
            </motion.p>

            <TextGenerateEffect
              lines={[
                { text: 'Вся твоя музыка' },
                { text: 'без VPN и шума', muted: true }
              ]}
              className="mb-10 text-[clamp(44px,8vw,112px)]"
            />

            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.34, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col justify-between gap-8 border-t border-border pt-7 lg:flex-row lg:items-end"
            >
              <p className="max-w-[52ch] text-[16px] leading-[1.6] text-muted-foreground sm:text-[17px]">
                SoundCloud, каталог Spotify и Deezer, локальные FLAC и MP3, паутина рекомендаций{' '}
                <span className="font-medium text-foreground">Silk</span> и синхронизированные
                тексты в одном окне Tauri. Без регистрации, API-ключей и телеметрии.
              </p>

              <div className="pointer-events-auto flex flex-wrap items-center gap-3">
                <Button asChild size="lg">
                  <a href={release.setupUrl}>
                    <Download className="h-4 w-4" />
                    <span>Скачать для Windows</span>
                  </a>
                </Button>
                <Button asChild variant="bordered" size="lg">
                  <a href={release.zipUrl}>
                    <span>Portable ZIP</span>
                    <span className="font-mono text-[12px] text-muted-foreground">
                      {release.zipSize}
                    </span>
                  </a>
                </Button>
              </div>
            </motion.div>
          </div>
        </section>

        {/* INTERACTIVE DESKTOP STAGE — Aceternity ContainerScroll + Aceternity FloatingDock */}
        <section id="screens" className="relative py-12 sm:py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <ContainerScroll>
              <div
                className="overflow-hidden rounded-2xl border border-border bg-[#050507] shadow-[0_32px_90px_rgba(0,0,0,0.45)]"
                onTouchStart={(e) => {
                  touchStartX.current = e.touches[0]?.clientX || 0;
                }}
                onTouchEnd={(e) => {
                  const dx = (e.changedTouches[0]?.clientX || 0) - touchStartX.current;
                  if (Math.abs(dx) > 40) stepScreen(dx < 0 ? 1 : -1);
                }}
              >
                <div className="relative aspect-[1360/840] w-full overflow-hidden bg-[#050507]">
                  <AnimatePresence mode="wait">
                    <motion.img
                      key={activeScreen.id}
                      src={activeScreen.src}
                      alt={`WEB — ${activeScreen.label}`}
                      initial={{ opacity: 0, scale: 1.018 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.992 }}
                      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  </AnimatePresence>
                </div>
              </div>
            </ContainerScroll>

            <div className="mt-8 flex flex-col items-center gap-4">
              <FloatingDock
                items={dockItems}
                activeId={activeScreenId}
                onSelect={setActiveScreenId}
              />
              <AnimatePresence mode="wait">
                <motion.p
                  key={activeScreen.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                  className="text-center text-[14px] text-muted-foreground"
                >
                  <span className="font-medium text-foreground">{activeScreen.label}</span>
                  <span className="mx-2 text-border-strong">·</span>
                  <span>{activeScreen.caption}</span>
                </motion.p>
              </AnimatePresence>
            </div>
          </div>
        </section>

        {/* PRODUCT STORY WITH ACETERNITY TRACING BEAM (Vertical Living Silk Thread) */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <TracingBeam className="space-y-24 sm:space-y-32">
              {/* BEAT 1: Zero-VPN Live Route Switcher */}
              <div
                id="network"
                className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12"
              >
                <div className="lg:col-span-5">
                  <h2 className="mb-5 text-[clamp(28px,3.8vw,46px)] font-semibold leading-[1.04] tracking-[-0.04em]">
                    Работает без VPN с первой секунды
                  </h2>
                  <p className="mb-7 text-[16px] leading-[1.62] text-muted-foreground">
                    Встроенный userland-прокси обходит подмену DNS через прямой IPv4 DoH и сам
                    подбирает рабочую TCP-фрагментацию под твоего провайдера. Никаких драйверов,
                    прав администратора и чужих серверов.
                  </p>
                  <SpringTabs
                    idPrefix="net"
                    options={Object.entries(NET_MODES).map(([id, m]) => ({
                      id,
                      label: m.label
                    }))}
                    value={netMode}
                    onChange={setNetMode}
                  />
                  <AnimatePresence mode="wait">
                    <motion.p
                      key={netMode}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2 }}
                      className="mt-5 text-[14px] leading-relaxed text-muted-foreground"
                    >
                      {activeNet.note}
                    </motion.p>
                  </AnimatePresence>
                </div>

                <div className="min-w-0 lg:col-span-7">
                  <div className="overflow-hidden rounded-2xl border border-border bg-surface">
                    <svg viewBox="0 0 560 320" className="block h-auto w-full" fill="none">
                      <path
                        d="M74 72 C175 72, 185 160, 280 160"
                        stroke="var(--border-strong)"
                        strokeWidth="1.25"
                      />
                      <path
                        d="M74 160 L280 160"
                        stroke="var(--border-strong)"
                        strokeWidth="1.25"
                      />
                      <path
                        d="M74 248 C175 248, 185 160, 280 160"
                        stroke="var(--border-strong)"
                        strokeWidth="1.25"
                      />
                      <path
                        d="M280 160 C375 160, 385 72, 486 72"
                        stroke="var(--border-strong)"
                        strokeWidth="1.25"
                      />
                      <path
                        d="M280 160 L486 160"
                        stroke="var(--border-strong)"
                        strokeWidth="1.25"
                      />
                      <path
                        d="M280 160 C375 160, 385 248, 486 248"
                        stroke="var(--border-strong)"
                        strokeWidth="1.25"
                      />

                      {[
                        { path: 'M74 72 C175 72, 185 160, 280 160', dur: '2.5s', begin: '0s' },
                        { path: 'M74 160 L280 160', dur: '2.1s', begin: '0.4s' },
                        { path: 'M74 248 C175 248, 185 160, 280 160', dur: '2.7s', begin: '0.8s' },
                        { path: 'M280 160 C375 160, 385 72, 486 72', dur: '2.3s', begin: '0.2s' },
                        { path: 'M280 160 L486 160', dur: '2.0s', begin: '0.6s' },
                        { path: 'M280 160 C375 160, 385 248, 486 248', dur: '2.6s', begin: '1.0s' }
                      ].map((p, idx) => (
                        <circle key={idx} r="3.2" fill="var(--foreground)">
                          <animateMotion
                            dur={p.dur}
                            begin={p.begin}
                            repeatCount="indefinite"
                            path={p.path}
                          />
                        </circle>
                      ))}

                      {[
                        { y: 72, label: '1.1.1.1' },
                        { y: 160, label: '8.8.8.8' },
                        { y: 248, label: 'AdGuard' }
                      ].map((n) => (
                        <g key={n.label} transform={`translate(74, ${n.y})`}>
                          <circle
                            r="26"
                            fill="var(--background)"
                            stroke="var(--border-strong)"
                            strokeWidth="1.2"
                          />
                          <text
                            y="4"
                            textAnchor="middle"
                            className="font-mono text-[10.5px]"
                            fill="var(--muted-foreground)"
                          >
                            {n.label}
                          </text>
                        </g>
                      ))}

                      <g transform="translate(280, 160)">
                        <circle
                          r="52"
                          fill="none"
                          stroke="var(--border)"
                          strokeWidth="1"
                          strokeDasharray="4 4"
                        />
                        <circle r="40" fill="var(--primary)" />
                        <text
                          y="-3"
                          textAnchor="middle"
                          className="text-[13px] font-semibold"
                          fill="var(--primary-foreground)"
                        >
                          {activeNet.label}
                        </text>
                        <text
                          y="13"
                          textAnchor="middle"
                          className="font-mono text-[9.5px]"
                          fill="var(--primary-foreground)"
                          opacity="0.72"
                        >
                          {activeNet.latency}
                        </text>
                      </g>

                      {[
                        { y: 72, label: 'SC HLS' },
                        { y: 160, label: 'Spotify' },
                        { y: 248, label: 'Lyrics' }
                      ].map((n) => (
                        <g key={n.label} transform={`translate(486, ${n.y})`}>
                          <circle
                            r="28"
                            fill="var(--background)"
                            stroke="var(--border-strong)"
                            strokeWidth="1.2"
                          />
                          <text
                            y="4"
                            textAnchor="middle"
                            className="font-mono text-[10.5px]"
                            fill="var(--muted-foreground)"
                          >
                            {n.label}
                          </text>
                        </g>
                      ))}
                    </svg>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3.5 font-mono text-[12px] text-muted-foreground">
                      <span>{activeNet.hop}</span>
                      <span>{activeNet.detail}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* BEAT 2: Aceternity Compare — Interactive Dark vs Milk Pixel-to-Pixel Wipe */}
              <div id="themes" className="space-y-8">
                <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
                  <div>
                    <h2 className="mb-3 text-[clamp(28px,3.8vw,46px)] font-semibold leading-[1.04] tracking-[-0.04em]">
                      Тёмный обсидиан или тёплый Milk
                    </h2>
                    <p className="max-w-[54ch] text-[16px] leading-[1.6] text-muted-foreground">
                      Потяни вертикальную нить влево или вправо — три темы оформления, 12 живых
                      WebGL-шейдеров, свои фото, GIF и видео с пресетами <code>.webbg</code>.
                    </p>
                  </div>
                  <span className="font-mono text-[12px] text-muted-foreground">
                    Перетащи разделитель
                  </span>
                </div>

                <Compare
                  firstImage="./assets/screenshots/home.png"
                  secondImage="./assets/screenshots/milk.png"
                  firstLabel="Dark · Aurora"
                  secondLabel="Milk · Aurora"
                />
              </div>

              {/* BEAT 3: Interactive 8-Band EQ Studio + Live Keyboard Shortcuts */}
              <div
                id="audio"
                className="grid grid-cols-1 gap-10 lg:grid-cols-12"
              >
                {/* Live 8-Band Spring EQ */}
                <div className="min-w-0 lg:col-span-7">
                  <h2 className="mb-4 text-[clamp(26px,3.4vw,40px)] font-semibold leading-[1.06] tracking-[-0.038em]">
                    Две деки, 8-полосный EQ и игровой Auto-Duck
                  </h2>
                  <p className="mb-6 max-w-[54ch] text-[15.5px] leading-[1.6] text-muted-foreground">
                    Чистый Gapless и Crossfade, скорость 0.75x–1.25x, студийный реверб, Crossfeed
                    для наушников, A–B петля и приглушение музыки через WASAPI, когда кто-то
                    говорит в Discord.
                  </p>

                  <SpringTabs
                    idPrefix="eq"
                    options={Object.entries(EQ_PRESETS).map(([id, p]) => ({
                      id,
                      label: p.label
                    }))}
                    value={eqPreset}
                    onChange={setEqPreset}
                    className="mb-5"
                  />

                  <div className="rounded-2xl border border-border bg-surface p-5">
                    <div className="grid h-36 grid-cols-8 items-end gap-2.5 sm:gap-4">
                      {EQ_BANDS.map((freq, i) => {
                        const pct = activeEq.values[i];
                        return (
                          <div
                            key={freq}
                            className="flex h-full flex-col items-center justify-end gap-2.5"
                          >
                            <div className="relative flex h-full w-full max-w-[26px] items-end overflow-hidden rounded-lg bg-background">
                              <motion.div
                                animate={{ height: `${pct}%` }}
                                transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                                className="w-full rounded-lg bg-foreground/85"
                              />
                            </div>
                            <span className="font-mono text-[10.5px] text-muted-foreground">
                              {freq}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <p className="mt-4 border-t border-border pt-3 text-[13px] text-muted-foreground">
                      {activeEq.desc}
                    </p>
                  </div>
                </div>

                {/* Live Keyboard Keycap Tester */}
                <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-border bg-surface p-6 sm:p-8 lg:col-span-5">
                  <div>
                    <h3 className="mb-2 text-[22px] font-semibold tracking-[-0.025em]">
                      Управление поверх игр
                    </h3>
                    <p className="mb-6 text-[14.5px] leading-relaxed text-muted-foreground">
                      Нажми Space или стрелки прямо сейчас — глобальные сочетания работают из
                      любого окна и полноэкранной игры.
                    </p>
                  </div>

                  <div className="divide-y divide-border border-t border-border text-[14px]">
                    {[
                      { label: 'Плей / пауза', keys: [{ code: 'Space', txt: 'Space' }] },
                      {
                        label: 'Перемотка ±5 сек',
                        keys: [
                          { code: 'ArrowLeft', txt: '←' },
                          { code: 'ArrowRight', txt: '→' }
                        ]
                      },
                      {
                        label: 'Быстрый поиск',
                        keys: [
                          { code: 'Control', txt: 'Ctrl' },
                          { code: 'KeyK', txt: 'K' }
                        ]
                      },
                      {
                        label: 'Глобально поверх игр',
                        keys: [
                          { code: 'Control', txt: 'Ctrl' },
                          { code: 'Alt', txt: 'Alt' },
                          { code: 'Space', txt: 'Space' }
                        ]
                      }
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="flex flex-wrap items-center justify-between gap-2 py-3.5"
                      >
                        <span className="text-muted-foreground">{row.label}</span>
                        <span className="inline-flex items-center gap-1.5">
                          {row.keys.map((k, idx) => {
                            const hot = pressedKeys.has(k.code);
                            return (
                              <kbd
                                key={`${row.label}-${idx}`}
                                className={cn(
                                  'min-w-[28px] rounded-md border px-2 py-1 text-center font-mono text-[11.5px] font-medium transition-all duration-150',
                                  hot
                                    ? 'translate-y-[1px] scale-95 border-primary bg-primary text-primary-foreground'
                                    : 'border-border-strong bg-background text-foreground'
                                )}
                              >
                                {k.txt}
                              </kbd>
                            );
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </TracingBeam>
          </div>
        </section>

        {/* FINAL DOWNLOAD STAGE */}
        <section id="download" className="border-t border-border py-20 sm:py-28">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="relative overflow-hidden rounded-3xl border border-border bg-surface px-6 py-12 sm:px-14 sm:py-16">
              {/* Mirrored Bottom-Left Corner Web Silhouette */}
              <svg
                className="pointer-events-none absolute -bottom-3 -left-3 h-52 w-52 text-foreground opacity-[0.09] sm:h-72 sm:w-72"
                viewBox="0 0 360 360"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="16" y1="344" x2="344" y2="344" strokeWidth="5" />
                <line x1="16" y1="344" x2="16" y2="16" strokeWidth="5" />
                <line x1="16" y1="344" x2="290" y2="210" strokeWidth="4.2" />
                <line x1="16" y1="344" x2="150" y2="70" strokeWidth="4.2" />
                <path d="M98 344 Q86 286 16 264" strokeWidth="4" />
                <path d="M188 344 Q158 218 16 176" strokeWidth="4" />
                <path d="M278 344 Q230 144 16 86" strokeWidth="4" />
              </svg>

              <div className="relative z-10 max-w-2xl lg:ml-auto">
                <p className="mb-3 font-mono text-[12.5px] text-muted-foreground">
                  {release.tag} · {release.setupSize} · Node.js + yt-dlp внутри
                </p>
                <h2 className="mb-4 text-[clamp(30px,4.5vw,52px)] font-semibold leading-[0.98] tracking-[-0.045em]">
                  Установи за 10 секунд
                </h2>
                <p className="mb-8 text-[15.5px] leading-[1.6] text-muted-foreground">
                  Ставится в{' '}
                  <code className="break-words">
                    %LOCALAPPDATA%\<wbr />Programs\<wbr />WEB
                  </code>{' '}
                  без прав администратора. При выходе новых версий обновляется в один клик в
                  настройках, сохраняя все лайки, плейлисты и офлайн-треки.
                </p>

                <div className="mb-6 flex flex-wrap items-center gap-3">
                  <Button asChild size="lg" className="w-full sm:w-auto">
                    <a href={release.setupUrl}>
                      <Download className="h-4 w-4" />
                      <span>{release.setupName}</span>
                    </a>
                  </Button>
                  <Button asChild variant="bordered" size="lg" className="w-full sm:w-auto">
                    <a href={release.zipUrl}>
                      <span>WEB-portable.zip</span>
                      <span className="font-mono text-[12px] text-muted-foreground">
                        {release.zipSize}
                      </span>
                    </a>
                  </Button>
                </div>

                <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5">
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    SHA256
                  </span>
                  <code className="min-w-0 flex-1 truncate bg-transparent p-0 font-mono text-[11.5px] text-muted-foreground">
                    {release.sha256}
                  </code>
                  <button
                    type="button"
                    onClick={copySha}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 font-mono text-[11.5px] text-muted-foreground transition-colors hover:border-foreground hover:text-foreground cursor-pointer"
                  >
                    {copiedSha ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Готово</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Копировать</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-border py-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 text-[13px] text-muted-foreground sm:px-8">
          <div className="inline-flex items-center gap-2.5 text-foreground/80">
            <WebMark className="h-4 w-4" />
            <span>WEB — локальный плеер без телеметрии</span>
          </div>
          <div className="inline-flex items-center gap-3 font-mono text-[12px]">
            <a
              href={`https://github.com/${REPO}`}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-foreground"
            >
              GitHub
            </a>
            <span>·</span>
            <a
              href={`https://github.com/${REPO}/releases`}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-foreground"
            >
              Releases
            </a>
            <span>·</span>
            <a
              href={`https://github.com/${REPO}/blob/main/worker/relay.js`}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-foreground"
            >
              Relay
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
