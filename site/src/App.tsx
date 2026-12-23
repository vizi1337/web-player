import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUp,
  ArrowUpRight,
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
}

const DEFAULT_RELEASE: ReleaseMeta = {
  tag: 'v0.3.0',
  setupName: 'WEB-Setup-0.3.0.exe',
  setupUrl: `https://github.com/${REPO}/releases/download/v0.3.0/WEB-Setup-0.3.0.exe`,
  setupSize: '47.9 МБ',
  zipUrl: `https://github.com/${REPO}/releases/download/v0.3.0/WEB-portable.zip`,
  zipSize: '62.9 МБ'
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
    auraDark:
      'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(44, 128, 168, 0.34), rgba(18, 42, 62, 0.12) 55%, transparent 78%)',
    auraLight:
      'radial-gradient(ellipse 72% 62% at 50% 48%, rgba(56, 134, 168, 0.30), rgba(110, 168, 192, 0.14) 55%, transparent 78%)',
    icon: <Home className="h-4 w-4" />
  },
  {
    id: 'lyrics',
    label: 'Тексты',
    caption: 'Синхронные строки с переводом и виниловый режим в один клик',
    src: './assets/screenshots/lyrics.png',
    auraDark:
      'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(138, 86, 118, 0.30), rgba(54, 28, 44, 0.12) 55%, transparent 78%)',
    auraLight:
      'radial-gradient(ellipse 72% 62% at 50% 48%, rgba(164, 96, 132, 0.28), rgba(196, 146, 168, 0.12) 55%, transparent 78%)',
    icon: <Disc3 className="h-4 w-4" />
  },
  {
    id: 'silk',
    label: 'Паутина Silk',
    caption: 'Интерактивный граф рекомендаций с фильтрами настроения и языка',
    src: './assets/screenshots/silk.png',
    auraDark:
      'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(76, 84, 178, 0.34), rgba(28, 30, 82, 0.14) 55%, transparent 78%)',
    auraLight:
      'radial-gradient(ellipse 72% 62% at 50% 48%, rgba(88, 96, 184, 0.28), rgba(132, 138, 206, 0.12) 55%, transparent 78%)',
    icon: <Network className="h-4 w-4" />
  },
  {
    id: 'settings',
    label: 'Настройки',
    caption: 'Темы, шейдеры, встроенный Zero-VPN прокси и обновления в один клик',
    src: './assets/screenshots/settings.png',
    auraDark:
      'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(206, 102, 58, 0.30), rgba(84, 38, 22, 0.12) 55%, transparent 78%)',
    auraLight:
      'radial-gradient(ellipse 72% 62% at 50% 48%, rgba(212, 108, 62, 0.28), rgba(232, 162, 126, 0.14) 55%, transparent 78%)',
    icon: <Layers className="h-4 w-4" />
  },
  {
    id: 'milk',
    label: 'Молочная',
    caption: 'Мягкая дневная палитра с тёплой бумажной рамкой и контрастным доком',
    src: './assets/screenshots/milk.png',
    auraDark:
      'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(214, 184, 142, 0.24), rgba(112, 88, 62, 0.10) 55%, transparent 78%)',
    auraLight:
      'radial-gradient(ellipse 72% 62% at 50% 48%, rgba(204, 150, 98, 0.32), rgba(228, 192, 152, 0.14) 55%, transparent 78%)',
    icon: <Palette className="h-4 w-4" />
  }
];

interface FeatureItem {
  id: string;
  title: string;
  short: string;
  detail: string;
  previewSrc: string;
  previewPos: string;
  previewZoom: number;
  tag: string;
  glowDark: string;
  glowLight: string;
}

const FEATURES: FeatureItem[] = [
  {
    id: 'novpn',
    title: 'Без VPN',
    short: 'DoH и TCP-фрагментация внутри',
    detail:
      'Встроенный локальный прокси открывает SoundCloud, Spotify, Deezer и тексты напрямую — без драйверов, прав администратора и сторонних серверов.',
    previewSrc: './assets/screenshots/settings.png',
    previewPos: '50% 42%',
    previewZoom: 1.06,
    tag: 'IPv4 DoH · TCP-split',
    glowDark: 'radial-gradient(circle at 65% 45%, rgba(217, 107, 67, 0.26), transparent 68%)',
    glowLight: 'radial-gradient(circle at 65% 45%, rgba(212, 108, 62, 0.28), transparent 68%)'
  },
  {
    id: 'silk',
    title: 'Паутина Silk',
    short: 'Живой граф рекомендаций',
    detail:
      'Подстраивается под твой вкус, настроение и язык. Любого артиста или трек можно убрать в чёрный список в один клик.',
    previewSrc: './assets/screenshots/silk.png',
    previewPos: '50% 44%',
    previewZoom: 1.12,
    tag: 'Знакомое · Баланс · Открытия',
    glowDark: 'radial-gradient(circle at 50% 50%, rgba(86, 94, 196, 0.30), transparent 68%)',
    glowLight: 'radial-gradient(circle at 50% 50%, rgba(92, 100, 196, 0.26), transparent 68%)'
  },
  {
    id: 'lyrics',
    title: 'Живые тексты',
    short: 'Синхронные строки и винил',
    detail:
      'Таймкоды под текущий бит, мгновенный перевод, минималистичная пластинка и режим фокуса, убирающий лишний интерфейс.',
    previewSrc: './assets/screenshots/lyrics.png',
    previewPos: '50% 48%',
    previewZoom: 1.05,
    tag: 'Live Lyrics · Винил',
    glowDark: 'radial-gradient(circle at 55% 45%, rgba(154, 96, 132, 0.28), transparent 68%)',
    glowLight: 'radial-gradient(circle at 55% 45%, rgba(168, 102, 138, 0.26), transparent 68%)'
  },
  {
    id: 'audio',
    title: 'Чистый звук',
    short: 'Gapless, EQ и локальные FLAC',
    detail:
      'Две независимые деки для бесшовных переходов, 8-полосный эквалайзер, приглушение музыки в Discord (Auto-Duck) и воспроизведение папок с диска.',
    previewSrc: './assets/screenshots/home.png',
    previewPos: '50% 82%',
    previewZoom: 1.04,
    tag: 'Dual-Deck · Auto-Duck · FLAC',
    glowDark: 'radial-gradient(circle at 48% 55%, rgba(44, 134, 174, 0.28), transparent 68%)',
    glowLight: 'radial-gradient(circle at 48% 55%, rgba(56, 138, 174, 0.28), transparent 68%)'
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
  const [activeFeatureId, setActiveFeatureId] = useState<string>('novpn');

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
        setRelease((prev) => ({
          tag: rel.tag_name || prev.tag,
          setupName: setup?.name || prev.setupName,
          setupUrl: setup?.browser_download_url || prev.setupUrl,
          setupSize: setup?.size ? formatMB(setup.size) : prev.setupSize,
          zipUrl: zip?.browser_download_url || prev.zipUrl,
          zipSize: zip?.size ? formatMB(zip.size) : prev.zipSize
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

  const activeFeature = useMemo(
    () => FEATURES.find((f) => f.id === activeFeatureId) || FEATURES[0],
    [activeFeatureId]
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
        {/* HERO — Liquid Grainient Atmosphere + Sculptural Corner Spider-Web + Editorial Typography */}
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
              <p className="max-w-md text-[16px] leading-[1.65] text-foreground/75">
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
                  className="inline-flex items-center gap-2 border-b border-border-strong pb-1 text-[13.5px] text-foreground/78 transition-colors hover:border-foreground hover:text-foreground"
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
                className="overflow-hidden rounded-2xl bg-[#070606] shadow-[0_36px_100px_rgba(0,0,0,0.28)] dark:shadow-[0_40px_110px_rgba(0,0,0,0.52)] ring-1 ring-black/10 dark:ring-white/10"
                onTouchStart={(e) => {
                  touchStartX.current = e.touches[0]?.clientX || 0;
                }}
                onTouchEnd={(e) => {
                  const dx = (e.changedTouches[0]?.clientX || 0) - touchStartX.current;
                  if (Math.abs(dx) > 40) stepScreen(dx < 0 ? 1 : -1);
                }}
              >
                <div className="relative aspect-[1360/840] w-full overflow-hidden bg-[#070606]">
                  <AnimatePresence initial={false}>
                    <motion.img
                      key={activeScreen.id}
                      src={activeScreen.src}
                      alt={`WEB — ${activeScreen.label}`}
                      initial={{ opacity: 0, scale: 1.015 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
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

        {/* INTERACTIVE EDITORIAL FEATURES — Split Typography + Live App Preview Stage */}
        <section id="features" className="relative py-20 sm:py-28">
          <div className="mx-auto max-w-6xl px-6 sm:px-10">
            <div className="mb-12 max-w-xl">
              <h2 className="text-[clamp(32px,4.4vw,54px)] font-medium leading-[1.02] tracking-[-0.04em]">
                Всё, что нужно{' '}
                <span className="font-editorial font-normal text-[1.12em] text-accent">
                  для звука
                </span>
              </h2>
            </div>

            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
              {/* Left: Interactive Minimalist Accordion List */}
              <div className="lg:col-span-5 border-t border-border">
                {FEATURES.map((item) => {
                  const isHot = activeFeatureId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveFeatureId(item.id)}
                      onClick={() => setActiveFeatureId(item.id)}
                      className="group relative block w-full border-b border-border py-6 text-left transition-colors cursor-pointer"
                    >
                      {isHot && (
                        <motion.span
                          layoutId="featureEmberLine"
                          transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                          className="pointer-events-none absolute top-0 left-0 h-[1.5px] w-full bg-accent"
                        />
                      )}

                      <div className="flex items-baseline justify-between gap-4">
                        <h3
                          className={cn(
                            'text-[22px] sm:text-[24px] font-medium tracking-[-0.03em] transition-colors duration-300',
                            isHot
                              ? 'text-foreground'
                              : 'text-foreground/55 group-hover:text-foreground/85'
                          )}
                        >
                          {item.title}
                        </h3>
                        <span
                          className={cn(
                            'text-[12.5px] transition-colors duration-300 shrink-0',
                            isHot ? 'text-accent' : 'text-muted-foreground/70'
                          )}
                        >
                          {item.short}
                        </span>
                      </div>

                      <AnimatePresence initial={false}>
                        {isHot && (
                          <motion.div
                            key={`${item.id}-body`}
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                            className="overflow-hidden"
                          >
                            <p className="pt-3 text-[14.5px] leading-[1.65] text-muted-foreground">
                              {item.detail}
                            </p>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </button>
                  );
                })}
              </div>

              {/* Right: Live Framed App Preview with Reactive Ambient Glow */}
              <div className="relative lg:col-span-7">
                <motion.div
                  key={`${activeFeature.id}-glow-${isDark ? 'd' : 'l'}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.65 }}
                  className="pointer-events-none absolute -inset-8 rounded-[36px]"
                  style={{
                    background: isDark ? activeFeature.glowDark : activeFeature.glowLight
                  }}
                  aria-hidden="true"
                />

                <div className="relative overflow-hidden rounded-2xl bg-[#070606] shadow-[0_30px_80px_rgba(0,0,0,0.22)] dark:shadow-[0_32px_90px_rgba(0,0,0,0.5)] ring-1 ring-black/10 dark:ring-white/10">
                  <div className="relative aspect-[16/10] w-full overflow-hidden">
                    <AnimatePresence initial={false}>
                      <motion.img
                        key={activeFeature.id}
                        src={activeFeature.previewSrc}
                        alt={`WEB — ${activeFeature.title}`}
                        initial={{ opacity: 0, scale: activeFeature.previewZoom + 0.03 }}
                        animate={{ opacity: 1, scale: activeFeature.previewZoom }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                        style={{ objectPosition: activeFeature.previewPos }}
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                    </AnimatePresence>

                    {/* Subtle Floating Label Pill */}
                    <div className="pointer-events-none absolute bottom-3.5 left-3.5 z-10">
                      <AnimatePresence mode="wait">
                        <motion.span
                          key={activeFeature.tag}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.25 }}
                          className="inline-flex items-center gap-2 rounded-full bg-black/72 px-3.5 py-1.5 font-mono text-[11.5px] text-white/90 backdrop-blur-md ring-1 ring-white/12"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                          <span>{activeFeature.tag}</span>
                        </motion.span>
                      </AnimatePresence>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* TWO ATMOSPHERES — Dark Aurora vs Warm Milk Compare Wipe */}
        <section id="themes" className="py-16 sm:py-24">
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
              className="shadow-[0_28px_80px_rgba(0,0,0,0.18)] dark:shadow-[0_32px_90px_rgba(0,0,0,0.42)]"
            />
          </div>
        </section>

        {/* MONUMENTAL QUIET FINALE — Full-Bleed Surface, No SHA256 Clutter */}
        <section
          id="download"
          className="relative overflow-hidden border-t border-border py-24 sm:py-32"
        >
          {/* Subtle Warm Glow + Corner Spider-Web Silhouette */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: isDark
                ? 'radial-gradient(ellipse 65% 75% at 86% 90%, rgba(217, 107, 67, 0.16), transparent 72%)'
                : 'radial-gradient(ellipse 68% 80% at 86% 90%, rgba(213, 115, 73, 0.24), rgba(173, 201, 206, 0.16) 45%, transparent 74%)'
            }}
            aria-hidden="true"
          />

          <svg
            className="pointer-events-none absolute -bottom-4 -right-4 h-64 w-64 text-foreground opacity-[0.07] dark:opacity-[0.07] sm:h-96 sm:w-96"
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
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-7">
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
            <a
              href="#top"
              aria-label="Наверх"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-all duration-200 hover:-translate-y-0.5 hover:border-foreground hover:text-foreground"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
