import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTimeIST } from '../constants/statuses';

const EMPTY = {
  is_active: false, driver: 'smtp', provider: 'cpanel', host: '', port: 465, security: 'ssl',
  username: '', password: '', from_email: '', from_name: 'SPOUZY', reply_to: '',
  allow_self_signed: false, otp_signup: true, otp_password: true, otp_login: true
};

const SECURITY_LABELS = {
  ssl: 'SSL/TLS (usually port 465)',
  starttls: 'STARTTLS (usually port 587)',
  none: 'None (only a mail server on the same machine, port 25)'
};

/**
 * Settings → Mail Driver: the email account that sends verification codes.
 * Any provider: cPanel / own domain, Gmail, Outlook, Zoho, Hostinger or another SMTP server.
 */
export default function MailDriverPanel() {
  const { user } = useAuth();
  const [cfg, setCfg] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testTo, setTestTo] = useState(user?.email || '');
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null); // { tone, text }
  const [showPw, setShowPw] = useState(false);

  const presets = cfg?.presets || {};
  const preset = presets[form.provider] || {};

  useEffect(() => { load(); }, []);

  function fill(data) {
    setCfg(data);
    setForm({
      is_active: !!data.is_active,
      driver: data.driver || 'smtp',
      provider: data.provider || 'cpanel',
      host: data.host || '',
      port: data.port || 465,
      security: data.security || 'ssl',
      username: data.username || '',
      password: '',
      from_email: data.from_email || '',
      from_name: data.from_name || 'SPOUZY',
      reply_to: data.reply_to || '',
      allow_self_signed: !!data.allow_self_signed,
      otp_signup: data.otp_signup !== false,
      otp_password: data.otp_password !== false,
      otp_login: data.otp_login !== false
    });
  }

  async function load() {
    setLoading(true);
    try {
      const res = await api.get('/admin/mail-config');
      if (res.success) fill(res.data);
    } catch (e) {
      setMessage({ tone: 'error', text: e.message || 'Could not load the mail settings.' });
    } finally {
      setLoading(false);
    }
  }

  function set(k, v) {
    setForm(f => ({ ...f, [k]: v }));
    setErrors(e => ({ ...e, [k]: undefined }));
  }

  function choosePreset(key) {
    const p = presets[key] || {};
    setForm(f => ({
      ...f,
      provider: key,
      // a preset host (smtp.gmail.com…) replaces the old one; cPanel / Other keep a host typed by hand
      host: p.host || (Object.values(presets).some(x => x.host && x.host === f.host) ? '' : f.host),
      port: p.port || f.port,
      security: p.security || f.security
    }));
    setErrors({});
  }

  function payload() {
    const p = { ...form, port: parseInt(form.port, 10) || '' };
    if (!p.password) delete p.password;
    return p;
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setMessage(null);
    try {
      const res = await api.put('/admin/mail-config', payload());
      fill(res.data);
      setMessage({ tone: 'success', text: res.data.enabled ? 'Mail driver saved and active. Customers now get email codes.' : 'Mail driver saved. Email is switched off: sign-up and passwords work without codes.' });
    } catch (err) {
      setErrors(err.data?.errors || {});
      setMessage({ tone: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function sendTest() {
    setTesting(true);
    setMessage(null);
    setErrors({});
    try {
      const res = await api.post('/admin/mail-config/test', { to: testTo, settings: { ...payload(), is_active: true } });
      if (res.data) setCfg(res.data);
      setMessage({ tone: 'success', text: res.message + (form.is_active ? '' : ' Tick "Driver active" and Save to start sending codes.') });
    } catch (err) {
      if (err.data?.data) setCfg(err.data.data);
      setErrors(err.data?.errors || {});
      setMessage({ tone: 'error', text: err.message });
    } finally {
      setTesting(false);
    }
  }

  const fe = (k) => errors[k] ? <small style={{ color: '#C62828', display: 'block' }}>{errors[k]}</small> : null;
  const smtp = form.driver === 'smtp';
  // cPanel server (mail.spouzy.com) + a username from another domain (name@gmail.com) can never log in
  const hostDomain = /^mail\./i.test(form.host || '') ? form.host.toLowerCase().replace(/^mail\./, '') : '';
  const userDomain = (String(form.username || '').toLowerCase().split('@')[1] || '');
  const domainWarning = hostDomain && userDomain && hostDomain !== userDomain && !hostDomain.endsWith('.' + userDomain) && !userDomain.endsWith('.' + hostDomain)
    ? `${form.username} is not a mailbox on ${form.host}. Use your @${hostDomain} email (for example name@${hostDomain}) and its cPanel password${/^(gmail|googlemail)\.com$/.test(userDomain) ? ', or choose the "Gmail / Google Workspace" provider with a Gmail App password' : ''}.`
    : '';

  if (loading) return <div style={{ textAlign: 'center', padding: '40px', color: '#666' }}><i className="fa fa-spinner fa-spin fa-2x"></i></div>;

  return (
    <form onSubmit={save} style={{ maxWidth: '720px', padding: '10px 0' }}>
      <div className={`sp-inline-alert ${cfg?.enabled ? (cfg.driver === 'log' ? 'info' : 'success') : 'info'}`}>
        <strong>{cfg?.enabled ? (cfg.driver === 'log' ? 'Email codes: TEST MODE' : 'Email codes are ON') : 'Email codes are OFF'}</strong>
        <div style={{ fontSize: '13px', marginTop: '4px' }}>{cfg?.status_message}</div>
        {cfg?.last_test_at && (
          <div style={{ fontSize: '12px', marginTop: '4px' }}>
            Last test {formatDateTimeIST(cfg.last_test_at)}: {cfg.last_test_ok ? <span style={{ color: '#2E7D32', fontWeight: 600 }}>worked</span> : <span style={{ color: '#C62828', fontWeight: 600 }}>failed</span>}
            {!cfg.last_test_ok && cfg.last_test_message ? ` — ${cfg.last_test_message}` : ''}
          </div>
        )}
        {cfg?.using_env && <div style={{ fontSize: '12px', marginTop: '4px' }}>Currently using the MAIL_ settings from the server .env file. Saving here replaces them.</div>}
      </div>

      {message && (
        <div className={`sp-inline-alert ${message.tone === 'error' ? 'error' : 'success'}`}>
          <i className={`fa ${message.tone === 'error' ? 'fa-exclamation-circle' : 'fa-check-circle'}`}></i> {message.text}
        </div>
      )}

      <div className="sp-form-group" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <input id="mailActive" type="checkbox" checked={form.is_active} onChange={(e) => set('is_active', e.target.checked)} />
        <label htmlFor="mailActive" style={{ fontWeight: 600 }}>Driver active (send emails from the website)</label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
        <div className="sp-form-group">
          <label className="sp-form-label">Driver</label>
          <select className="sp-select" value={form.driver} onChange={(e) => set('driver', e.target.value)}>
            <option value="smtp">SMTP: any email account</option>
            <option value="log">Log only (testing: nothing is sent)</option>
          </select>
        </div>
        {smtp && (
          <div className="sp-form-group">
            <label className="sp-form-label">Email provider</label>
            <select className="sp-select" value={form.provider} onChange={(e) => choosePreset(e.target.value)}>
              {Object.entries(presets).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
            </select>
          </div>
        )}
      </div>

      {!smtp && (
        <div className="sp-inline-alert info" style={{ fontSize: '13px' }}>
          Log only: emails and their codes are written to the server log (the terminal) instead of being sent. Use it only to try the website on your computer, never on the live website.
        </div>
      )}

      {smtp && (
        <>
          {preset.note && <p style={{ fontSize: '12.5px', color: '#6B5A5E', margin: '0 0 12px' }}><i className="fa fa-info-circle"></i> {preset.note}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
            <div className="sp-form-group">
              <label className="sp-form-label">SMTP host (outgoing server)</label>
              <input type="text" className="sp-input" value={form.host} placeholder={preset.hostHint || 'mail.yourdomain.com'} onChange={(e) => set('host', e.target.value.trim())} />
              {fe('host')}
            </div>
            <div className="sp-form-group">
              <label className="sp-form-label">Port</label>
              <input type="number" min="1" max="65535" className="sp-input" value={form.port} onChange={(e) => set('port', e.target.value)} />
              {fe('port')}
            </div>
          </div>
          <div className="sp-form-group">
            <label className="sp-form-label">Security</label>
            <select className="sp-select" value={form.security} onChange={(e) => { const v = e.target.value; setForm(f => ({ ...f, security: v, port: v === 'ssl' ? 465 : v === 'starttls' ? 587 : 25 })); }}>
              {Object.entries(SECURITY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            <div className="sp-form-group">
              <label className="sp-form-label">Username</label>
              <input type="text" className="sp-input" autoComplete="off" value={form.username} placeholder="name@spouzy.com" onChange={(e) => { const v = e.target.value.trim(); setForm(f => ({ ...f, username: v, from_email: !f.from_email || f.from_email === f.username ? v : f.from_email })); }} />
              {fe('username') || (domainWarning
                ? <small style={{ color: '#B45309', display: 'block', fontWeight: 600 }}><i className="fa fa-exclamation-triangle"></i> {domainWarning}</small>
                : <small style={{ color: '#777' }}>Usually the full email address.</small>)}
            </div>
            <div className="sp-form-group">
              <label className="sp-form-label">Password {cfg?.has_password && <span style={{ color: '#888', fontWeight: 'normal' }}>(saved)</span>}</label>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input type={showPw ? 'text' : 'password'} className="sp-input" autoComplete="new-password" value={form.password} placeholder={cfg?.has_password ? 'Leave empty to keep the saved password' : (form.provider === 'gmail' ? 'Gmail App password (16 letters)' : 'Password of this email account')} onChange={(e) => set('password', e.target.value)} />
                <button type="button" className="sp-btn sp-btn-outline sp-btn-sm" onClick={() => setShowPw(s => !s)} title={showPw ? 'Hide' : 'Show'}><i className={`fa ${showPw ? 'fa-eye-slash' : 'fa-eye'}`}></i></button>
              </div>
              {fe('password')}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            <div className="sp-form-group">
              <label className="sp-form-label">Send from (email)</label>
              <input type="email" className="sp-input" value={form.from_email} placeholder="name@spouzy.com" onChange={(e) => set('from_email', e.target.value.trim())} />
              {fe('from_email') || <small style={{ color: '#777' }}>Normally the same as the username.</small>}
            </div>
            <div className="sp-form-group">
              <label className="sp-form-label">Sender name</label>
              <input type="text" className="sp-input" maxLength={100} value={form.from_name} onChange={(e) => set('from_name', e.target.value)} />
            </div>
          </div>
          <div className="sp-form-group">
            <label className="sp-form-label">Replies go to (optional)</label>
            <input type="email" className="sp-input" value={form.reply_to} placeholder="care@spouzy.com" onChange={(e) => set('reply_to', e.target.value.trim())} />
            {fe('reply_to')}
          </div>
          <label style={{ fontSize: '13px', display: 'block', marginBottom: '14px' }}>
            <input type="checkbox" checked={form.allow_self_signed} onChange={(e) => set('allow_self_signed', e.target.checked)} /> Allow self-signed certificate <small style={{ color: '#777' }}>(only if the test says the certificate does not match, for example with host "localhost" on cPanel)</small>
          </label>
        </>
      )}

      <div className="sp-card" style={{ padding: '14px 16px', margin: '6px 0 16px', background: '#FFFAF6' }}>
        <strong style={{ fontSize: '14px' }}>When do customers get a 6-digit code?</strong>
        <label style={{ fontSize: '13px', display: 'block', marginTop: '8px' }}>
          <input type="checkbox" checked={form.otp_signup} onChange={(e) => set('otp_signup', e.target.checked)} /> When they create an account (the account is made after the code is entered)
        </label>
        <label style={{ fontSize: '13px', display: 'block', marginTop: '6px' }}>
          <input type="checkbox" checked={form.otp_password} onChange={(e) => set('otp_password', e.target.checked)} /> When they change their password, and "Forgot password" by email
        </label>
        <label style={{ fontSize: '13px', display: 'block', marginTop: '6px' }}>
          <input type="checkbox" checked={form.otp_login} onChange={(e) => set('otp_login', e.target.checked)} /> "Log in with an email code": customers can log in with a code instead of their password
        </label>
        <small style={{ color: '#777', display: 'block', marginTop: '6px' }}>Normal login with email/mobile + password always stays. Staff passwords are set by the administrator on the Staff Accounts page.</small>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'flex-end', marginBottom: '16px' }}>
        <div className="sp-form-group" style={{ margin: 0, flex: '1 1 240px' }}>
          <label className="sp-form-label">Send a test email to</label>
          <input type="email" className="sp-input" value={testTo} onChange={(e) => setTestTo(e.target.value.trim())} />
          {fe('test_to')}
        </div>
        <button type="button" className="sp-btn sp-btn-outline" disabled={testing} onClick={sendTest}>
          {testing ? <><i className="fa fa-spinner fa-spin"></i> Sending…</> : <><i className="fa fa-paper-plane"></i> Send test email</>}
        </button>
      </div>

      <p style={{ fontSize: '12.5px', color: '#777' }}><i className="fa fa-lock"></i> The password is stored encrypted (AES-256-GCM) and never sent back to the browser.</p>
      <button type="submit" disabled={saving} className="sp-btn sp-btn-primary">{saving ? 'Saving…' : 'Save Mail Driver'}</button>
    </form>
  );
}
