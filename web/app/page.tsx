import Link from 'next/link';

const CATS = [
  'Gardening and Landscaping', 'Cleaning Services', 'Plumbing', 'Electrical Work',
  'Painting', 'Construction Assistance', 'Moving and Delivery', 'Computer Repairs',
  'Technical Support', 'Childcare', 'Pet Care', 'Handyman Services', 'Catering',
  'Events and Promotions', 'General Labour', 'Administrative Assistance', 'Other Services',
];

const STEPS = [
  { title: 'For job seekers', tone: 'seeker', steps: ['Create your free account', 'Add your skills and preferences', 'Get matched and apply'] },
  { title: 'For job posters', tone: 'poster', steps: ['Create an account', 'Post your task', 'Review candidates and choose someone'] },
];

export default function Home() {
  return (
    <main className="home-page">
      <section className="home-hero">
        <div className="home-hero-inner wrap">
          <div className="home-copy">
            <p className="home-eyebrow"><span aria-hidden="true" /> Local skills. Real opportunity.</p>
            <h1>Good work starts <span>close to home.</span></h1>
            <p className="home-lede">Doogle brings people looking for work together with people who need a helping hand. Find local opportunities, share your skills and get notified when jobs match your preferences.</p>
            <div className="home-actions">
              <Link className="btn bp" href="/jobs">Find opportunities <span aria-hidden="true">↗</span></Link>
              <Link className="btn bs" href="/post">Post an odd job</Link>
            </div>
            <div className="home-notes"><span>Free for both sides</span><i aria-hidden="true" /><span>Made for local work in South Africa</span></div>
          </div>

          <div className="home-art" aria-hidden="true">
            <div className="home-orbit home-orbit-one" />
            <div className="home-orbit home-orbit-two" />
            <div className="home-spark home-spark-one">✦</div>
            <div className="home-spark home-spark-two">✳</div>
            <div className="home-center"><span className="home-center-mark">D</span><span>Skills meet opportunity</span></div>
            <div className="home-float home-float-top"><span className="home-float-icon icon-mint">✿</span><span><b>Garden help</b><small>Put green fingers to work</small></span><span className="home-float-dot" /></div>
            <div className="home-float home-float-right"><span className="home-float-icon icon-peach">⌘</span><span><b>Tech support</b><small>Share what you know</small></span><span className="home-float-dot" /></div>
            <div className="home-float home-float-bottom"><span className="home-float-icon icon-lilac">✎</span><span><b>Painting</b><small>Find a nearby project</small></span><span className="home-float-dot" /></div>
          </div>
        </div>
        <a className="home-scroll" href="#how"><span>Explore how it works</span><b aria-hidden="true">↓</b></a>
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
        <div className="home-skill-list">{CATS.map((category) => <Link key={category} className="chip home-chip" href="/jobs">{category}<span aria-hidden="true">↗</span></Link>)}</div>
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
