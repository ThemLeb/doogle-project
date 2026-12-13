import Link from 'next/link';

const CATS = [
  'Gardening and Landscaping', 'Cleaning Services', 'Plumbing', 'Electrical Work',
  'Painting', 'Construction Assistance', 'Moving and Delivery', 'Computer Repairs',
  'Technical Support', 'Childcare', 'Pet Care', 'Handyman Services', 'Catering',
  'Events and Promotions', 'General Labour', 'Administrative Assistance', 'Other Services',
];

const SPOTLIGHTS = [
  { kind: 'garden', title: 'Grow something good', skill: 'Gardening', query: 'gardening', description: 'Turn a green thumb into a great day’s work.' },
  { kind: 'repair', title: 'Make it work again', skill: 'Repairs', query: 'repair', description: 'There is always a neighbour who needs a fixer.' },
  { kind: 'paint', title: 'Bring a little colour', skill: 'Painting', query: 'painting', description: 'Make your eye for detail the start of something.' },
];

const STEPS = [
  { title: 'For job seekers', tone: 'seeker', steps: ['Create your free account', 'Add your skills and preferences', 'Get matched and apply'] },
  { title: 'For job posters', tone: 'poster', steps: ['Create an account', 'Post your task', 'Review candidates and choose someone'] },
];

function CharacterArt({ kind }: { kind: string }) {
  const skin = kind === 'garden' ? '#9a563e' : kind === 'repair' ? '#d28b62' : '#6c3d35';
  const hair = kind === 'garden' ? '#211b27' : kind === 'repair' ? '#332521' : '#24202b';
  const shirt = kind === 'garden' ? '#69d6ad' : kind === 'repair' ? '#79aaff' : '#ff9a77';

  return (
    <svg className={`home-person home-person-${kind}`} viewBox="0 0 220 220" fill="none" aria-hidden="true">
      <ellipse cx="110" cy="198" rx="62" ry="10" fill="#08131a" fillOpacity=".22" />
      <path d="M84 155 75 190M136 155l9 35" stroke="#17263b" strokeWidth="17" strokeLinecap="round" />
      <path d="M75 190h18M145 190h18" stroke="#d8ff76" strokeWidth="11" strokeLinecap="round" />
      <path d="M78 111c3-20 22-31 39-31s36 11 39 31l8 43c-19 16-75 16-94 0l8-43Z" fill={shirt} />
      <path className="home-person-arm" d="M82 119 58 145" stroke={skin} strokeWidth="15" strokeLinecap="round" />
      <path className="home-person-arm home-person-arm-raised" d="m143 118 27-27" stroke={skin} strokeWidth="15" strokeLinecap="round" />
      <circle cx="171" cy="89" r="8" fill={skin} />
      <path d="M79 54c0-23 15-39 34-39s34 16 34 39v16c0 21-15 36-34 36S79 91 79 70V54Z" fill={skin} />
      <path d="M77 56c-3-26 11-43 36-43 21 0 36 16 36 39-11-2-18-11-21-19-9 12-28 19-51 18Z" fill={hair} />
      <path d="M94 67h.5M132 67h.5" stroke="#211b27" strokeWidth="5" strokeLinecap="round" />
      <path d="M104 81c5 4 11 4 16 0" stroke="#673c39" strokeWidth="3" strokeLinecap="round" />
      {kind === 'garden' && <g className="home-person-prop"><path d="m174 84 13-17" stroke="#815436" strokeWidth="7" strokeLinecap="round" /><path d="m186 69 9-14" stroke="#d8ff76" strokeWidth="6" strokeLinecap="round" /><path d="m194 58 11-3-6 12-9 5Z" fill="#aeb7c2" stroke="#eef3f8" strokeWidth="2" /></g>}
      {kind === 'repair' && <g className="home-person-prop"><path d="m174 83 13-14" stroke="#79aaff" strokeWidth="12" strokeLinecap="round" /><path d="m185 71 18-22" stroke="#dce7f1" strokeWidth="5" strokeLinecap="round" /><path d="m200 50 7-8" stroke="#dce7f1" strokeWidth="5" strokeLinecap="round" /></g>}
      {kind === 'paint' && <g className="home-person-prop"><path d="m176 84 13-14" stroke="#704b35" strokeWidth="7" strokeLinecap="round" /><path d="m186 72 10-11" stroke="#d8ff76" strokeWidth="3" strokeLinecap="round" /><path d="m194 64 11-12" stroke="#d8ff76" strokeWidth="3" strokeLinecap="round" /><path d="m198 59 15-17 5 4-14 18Z" fill="#ff61bb" stroke="#ffc2e7" strokeWidth="2" strokeLinejoin="round" /><path d="m201 59 12-14" stroke="#fff0fa" strokeWidth="2" strokeLinecap="round" /></g>}
    </svg>
  );
}

export default function Home() {
  return (
    <main className="home-page">
      <section className="home-hero">
        <div className="home-hero-inner wrap">
          <div className="home-copy">
            <p className="home-eyebrow"><span aria-hidden="true" /> Local skills. Real opportunity.</p>
            <h1>Good work starts <span>close to home.</span></h1>
            <p className="home-lede">Doogle brings people looking for work together with people who need a helping hand. Find local opportunities, share your skills and get notified when jobs match your preferences.</p>
            <form className="home-search" action="/jobs" method="get">
              <label className="sr-only" htmlFor="home-job-search">Search job titles</label>
              <span className="home-search-icon" aria-hidden="true">⌕</span>
              <input id="home-job-search" name="q" maxLength={80} placeholder="Try painting, repairs, gardening…" />
              <button className="btn bp" type="submit">Find work <span aria-hidden="true">↗</span></button>
            </form>
            <div className="home-actions">
              <Link className="btn bs" href="/post">Post an odd job</Link>
              <span className="home-notes">Free for job seekers and posters</span>
            </div>
          </div>

          <div className="home-art" aria-hidden="true">
            <div className="home-art-glow" />
            <div className="home-art-ring home-art-ring-one" />
            <div className="home-art-ring home-art-ring-two" />
            <div className="home-character-card">
              <CharacterArt kind="garden" />
              <span className="home-character-speech">Let’s grow! <b>✦</b></span>
            </div>
            <div className="home-float home-float-top"><span className="home-float-icon icon-mint">✿</span><span><b>Garden help</b><small>Put green fingers to work</small></span><span className="home-float-dot" /></div>
            <div className="home-float home-float-right"><span className="home-float-icon icon-peach">⌘</span><span><b>Tech support</b><small>Share what you know</small></span><span className="home-float-dot" /></div>
            <div className="home-float home-float-bottom"><span className="home-float-icon icon-lilac">✎</span><span><b>Painting</b><small>Find a nearby project</small></span><span className="home-float-dot" /></div>
            <div className="home-art-label"><span className="home-art-label-dot" /> Skills in your neighbourhood</div>
          </div>
        </div>
        <a className="home-scroll" href="#spotlight"><span>Meet your next idea</span><b aria-hidden="true">↓</b></a>
      </section>

      <section id="spotlight" className="home-section home-spotlight wrap">
        <div className="home-section-heading"><p className="home-eyebrow">A little inspiration</p><h2>Big skills come in all sizes.</h2><p>Start with what you know. There is more than one way to find your next opportunity.</p></div>
        <div className="home-character-grid">
          {SPOTLIGHTS.map((card) => (
            <Link key={card.kind} href={`/jobs?q=${encodeURIComponent(card.query)}`} className={`home-character-tile ${card.kind}`}>
              <span className="home-tile-sheen" aria-hidden="true" />
              <span className="home-tile-skill">{card.skill}</span>
              <CharacterArt kind={card.kind} />
              <span className="home-tile-copy"><b>{card.title}</b><small>{card.description}</small></span>
              <span className="home-tile-arrow" aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>
      </section>

      <section id="how" className="home-section wrap">
        <div className="home-section-heading"><p className="home-eyebrow">A simple way to get started</p><h2>One place. Two ways forward.</h2><p>Whether you are looking for work or looking for a hand, your next step is clear.</p></div>
        <div className="home-process-grid">
          {STEPS.map((group) => (
            <article key={group.title} className={`home-process-card ${group.tone}`}>
              <div className="home-process-title"><span>{group.tone === 'seeker' ? '01' : '02'}</span><h3>{group.title}</h3></div>
              <ol>{group.steps.map((step, index) => <li key={step}><b>{index + 1}</b><span>{step}</span></li>)}</ol>
            </article>
          ))}
        </div>
      </section>

      <section className="home-section home-skills wrap">
        <div className="home-section-heading"><p className="home-eyebrow">Everyday skills matter</p><h2>There is room for what you do.</h2><p>Explore a few of the kinds of work people can find on Doogle.</p></div>
        <div className="home-skill-list">{CATS.map((category) => <Link key={category} className="chip home-chip" href={`/jobs?q=${encodeURIComponent(category.split(' ')[0])}`}>{category}<span aria-hidden="true">↗</span></Link>)}</div>
      </section>

      <section className="home-cta-wrap wrap">
        <div className="home-cta">
          <div><p className="home-eyebrow">Your next step starts here</p><h2>Your next opportunity could be just around the corner.</h2><p>Join Doogle for free and see where your skills can take you.</p></div>
          <div className="home-cta-actions"><Link className="btn bp" href="/register">Join Doogle for free <span aria-hidden="true">↗</span></Link><Link className="btn bs" href="/post">Post your first job</Link></div>
          <span className="home-cta-orb" aria-hidden="true" />
        </div>
      </section>
    </main>
  );
}
