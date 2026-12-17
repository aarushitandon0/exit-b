import { useEffect } from 'react'
import { ABOUT, HUD } from './game/constants.js'
import { RULES } from './data/rules.js'
import { AWARENESS } from './data/awareness.js'

const vars = {
  '--ab-font-mono': HUD.fonts.mono,
  '--ab-font-numbers': HUD.fonts.numbers,
  '--ab-bg': ABOUT.colors.bg,
  '--ab-panel': ABOUT.colors.panel,
  '--ab-border': ABOUT.colors.border,
  '--ab-hairline': ABOUT.colors.hairline,
  '--ab-bracket': ABOUT.colors.bracket,
  '--ab-steel': ABOUT.colors.steel,
  '--ab-body': ABOUT.colors.body,
  '--ab-steel-dim': ABOUT.colors.steelDim,
  '--ab-steel-faint': ABOUT.colors.steelFaint,
  '--ab-green': ABOUT.colors.green,
  '--ab-link': ABOUT.colors.link,
  '--ab-amber': ABOUT.colors.amber,
  '--ab-max-w': `${ABOUT.layout.maxWidth}px`,
  '--ab-pad': `${ABOUT.layout.pad}px`,
  '--ab-title-size': `${ABOUT.layout.titleSize}`,
  '--ab-section-size': `${ABOUT.layout.sectionSize}`,
  '--ab-body-size': `${ABOUT.layout.bodySize}`,
  '--ab-rule-size': `${ABOUT.layout.ruleTitleSize}`,
  '--ab-small-size': `${ABOUT.layout.smallSize}`,
  '--ab-gap': `${ABOUT.layout.gap}px`,
}

function SourceLink({ source }) {
  return (
    <p className="about-source">
      <span className="about-source-label">SOURCE</span>
      <a href={source.url} target="_blank" rel="noopener noreferrer">
        {source.name}
      </a>
      <span className="about-source-url">{source.url}</span>
    </p>
  )
}

/** About page: why drills matter, rules + sources, limits, build, teachers, credits. */
export default function About({ onBack }) {
  const S = ABOUT.strings

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onBack?.()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onBack])

  return (
    <div className="about" style={vars}>
      <div className="about-inner">
        <header className="about-head">
          <div>
            <div className="about-kicker">{S.kicker}</div>
            <h1 className="about-title">{S.title}</h1>
          </div>
          <button type="button" className="about-back" onClick={onBack}>
            ← {S.back}
          </button>
        </header>

        <section className="about-section notched">
          <h2 className="about-section-title">{S.whyTitle}</h2>
          {S.why.map((p) => (
            <p className="about-p" key={p.slice(0, 24)}>
              {p}
            </p>
          ))}
        </section>

        <section className="about-section notched">
          <h2 className="about-section-title">{S.rulesTitle}</h2>
          <p className="about-p about-intro">{S.rulesIntro}</p>
          <ol className="about-rules">
            {RULES.map((r, i) => (
              <li className="about-rule" key={r.id}>
                <div className="about-rule-head">
                  <span className="about-rule-num">{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="about-rule-title">{r.title}</h3>
                </div>
                <p className="about-p">{r.about}</p>
                <SourceLink source={r.source} />
              </li>
            ))}
          </ol>
        </section>

        <section className="about-section notched">
          <h2 className="about-section-title is-amber">{S.factsTitle}</h2>
          <p className="about-p about-intro">{S.factsIntro}</p>
          <ol className="about-rules">
            {S.facts.map((r, i) => (
              <li className="about-rule" key={r.rule}>
                <div className="about-rule-head">
                  <span className="about-rule-num">{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="about-rule-title">{r.rule}</h3>
                </div>
                <p className="about-p">{r.text}</p>
                <SourceLink source={r.source} />
              </li>
            ))}
          </ol>
        </section>

        <section className="about-section notched">
          <h2 className="about-section-title">{AWARENESS.title}</h2>
          <p className="about-p about-intro">{AWARENESS.lead}</p>
          {AWARENESS.tabs.map((tab) => (
            <div className="about-awareness-group" key={tab.id}>
              <h3 className="about-awareness-title">{tab.label}</h3>
              <ul className="about-awareness-list">
                {tab.items.map((item) => (
                  <li
                    className={`about-awareness-item is-${item.kind}`}
                    key={`${tab.id}-${item.text}`}
                  >
                    <span className="about-awareness-tag">
                      {item.kind === 'do' ? 'DO' : 'DON’T'}
                    </span>
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <h3 className="about-awareness-title about-sources-title">SOURCES</h3>
          <ul className="about-list about-sources">
            {AWARENESS.sources.map((src) => (
              <li key={src.url}>
                <a href={src.url} target="_blank" rel="noopener noreferrer">
                  {src.name}
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="about-section notched">
          <h2 className="about-section-title is-amber">{S.howTitle}</h2>
          <ul className="about-list">
            {S.how.map((item) => (
              <li key={item.slice(0, 24)}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="about-section notched">
          <h2 className="about-section-title">{S.teachersTitle}</h2>
          <p className="about-p">{S.teachers}</p>
        </section>

        <section className="about-section notched">
          <h2 className="about-section-title">{S.builtTitle}</h2>
          <p className="about-p">{S.built}</p>
        </section>

        <section className="about-section notched">
          <h2 className="about-section-title">{S.creditsTitle}</h2>
          <ul className="about-list">
            {S.credits.map((item) => (
              <li key={item.slice(0, 24)}>{item}</li>
            ))}
          </ul>
        </section>

        <div className="about-foot">
          <button type="button" className="about-back" onClick={onBack}>
            ← {S.back}
          </button>
        </div>
      </div>
    </div>
  )
}
