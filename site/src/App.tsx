import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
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
import { GrainientBackdrop } from '@/components/grainient-backdrop';
import { SilkWebCanvas } from '@/components/silk-web-canvas';
import { ContainerScroll } from '@/components/aceternity/container-scroll';
import { FloatingDock } from '@/components/aceternity/floating-dock';
import { Compare } from '@/components/aceternity/compare';
import { cn } from '@/lib/utils';

const REPO = 'vizi1337/web-player';

interface ReleaseMeta {
  tag: string;
  setupName: string;
  setupUrl: string;
  setupSize: string;
  zipUrl: string;
  zipSize: string;
  sha256: string;
}

const DEFAULT_RELEASE: ReleaseMeta = {
  tag: 'v0.3.0',
  setupName: 'WEB-Setup-0.3.0.exe',
  setupUrl: `https://github.com/${REPO}/releases/download/v0.3.0/WEB-Setup-0.3.0.exe`,
  setupSize: '47.9 МБ',
  zipUrl: `https://github.com/${REPO}/releases/download/v0.3.0/WEB-portable.zip`,
  zipSize: '62.9 МБ',
  sha256: 'DF73E8FFE17C7D78EE7CBC6AAB3ED52750D6FFC6C568D58DF214AF4CA21BAF09'
};

interface ScreenItem {
  id: string;
  label: string;
  caption: string;
  src: string;
  auraDark: string;
  auraLight: string;
  icon: React.ReactNode;
}

const SCREENS: ScreenItem[] = [
  {
    id: 'home',
    label: 'Главная',
    caption: 'Персональные полки, живой фон под обложку и чистая рамка окна',
    src: './assets/screenshots/home.png',
    auraDark: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(44, 128, 168, 0.34), rgba(18, 42, 62, 0.12) 55%, transparent 78%)',
    auraLight: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(62, 132, 164, 0.18), transparent 76%)',
    icon: <Home className="h-4 w-4" />
  },
  {
    id: 'lyrics',
    label: 'Тексты',
    caption: 'Синхронные строки с переводом и виниловый режим в один клик',
    src: './assets/screenshots/lyrics.png',
    auraDark: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(138, 86, 118, 0.30), rgba(54, 28, 44, 0.12) 55%, transparent 78%)',
    auraLight: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(164, 108, 134, 0.17), transparent 76%)',
    icon: <Disc3 className="h-4 w-4" />
  },
  {
    id: 'silk',
    label: 'Паутина Silk',
    caption: 'Интерактивный граф рекомендаций с фильтрами настроения и языка',
    src: './assets/screenshots/silk.png',
    auraDark: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(76, 84, 178, 0.34), rgba(28, 30, 82, 0.14) 55%, transparent 78%)',
    auraLight: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(92, 98, 176, 0.18), transparent 76%)',
    icon: <Network className="h-4 w-4" />
  },
  {
    id: 'settings',
    label: 'Настройки',
    caption: 'Темы, шейдеры, встроенный Zero-VPN прокси и обновления в один клик',
    src: './assets/screenshots/settings.png',
    auraDark: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(206, 102, 58, 0.30), rgba(84, 38, 22, 0.12) 55%, transparent 78%)',
    auraLight: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(206, 102, 58, 0.18), transparent 76%)',
    icon: <Layers className="h-4 w-4" />
  },
  {
    id: 'milk',
    label: 'Молочная',
    caption: 'Мягкая дневная палитра с тёплой бумажной рамкой и контрастным доком',
    src: './assets/screenshots/milk.png',
    auraDark: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(214, 184, 142, 0.24), rgba(112, 88, 62, 0.10) 55%, transparent 78%)',
    auraLight: 'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(196, 156, 114, 0.22), transparent 76%)',
    icon: <Palette className="h-4 w-4" />
  }
];

const PRINCIPLES = [
  {
    id: 'novpn',
    title: 'Без VPN',
    detail: 'Встроенный IPv4 DoH и TCP-фрагментация открывают SoundCloud, Spotify, Deezer и тексты напрямую — без драйверов и чужих серверов.'
  },
  {
    id: 'silk',
    title: 'Паутина Silk',
    detail: 'Живой граф рекомендаций, который подстраивается под твой вкус, настроение и язык. Ненужных артистов легко убрать в чёрный список.'
  },
  {
    id: 'lyrics',
    title: 'Живые тексты',
    detail: 'Синхронные строки с мгновенным переводом, минималистичный винил и режим чистого фокуса без лишних панелей.'
  },
  {
    id: 'audio',
    title: 'Чистый звук',
    detail: 'Две деки Gapless и Crossfade, 8-полосный EQ, приглушение музыки в Discord (Auto-Duck) и локальные FLAC прямо с диска.'
  }
];

function formatMB(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

function CornerWebMark({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 36 36"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 7H31V33" />
      <path d="M31 7L10 21" />
      <path d="M31 7L20 30" />
      <path d="M22.5 7C22.2 10.6 24.4 13.8 27.6 14.5C29 14.8 30.2 14.6 31 14.3" />
      <path d="M14.5 7C14.2 13.8 18.6 19.8 24.8 21.8C27.2 22.6 29.4 22.5 31 22.1" />
      <path d="M7.5 7C7.8 17.5 14.6 26.2 24 29.4C26.7 30.3 29.1 30.2 31 29.8" />
    </svg>
  );
}

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('web-site-theme') !== 'paper';
    } catch {
      return true;
    }
  });
  const [scrolled, setScrolled] = useState(false);
  const [release, setRelease] = useState<ReleaseMeta>(DEFAULT_RELEASE);
  const [activeScreenId, setActiveScreenId] = useState('home');
  const [activePrinciple, setActivePrinciple] = useState<string>('novpn');
  const [copiedSha, setCopiedSha] = useState(false);

  const heroRef = useRef<HTMLElement>(null);
  const touchStartX = useRef(0);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('web-site-theme', isDark ? 'dark' : 'paper');
    } catch {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#0A0908' : '#F5F1E8');
  }, [isDark]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' }
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((rel) => {
        if (!alive || !rel || !Array.isArray(rel.assets)) return;
        const setup = rel.assets.find((a: { name?: string }) =>
          /WEB-Setup-.*\.exe$/i.test(a.name || '')
        );
        const zip = rel.assets.find((a: { name?: string }) =>
          /WEB-portable.*\.zip$/i.test(a.name || '')
        );
        const shaMatch = String(rel.body || '').match(/\b[A-Fa-f0-9]{64}\b/);
        setRelease((prev) => ({
          tag: rel.tag_name || prev.tag,
          setupName: setup?.name || prev.setupName,
          setupUrl: setup?.browser_download_url || prev.setupUrl,
          setupSize: setup?.size ? formatMB(setup.size) : prev.setupSize,
          zipUrl: zip?.browser_download_url || prev.zipUrl,
          zipSize: zip?.size ? formatMB(zip.size) : prev.zipSize,
          sha256: shaMatch ? shaMatch[0].toUpperCase() : prev.sha256
        }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const activeScreen = useMemo(
    () => SCREENS.find((s) => s.id === activeScreenId) || SCREENS[0],
    [activeScreenId]
  );

  const dockItems = useMemo(
    () => SCREENS.map((s) => ({ id: s.id, label: s.label, icon: s.icon })),
    []
  );

  const stepScreen = (delta: number) => {
    const idx = SCREENS.findIndex((s) => s.id === activeScreenId);
    const next = (idx + delta + SCREENS.length) % SCREENS.length;
    setActiveScreenId(SCREENS[next].id);
  };

  const copySha = async () => {
    try {
      await navigator.clipboard.writeText(release.sha256);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = release.sha256;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {}
      ta.remove();
    }
    setCopiedSha(true);
    window.setTimeout(() => setCopiedSha(false), 1800);
  };

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-accent selection:text-accent-foreground">
      {/* QUIET FLOATING HEADER */}
      <header
        className={cn(
          'fixed top-0 left-0 right-0 z-50 transition-all duration-400',
          scrolled
            ? 'bg-background/72 backdrop-blur-2xl border-b border-border'
            : 'bg-transparent border-b border-transparent'
        )}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6 sm:px-10">
          <a href="#top" className="group inline-flex items-center gap-2.5 text-foreground">
            <CornerWebMark className="h-[22px] w-[22px] transition-transform duration-500 ease-out group-hover:rotate-12" />
            <span className="text-[14px] font-semibold tracking-[0.14em]">WEB</span>
          </a>

          <nav className="hidden md:flex items-center gap-9 text-[13.5px] text-muted-foreground">
            <a href="#screens" className="transition-colors hover:text-foreground">
              Плеер
            </a>
            <a href="#features" className="transition-colors hover:text-foreground">
              Возможности
            </a>
            <a href="#themes" className="transition-colors hover:text-foreground">
              Темы
            </a>
            <a
              href={`https://github.com/${REPO}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
            >
              <span>GitHub</span>
              <ArrowUpRight className="h-3.5 w-3.5 opacity-60" />
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Светлая тема' : 'Тёмная тема'}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button asChild size="sm" variant="solid">
              <a href={release.setupUrl}>Скачать</a>
            </Button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* HERO — Liquid Grainient Atmosphere + Living Corner Spider-Web + Editorial Typography */}
        <section
          ref={heroRef}
          className="relative flex min-h-[70vh] items-center overflow-hidden pt-28 pb-12 sm:min-h-[74vh] sm:pt-32 sm:pb-16"
        >
          <GrainientBackdrop isDark={isDark} containerRef={heroRef} />
          <SilkWebCanvas isDark={isDark} containerRef={heroRef} />

          <div className="pointer-events-none relative z-20 mx-auto w-full max-w-6xl px-6 sm:px-10">
            <motion.h1
              initial={{ opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.9, ease: [0.19, 1, 0.22, 1] }}
              className="max-w-4xl text-[clamp(48px,8.6vw,122px)] font-medium leading-[0.94] tracking-[-0.045em] text-foreground"
            >
              Музыка{' '}
              <span className="font-editorial block font-normal text-[1.12em] leading-[0.95] tracking-[-0.02em] text-foreground/85">
                без лишнего шума
              </span>
            </motion.h1>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22, duration: 0.8, ease: [0.19, 1, 0.22, 1] }}
              className="mt-8 flex flex-col gap-6 sm:mt-10 md:flex-row md:items-end md:justify-between"
            >
              <p className="max-w-md text-[16px] leading-[1.65] text-foreground/72">
                SoundCloud, каталог Spotify и Deezer, локальные FLAC и паутина рекомендаций{' '}
                <span className="text-foreground font-medium">Silk</span> в одном минималистичном
                окне для Windows. Работает без VPN.
              </p>

              <div className="pointer-events-auto flex flex-wrap items-center gap-4">
                <Button asChild size="lg" variant="ember">
                  <a href={release.setupUrl}>
                    <Download className="h-4 w-4" />
                    <span>Скачать для Windows</span>
                  </a>
                </Button>
                <a
                  href={release.zipUrl}
                  className="inline-flex items-center gap-2 border-b border-border-strong pb-1 text-[13.5px] text-foreground/75 transition-colors hover:border-foreground hover:text-foreground"
                >
                  <span>Portable ZIP</span>
                  <span className="font-mono text-[12px] text-muted-foreground">{release.tag}</span>
                </a>
              </div>
            </motion.div>
          </div>
        </section>

        {/* PRODUCT STAGE — Adaptive Color Aura + 3D ContainerScroll + FloatingDock */}
        <section id="screens" className="relative pt-4 pb-16 sm:pt-8 sm:pb-24">
          {/* Smooth Screen-Reactive Ambient Bloom */}
          <motion.div
            key={`${activeScreen.id}-${isDark ? 'd' : 'l'}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[640px] w-full"
            style={{ background: isDark ? activeScreen.auraDark : activeScreen.auraLight }}
            aria-hidden="true"
          />

          <div className="relative z-10 mx-auto max-w-6xl px-6 sm:px-10">
            <ContainerScroll>
              <div
                className="overflow-hidden rounded-2xl bg-[#070606] shadow-[0_40px_110px_rgba(0,0,0,0.48)] ring-1 ring-white/10"
                onTouchStart={(e) => {
                  touchStartX.current = e.touches[0]?.clientX || 0;
                }}
                onTouchEnd={(e) => {
                  const dx = (e.changedTouches[0]?.clientX || 0) - touchStartX.current;
                  if (Math.abs(dx) > 40) stepScreen(dx < 0 ? 1 : -1);
                }}
              >
                <div className="relative aspect-[1360/840] w-full overflow-hidden bg-[#070606]">
                  <AnimatePresence mode="wait">
                    <motion.img
                      key={activeScreen.id}
                      src={activeScreen.src}
                      alt={`WEB — ${activeScreen.label}`}
                      initial={{ opacity: 0, scale: 1.015 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.992 }}
                      transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  </AnimatePresence>
                </div>
              </div>
            </ContainerScroll>

            <div className="mt-9 flex flex-col items-center gap-4">
              <FloatingDock
                items={dockItems}
                activeId={activeScreenId}
                onSelect={setActiveScreenId}
              />
              <AnimatePresence mode="wait">
                <motion.p
                  key={activeScreen.id}
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -5 }}
                  transition={{ duration: 0.22 }}
                  className="max-w-lg text-center text-[14px] leading-relaxed text-muted-foreground"
                >
                  <span className="font-medium text-foreground">{activeScreen.label}</span>
                  <span className="mx-2 text-border-strong">·</span>
                  <span>{activeScreen.caption}</span>
                </motion.p>
              </AnimatePresence>
            </div>
          </div>
        </section>

        {/* EDITORIAL INDEX — Pure Minimalist Typography, Zero Cards, Zero Diagrams */}
        <section id="features" className="py-20 sm:py-32">
          <div className="mx-auto max-w-6xl px-6 sm:px-10">
            <div className="mb-14 max-w-xl">
              <h2 className="text-[clamp(32px,4.4vw,54px)] font-medium leading-[1.02] tracking-[-0.04em]">
                Всё, что нужно{' '}
                <span className="font-editorial font-normal text-[1.12em] text-accent">
                  для звука
                </span>
              </h2>
            </div>

            <div className="border-t border-border">
              {PRINCIPLES.map((item) => {
                const isHot = activePrinciple === item.id;
                return (
                  <div
                    key={item.id}
                    onMouseEnter={() => setActivePrinciple(item.id)}
                    onClick={() => setActivePrinciple(item.id)}
                    className="group relative grid grid-cols-1 gap-3 border-b border-border py-8 transition-colors sm:grid-cols-12 sm:items-baseline sm:gap-8 sm:py-10 cursor-default"
                  >
                    {isHot && (
                      <motion.span
                        layoutId="principleEmberBar"
                        transition={{ type: 'spring', stiffness: 320, damping: 32 }}
                        className="pointer-events-none absolute top-0 left-0 h-[1.5px] w-24 bg-accent"
                      />
                    )}
                    <div className="sm:col-span-4 flex items-center gap-3">
                      <span
                        className={cn(
                          'h-1.5 w-1.5 rounded-full transition-colors duration-300',
                          isHot ? 'bg-accent' : 'bg-border-strong'
                        )}
                      />
                      <h3
                        className={cn(
                          'text-[22px] sm:text-[26px] font-medium tracking-[-0.03em] transition-colors duration-300',
                          isHot ? 'text-foreground' : 'text-foreground/65 group-hover:text-foreground'
                        )}
                      >
                        {item.title}
                      </h3>
                    </div>
                    <p
                      className={cn(
                        'sm:col-span-8 max-w-xl text-[15.5px] leading-[1.68] transition-colors duration-300',
                        isHot ? 'text-foreground/82' : 'text-muted-foreground'
                      )}
                    >
                      {item.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* TWO ATMOSPHERES — Dark Aurora vs Warm Milk Compare Wipe */}
        <section id="themes" className="py-16 sm:py-28">
          <div className="mx-auto max-w-6xl px-6 sm:px-10">
            <div className="mb-10 flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <h2 className="text-[clamp(32px,4.4vw,54px)] font-medium leading-[1.02] tracking-[-0.04em]">
                Две{' '}
                <span className="font-editorial font-normal text-[1.12em] text-accent">
                  среды
                </span>
              </h2>
              <p className="max-w-md text-[15px] leading-relaxed text-muted-foreground">
                Глубокий обсидиан ночью и тёплое молоко днём. Фон мягко подстраивается под цвета
                текущей обложки — потяни разделитель.
              </p>
            </div>

            <Compare
              firstImage="./assets/screenshots/home.png"
              secondImage="./assets/screenshots/milk.png"
              firstLabel="Dark · Aurora"
              secondLabel="Milk · Aurora"
              initialPercent={52}
              className="shadow-[0_32px_90px_rgba(0,0,0,0.34)]"
            />
          </div>
        </section>

        {/* MONUMENTAL QUIET FINALE — Full-Bleed Surface, No Boxed Card */}
        <section id="download" className="relative overflow-hidden border-t border-border py-24 sm:py-36">
          {/* Subtle Warm Glow + Corner Spider-Web Silhouette */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: isDark
                ? 'radial-gradient(ellipse 60% 70% at 85% 90%, rgba(217, 107, 67, 0.14), transparent 72%)'
                : 'radial-gradient(ellipse 60% 70% at 85% 90%, rgba(196, 85, 45, 0.10), transparent 72%)'
            }}
            aria-hidden="true"
          />

          <svg
            className="pointer-events-none absolute -bottom-4 -right-4 h-64 w-64 text-foreground opacity-[0.07] sm:h-96 sm:w-96"
            viewBox="0 0 360 360"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="344" y1="344" x2="16" y2="344" strokeWidth="4.5" />
            <line x1="344" y1="344" x2="344" y2="16" strokeWidth="4.5" />
            <line x1="344" y1="344" x2="70" y2="210" strokeWidth="3.8" />
            <line x1="344" y1="344" x2="210" y2="70" strokeWidth="3.8" />
            <path d="M262 344 Q274 286 344 264" strokeWidth="3.6" />
            <path d="M172 344 Q202 218 344 176" strokeWidth="3.6" />
            <path d="M82 344 Q130 144 344 86" strokeWidth="3.6" />
          </svg>

          <div className="relative z-10 mx-auto max-w-6xl px-6 sm:px-10">
            <h2 className="max-w-3xl text-[clamp(42px,6.8vw,88px)] font-medium leading-[0.95] tracking-[-0.045em]">
              Поставь{' '}
              <span className="font-editorial font-normal text-[1.12em] text-accent">
                и слушай.
              </span>
            </h2>

            <p className="mt-6 max-w-md text-[15.5px] leading-[1.65] text-muted-foreground">
              Без прав администратора, аккаунтов и рекламы. Обновляется в один клик прямо из
              настроек.
            </p>

            <div className="mt-10 flex flex-wrap items-center gap-4">
              <Button asChild size="lg" variant="ember" className="w-full sm:w-auto">
                <a href={release.setupUrl}>
                  <Download className="h-4 w-4" />
                  <span>{release.setupName}</span>
                </a>
              </Button>
              <Button asChild variant="bordered" size="lg" className="w-full sm:w-auto">
                <a href={release.zipUrl}>
                  <span>Portable ZIP</span>
                  <span className="font-mono text-[12px] text-muted-foreground">
                    {release.zipSize}
                  </span>
                </a>
              </Button>
            </div>

            <div className="mt-8 flex max-w-md min-w-0 items-center gap-3 text-[12px] text-muted-foreground">
              <span className="shrink-0 font-mono opacity-70">SHA256</span>
              <code className="min-w-0 flex-1 truncate font-mono opacity-80">{release.sha256}</code>
              <button
                type="button"
                onClick={copySha}
                className="inline-flex shrink-0 items-center gap-1.5 text-foreground/75 transition-colors hover:text-accent cursor-pointer"
              >
                {copiedSha ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-accent" />
                    <span>Скопировано</span>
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
        </section>
      </main>

      <footer className="border-t border-border py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 text-[13px] text-muted-foreground sm:px-10">
          <div className="inline-flex items-center gap-2.5">
            <CornerWebMark className="h-4 w-4 text-foreground/75" />
            <span>WEB · Windows 10 / 11 · {release.tag}</span>
          </div>
          <div className="flex items-center gap-6">
            <a
              href={`https://github.com/${REPO}`}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-foreground"
            >
              GitHub
            </a>
            <a
              href={`https://github.com/${REPO}/releases`}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-foreground"
            >
              Релизы
            </a>
            <a href="#top" className="transition-colors hover:text-foreground">
              Наверх
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
