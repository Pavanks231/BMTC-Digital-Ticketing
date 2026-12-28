import { useEffect, useRef, useState } from 'react';
import api from '../services/api.js';
import { useLanguage } from '../context/LanguageContext.jsx';

function readJpeg(file) {
  if (!file || file.type !== 'image/jpeg' || file.size > 750000) {
    return Promise.reject(new Error('Choose a JPEG document under 750 KB.'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read the document.'));
    reader.readAsDataURL(file);
  });
}

export default function ConcessionEvidenceForm({ senior }) {
  const { t } = useLanguage();
  const video = useRef(null);
  const stream = useRef(null);
  const mounted = useRef(false);
  const [camera, setCamera] = useState(false);
  const [selfie, setSelfie] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  function stopCamera() {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
  }
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stopCamera(); };
  }, []);

  async function openCamera() {
    setStatus('');
    stopCamera();
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      if (!mounted.current) { media.getTracks().forEach(track => track.stop()); return; }
      stream.current = media;
      video.current.srcObject = media;
      setCamera(true);
    } catch { setStatus('Could not open the camera. Check your camera permissions.'); }
  }

  function capture() {
    const source = video.current;
    if (!source?.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(720, source.videoWidth);
    canvas.height = Math.round(canvas.width * source.videoHeight / source.videoWidth);
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    setSelfie(canvas.toDataURL('image/jpeg', 0.8));
    setCamera(false);
    stopCamera();
  }

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (!senior && !selfie) { setStatus('Take a selfie before submitting.'); return; }
    setBusy(true);
    setStatus('');
    try {
      await api.post('/passes/concession-evidence', {
        concession: senior ? 'senior_citizen' : 'shakti',
        name: fields.get('name'),
        dateOfBirth: senior ? fields.get('dateOfBirth') : undefined,
        document: await readJpeg(fields.get('document')),
        selfie: senior ? undefined : selfie.split(',')[1],
      });
      form.reset();
      setSelfie('');
      setCamera(false);
      stopCamera();
      setStatus('Request submitted for admin review.');
    } catch (error) {
      setStatus(error.response?.data?.message || error.message || 'Could not submit request.');
    } finally { setBusy(false); }
  }

  return <form className="senior-verification-form" onSubmit={submit}>
    <p>{t('Use synthetic documents for the college demo. Ask the conductor to check eligibility while your application is pending.')}</p>
    <label>{t('Name on document')}<input name="name" required maxLength={100}/></label>
    {senior && <label>{t('Date of birth')}<input name="dateOfBirth" type="date" required max={new Date().toISOString().slice(0,10)}/></label>}
    <label>{t(senior ? 'Document showing name and date of birth' : 'Shakti eligibility document')}<input className="concession-document-input" name="document" type="file" accept="image/jpeg" required/></label>
    {!senior && <>
      <video ref={video} autoPlay muted playsInline hidden={!camera} style={{maxWidth:'100%'}}/>
      {selfie && <img src={selfie} alt={t('Selfie preview')} style={{maxWidth: '100%', width: 240}}/>}
      <button className="button button-secondary" type="button" disabled={busy} onClick={camera ? capture : openCamera}>
        {t(camera ? 'Capture selfie' : selfie ? 'Retake selfie' : 'Open camera')}
      </button>
    </>}
    <button className="button button-primary" disabled={busy}>{t('Submit for admin review')}</button>
    {status && <p role="status">{t(status)}</p>}
  </form>;
}

