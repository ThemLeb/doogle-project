'use client';

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { useMe, type Me } from '../../lib/useMe';

type MatchRow = { jobId: string; title: string; score: number; reasons?: string[] };
type ApplicationRow = { id: string; jobId: string; title?: string; status: string; posterId?: string; hasReviewed?: boolean };
type Notice = { id?: string; title: string; body?: string };
type Applicant = {
  id: string;
  userId: string;
  displayName: string;
  skills: string[];
  bio?: string | null;
  province?: string | null;
  languages?: string[] | null;
  status: string;
  matchScore: number | null;
  basicVerified: boolean;
  identityVerified: boolean;
  skillsVerified: boolean;
  reviewCount: number;
  portfolioUrl?: string | null;
  communication?: number | string | null;
  reliability?: number | string | null;
  professionalism?: number | string | null;
  qualityOfWork?: number | string | null;
  punctuality?: number | string | null;
  hasReviewed?: boolean;
};
type Listing = { id: string; title: string; status: string; applicants: Applicant[] };
type ListingBase = Omit<Listing, 'applicants'>;

function statusLabel(value: string) {
  return (value || 'unknown').replace(/_/g, ' ');
}

function ratingAverage(applicant: Applicant) {
  const ratings = [applicant.communication, applicant.reliability, applicant.professionalism, applicant.qualityOfWork, applicant.punctuality]
    .filter((value) => value !== null && value !== undefined && value !== '').map(Number).filter((value) => Number.isFinite(value));
  return ratings.length ? (ratings.reduce((sum, value) => sum + value, 0) / ratings.length).toFixed(1) : null;
}

function List<T>({ title, rows, empty, getKey, render }: {
  title: string;
  rows: T[];
  empty: string;
  getKey: (row: T, index: number) => string | number;
  render: (row: T) => ReactNode;
}) {
  return (
    <section className="card">
      <h2 style={{ fontSize: 20, marginBottom: 8 }}>{title}</h2>
      {rows.length === 0 ? <p className="mut">{empty}</p> : rows.map((row, index) => (
        <div className="row" key={getKey(row, index)}>{render(row)}</div>
      ))}
    </section>
  );
}

export default function Dashboard() {
  const { me, loading } = useMe();

  if (loading) return <main className="wrap">Loading dashboard...</main>;
  if (!me) return <main className="wrap"><div className="card">Please <Link href="/login" style={{ color: '#2339D6', fontWeight: 600 }}>log in</Link> to see your dashboard.</div></main>;
  if (me.accountType === 'job_poster') return <PosterDashboard me={me} />;
  if (me.accountType === 'job_seeker') return <SeekerDashboard me={me} />;

  return <main className="wrap"><section className="card"><span className="tag">Admin account</span><h1 style={{ fontSize: 32, marginTop: 12 }}>Welcome, {me.fullName}</h1><p className="mut">Staff tools are separate from the seeker and job poster dashboards.</p></section></main>;
}

function SeekerDashboard({ me }: { me: Me }) {
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [applications, setApplications] = useState<ApplicationRow[]>([]);
  const [notifications, setNotifications] = useState<Notice[]>([]);

  useEffect(() => {
    let current = true;
    const safe = <T,>(path: string) => api<T>(path).catch(() => [] as unknown as T);
    Promise.all([
      safe<MatchRow[]>('/me/matches'),
          safe<ApplicationRow[]>('/me/applications'),
      safe<Notice[]>('/me/notifications'),
    ]).then(([nextMatches, nextApplications, nextNotifications]) => {
      if (!current) return;
      setMatches(nextMatches);
      setApplications(nextApplications);
      setNotifications(nextNotifications);
    });
    return () => { current = false; };
  }, [me.id]);

  return (
    <main className="wrap">
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, marginBottom: 24 }}>
        <div><span className="tag">JOB SEEKER</span><h1 style={{ fontSize: 34, marginTop: 10 }}>Welcome, {me.fullName}</h1><div className="mut">Your matched opportunities and application progress.</div></div>
        <Link className="btn bp" href="/profile" style={{ alignSelf: 'flex-start' }}>Edit skills and preferences</Link>
      </div>
      <div className="g" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
        <List title="Jobs matched to you" rows={matches} empty="No matches yet. Add your skills and location in your profile." getKey={(row) => row.jobId} render={(row) => (
          <><div className="rg" style={{ ['--p' as string]: Math.round(row.score) } as CSSProperties}><span>{Math.round(row.score)}%</span></div><div style={{ flex: 1 }}><b>{row.title}</b><div className="mut">{(row.reasons ?? []).join(' · ')}</div></div><Link className="btn bs" href={'/jobs/' + row.jobId}>View</Link></>
        )} />
        <List title="My applications" rows={applications} empty="You have not applied for anything yet." getKey={(row) => row.id} render={(row) => (
          <><div style={{ flex: 1 }}><b>{row.title ?? 'Job'}</b>{row.status === 'completed' && row.posterId && !row.hasReviewed && <ReviewForm jobId={row.jobId} revieweeId={row.posterId} onSubmitted={() => setApplications((current) => current.map((item) => item.id === row.id ? { ...item, hasReviewed: true } : item))} />}{row.status === 'completed' && row.hasReviewed && <div className="mut">Thanks for sharing your review.</div>}</div><span className="tag">{statusLabel(row.status)}</span></>
        )} />
        <List title="Notifications" rows={notifications} empty="Nothing new." getKey={(row, index) => row.id ?? index} render={(row) => (
          <div><b>{row.title}</b>{row.body && <div className="mut">{row.body}</div>}</div>
        )} />
      </div>
    </main>
  );
}

function PosterDashboard({ me }: { me: Me }) {
  const [listings, setListings] = useState<Listing[]>([]);
  const [notifications, setNotifications] = useState<Notice[]>([]);
  const [expandedListing, setExpandedListing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyApplicant, setBusyApplicant] = useState<string | null>(null);
  const [busyConversation, setBusyConversation] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    async function load() {
      setLoading(true);
      setLoadError('');
      try {
        const [jobs, notes] = await Promise.all([
          api<ListingBase[]>('/my/jobs'),
          api<Notice[]>('/me/notifications'),
        ]);
        const withApplicants = await Promise.all(jobs.map(async (job) => ({
          ...job,
          applicants: await api<Applicant[]>('/my/jobs/' + job.id + '/applications').catch(() => []),
        })));
        if (!current) return;
        setListings(withApplicants);
        setNotifications(notes);
      } catch (error) {
        if (current) setLoadError(errorText(error));
      } finally {
        if (current) setLoading(false);
      }
    }
    load();
    return () => { current = false; };
  }, [me.id]);

  const activeListings = listings.filter((listing) => ['published', 'applications_open'].includes(listing.status)).length;
  const applicantCount = listings.reduce((sum, listing) => sum + listing.applicants.length, 0);
  const shortlistedCount = listings.reduce((sum, listing) => sum + listing.applicants.filter((applicant) => applicant.status === 'shortlisted').length, 0);
  const inProgressCount = listings.filter((listing) => listing.status === 'in_progress').length;

  async function updateApplicant(listingId: string, applicantId: string, status: 'shortlisted' | 'accepted' | 'declined') {
    setBusyApplicant(applicantId);
    setActionError('');
    try {
      await api('/applications/' + applicantId, { method: 'PATCH', json: { status } });
      setListings((current) => current.map((listing) => listing.id !== listingId ? listing : {
        ...listing,
        applicants: listing.applicants.map((applicant) => applicant.id === applicantId ? { ...applicant, status } : applicant),
      }));
    } catch (error) {
      setActionError(errorText(error));
    } finally {
      setBusyApplicant(null);
    }
  }

  async function startConversation(applicantId: string) {
    setBusyConversation(applicantId);
    setActionError('');
    try {
      const conversation = await api<{ id: string }>('/conversations', { method: 'POST', json: { applicationId: applicantId } });
      window.location.href = '/messages?conversation=' + encodeURIComponent(conversation.id);
    } catch (error) {
      setActionError(errorText(error));
      setBusyConversation(null);
    }
  }

  async function completeListing(listingId: string) {
    setActionError('');
    try {
      await api(`/my/jobs/${listingId}/complete`, { method: 'POST' });
      setListings((current) => current.map((listing) => listing.id === listingId ? { ...listing, status: 'completed', applicants: listing.applicants.map((applicant) => applicant.status === 'accepted' ? { ...applicant, status: 'completed' } : applicant) } : listing));
    } catch (error) { setActionError(errorText(error)); }
  }

  return (
    <main className="wrap">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16, marginBottom: 24 }}>
        <div><span className="tag warn">JOB POSTER</span><h1 style={{ fontSize: 34, marginTop: 10 }}>Your listings</h1><div className="mut">Review applicants, manage your posts and choose who to contact.</div></div>
        <Link className="btn bp" href="/post">+ Post a job</Link>
      </div>

      <div className="g" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', marginBottom: 20 }}>
        <Metric title="Active listings" value={activeListings} detail="Published or accepting applications" />
        <Metric title="Applicants" value={applicantCount} detail="Across all your listings" />
        <Metric title="Shortlisted" value={shortlistedCount} detail="Candidates you have shortlisted" />
        <Metric title="In progress" value={inProgressCount} detail="Listings with work underway" />
      </div>

      <div className="g" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,420px),1fr))', alignItems: 'start' }}>
        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 8 }}><h2 style={{ fontSize: 20 }}>Manage your listings</h2><Link className="chip" href="/post">Create listing</Link></div>
          {loading ? <p className="mut">Loading your listings...</p> : loadError ? <div className="warnbox">{loadError}</div> : listings.length === 0 ? (
            <div className="mut" style={{ padding: '20px 0' }}>You have not posted a job yet. Create your first listing to start receiving applicants.</div>
          ) : listings.map((listing) => (
            <div key={listing.id} style={{ borderTop: '1px solid #E4E8F3', padding: '16px 0' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 180 }}><b>{listing.title}</b><div className="mut" style={{ marginTop: 4 }}>{listing.status === 'pending_review' ? 'Waiting for a safety review' : statusLabel(listing.status)}</div></div>
                <span className="tag">{listing.applicants.length} {listing.applicants.length === 1 ? 'applicant' : 'applicants'}</span>
                {['published', 'applications_open', 'in_progress'].includes(listing.status) && <button className="btn bs" type="button" onClick={() => void completeListing(listing.id)}>Mark complete</button>}
                <button className="btn bs" type="button" aria-expanded={expandedListing === listing.id} onClick={() => setExpandedListing(expandedListing === listing.id ? null : listing.id)}>{expandedListing === listing.id ? 'Hide applicants' : 'Review applicants'}</button>
              </div>
              {expandedListing === listing.id && (
                <div style={{ marginTop: 12, paddingLeft: 16, borderLeft: '3px solid #E4E8F3' }}>
                  {listing.applicants.length === 0 ? <p className="mut">No applicants yet. New applications will appear here.</p> : listing.applicants.map((applicant) => (
                    <div key={applicant.id} style={{ borderTop: '1px solid #E4E8F3', padding: '14px 0' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                        <div>
                          <b>{applicant.displayName || 'Applicant'}</b>
                          <div className="mut">{applicant.skills?.length ? applicant.skills.join(' · ') : 'Skills not listed'}{applicant.reviewCount ? ' · ' + applicant.reviewCount + ' reviews' : ''}</div>
                          {(applicant.province || applicant.languages?.length) && <div className="mut">{[applicant.province, applicant.languages?.length ? applicant.languages.join(', ') : null].filter(Boolean).join(' · ')}</div>}
                          {applicant.bio && <p className="mut" style={{ maxWidth: 520, margin: '6px 0' }}>{applicant.bio}</p>}
                          {applicant.reviewCount > 0 && ratingAverage(applicant) && <div className="mut" aria-label="Average rating">★ {ratingAverage(applicant)} / 5 average</div>}
                          {applicant.portfolioUrl && <a href={applicant.portfolioUrl} target="_blank" rel="noreferrer" className="mut" style={{ display: 'inline-block', marginTop: 4 }}>View portfolio ↗</a>}
                          {applicant.matchScore !== null && applicant.matchScore !== undefined && <div className="mut">Match score: {Math.round(applicant.matchScore)}%</div>}
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                            {applicant.basicVerified && <span className="tag ok">Basic verified</span>}
                            {applicant.identityVerified && <span className="tag ok">Identity verified</span>}
                            {applicant.skillsVerified && <span className="tag ok">Skills verified</span>}
                          </div>
                        </div>
                        <span className="tag" style={{ alignSelf: 'flex-start' }}>{statusLabel(applicant.status)}</span>
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                        {listing.status === 'completed' && applicant.status === 'completed' && !applicant.hasReviewed && <ReviewForm jobId={listing.id} revieweeId={applicant.userId} onSubmitted={() => setListings((current) => current.map((item) => item.id !== listing.id ? item : { ...item, applicants: item.applicants.map((person) => person.id === applicant.id ? { ...person, hasReviewed: true } : person) }))} />}
                        {listing.status === 'completed' && applicant.status === 'completed' && applicant.hasReviewed && <span className="mut">Review submitted</span>}
                        {applicant.status !== 'declined' && applicant.status !== 'withdrawn' && <button className="btn bs" type="button" disabled={busyConversation === applicant.id} onClick={() => void startConversation(applicant.id)}>{busyConversation === applicant.id ? 'Opening chat…' : 'Message applicant'}</button>}
                        {!['accepted', 'declined'].includes(applicant.status) && <>
                          {applicant.status !== 'shortlisted' && <button className="btn bs" type="button" disabled={busyApplicant === applicant.id} onClick={() => updateApplicant(listing.id, applicant.id, 'shortlisted')}>Shortlist</button>}
                          <button className="btn bp" type="button" disabled={busyApplicant === applicant.id} onClick={() => updateApplicant(listing.id, applicant.id, 'accepted')}>Accept</button>
                          <button className="btn bs" type="button" disabled={busyApplicant === applicant.id} onClick={() => updateApplicant(listing.id, applicant.id, 'declined')}>Decline</button>
                        </>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {actionError && <div className="warnbox" role="alert" style={{ marginTop: 12 }}>{actionError}</div>}
        </section>

        <section className="card">
          <h2 style={{ fontSize: 20, marginBottom: 8 }}>Recent activity</h2>
          {notifications.length === 0 ? <p className="mut">New applications and listing updates will show here.</p> : notifications.slice(0, 6).map((note, index) => (
            <div className="row" key={note.id ?? index}><div><b>{note.title}</b>{note.body && <div className="mut">{note.body}</div>}</div></div>
          ))}
          <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid #E4E8F3' }}>
            <span className={'tag ' + (me.verification?.basic ? 'ok' : 'warn')}>{me.verification?.basic ? 'Email and mobile verified' : 'Verify your account'}</span>
            <p className="mut" style={{ marginBottom: 0 }}>Keep your profile current so applicants know they are dealing with a verified poster.</p>
          </div>
        </section>
      </div>
    </main>
  );
}

function Metric({ title, value, detail }: { title: string; value: number; detail: string }) {
  return <section className="card"><div className="lab">{title}</div><div style={{ fontFamily: 'Space Grotesk', fontSize: 34, fontWeight: 700, margin: '6px 0' }}>{value}</div><div className="mut">{detail}</div></section>;
}

function ReviewForm({ jobId, revieweeId, onSubmitted }: { jobId: string; revieweeId: string; onSubmitted: () => void }) {
  const [open, setOpen] = useState(false); const [ratings, setRatings] = useState<Record<string, number>>({}); const [comment, setComment] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const fields = [['communication', 'Communication'], ['reliability', 'Reliability'], ['professionalism', 'Professionalism'], ['qualityOfWork', 'Quality of work'], ['punctuality', 'Punctuality']];
  async function submit() {
    if (fields.some(([key]) => !ratings[key])) { setError('Choose a score for each category.'); return; }
    setBusy(true); setError('');
    try { await api(`/jobs/${jobId}/reviews`, { method: 'POST', json: { revieweeId, ...ratings, comment } }); onSubmitted(); setOpen(false); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  return <div style={{ marginTop: 8 }}>
    {!open ? <button className="btn bs" type="button" onClick={() => setOpen(true)}>Leave a review</button> : <div className="safebox" style={{ display: 'grid', gap: 9, marginTop: 8 }}>
      <b>Rate this completed job</b><p className="mut" style={{ margin: 0 }}>Your review covers five areas. Scores are from 1 to 5.</p>
      {fields.map(([key, label]) => <label key={key} className="field" style={{ margin: 0 }}>{label}<select value={ratings[key] ?? ''} onChange={(e) => setRatings((current) => ({ ...current, [key]: Number(e.target.value) }))}><option value="">Choose a score</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} — {n === 5 ? 'Excellent' : n === 1 ? 'Poor' : 'Good'}</option>)}</select></label>)}
      <label className="field" style={{ margin: 0 }}>Comment (optional)<textarea maxLength={1500} rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
      {error && <div className="warnbox" role="alert">{error}</div>}<div style={{ display: 'flex', gap: 8 }}><button className="btn bp" type="button" onClick={() => void submit()} disabled={busy}>{busy ? 'Sending…' : 'Submit review'}</button><button className="btn bs" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button></div>
    </div>}
  </div>;
}
