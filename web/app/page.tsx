import Link from 'next/link';
const CATS = ['Gardening and Landscaping', 'Cleaning Services', 'Plumbing', 'Electrical Work', 'Painting', 'Construction Assistance', 'Moving and Delivery', 'Computer Repairs', 'Technical Support', 'Childcare', 'Pet Care', 'Handyman Services', 'Catering', 'Events and Promotions', 'General Labour', 'Administrative Assistance', 'Other Services'];
const Steps = ({ title, tag, steps }: { title: string; tag: string; steps: string[] }) => (
  <div className="card" style={{ padding: 32 }}><span className={`tag ${tag}`}>{title}</span>
    <ol style={{ margin: '20px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 18 }}>
      {steps.map((s, i) => <li key={s} style={{ display: 'flex', gap: 16 }}><b style={{ width: 32, height: 32, borderRadius: '50%', background: '#2F4BFF', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{i + 1}</b><span>{s}</span></li>)}
    </ol></div>
);
export default function Home() {
  return (<>
    <section style={{ background: 'linear-gradient(180deg,#EEF1FF,#F4F6FB)' }}>
      <div className="wrap" style={{ textAlign: 'center', paddingTop: 72, paddingBottom: 72 }}>
        <span className="tag">100% free for job seekers and job posters</span>
        <h1 style={{ fontSize: 56, lineHeight: 1.05, margin: '20px auto', maxWidth: 800 }}>Got a skill? There’s a job waiting for you.</h1>
        <p className="mut" style={{ fontSize: 19, maxWidth: 640, margin: '0 auto 32px' }}>Doogle connects people looking for work with people who need a helping hand. Discover local opportunities, showcase your skills and get notified when jobs match your preferences.</p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}><Link className="btn bp" href="/jobs">Find opportunities</Link><Link className="btn bs" href="/post">Post an odd job</Link></div>
      </div>
    </section>
    <section id="how" className="wrap">
      <h2 style={{ fontSize: 36, marginBottom: 28 }}>How Doogle works</h2>
      <div className="g" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
        <Steps title="For job seekers" tag="" steps={['Create your free account', 'Add your skills and preferences', 'Get matched and apply']} />
        <Steps title="For job posters" tag="warn" steps={['Create an account', 'Post your task', 'Review candidates and choose someone']} />
      </div>
    </section>
    <section className="wrap" style={{ paddingTop: 0 }}>
      <h2 style={{ fontSize: 36, marginBottom: 24 }}>Work for every skill</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>{CATS.map((c) => <Link key={c} className="chip" href="/jobs">{c}</Link>)}</div>
    </section>
    <section className="wrap" style={{ paddingTop: 0, textAlign: 'center' }}>
      <div className="cta" style={{ color: '#fff', borderRadius: 32, padding: '64px 24px' }}>
        <h2 style={{ fontSize: 36, maxWidth: 640, margin: '0 auto 24px' }}>Your next opportunity could be just around the corner.</h2>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}><Link className="btn" href="/register" style={{ background: '#fff', color: '#2339D6' }}>Join Doogle for free</Link><Link className="btn" href="/post" style={{ border: '1.5px solid #fff', color: '#fff' }}>Post your first job</Link></div>
      </div>
    </section>
  </>);
}
