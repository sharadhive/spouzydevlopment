import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import HelpBox from '../components/HelpBox';
import { formatDateTimeIST } from '../constants/statuses';
import { errorText } from '../components/content/common';

/**
 * SPOUZY Secure Chat: approve team members who asked for access to the team app (/team-chat),
 * switch access off, and change the chat settings (company email domains, alert email, opening hours).
 */

const TABS = [
  { key: 'pending', label: 'Waiting for approval', icon: 'fa-hourglass-half' },
  { key: 'approved', label: 'Team with access', icon: 'fa-check-circle' },
  { key: 'other', label: 'Rejected / switched off', icon: 'fa-ban' },
  { key: 'settings', label: 'Chat settings', icon: 'fa-sliders' }
];

const STATUS_LABEL = { pending: 'Waiting for approval', approved: 'Has access', rejected: 'Rejected', disabled: 'Switched off' };

function Loading() {
  return <div style={{ textAlign: 'center', padding: '30px', color: '#666' }}><i className="fa fa-spinner fa-spin fa-2x"></i></div>;
}

function Settings() {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });

  useEffect(() => {
    api.get('/secure-chat/admin/settings').then(r => setForm(r.data)).catch(e => setMsg({ type: 'error', text: errorText(e) }));
  }, []);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setMsg({ type: '', text: '' });
    try {
      const r = await api.put('/secure-chat/admin/settings', { ...form, alert_minutes: Number(form.alert_minutes), media_days: Number(form.media_days) });
      setForm(r.data);
      setMsg({ type: 'success', text: 'Secure Chat settings saved.' });
    } catch (err) {
      setMsg({ type: 'error', text: errorText(err) });
    } finally {
      setSaving(false);
    }
  }

  if (!form) return msg.text ? <div className="sp-inline-alert error">{msg.text}</div> : <Loading />;
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  return (
    <form onSubmit={save} style={{ maxWidth: '640px' }}>
      {msg.text && <div className={`sp-inline-alert ${msg.type}`}>{msg.text}</div>}
      <div className="sp-form-group">
        <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontWeight: 600 }}>
          <input type="checkbox" checked={!!form.enabled} onChange={e => set('enabled', e.target.checked)} />
          Secure Chat is on (clients can start new chats)
        </label>
        <small style={{ color: '#777' }}>Switch off only for maintenance. Clients then see your phone number instead.</small>
      </div>
      <div className="sp-form-group">
        <label className="sp-form-label">Company email domains allowed to request team access</label>
        <input className="sp-input" value={form.team_domains} onChange={e => set('team_domains', e.target.value)} placeholder="spouzy.com" />
        <small style={{ color: '#777' }}>Separate several with commas, for example: spouzy.com, spouzy.in. Every request still needs your approval.</small>
      </div>
      <div className="sp-form-group">
        <label className="sp-form-label">Team hours shown to clients</label>
        <input className="sp-input" value={form.hours_text} onChange={e => set('hours_text', e.target.value)} maxLength={150} />
      </div>
      <div className="sp-form-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        <div className="sp-form-group">
          <label className="sp-form-label">Email the team when a client waits (minutes)</label>
          <input className="sp-input" type="number" min="0" max="240" value={form.alert_minutes} onChange={e => set('alert_minutes', e.target.value)} />
          <small style={{ color: '#777' }}>0 = no email. Needs the Mail Driver (Settings). The email has no names or messages.</small>
        </div>
        <div className="sp-form-group">
          <label className="sp-form-label">Keep unopened photos/videos on the server (days)</label>
          <input className="sp-input" type="number" min="1" max="30" value={form.media_days} onChange={e => set('media_days', e.target.value)} />
          <small style={{ color: '#777' }}>Files are removed earlier, as soon as they are saved on the other person&apos;s device or viewed out.</small>
        </div>
      </div>
      <div className="sp-form-group">
        <label className="sp-form-label">Extra email for waiting-client alerts (optional)</label>
        <input className="sp-input" type="email" value={form.alert_email} onChange={e => set('alert_email', e.target.value)} placeholder="care@spouzy.com" />
        <small style={{ color: '#777' }}>Approved team members always get the alert. Add the front-desk email here if needed.</small>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button type="submit" className="sp-btn sp-btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</button>
      </div>
    </form>
  );
}

export default function SecureChatPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(t => t.key === params.get('tab')) ? params.get('tab') : 'pending';
  const [members, setMembers] = useState(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(0);

  const load = useCallback(() => {
    api.get('/secure-chat/admin/team').then(r => setMembers(r.data)).catch(e => setError(errorText(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function act(m, action) {
    const ask = {
      reject: `Reject the request from ${m.name}? They will not be able to log in.`,
      disable: `Switch off team access for ${m.name}? They are logged out on every device at once.`,
      remove: `Remove ${m.name}'s request completely? (They can request access again later.)`
    }[action];
    if (ask && !window.confirm(ask)) return;
    setBusy(m.id);
    setError('');
    setDone('');
    try {
      await api.post(`/secure-chat/admin/team/${m.id}/${action}`, {});
      setDone({ approve: `${m.name} can now log in to the team app.`, enable: `${m.name}'s access is switched on again.`, reject: 'Request rejected.', disable: 'Access switched off.', remove: 'Request removed.' }[action]);
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(0);
    }
  }

  const list = (members || []).filter(m => tab === 'other' ? ['rejected', 'disabled'].includes(m.status) : m.status === tab);
  const counts = { pending: 0, approved: 0, other: 0 };
  (members || []).forEach(m => { if (m.status === 'pending') counts.pending++; else if (m.status === 'approved') counts.approved++; else counts.other++; });

  return (
    <div className="sp-card">
      <div className="sp-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <h2 className="sp-card-title"><i className="fa fa-lock" style={{ marginRight: '8px' }}></i> SPOUZY Secure Chat</h2>
        <a className="sp-btn sp-btn-secondary" href="/team-chat" target="_blank" rel="noreferrer"><i className="fa fa-external-link"></i> Open the team app</a>
      </div>
      <p style={{ marginTop: 0, fontSize: '13px', color: '#666' }}>
        Clients chat at <strong>/secure-chat</strong> (the chat button on every page). Your team answers in the team app at <strong>/team-chat</strong>, on phone or computer.
        Team members ask for access there with their company email; nobody can log in until you approve them here.
      </p>
      <div className="sp-tabs">
        {TABS.map(t => (
          <button key={t.key} type="button" className={`sp-tab-btn ${tab === t.key ? 'active' : ''}`} onClick={() => { setDone(''); setError(''); setParams(t.key === 'pending' ? {} : { tab: t.key }); }}>
            <i className={`fa ${t.icon}`}></i> {t.label}{counts[t.key] !== undefined && members ? ` (${counts[t.key]})` : ''}
          </button>
        ))}
      </div>
      <HelpBox topic="securechat" />
      {error && <div className="sp-inline-alert error">{error}</div>}
      {done && <div className="sp-inline-alert success"><i className="fa fa-check-circle"></i> {done}</div>}

      {tab === 'settings' ? <Settings /> : !members ? <Loading /> : list.length === 0 ? (
        <div className="sp-ver-empty">
          <i className={`fa ${tab === 'pending' ? 'fa-check-circle' : 'fa-inbox'}`}></i>
          {tab === 'pending' ? 'No requests waiting. New requests also appear in the notification bell.' : 'Nobody here yet.'}
        </div>
      ) : (
        <div className="sp-table-wrapper">
          <table className="sp-table">
            <thead>
              <tr><th>Name</th><th>Work email</th><th>Mobile</th><th>Status</th><th>{tab === 'pending' ? 'Requested' : 'Decided'}</th><th style={{ textAlign: 'right' }}>Actions</th></tr>
            </thead>
            <tbody>
              {list.map(m => (
                <tr key={m.id}>
                  <td><strong>{m.name}</strong>{m.last_login_at && <div style={{ fontSize: '12px', color: '#888' }}>Last login {formatDateTimeIST(m.last_login_at)}</div>}</td>
                  <td>{m.email}</td>
                  <td>{m.phone || '—'}</td>
                  <td>{STATUS_LABEL[m.status] || m.status}</td>
                  <td style={{ fontSize: '13px' }}>{formatDateTimeIST(tab === 'pending' ? m.requested_at : (m.decided_at || m.requested_at))}{m.decided_by && tab !== 'pending' ? <div style={{ color: '#888' }}>by {m.decided_by}</div> : null}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {m.status === 'pending' && <>
                      <button type="button" className="sp-btn sp-btn-primary sp-btn-sm" disabled={busy === m.id} onClick={() => act(m, 'approve')}><i className="fa fa-check"></i> Approve</button>{' '}
                      <button type="button" className="sp-btn sp-btn-outline sp-btn-sm" disabled={busy === m.id} onClick={() => act(m, 'reject')}><i className="fa fa-times"></i> Reject</button>
                    </>}
                    {m.status === 'approved' && <button type="button" className="sp-btn sp-btn-outline sp-btn-sm" disabled={busy === m.id} onClick={() => act(m, 'disable')}><i className="fa fa-ban"></i> Switch off</button>}
                    {['rejected', 'disabled'].includes(m.status) && <>
                      <button type="button" className="sp-btn sp-btn-secondary sp-btn-sm" disabled={busy === m.id} onClick={() => act(m, 'enable')}><i className="fa fa-check"></i> Give access</button>{' '}
                      <button type="button" className="sp-btn sp-btn-outline sp-btn-sm" disabled={busy === m.id} onClick={() => act(m, 'remove')}><i className="fa fa-trash"></i> Remove</button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
