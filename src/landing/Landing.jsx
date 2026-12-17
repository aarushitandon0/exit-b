import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import 'lenis/dist/lenis.css'

import office1 from '../maps/office1.json'
import SamplePicker from '../maps/SamplePicker.jsx'
import AttractScene from './AttractScene.jsx'
import { CorridorCard, PlanCard, RulePictogram, TraceCard } from './StoryArt.jsx'
import { AWARENESS } from '../data/awareness.js'
import { RULES } from '../data/rules.js'
import {
  BUILT_LINE,
  CHAPTERS,
  FINAL_CTA,
  MOTION,
  P1_SEGMENTS,
  P2A,
  P2B,
  P2C,
  P2D,
  P3_SEGMENTS,
} from './storyConfig.js'
import './landing.css'

import '@fontsource/inter-tight/latin-500.css'
import '@fontsource/inter-tight/latin-600.css'
import '@fontsource/inter-tight/latin-700.css'
import '@fontsource/instrument-serif/latin-400.css'
import '@fontsource/instrument-serif/latin-400-italic.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'

gsap.registerPlugin(ScrollTrigger)

// deterministic drifting motes for chapter 1
const MOTES = Array.from({ length: 18 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  top: (i * 53 + 9) % 100,
  size: 2 + (i % 4),
  dur: 13 + (i % 5) * 3,
  delay: -(i * 1.7),
  dx: ((i % 2 ? 1 : -1) * (16 + (i % 4) * 9)).toFixed(0),
  dy: (-18 - (i % 5) * 8).toFixed(0),
  op: 0.18 + (i % 3) * 0.12,
}))

function tokenize(segments) {
  const tokens = []
  segments.forEach((seg) => {
    seg.text
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .forEach((word) => tokens.push({ text: word, tone: seg.tone || 'ink' }))
  })
  return tokens
}

/** Paragraph split into words so GSAP can light each one as the reader scrolls. */
function RevealCopy({ segments, className }) {
  const words = useMemo(() => tokenize(segments), [segments])
  return (
    <p className={className}>
      {words.map((word, i) => (
        <Fragment key={`${i}-${word.text}`}>
          {word.tone === 'ink' ? (
            <span className="reveal-word" data-tone="ink">
              {word.text}
            </span>
          ) : (
            <em className={`reveal-word accent accent--${word.tone}`} data-tone={word.tone}>
              {word.text}
            </em>
          )}
          {i < words.length - 1 ? ' ' : null}
        </Fragment>
      ))}
    </p>
  )
}

function ExitIcon({ size = 18 }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="2.75"
        y="2.75"
        width="18.5"
        height="18.5"
        rx="3.25"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M9.5 17V7h4.25"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M13 12h5.25m-2.3-2.4L18.45 12l-2.5 2.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ArrowDown() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
      <path
        d="M8 2v11m-4-4l4 4 4-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Floating pill nav + chapter menu
// ---------------------------------------------------------------------------

function SiteNav({ menuOpen, setMenuOpen, goToChapter, onPlay, onUpload, inIntro }) {
  const navRef = useRef(null)
  const buttonRef = useRef(null)

  useEffect(() => {
    if (!menuOpen) return undefined
    const onPointerDown = (event) => {
      if (navRef.current && !navRef.current.contains(event.target)) setMenuOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen, setMenuOpen])

  const jump = (index) => {
    setMenuOpen(false)
    goToChapter(index)
  }

  return (
    <header className="site-nav-wrap">
      <nav className={`site-nav${menuOpen ? ' is-open' : ''}`} aria-label="Main" ref={navRef}>
        <button
          className="brand"
          type="button"
          onClick={() => jump(0)}
          aria-label="Exit B, back to top"
        >
          <span className="brand-icon">
            <ExitIcon />
          </span>
          <span className="brand-word">EXIT B</span>
        </button>

        <div className="nav-actions">
          <button
            ref={buttonRef}
            className="nav-menu-btn"
            type="button"
            aria-expanded={menuOpen}
            aria-controls="site-menu"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span />
            <span />
          </button>
          {!inIntro && (
            <button className="nav-play" type="button" onClick={onPlay}>
              <span className="play-dot" aria-hidden="true" />
              Play
            </button>
          )}
        </div>

        <div id="site-menu" className="nav-menu" hidden={!menuOpen}>
          <p className="nav-menu-title">CHAPTERS</p>
          <ul className="nav-menu-list">
            {CHAPTERS.map((chapter, i) => (
              <li key={chapter.id}>
                <button type="button" onClick={() => jump(i)}>
                  <span className="nav-menu-num">{String(i).padStart(2, '0')}</span>
                  <span className="nav-menu-name">{chapter.nav}</span>
                  <span className="nav-menu-arrow" aria-hidden="true">
                    →
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!inIntro && (
            <div className="nav-menu-foot">
              <button
                className="nav-menu-upload"
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  onUpload()
                }}
              >
                Upload your map
              </button>
            </div>
          )}
        </div>
      </nav>
    </header>
  )
}

// ---------------------------------------------------------------------------
// Landing page
// ---------------------------------------------------------------------------

export default function Landing({
  onPlaySample,
  onPlay,
  onUpload,
  onAbout,
  aboutLabel = 'About',
  samples = [],
}) {
  const [sampleOpen, setSampleOpen] = useState(false)
  const openSamples = useCallback(() => {
    if (samples.length > 0) setSampleOpen(true)
    else onPlaySample?.(undefined)
  }, [samples, onPlaySample])
  const pickSample = useCallback(
    (sampleMap) => {
      setSampleOpen(false)
      onPlaySample?.(sampleMap)
    },
    [onPlaySample],
  )
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const [menuOpen, setMenuOpen] = useState(false)
  const [activeRule, setActiveRule] = useState(0)
  const [awarenessTab, setAwarenessTab] = useState(0)
  const [inIntro, setInIntro] = useState(true)

  const rootRef = useRef(null)
  const heroRef = useRef(null)
  const problemRef = useRef(null)
  const ideaRef = useRef(null)
  const buildRef = useRef(null)
  const rulesRef = useRef(null)
  const habitRef = useRef(null)
  const deckRef = useRef(null)
  const tabRefs = useRef([])

  const heroProgressRef = useRef(0)
  const attractApiRef = useRef(null)
  const lenisRef = useRef(null)
  const chapterTriggers = useRef([])

  // follow OS reduced-motion changes live
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  // keep the intro free of try/upload CTAs; they appear once the hero is left
  useEffect(() => {
    const el = heroRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        setInIntro(entry.isIntersecting && entry.intersectionRatio > 0.35)
      },
      { threshold: [0, 0.35, 0.6] },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // ---- motion setup: Lenis + GSAP ScrollTrigger ---------------------------
  useLayoutEffect(() => {
    const root = rootRef.current
    const html = document.documentElement
    if (!root) return undefined

    html.classList.add('landing-active')

    // reduced motion: no Lenis, no pinning, no scrub — CSS renders static stacks
    if (reduced) {
      lenisRef.current = null
      chapterTriggers.current = []
      return () => {
        html.classList.remove('landing-active')
      }
    }

    window.scrollTo(0, 0)
    heroProgressRef.current = 0
    chapterTriggers.current = []

    const lenis = new Lenis({
      lerp: MOTION.lenis.lerp,
      wheelMultiplier: MOTION.lenis.wheelMultiplier,
      smoothWheel: true,
    })
    lenisRef.current = lenis
    lenis.on('scroll', ScrollTrigger.update)

    const tick = (time) => lenis.raf(time * 1000)
    gsap.ticker.add(tick)
    gsap.ticker.lagSmoothing(0)

    let cancelled = false
    const viewportH = () => window.innerHeight
    const endFor = (key) => () => `+=${viewportH() * MOTION.scroll[key]}`
    const isNarrowBuild = () => window.innerWidth < 900

    const readVar = (name) => getComputedStyle(html).getPropertyValue(name).trim()
    const palette = {
      ink: readVar('--ink-strong'),
      dim: readVar('--ink-faint'),
      amber: readVar('--amber'),
      red: readVar('--red'),
      green: readVar('--green'),
      greenDim: readVar('--green-dim'),
      warm: readVar('--warm-bright'),
    }
    const litColor = (el) => palette[el.dataset.tone] ?? palette.ink
    const wordsIn = (el) => Array.from(el.querySelectorAll('.reveal-word'))

    /** Adds a scrubbed word-by-word colour reveal to a timeline. */
    const addWordReveal = (tl, words, startAt, endAt) => {
      const count = words.length
      if (!count) return
      const span = endAt - startAt
      const duration = Math.min(0.1, span * 0.3)
      const stagger = count > 1 ? (span - duration) / (count - 1) : 0
      tl.fromTo(
        words,
        { color: palette.dim },
        {
          color: (i, el) => litColor(el),
          duration,
          ease: MOTION.ease.none,
          stagger,
        },
        startAt,
      )
    }

    const ctx = gsap.context(() => {
      // ---- chapter 0: hero frame expands, camera pushes to the red X -------
      const hero = heroRef.current
      const heroFrame = hero.querySelector('.hero-frame')
      const heroRing = hero.querySelector('.hero-frame-ring')
      const heroContent = hero.querySelector('.hero-content')
      const heroCorners = hero.querySelectorAll('.hero-corner')
      const heroEndShade = hero.querySelector('.hero-endshade')
      const inset = () => (window.innerWidth < 700 ? 10 : 16)
      const radius = () => (window.innerWidth < 700 ? 22 : 28)

      const heroTl = gsap.timeline({
        defaults: { ease: MOTION.ease.move },
        scrollTrigger: {
          trigger: hero,
          start: 'top top',
          end: endFor('hero'),
          pin: true,
          anticipatePin: 1,
          scrub: MOTION.scrub,
          invalidateOnRefresh: true,
          onUpdate: (self) => {
            heroProgressRef.current = self.progress
          },
          onRefresh: (self) => {
            heroProgressRef.current = self.progress
            attractApiRef.current?.setActive(self.isActive)
          },
          onToggle: (self) => {
            attractApiRef.current?.setActive(self.isActive)
          },
        },
      })

      heroTl
        // scale the whole framed canvas layer (GPU-composited) instead of
        // animating clip-path over the live WebGL frame, which is far cheaper
        .fromTo(
          heroFrame,
          {
            scaleX: () => (window.innerWidth - inset() * 2) / window.innerWidth,
            scaleY: () => (window.innerHeight - inset() * 2) / window.innerHeight,
            borderRadius: radius,
          },
          { scaleX: 1, scaleY: 1, borderRadius: 0, duration: 0.55 },
          0,
        )
        .fromTo(
          heroRing,
          {
            top: inset,
            right: inset,
            bottom: inset,
            left: inset,
            borderRadius: radius,
            opacity: 1,
          },
          { top: 0, right: 0, bottom: 0, left: 0, borderRadius: 0, opacity: 0, duration: 0.5 },
          0,
        )
        .to(
          heroContent,
          { opacity: 0, y: -56, duration: 0.3, ease: MOTION.ease.out },
          0.04,
        )
        .to(
          heroCorners,
          { opacity: 0, y: 14, duration: 0.16, ease: MOTION.ease.out },
          0,
        )
        .fromTo(heroEndShade, { opacity: 0 }, { opacity: 0.55, duration: 0.4 }, 0.55)

      chapterTriggers.current[0] = heroTl.scrollTrigger

      // ---- chapter 1: the problem, word by word ---------------------------
      const problem = problemRef.current
      const problemTl = gsap.timeline({
        scrollTrigger: {
          trigger: problem,
          start: 'top top',
          end: endFor('problem'),
          pin: true,
          anticipatePin: 1,
          scrub: MOTION.scrub,
          invalidateOnRefresh: true,
        },
      })
      addWordReveal(problemTl, wordsIn(problem), 0.04, 0.9)
      problemTl.to({}, { duration: 0.1 }, 0.9)
      chapterTriggers.current[1] = problemTl.scrollTrigger

      // ---- chapter 2: wordmark letters ignite, then B turns red with X -----
      const idea = ideaRef.current
      const letters = gsap.utils.toArray('.wm-letter', idea)
      const bLetter = idea.querySelector('.wm-letter--b')
      const xMark = idea.querySelector('.wm-x')
      const ideaLine = idea.querySelector('.idea-line')
      const greenShadowOff = '0 0 0px rgba(61, 255, 143, 0), 0 0 0px rgba(61, 255, 143, 0)'
      const greenShadowOn =
        '0 0 30px rgba(61, 255, 143, 0.6), 0 0 84px rgba(61, 255, 143, 0.28)'
      const redShadowOn =
        '0 0 30px rgba(255, 59, 59, 0.68), 0 0 84px rgba(255, 59, 59, 0.32)'

      const ideaTl = gsap.timeline({
        defaults: { ease: MOTION.ease.out },
        scrollTrigger: {
          trigger: idea,
          start: 'top top',
          end: endFor('idea'),
          pin: true,
          anticipatePin: 1,
          scrub: MOTION.scrub,
          invalidateOnRefresh: true,
        },
      })

      const letterStart = 0.06
      const letterStep = 0.105
      const letterDur = 0.18
      letters.forEach((letter, i) => {
        ideaTl.fromTo(
          letter,
          { color: palette.greenDim, textShadow: greenShadowOff },
          { color: palette.green, textShadow: greenShadowOn, duration: letterDur },
          letterStart + i * letterStep,
        )
      })
      const allLitAt = letterStart + (letters.length - 1) * letterStep + letterDur
      ideaTl
        .to(
          bLetter,
          { color: palette.red, textShadow: redShadowOn, duration: 0.16 },
          allLitAt + 0.02,
        )
        .fromTo(
          xMark,
          { opacity: 0, scale: 1.4, rotation: -8 },
          { opacity: 1, scale: 1, rotation: 0, duration: 0.16 },
          allLitAt + 0.06,
        )
        .fromTo(
          ideaLine,
          { opacity: 0, y: 24 },
          { opacity: 1, y: 0, duration: 0.2, ease: MOTION.ease.out },
          allLitAt + 0.12,
        )
        .to({}, { duration: 0.08 }, Math.max(0.92, allLitAt + 0.32))
      chapterTriggers.current[2] = ideaTl.scrollTrigger

      // ---- chapter 3: two beats, floating cards with parallax + tilt -------
      const build = buildRef.current
      const beatOne = build.querySelector('.build-beat--one')
      const beatTwo = build.querySelector('.build-beat--two')
      const planCard = build.querySelector('.float-card--plan')
      const traceCard = build.querySelector('.float-card--trace')
      const corridorCard = build.querySelector('.float-card--corridor')

      gsap.set(beatTwo, { opacity: 0.01, y: 32 })
      gsap.set(traceCard, {
        opacity: 0,
        x: () => (isNarrowBuild() ? 36 : 96),
        y: 66,
        scale: 0.9,
        rotation: 4,
      })

      const buildTl = gsap.timeline({
        defaults: { ease: MOTION.ease.move },
        scrollTrigger: {
          trigger: build,
          start: 'top top',
          end: endFor('build'),
          pin: true,
          anticipatePin: 1,
          scrub: MOTION.scrub,
          invalidateOnRefresh: true,
        },
      })

      buildTl
        .to(
          planCard,
          { y: -22, x: () => (isNarrowBuild() ? -8 : -18), duration: 0.4, ease: MOTION.ease.soft },
          0,
        )
        .to(
          traceCard,
          {
            opacity: 1,
            x: 0,
            y: 0,
            scale: 1,
            rotation: 0,
            duration: 0.32,
            ease: MOTION.ease.out,
          },
          0.06,
        )
        .to(traceCard, { y: -16, duration: 0.18, ease: MOTION.ease.soft }, 0.38)
        .to(beatOne, { opacity: 0, y: -28, duration: 0.14, ease: MOTION.ease.out }, 0.42)
        .set(beatOne, { visibility: 'hidden' }, 0.56)
        .to(beatTwo, { opacity: 1, y: 0, duration: 0.16, ease: MOTION.ease.out }, 0.5)
        .fromTo(
          corridorCard,
          {
            x: () => (isNarrowBuild() ? 24 : 84),
            y: 34,
            scale: 0.9,
            rotationY: () => (isNarrowBuild() ? 0 : 12),
          },
          {
            x: 0,
            y: 0,
            scale: 1,
            rotationY: 0,
            duration: 0.24,
            ease: MOTION.ease.out,
          },
          0.5,
        )
        .to(
          corridorCard,
          { y: -20, x: () => (isNarrowBuild() ? -6 : -14), duration: 0.26, ease: MOTION.ease.soft },
          0.74,
        )
        .to({}, { duration: 0.02 }, 0.98)
      chapterTriggers.current[3] = buildTl.scrollTrigger

      // ---- chapter 4: rules deck, scrubbed through five cards --------------
      const rulesEl = rulesRef.current
      const deckEl = deckRef.current
      const cards = gsap.utils.toArray('.rule-card', rulesEl)
      const cardCount = cards.length
      let shownIndex = -1
      // measured once per layout/refresh — never read during the scrub
      let deckStep = 220
      let deckNarrow = false

      const measureDeck = () => {
        const deckWidth = deckEl.clientWidth || 1
        deckNarrow = window.innerWidth < 700
        const cardWidth = cards[0]?.offsetWidth || 300
        deckStep = deckNarrow
          ? Math.min(deckWidth * 0.78, cardWidth + 18)
          : Math.min(deckWidth * 0.34, cardWidth * 1.06)
      }

      const applyDeck = (progress) => {
        const n = cardCount
        if (!n) return
        const clamped = Math.min(1, Math.max(0, progress))
        const raw = clamped * (n - 1)
        const base = Math.min(Math.floor(raw), n - 1)
        const frac = raw - base
        const dwell = MOTION.deckDwell
        let easedFrac = 0
        if (frac >= 1 - dwell) easedFrac = 1
        else if (frac > dwell) {
          const t = (frac - dwell) / (1 - 2 * dwell)
          easedFrac = t * t * (3 - 2 * t)
        }
        const pos = Math.min(base + easedFrac, n - 1)

        cards.forEach((card, i) => {
          const offset = i - pos
          const abs = Math.abs(offset)
          gsap.set(card, {
            x: offset * deckStep,
            xPercent: -50,
            yPercent: -50,
            scale: 1 - Math.min(abs, 2.4) * (deckNarrow ? 0.14 : 0.15),
            rotationY: deckNarrow ? 0 : -offset * 26,
            opacity:
              abs > 2.7
                ? 0
                : Math.max(0.06, 1 - Math.min(abs, 1) * 0.64 - Math.max(abs - 1, 0) * 0.18),
            zIndex: Math.round(100 - abs * 10),
          })
        })

        const idx = Math.round(pos)
        if (idx !== shownIndex) {
          shownIndex = idx
          setActiveRule(idx)
        }
      }

      const deckProxy = { p: 0 }
      const deckTl = gsap.timeline({
        scrollTrigger: {
          trigger: rulesEl,
          start: 'top top',
          end: endFor('rules'),
          pin: true,
          anticipatePin: 1,
          scrub: MOTION.scrub,
          invalidateOnRefresh: true,
          onRefresh: (self) => {
            measureDeck()
            applyDeck(self.progress)
          },
        },
      })
      deckTl.to(
        deckProxy,
        {
          p: 1,
          duration: 1,
          ease: MOTION.ease.none,
          onUpdate: () => applyDeck(deckProxy.p),
        },
        0,
      )
      measureDeck()
      applyDeck(0)
      chapterTriggers.current[4] = deckTl.scrollTrigger

      // ---- chapter 5: the habit, P3 reveals, then final CTA ----------------
      const habit = habitRef.current
      const finalCta = habit.querySelector('.final-cta')
      const habitTl = gsap.timeline({
        scrollTrigger: {
          trigger: habit,
          start: 'top top',
          end: endFor('habit'),
          pin: true,
          anticipatePin: 1,
          scrub: MOTION.scrub,
          invalidateOnRefresh: true,
        },
      })
      addWordReveal(habitTl, wordsIn(habit), 0.04, 0.58)
      habitTl
        .fromTo(
          finalCta,
          { opacity: 0, y: 36 },
          { opacity: 1, y: 0, duration: 0.2, ease: MOTION.ease.out },
          0.62,
        )
        .to({}, { duration: 0.1 }, 0.9)
      chapterTriggers.current[5] = habitTl.scrollTrigger
    }, root)

    // re-measure once webfonts have settled so pinned lengths never shift
    const refresh = () => {
      if (!cancelled) ScrollTrigger.refresh()
    }
    if (document.fonts?.ready) document.fonts.ready.then(refresh).catch(() => {})
    window.addEventListener('load', refresh)

    return () => {
      cancelled = true
      window.removeEventListener('load', refresh)
      gsap.ticker.remove(tick)
      lenis.off('scroll', ScrollTrigger.update)
      lenis.destroy()
      lenisRef.current = null
      ctx.revert()
      chapterTriggers.current = []
      heroProgressRef.current = 0
      html.classList.remove('landing-active')
    }
  }, [reduced])

  // ---- navigation helpers ------------------------------------------------
  const scrollToY = useCallback((y, duration = 1.5) => {
    const lenis = lenisRef.current
    if (lenis) {
      lenis.scrollTo(y, { duration, easing: MOTION.ease.lenis })
    } else {
      window.scrollTo(0, y)
    }
  }, [])

  const goToChapter = useCallback(
    (index) => {
      setMenuOpen(false)
      if (index === 0) {
        scrollToY(0, 1.4)
        return
      }
      const trigger = chapterTriggers.current[index]
      const fallback = document.getElementById(CHAPTERS[index].id)
      const y = trigger
        ? trigger.start
        : fallback
          ? fallback.getBoundingClientRect().top + window.scrollY
          : 0
      scrollToY(y, 1.5)
    },
    [scrollToY],
  )

  const goToRule = useCallback(
    (index) => {
      const trigger = chapterTriggers.current[4]
      if (!trigger) return
      const progress = RULES.length > 1 ? index / (RULES.length - 1) : 0
      const y = trigger.start + (trigger.end - trigger.start) * progress
      scrollToY(y, 1.1)
    },
    [scrollToY],
  )

  const onDeckKeyDown = (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const dir = event.key === 'ArrowRight' ? 1 : -1
    const next = (activeRule + dir + RULES.length) % RULES.length
    goToRule(next)
    tabRefs.current[next]?.focus({ preventScroll: true })
  }

  const skipIntro = () => goToChapter(1)

  return (
    <div className="landing" ref={rootRef} data-reduced={reduced ? 'true' : 'false'}>
      <SiteNav
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
        goToChapter={goToChapter}
        onPlay={openSamples}
        onUpload={onUpload}
        inIntro={inIntro}
      />

      {sampleOpen && (
        <SamplePicker
          samples={samples}
          onPick={pickSample}
          onClose={() => setSampleOpen(false)}
        />
      )}

      <main>
        {/* ================================================================ */}
        {/* 0 — HERO                                                         */}
        {/* ================================================================ */}
        <section className="chapter chapter-hero" id="top" data-chapter="0" ref={heroRef}>
          <div className="hero-stage">
            <div className="hero-frame">
              <AttractScene map={office1} progressRef={heroProgressRef} apiRef={attractApiRef} />
              <div className="hero-shade" aria-hidden="true" />
              <div className="hero-vignette" aria-hidden="true" />
              <div className="hero-endshade" aria-hidden="true" />
            </div>
            <div className="hero-frame-ring" aria-hidden="true" />

            <div className="hero-content">
              <p className="hero-kicker">EVACUATION DRILL · FIRST PERSON · FREE</p>
              <h1 className="hero-title">
                Know your <em>second</em> way out.
              </h1>
              <p className="hero-sub">
                Turn your building&rsquo;s evacuation map into a two-minute fire drill. Your usual
                exit is blocked; find your second way out.
              </p>
              <div className="hero-scroll-cue">
                <button className="hero-scroll-btn" type="button" onClick={skipIntro}>
                  <span>SCROLL TO BEGIN</span>
                  <ArrowDown />
                </button>
                <p className="hero-scroll-note">
                  Five chapters · about a minute · the drill is at the end
                </p>
              </div>
            </div>

            <div className="hero-corner hero-corner--left">
              <button className="corner-pill" type="button" onClick={skipIntro}>
                SKIP INTRO
              </button>
            </div>
            <div className="hero-corner hero-corner--right">
              <button
                className="corner-pill corner-pill--scroll"
                type="button"
                onClick={skipIntro}
              >
                <span>SCROLL</span>
                <ArrowDown />
              </button>
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* 1 — THE PROBLEM                                                  */}
        {/* ================================================================ */}
        <section
          className="chapter chapter-problem"
          id="problem"
          data-chapter="1"
          ref={problemRef}
        >
          <div className="chapter-pin problem-pin">
            <div className="motes" aria-hidden="true">
              {MOTES.map((m, i) => (
                <span
                  key={i}
                  className="mote"
                  style={{
                    left: `${m.left}%`,
                    top: `${m.top}%`,
                    '--size': `${m.size}px`,
                    '--dur': `${m.dur}s`,
                    '--delay': `${m.delay}s`,
                    '--dx': `${m.dx}px`,
                    '--dy': `${m.dy}px`,
                    '--op': m.op,
                  }}
                />
              ))}
            </div>
            <h2 className="chapter-label">01 · THE PROBLEM</h2>
            <div className="chapter-body problem-body">
              <RevealCopy segments={P1_SEGMENTS} className="problem-copy reveal-copy" />
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* 2 — THE WORDMARK                                                 */}
        {/* ================================================================ */}
        <section className="chapter chapter-idea" id="idea" data-chapter="2" ref={ideaRef}>
          <div className="chapter-pin idea-pin">
            <h2 className="chapter-label">02 · THE IDEA</h2>
            <div className="chapter-body idea-body">
              <div className="wordmark-sign">
                <h2 className="wordmark" aria-label="Exit B">
                  <span className="wordmark-letters" aria-hidden="true">
                    {['E', 'X', 'I', 'T'].map((letter, i) => (
                      <span className="wm-letter" key={`${letter}-${i}`}>
                        {letter}
                      </span>
                    ))}
                    <span className="wordmark-gap" />
                    <span className="wm-b">
                      <span className="wm-letter wm-letter--b">B</span>
                      <span className="wm-x">
                        <i />
                        <i />
                      </span>
                    </span>
                  </span>
                </h2>
              </div>
              <p className="idea-line">{P2A}</p>
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* 3 — THE MAP BECOMES A BUILDING                                   */}
        {/* ================================================================ */}
        <section
          className="chapter chapter-build"
          id="build"
          data-chapter="3"
          ref={buildRef}
        >
          <div className="chapter-pin build-pin">
            <h2 className="chapter-label">03 · THE BUILD</h2>
            <div className="chapter-body build-stage">
              <div className="build-beat build-beat--one">
                <div className="beat-copy">
                  <p className="beat-index">BEAT 01 / SNAP</p>
                  <p className="beat-text">{P2B}</p>
                </div>
                <div className="build-cards">
                  <div className="float-card float-card--plan">
                    <div className="tilt tilt--plan">
                      <PlanCard />
                    </div>
                  </div>
                  <div className="float-card float-card--trace">
                    <div className="tilt tilt--trace">
                      <TraceCard />
                    </div>
                  </div>
                </div>
              </div>

              <div className="build-beat build-beat--two">
                <div className="beat-copy">
                  <p className="beat-index">BEAT 02 / DRILL</p>
                  <p className="beat-text">{P2C}</p>
                </div>
                <div className="build-cards build-cards--single">
                  <div className="float-card float-card--corridor">
                    <div className="tilt tilt--corridor">
                      <CorridorCard />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* 4 — THE RULES DECK                                               */}
        {/* ================================================================ */}
        <section
          className="chapter chapter-rules"
          id="rules"
          data-chapter="4"
          ref={rulesRef}
        >
          <div className="chapter-pin rules-pin">
            <h2 className="chapter-label">04 · THE RULES</h2>
            <p className="rules-lead">{P2D}</p>

            <div className="deck-stage">
              <div className="deck-numerals" aria-hidden="true">
                {RULES.map((rule, i) => (
                  <span
                    key={rule.id}
                    className={`deck-numeral${activeRule === i ? ' is-active' : ''}`}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                ))}
              </div>

              <div className="deck" ref={deckRef}>
                {RULES.map((rule, i) => (
                  <article
                    key={rule.id}
                    id={`rule-panel-${i}`}
                    className={`rule-card${activeRule === i ? ' is-active' : ''}`}
                    role="tabpanel"
                    aria-labelledby={`rule-tab-${i}`}
                  >
                    <div className="rule-card-head">
                      <span>RULE {String(i + 1).padStart(2, '0')}</span>
                      <span>
                        {String(i + 1).padStart(2, '0')} / {String(RULES.length).padStart(2, '0')}
                      </span>
                    </div>
                    <div className="rule-pictogram">
                      <RulePictogram icon={rule.icon} />
                    </div>
                    <div className="rule-card-body">
                      <h3 className="rule-name">{rule.title}</h3>
                      <p className="rule-reason">{rule.why}</p>
                    </div>
                  </article>
                ))}
              </div>
            </div>

            <div
              className="deck-tabs"
              role="tablist"
              aria-label="Safety rules"
              onKeyDown={onDeckKeyDown}
            >
              {RULES.map((rule, i) => (
                <button
                  key={rule.id}
                  ref={(el) => {
                    tabRefs.current[i] = el
                  }}
                  id={`rule-tab-${i}`}
                  type="button"
                  role="tab"
                  aria-selected={activeRule === i}
                  aria-controls={`rule-panel-${i}`}
                  tabIndex={activeRule === i ? 0 : -1}
                  title={rule.title}
                  aria-label={`Rule ${i + 1}: ${rule.title}`}
                  className={`deck-tab${activeRule === i ? ' is-active' : ''}`}
                  onClick={() => goToRule(i)}
                >
                  <span className="deck-tab-label">{rule.short}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* 4B — WHAT NOT TO DO (awareness block, text only)                 */}
        {/* ================================================================ */}
        <section className="awareness-section" id="awareness" aria-labelledby="awareness-title">
          <div className="awareness-inner">
            <div className="awareness-head">
              <span className="awareness-kicker">{AWARENESS.kicker}</span>
              <h2 className="awareness-title" id="awareness-title">
                {AWARENESS.title}
              </h2>
              <p className="awareness-lead">{AWARENESS.lead}</p>
            </div>

            <div className="awareness-panel">
              <div
                className="awareness-tabs"
                role="tablist"
                aria-label="What not to do, by place"
              >
                {AWARENESS.tabs.map((tab, i) => (
                  <button
                    key={tab.id}
                    id={`awareness-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={awarenessTab === i}
                    aria-controls={`awareness-panel-${tab.id}`}
                    tabIndex={awarenessTab === i ? 0 : -1}
                    className={`awareness-tab${awarenessTab === i ? ' is-active' : ''}`}
                    onClick={() => setAwarenessTab(i)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {AWARENESS.tabs.map((tab, i) => (
                <ul
                  key={tab.id}
                  id={`awareness-panel-${tab.id}`}
                  role="tabpanel"
                  aria-labelledby={`awareness-tab-${tab.id}`}
                  hidden={awarenessTab !== i}
                  className="awareness-list"
                >
                  {tab.items.map((item) => (
                    <li key={item.text} className={`awareness-item is-${item.kind}`}>
                      <span className="awareness-tag">{item.kind === 'do' ? 'DO' : 'DON’T'}</span>
                      <span className="awareness-text">{item.text}</span>
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* 5 — THE HABIT                                                    */}
        {/* ================================================================ */}
        <section
          className="chapter chapter-habit"
          id="habit"
          data-chapter="5"
          ref={habitRef}
        >
          <div className="chapter-pin habit-pin">
            <h2 className="chapter-label">05 · THE HABIT</h2>
            <div className="chapter-body habit-body">
              <RevealCopy segments={P3_SEGMENTS} className="habit-copy reveal-copy" />

              <div className="final-cta">
                <h2 className="final-title">
                  Practise your <em>second way out</em> before you need it.
                </h2>
                <div className="final-actions">
                  <button className="btn btn-primary" type="button" onClick={openSamples}>
                    Try a sample building
                  </button>
                  <button className="btn btn-ghost" type="button" onClick={onUpload}>
                    Upload your map
                  </button>
                </div>
                <p className="built-line">{BUILT_LINE}</p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <button
            className="brand footer-brand"
            type="button"
            onClick={() => goToChapter(0)}
            aria-label="Exit B, back to top"
          >
            <span className="brand-icon">
              <ExitIcon size={16} />
            </span>
            <span className="brand-word">EXIT B</span>
          </button>
          <p className="footer-note">A drill, not a fire plan.</p>
          <nav className="footer-nav" aria-label="Footer">
            <button type="button" onClick={() => goToChapter(1)}>
              Problem
            </button>
            <button type="button" onClick={() => goToChapter(2)}>
              Idea
            </button>
            <button type="button" onClick={() => goToChapter(3)}>
              Build
            </button>
            <button type="button" onClick={() => goToChapter(4)}>
              Rules
            </button>
            <button type="button" onClick={() => goToChapter(0)}>
              Back to top
            </button>
            <button type="button" className="footer-about" onClick={() => onAbout?.()}>
              {aboutLabel}
            </button>
          </nav>
        </div>
      </footer>
    </div>
  )
}
