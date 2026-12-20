import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { useI18n, type Language } from '../../app/I18nProvider';
import './IntroAnimation.css';

const INTRO_DURATION_MS = 50_000;
const INTRO_SEEN_KEY = 'lbi_intro_seen';

const SCENE_TIMELINE = [
  {
    id: 'problem',
    start: 0,
    end: 6_000,
    title: 'The Problem',
    headline: 'Local businesses have potential.',
    detail: 'But opportunities remain disconnected.',
  },
  {
    id: 'brand',
    start: 6_000,
    end: 12_000,
    title: 'Introducing LBI',
    headline: 'Local Business Investor',
    detail: 'One connected business ecosystem.',
  },
  {
    id: 'owner',
    start: 12_000,
    end: 20_000,
    title: 'Business Owner Intelligence',
    headline: 'Manage your business.',
    detail: 'Understand your finances.',
    extra: 'Discover growth opportunities.',
  },
  {
    id: 'ai',
    start: 20_000,
    end: 28_000,
    title: 'Master AI Intelligence',
    headline: 'Powered by Master AI',
    detail: 'Business Intelligence.',
    extra: 'Financial Intelligence.',
  },
  {
    id: 'investor',
    start: 28_000,
    end: 36_000,
    title: 'Investor Intelligence',
    headline: 'Discover opportunities.',
    detail: 'Evaluate business risks.',
    extra: 'Make informed investment decisions.',
  },
  {
    id: 'ecosystem',
    start: 36_000,
    end: 44_000,
    title: 'Connected Ecosystem',
    headline: 'One Platform.',
    detail: 'Every Local Business.',
    extra: 'More Opportunities.',
  },
  {
    id: 'finale',
    start: 44_000,
    end: INTRO_DURATION_MS,
    title: 'Final Brand Reveal',
    headline: 'Local Business Investor',
    detail: 'One Platform. Every Local Business. More Opportunities.',
  },
] as const;

const AI_NODES = [
  'Business Analyst',
  'Financial Analyst',
  'Document Analyst',
  'Deal Analyst',
  'Risk Analyst',
  'Root Cause Analysis',
  'Investor Intelligence',
] as const;

const PORTALS = ['Business Owner', 'Investor', 'Admin', 'Customer'] as const;
const ECOSYSTEM_TOOLS = [
  'Master AI',
  'MongoDB Atlas',
  'Business Analytics',
  'Document Intelligence',
  'Risk Intelligence',
  'Multilingual Support',
] as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function markIntroSeen(): void {
  try {
    window.sessionStorage.setItem(INTRO_SEEN_KEY, 'true');
  } catch {
    // The intro remains skippable when session storage is unavailable.
  }
}

function formatTime(milliseconds: number, language: Language): string {
  const totalSeconds = Math.floor(milliseconds / 1_000);
  const format = new Intl.NumberFormat(language, {
    minimumIntegerDigits: 2,
    maximumFractionDigits: 0,
    useGrouping: false,
  });
  return `${format.format(Math.floor(totalSeconds / 60))}:${format.format(totalSeconds % 60)}`;
}

function localizedSceneLabel(
  template: string,
  current: number,
  total: number,
  language: Language,
): string {
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 0 });
  return template
    .replace('{current}', format.format(current))
    .replace('{total}', format.format(total));
}

function playIntroChime(context: AudioContext): () => void {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const now = context.currentTime;
  let ended = false;

  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(523.25, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.012, now + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.addEventListener(
    'ended',
    () => {
      ended = true;
      oscillator.disconnect();
      gain.disconnect();
    },
    { once: true },
  );
  oscillator.start(now);
  oscillator.stop(now + 0.74);

  return () => {
    if (!ended) oscillator.stop();
  };
}

function GoldenParticleBackground() {
  return (
    <div className="lbi-intro-particles" aria-hidden="true">
      {Array.from({ length: 28 }, (_, index) => {
        const style = {
          '--particle-x': `${(index * 37 + 13) % 100}%`,
          '--particle-y': `${(index * 53 + 7) % 100}%`,
          '--particle-delay': `${(index % 9) * -0.7}s`,
          '--particle-duration': `${5 + (index % 5)}s`,
        } as CSSProperties;
        return <span key={index} style={style} />;
      })}
    </div>
  );
}

function ProblemVisualization() {
  const { t } = useI18n();
  const problems = [
    'Paper-based financial records',
    'Disconnected business information',
    'Investor discovery challenges',
    'Unclear financial risks',
  ] as const;

  return (
    <div className="lbi-intro-problem-grid">
      {problems.map((problem, index) => (
        <article className="lbi-intro-problem-card" key={problem}>
          <span className="lbi-intro-card-index" aria-hidden="true">
            0{index + 1}
          </span>
          <span className="lbi-intro-problem-dot" aria-hidden="true" />
          <p>{t(problem)}</p>
        </article>
      ))}
    </div>
  );
}

function BrandReveal() {
  const { t } = useI18n();
  return (
    <div className="lbi-intro-brand-reveal">
      <span className="lbi-intro-orbit lbi-intro-orbit-one" aria-hidden="true" />
      <span className="lbi-intro-orbit lbi-intro-orbit-two" aria-hidden="true" />
      <div className="lbi-intro-logo-mark">LBI</div>
      <p>{t('One connected business ecosystem.')}</p>
    </div>
  );
}

function AnimatedFinancialCharts() {
  const { t } = useI18n();
  const bars = [34, 52, 43, 69, 57, 82, 72, 94, 78, 100];

  return (
    <div
      className="lbi-intro-dashboard"
      aria-label={t('Conceptual visualization — not live financial or investment data.')}
    >
      <div className="lbi-intro-dashboard-head">
        <span className="lbi-intro-dashboard-mark" aria-hidden="true">
          LBI
        </span>
        <span>{t('Business Owner')}</span>
        <span className="lbi-intro-live-dot" aria-hidden="true" />
      </div>
      <div className="lbi-intro-dashboard-kpis">
        {(['Revenue', 'Expenses', 'Profit & loss', 'Operations'] as const).map((label, index) => (
          <div className="lbi-intro-mini-kpi" key={label}>
            <span>{t(label)}</span>
            <i className={`lbi-intro-kpi-line lbi-intro-kpi-line-${index + 1}`} />
          </div>
        ))}
      </div>
      <div className="lbi-intro-chart-card">
        <div className="lbi-intro-chart-labels">
          <span>{t('Revenue')}</span>
          <span>{t('Expenses')}</span>
        </div>
        <div className="lbi-intro-bar-chart" aria-hidden="true">
          {bars.map((height, index) => (
            <span
              key={index}
              style={
                { '--bar-height': `${height}%`, '--bar-delay': `${index * 70}ms` } as CSSProperties
              }
            />
          ))}
        </div>
        <svg className="lbi-intro-trend-line" viewBox="0 0 400 112" fill="none" aria-hidden="true">
          <path d="M5 86 C42 82 48 45 84 54 S130 76 164 48 S218 30 249 43 S302 54 335 24 S375 32 395 10" />
        </svg>
      </div>
      <p className="lbi-intro-concept-note">
        {t('Conceptual visualization — not live financial or investment data.')}
      </p>
    </div>
  );
}

function AINetworkVisualization() {
  const { t } = useI18n();
  return (
    <div className="lbi-intro-ai-network">
      <svg viewBox="0 0 640 440" className="lbi-intro-network-lines" aria-hidden="true">
        <line x1="320" y1="218" x2="105" y2="78" />
        <line x1="320" y1="218" x2="318" y2="56" />
        <line x1="320" y1="218" x2="530" y2="91" />
        <line x1="320" y1="218" x2="558" y2="221" />
        <line x1="320" y1="218" x2="510" y2="357" />
        <line x1="320" y1="218" x2="306" y2="390" />
        <line x1="320" y1="218" x2="92" y2="336" />
      </svg>
      <div className="lbi-intro-ai-core">
        <span className="lbi-intro-ai-pulse" aria-hidden="true" />
        <strong>{t('Master AI')}</strong>
        <span>{t('Evidence-Based Decisions.')}</span>
      </div>
      {AI_NODES.map((node, index) => (
        <div className={`lbi-intro-ai-node lbi-intro-ai-node-${index + 1}`} key={node}>
          <span aria-hidden="true" />
          {t(node)}
        </div>
      ))}
    </div>
  );
}

function InvestorVisualization() {
  const { t } = useI18n();
  return (
    <div className="lbi-intro-investor-board">
      <div className="lbi-intro-opportunity-card">
        <span className="lbi-intro-opportunity-symbol" aria-hidden="true">
          ◇
        </span>
        <div>
          <strong>{t('Business opportunities')}</strong>
          <span>{t('Simulated investment workflow')}</span>
        </div>
      </div>
      <div className="lbi-intro-investor-steps">
        {(
          [
            'Discover opportunities.',
            'Compare opportunities',
            'Due diligence',
            'Investor watchlist',
          ] as const
        ).map((step, index) => (
          <div className="lbi-intro-investor-step" key={step}>
            <span>{index + 1}</span>
            <p>{t(step)}</p>
          </div>
        ))}
      </div>
      <div className="lbi-intro-investor-chart" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>
      <p className="lbi-intro-concept-note">
        {t('Conceptual visualization — not live financial or investment data.')}
      </p>
    </div>
  );
}

function PortalConnectionAnimation() {
  const { t } = useI18n();
  return (
    <div className="lbi-intro-ecosystem">
      <svg className="lbi-intro-portal-lines" viewBox="0 0 600 270" aria-hidden="true">
        <path d="M105 55 C210 55 206 130 300 130 S390 55 495 55" />
        <path d="M105 215 C210 215 206 140 300 140 S390 215 495 215" />
        <path d="M105 55 C110 130 105 170 105 215 M495 55 C490 130 495 170 495 215" />
      </svg>
      <div className="lbi-intro-portal-grid">
        {PORTALS.map((portal, index) => (
          <div className={`lbi-intro-portal-node lbi-intro-portal-node-${index + 1}`} key={portal}>
            <span aria-hidden="true">{index + 1}</span>
            {t(portal)}
          </div>
        ))}
        <div className="lbi-intro-portal-hub">{t('Master AI')}</div>
      </div>
      <div className="lbi-intro-ecosystem-footer">
        <div className="lbi-intro-india-map">
          <svg
            viewBox="0 0 170 190"
            role="img"
            aria-label={t('Conceptual expansion from Andhra Pradesh.')}
          >
            <path d="M65 8 103 14 130 34 145 59 133 80 148 101 129 123 119 146 99 180 81 163 69 143 52 132 39 108 25 88 34 66 23 48 42 27Z" />
            <circle cx="119" cy="127" r="7" />
            <circle cx="119" cy="127" r="15" />
          </svg>
          <span>{t('Conceptual expansion from Andhra Pradesh.')}</span>
        </div>
        <div className="lbi-intro-tech-list">
          {ECOSYSTEM_TOOLS.map((tool) => (
            <span key={tool}>{t(tool)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function FinalLogoReveal() {
  const { t } = useI18n();
  return (
    <div className="lbi-intro-finale">
      <span className="lbi-intro-finale-ring lbi-intro-finale-ring-one" aria-hidden="true" />
      <span className="lbi-intro-finale-ring lbi-intro-finale-ring-two" aria-hidden="true" />
      <div className="lbi-intro-logo-mark lbi-intro-logo-mark-large">LBI</div>
      <p className="lbi-intro-finale-name">{t('LBI — Local Business Investor')}</p>
      <p className="lbi-intro-finale-tagline">
        {t('One Platform. Every Local Business. More Opportunities.')}
      </p>
    </div>
  );
}

function SceneVisual({ sceneId }: { sceneId: (typeof SCENE_TIMELINE)[number]['id'] }) {
  switch (sceneId) {
    case 'problem':
      return <ProblemVisualization />;
    case 'brand':
      return <BrandReveal />;
    case 'owner':
      return <AnimatedFinancialCharts />;
    case 'ai':
      return <AINetworkVisualization />;
    case 'investor':
      return <InvestorVisualization />;
    case 'ecosystem':
      return <PortalConnectionAnimation />;
    case 'finale':
      return <FinalLogoReveal />;
  }
}

function SceneTimeline({
  elapsedMs,
  sceneIndex,
  language,
}: {
  elapsedMs: number;
  sceneIndex: number;
  language: Language;
}) {
  const { t } = useI18n();
  const progress = Math.min(100, (elapsedMs / INTRO_DURATION_MS) * 100);
  const sceneLabel = localizedSceneLabel(
    t('Scene {current} of {total}'),
    sceneIndex + 1,
    SCENE_TIMELINE.length,
    language,
  );

  return (
    <div className="lbi-intro-timeline">
      <div className="lbi-intro-timeline-track" aria-hidden="true">
        <span style={{ width: `${progress}%` }} />
        {SCENE_TIMELINE.map((scene, index) => (
          <i
            key={scene.id}
            className={index <= sceneIndex ? 'is-reached' : ''}
            style={{ left: `${(scene.start / INTRO_DURATION_MS) * 100}%` }}
          />
        ))}
      </div>
      <div
        className="lbi-intro-timeline-meta"
        role="progressbar"
        aria-label={t('Scene progress')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
        aria-valuetext={`${sceneLabel} — ${formatTime(elapsedMs, language)} / ${formatTime(INTRO_DURATION_MS, language)}`}
      >
        <span>{sceneLabel}</span>
        <span>
          {formatTime(elapsedMs, language)} / {formatTime(INTRO_DURATION_MS, language)}
        </span>
      </div>
    </div>
  );
}

function IntroControls({
  isPlaying,
  isSoundEnabled,
  onTogglePlayback,
  onToggleSound,
  onSkip,
}: {
  isPlaying: boolean;
  isSoundEnabled: boolean;
  onTogglePlayback: () => void;
  onToggleSound: () => void;
  onSkip: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="lbi-intro-controls">
      <span className="lbi-intro-tagline">
        {t('One Platform. Every Local Business. More Opportunities.')}
      </span>
      <div>
        <button
          type="button"
          className="lbi-intro-button lbi-intro-button-secondary"
          onClick={onToggleSound}
          aria-label={t(isSoundEnabled ? 'Sound On' : 'Sound Off')}
          aria-pressed={isSoundEnabled}
        >
          {t(isSoundEnabled ? 'Sound On' : 'Sound Off')}
        </button>
        <button
          type="button"
          className="lbi-intro-button lbi-intro-button-secondary"
          onClick={onTogglePlayback}
          aria-label={t(isPlaying ? 'Pause Animation' : 'Resume Animation')}
          aria-pressed={!isPlaying}
        >
          {t(isPlaying ? 'Pause Animation' : 'Resume Animation')}
        </button>
        <button
          type="button"
          className="lbi-intro-button lbi-intro-button-primary"
          onClick={onSkip}
        >
          {t('Skip Intro')}
        </button>
      </div>
    </div>
  );
}

function StaticIntro({ onContinue }: { onContinue: () => void }) {
  const { t } = useI18n();
  return (
    <div className="lbi-intro-static">
      <div className="lbi-intro-logo-mark">LBI</div>
      <p className="lbi-intro-eyebrow">{t('Introducing LBI')}</p>
      <h1>{t('LBI — Local Business Investor')}</h1>
      <p className="lbi-intro-static-tagline">
        {t('One Platform. Every Local Business. More Opportunities.')}
      </p>
      <p className="lbi-intro-positioning">
        {t('Universal Local Business Management, Discovery & Investment Platform.')}
      </p>
      <ol className="lbi-intro-static-scenes">
        {SCENE_TIMELINE.map((scene) => (
          <li key={scene.id}>
            <strong>{t(scene.title)}</strong>
            <span>{t(scene.headline)}</span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="lbi-intro-button lbi-intro-button-primary"
        onClick={onContinue}
      >
        {t('Continue to Website')}
      </button>
    </div>
  );
}

export function IntroAnimation({ onClose }: { onClose: () => void }) {
  const { language, setLanguage, t } = useI18n();
  const rootRef = useRef<HTMLDivElement>(null);
  const elapsedRef = useRef(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(() => !prefersReducedMotion());
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [tabHidden, setTabHidden] = useState(false);
  const [hasFinished, setHasFinished] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isSoundEnabled, setIsSoundEnabled] = useState(false);
  const [soundError, setSoundError] = useState('');
  const audioContextRef = useRef<AudioContext | null>(null);

  const closeWithoutWaiting = useCallback(() => {
    markIntroSeen();
    onClose();
  }, [onClose]);

  useEffect(() => {
    rootRef.current?.querySelector<HTMLElement>('button, select')?.focus();
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mediaQuery) return;

    const handleMotionChange = () => {
      setReducedMotion(mediaQuery.matches);
      if (mediaQuery.matches) setIsPlaying(false);
    };
    mediaQuery.addEventListener?.('change', handleMotionChange);
    return () => mediaQuery.removeEventListener?.('change', handleMotionChange);
  }, []);

  useEffect(() => {
    const handleVisibilityChange = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  useEffect(() => {
    if (!isPlaying || reducedMotion || tabHidden || hasFinished) return;
    let frameId = 0;
    let lastFrameTime = performance.now();
    let lastRenderTime = lastFrameTime;

    const update = (now: number) => {
      const delta = Math.max(0, now - lastFrameTime);
      lastFrameTime = now;
      elapsedRef.current = Math.min(INTRO_DURATION_MS, elapsedRef.current + delta);

      if (now - lastRenderTime >= 100 || elapsedRef.current >= INTRO_DURATION_MS) {
        lastRenderTime = now;
        setElapsedMs(elapsedRef.current);
      }

      if (elapsedRef.current >= INTRO_DURATION_MS) {
        setIsPlaying(false);
        setHasFinished(true);
        return;
      }
      frameId = window.requestAnimationFrame(update);
    };

    frameId = window.requestAnimationFrame(update);
    return () => window.cancelAnimationFrame(frameId);
  }, [hasFinished, isPlaying, reducedMotion, tabHidden]);

  useEffect(
    () => () => {
      const context = audioContextRef.current;
      if (context && context.state !== 'closed') {
        void (async () => {
          try {
            await context.close();
          } catch (error) {
            console.error('Unable to close the intro audio context', error);
          }
        })();
      }
    },
    [],
  );

  useEffect(() => {
    if (!hasFinished) return;
    markIntroSeen();
    setIsClosing(true);
    const timeoutId = window.setTimeout(onClose, 700);
    return () => window.clearTimeout(timeoutId);
  }, [hasFinished, onClose]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeWithoutWaiting();
      return;
    }

    const target = event.target as HTMLElement;
    if (
      event.code === 'Space' &&
      !reducedMotion &&
      !target.closest('button, a, input, select, textarea')
    ) {
      event.preventDefault();
      setIsPlaying((playing) => !playing);
      return;
    }

    if (event.key === 'Tab') {
      const focusable = rootRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const handleSoundToggle = async () => {
    if (isSoundEnabled) {
      setIsSoundEnabled(false);
      return;
    }

    const AudioContextConstructor = window.AudioContext;
    if (typeof AudioContextConstructor !== 'function') {
      setSoundError(t('Sound is unavailable in this browser.'));
      return;
    }

    try {
      const context = audioContextRef.current ?? new AudioContextConstructor();
      audioContextRef.current = context;
      await context.resume();
      if (context.state !== 'running') {
        throw new Error('Audio context did not enter the running state');
      }
      setSoundError('');
      setIsSoundEnabled(true);
    } catch (error) {
      console.error('Unable to enable intro sound', error);
      setSoundError(t('Sound could not be enabled.'));
    }
  };

  const activeSceneIndex = SCENE_TIMELINE.findIndex((scene) => elapsedMs < scene.end);
  const sceneIndex =
    activeSceneIndex === -1 ? SCENE_TIMELINE.length - 1 : Math.max(0, activeSceneIndex);
  const scene = SCENE_TIMELINE[sceneIndex] ?? SCENE_TIMELINE[SCENE_TIMELINE.length - 1];

  useEffect(() => {
    if (!isSoundEnabled || reducedMotion || hasFinished) return;
    const context = audioContextRef.current;
    if (!context || context.state !== 'running') return;
    return playIntroChime(context);
  }, [hasFinished, isSoundEnabled, reducedMotion, sceneIndex]);

  return (
    <div
      ref={rootRef}
      className={`lbi-intro-overlay${isClosing ? ' is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('Introducing LBI')}
      onKeyDown={handleKeyDown}
    >
      <GoldenParticleBackground />
      <div className="lbi-intro-shell">
        <header className="lbi-intro-topbar">
          <div className="lbi-intro-brand">
            <span className="lbi-intro-brand-mark">LBI</span>
            <span>{t('Local Business Investor')}</span>
          </div>
          <div className="lbi-intro-top-actions">
            <span className="lbi-intro-silent-note">{t('Sound is off by default.')}</span>
            <label className="lbi-intro-language">
              <span>{t('Intro language')}</span>
              <select
                aria-label={t('Intro language')}
                value={language}
                onChange={(event) => setLanguage(event.target.value as Language)}
              >
                <option value="en">English</option>
                <option value="te">తెలుగు</option>
                <option value="hi">हिंदी</option>
              </select>
            </label>
            {!reducedMotion && (
              <button
                type="button"
                className="lbi-intro-button lbi-intro-skip"
                onClick={closeWithoutWaiting}
              >
                {t('Skip Intro')}
              </button>
            )}
          </div>
        </header>

        {reducedMotion ? (
          <StaticIntro onContinue={closeWithoutWaiting} />
        ) : (
          <>
            <main className="lbi-intro-main" key={scene.id}>
              <section className="lbi-intro-copy" aria-live="polite">
                <p className="lbi-intro-eyebrow">
                  {t(scene.title)} <span aria-hidden="true">/ 07</span>
                </p>
                <h1>{t(scene.headline)}</h1>
                <p className="lbi-intro-detail">{t(scene.detail)}</p>
                {'extra' in scene && <p className="lbi-intro-extra">{t(scene.extra)}</p>}
                <p className="lbi-intro-positioning">
                  {t('Universal Local Business Management, Discovery & Investment Platform.')}
                </p>
              </section>
              <section className="lbi-intro-visual" aria-label={t(scene.title)}>
                <SceneVisual sceneId={scene.id} />
              </section>
            </main>
            <footer className="lbi-intro-footer">
              <SceneTimeline elapsedMs={elapsedMs} sceneIndex={sceneIndex} language={language} />
              <IntroControls
                isPlaying={isPlaying}
                isSoundEnabled={isSoundEnabled}
                onTogglePlayback={() => setIsPlaying((playing) => !playing)}
                onToggleSound={() => void handleSoundToggle()}
                onSkip={closeWithoutWaiting}
              />
            </footer>
          </>
        )}
        {soundError && (
          <p className="lbi-intro-sound-error" role="status">
            {soundError}
          </p>
        )}
      </div>
    </div>
  );
}
