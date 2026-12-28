import institutions from './studentInstitutions.json';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api.js';

async function encodeDocument(file, label) {
  if (!file?.size || file.size > 750000) {
    throw new Error(label + ' must be a JPEG under 750 KB.');
  }
  const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer());
  if (signature[0] !== 255 || signature[1] !== 216 || signature[2] !== 255) {
    throw new Error(label + ' must be a JPEG image.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read ' + label + '.'));
    reader.onabort = reader.onerror;
    reader.readAsDataURL(file);
  });
}

function StopField({ name, label, stops, required = false }) {
  return <label>{label}
    <select name={name} required={required} defaultValue="">
      <option value="">{required ? 'Choose a stop' : 'None'}</option>
      {stops.map(stop => <option key={stop.id} value={stop.id}>{stop.name}</option>)}
    </select>
  </label>;
}
export function StudentApplication({ inline = false }) {
  const [stops, setStops] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/student-applications/stops', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setStops(data.stops); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load stops. Refresh to retry.'); });
    return () => controller.abort();
  }, []);
  const [application, setApplication] = useState(undefined);
  const [institution, setInstitution] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    const { data } = await api.get('/student-applications');
    setApplication(data.application);
  }
  useEffect(() => { load().catch(() => setError('Could not load your application.')); }, []);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const form = new FormData(event.currentTarget);
      const stopIds = ['start', 'intermediate1', 'intermediate2', 'end'].flatMap(name => {
        const value = form.get(name);
        return value ? [Number(value)] : [];
      });
      await api.post('/student-applications', {
        institution: institution === 'other' ? form.get('otherInstitution') : institution,
        stopIds,
        studentId: await encodeDocument(form.get('studentId'), 'Student ID card'),
        collegeDocument: await encodeDocument(form.get('collegeDocument'), 'College proof'),
      });
      await load();
    } catch (problem) {
      setError(problem.response?.data?.message || problem.message);
    } finally { setBusy(false); }
  }

  return <section className={inline ? "student-application" : "page-width admin-page"}>
    {!inline && <Link to="/passenger/student-pass">Back to Student Pass</Link>}
    <h2>Apply for a student pass</h2>
    {error && application !== null && <p className="admin-error" role="alert">{error}</p>}
    {application && <p role="status">Application for {application.application_year}: {application.status}.</p>}
    {application === null && <form className="admin-create-card" onSubmit={submit}>
      <fieldset>
        <legend>1. Student ID and college proof</legend>
        <p>For the college demo, upload sample JPEG images under 750 KB each.</p>
        <label>School, college, or institution
          <select name="institution" value={institution} required onChange={event => setInstitution(event.target.value)}>
            <option value="">Select your institution</option>
            {institutions.map(name => <option key={name}>{name}</option>)}
            <option value="other">Other school or college</option>
          </select>
        </label>
        {institution === 'other' && <label>Institution name <input name="otherInstitution" required maxLength={150}/></label>}
        <label>Student ID card <input className="concession-document-input" type="file" name="studentId" accept="image/jpeg" required/></label>
        <label>College fee receipt or enrollment proof <input className="concession-document-input" type="file" name="collegeDocument" accept="image/jpeg" required/></label>
      </fieldset>
      <fieldset>
        <legend>2. Journey stops</legend>
        <p>Select your stops in travel order. BMTC will find a route that connects them.</p>
        <div className="student-stop-grid">
          <StopField name="start" label="Starting stop" stops={stops} required/>
          <StopField name="intermediate1" label="Intermediate stop 1" stops={stops} required/>
          <StopField name="intermediate2" label="Intermediate stop 2 (optional)" stops={stops}/>
          <StopField name="end" label="Ending stop" stops={stops} required/>
        </div>
      </fieldset>
      {error && <p className="admin-error" role="alert">{error}</p>}
      <button className="button button-primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit application'}</button>
    </form>}
  </section>;
}

export function StudentApplicationReview() {
  const [applications, setApplications] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    const { data } = await api.get('/admin/student-applications');
    setApplications(data.applications);
  }
  useEffect(() => { load().catch(() => setError('Could not load applications. Sign in as admin and try again.')); }, []);

  async function review(event, id) {
    event.preventDefault();
    const approve = event.nativeEvent.submitter.value === 'approve';
    setBusy(true);
    setError('');
    try {
      await api.post('/admin/student-applications/' + id + '/review', { approve });
      await load();
    } catch (problem) {
      setError(problem.response?.data?.message || 'Could not save the review.');
    } finally { setBusy(false); }
  }

  return <section className="page-width admin-page">
    <Link to="/admin">Back to Admin</Link>
    <h1>Student pass applications</h1>
    {error && <p role="alert">{error}</p>}
    {applications.map(item => <article className="admin-create-card student-review-card" key={item.application_id}>
      <header>
        <h2>{item.full_name} · {item.application_year}</h2>
        <p>{item.institution_name} · {item.status}</p>
      </header>
      <div className="student-review-route">
      {(typeof item.legs === 'string' ? JSON.parse(item.legs) : item.legs).map((leg, index) => <p key={index}>
        {leg.routeCode} · {leg.direction} · {leg.stops.map(stop => stop.name).join(' → ')}
      </p>)}
      </div>
      {item.status === 'pending' && <form className="student-review-form" onSubmit={event => review(event, item.application_id)}>
        <details><summary>View documents</summary>
          <div className="student-review-documents">
          {['student', item.has_college_document ? 'college' : 'aadhaar'].map(kind => <img key={kind}
            src={api.getUri({ url: '/admin/student-applications/' + item.application_id + '/documents/' + kind })}
            alt={kind === 'student' ? 'Student ID card' : kind === 'college' ? 'College fee receipt or enrollment proof' : 'Masked Aadhaar card (previous application)'}
            loading="lazy"/>)}
          </div>
        </details>
        <label className="student-review-confirmation"><input type="checkbox" required/><span>I reviewed both documents and the route.</span></label>
        <div className="student-review-actions">
        <button value="approve" className="button button-primary" disabled={busy}>Approve</button>
        <button value="reject" className="button button-secondary" disabled={busy}>Reject</button>
        </div>
      </form>}
    </article>)}
  </section>;
}
