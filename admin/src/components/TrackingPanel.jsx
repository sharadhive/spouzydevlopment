import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { formatDateTimeIST } from '../constants/statuses';

const LABELS = [
  ['booking', 'Booking made'],
  ['payment', 'Payment done'],
  ['lead', 'Enquiry / free consultation'],
  ['signup', 'Account created'],
  ['whatsapp', 'Chat opened (SPOUZY Secure Chat)'],
  ['call', 'Call button clicked']
];

const EMPTY = {
  consent_required: true,
  ads_on_private: true,
  ga4_enabled: false, ga4_id: '',
  gads_enabled: false, gads_id: '', gads_labels: { booking: '', payment: '', lead: '', signup: '', whatsapp: '', call: '' },
  meta_enabled: false, meta_pixel_id: '',
  clarity_enabled: false, clarity_id: '', clarity_skip_pages: '',
  gtm_enabled: false, gtm_id: ''
};

// Defined outside the panel so the inputs inside keep their focus while typing
function ToolCard({ on, onToggle, title, icon, hint, children }) {
  return (
    <div className="sp-card" style={{ padding: '14px 16px', marginBottom: '14px', borderLeft: `4px solid ${on ? '#2E7D32' : '#D9C9C2'}` }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '15px' }}><i className={`fa ${icon}`} style={{ marginRight: '6px' }}></i>{title}</strong>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '13px' }}>
          <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} /> {on ? 'On' : 'Off'}
        </label>
      </div>
      {hint && <p style={{ fontSize: '12.5px', color: '#6B5A5E', margin: '6px 0 10px' }}>{hint}</p>}
      {children}
    </div>
  );
}

/**
 * Settings → Tracking & Ads: Google Analytics 4, Google Ads, Meta Pixel, Microsoft Clarity, Google Tag Manager.
 * The administrator pastes the IDs and switches each tool on or off; the website uses them within a minute.
 * Also shows where customers come from (ad campaigns, search, social, direct).
 */
export default function TrackingPanel() {
  const [cfg, setCfg] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [report, setReport] = useState(null);
  const [days, setDays] = useState(30);
  const [reportLoading, setReportLoading] = useState(false);

  useEffect(() => { load(); }, []);
  useEffect(() => { loadReport(days); }, [days]);

  function fill(d) {
    setCfg(d);
    setForm({
      consent_required: d.consent_required !== false,
      ads_on_private: d.ads_on_private !== false,
      ga4_enabled: !!d.ga4_enabled, ga4_id: d.ga4_id || '',
      gads_enabled: !!d.gads_enabled, gads_id: d.gads_id || '',
      gads_labels: { ...EMPTY.gads_labels, ...(d.gads_labels || {}) },
      meta_enabled: !!d.meta_enabled, meta_pixel_id: d.meta_pixel_id || '',
      clarity_enabled: !!d.clarity_enabled, clarity_id: d.clarity_id || '',
      clarity_skip_pages: (d.clarity_skip_pages || []).join('\n'),
      gtm_enabled: !!d.gtm_enabled, gtm_id: d.gtm_id || ''
    });
  }

  async function load() {
    setLoading(true);
    try {
      const res = await api.get('/admin/tracking-config');
      if (res.success) fill(res.data);
    } catch (e) {
      setMessage({ tone: 'error', text: e.message || 'Could not load the tracking settings.' });
    } finally {
      setLoading(false);
    }
  }

  async function loadReport(d) {
    setReportLoading(true);
    try {
      const res = await api.get(`/admin/tracking-report?days=${d}`);
      if (res.success) setReport(res.data);
    } catch (e) {
      setReport(null);
    } finally {
      setReportLoading(false);
    }
  }

  function set(k, v) {
    setForm(f => ({ ...f, [k]: v }));
    setErrors(e => ({ ...e, [k]: undefined }));
  }
  function setLabel(k, v) {
    setForm(f => ({ ...f, gads_labels: { ...f.gads_labels, [k]: v } }));
    setErrors(e => ({ ...e, [`gads_labels.${k}`]: undefined }));
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setMessage(null);
    try {
      const res = await api.put('/admin/tracking-config', form);
      fill(res.data);
      setMessage({ tone: 'success', text: res.message || 'Saved.' });
    } catch (err) {
      setErrors(err.data?.errors || {});
      setMessage({ tone: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  const fe = (k) => errors[k] ? <small style={{ color: '#C62828', display: 'block' }}>{errors[k]}</small> : null;
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' };

  if (loading) return <div style={{ textAlign: 'center', padding: '40px', color: '#666' }}><i className="fa fa-spinner fa-spin fa-2x"></i></div>;

  const active = cfg?.active_tools || [];

  return (
    <div style={{ maxWidth: '860px', padding: '10px 0' }}>
      <form onSubmit={save}>
        <div className={`sp-inline-alert ${active.length ? 'success' : 'info'}`}>
          <strong>{active.length ? `${active.length} tool${active.length > 1 ? 's' : ''} live on the website` : 'No tracking tool is on'}</strong>
          <div style={{ fontSize: '13px', marginTop: '4px' }}>{cfg?.status_message}</div>
          {cfg?.updated_at && <div style={{ fontSize: '12px', marginTop: '4px' }}>Last saved {formatDateTimeIST(cfg.updated_at)}</div>}
        </div>

        {message && (
          <div className={`sp-inline-alert ${message.tone === 'error' ? 'error' : 'success'}`}>
            <i className={`fa ${message.tone === 'error' ? 'fa-exclamation-circle' : 'fa-check-circle'}`}></i> {message.text}
          </div>
        )}

        <div className="sp-card" style={{ padding: '14px 16px', marginBottom: '14px', background: '#FFFAF6' }}>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13.5px' }}>
            <input type="checkbox" checked={form.consent_required} onChange={(e) => set('consent_required', e.target.checked)} style={{ marginTop: '3px' }} />
            <span><strong>Ask visitors first (cookie banner).</strong> Keep this on: the Privacy Policy promises that analytics run only after a visitor presses Accept, and India's privacy law (DPDP Act) expects consent. A "Cookie settings" link in the footer lets them change their choice. Ad tools (Google Ads, Meta Pixel, Tag Manager) never load on the health and harassment-support pages.</span>
          </label>
        </div>

        <ToolCard on={form.ga4_enabled} onToggle={(v) => set('ga4_enabled', v)} title="Google Analytics 4" icon="fa-line-chart" hint="Visitors, pages and the important moments (booking, payment, enquiry, account). Google Analytics → Admin → Data streams → your website → Measurement ID.">
          <div className="sp-form-group" style={{ margin: 0 }}>
            <label className="sp-form-label">Measurement ID</label>
            <input type="text" className="sp-input" value={form.ga4_id} placeholder="G-AB12CD34EF" onChange={(e) => set('ga4_id', e.target.value)} />
            {fe('ga4_id')}
          </div>
        </ToolCard>

        <ToolCard on={form.gads_enabled} onToggle={(v) => set('gads_enabled', v)} title="Google Ads (conversion tracking)" icon="fa-google" hint="Counts which ads bring bookings, payments and enquiries. Google Ads → Goals → Conversions → a conversion → Tag setup → Install the tag yourself: the ID is AW-…, the label is the part after the slash.">
          <div className="sp-form-group">
            <label className="sp-form-label">Conversion ID</label>
            <input type="text" className="sp-input" value={form.gads_id} placeholder="AW-123456789" onChange={(e) => set('gads_id', e.target.value)} />
            {fe('gads_id')}
          </div>
          <label className="sp-form-label">Conversion labels <small style={{ color: '#888', fontWeight: 'normal' }}>(leave a box empty if you do not track that goal)</small></label>
          <div style={grid}>
            {LABELS.map(([k, l]) => (
              <div className="sp-form-group" key={k} style={{ margin: 0 }}>
                <small style={{ color: '#6B5A5E' }}>{l}</small>
                <input type="text" className="sp-input" value={form.gads_labels[k] || ''} placeholder="AbC1dEfGhIjK" onChange={(e) => setLabel(k, e.target.value)} />
                {fe(`gads_labels.${k}`)}
              </div>
            ))}
          </div>
          <small style={{ color: '#777', display: 'block', marginTop: '8px' }}>Google's health rules: conversion tracking is fine, but remarketing lists, customer lists and lookalike audiences are not allowed for health services, so the website never builds them.</small>
        </ToolCard>

        <ToolCard on={form.meta_enabled} onToggle={(v) => set('meta_enabled', v)} title="Meta Pixel (Facebook & Instagram ads)" icon="fa-facebook-square" hint="Meta Events Manager → Data sources → your Pixel → the number under the name. Automatic button and page reading is switched off for privacy.">
          <div className="sp-form-group" style={{ margin: 0 }}>
            <label className="sp-form-label">Pixel ID</label>
            <input type="text" className="sp-input" value={form.meta_pixel_id} placeholder="123456789012345" onChange={(e) => set('meta_pixel_id', e.target.value)} />
            {fe('meta_pixel_id')}
          </div>
          <small style={{ color: '#777', display: 'block', marginTop: '8px' }}>Meta may treat SPOUZY as "health & wellness". It can then limit ads that optimise for purchases or bookings. Page views and awareness campaigns keep working.</small>
        </ToolCard>

        <ToolCard on={form.clarity_enabled} onToggle={(v) => set('clarity_enabled', v)} title="Microsoft Clarity (heatmaps & recordings)" icon="fa-eye" hint="clarity.microsoft.com → your project → Settings → Overview → Project ID. In Clarity's Settings → Masking choose Strict.">
          <div className="sp-form-group" style={{ margin: 0 }}>
            <label className="sp-form-label">Project ID</label>
            <input type="text" className="sp-input" value={form.clarity_id} placeholder="abc1def2gh" onChange={(e) => set('clarity_id', e.target.value)} />
            {fe('clarity_id')}
          </div>
          <small style={{ color: '#777', display: 'block', marginTop: '8px' }}>Typed text, forms, pop-ups and the chat are always hidden in recordings, and Clarity never runs on the private pages below.</small>
        </ToolCard>

        <ToolCard on={form.gtm_enabled} onToggle={(v) => set('gtm_enabled', v)} title="Google Tag Manager (optional)" icon="fa-tags" hint="Only if a marketing person manages tags in Tag Manager. Use either Tag Manager or the boxes above for the same tool, not both, or visits are counted twice.">
          <div className="sp-form-group" style={{ margin: 0 }}>
            <label className="sp-form-label">Container ID</label>
            <input type="text" className="sp-input" value={form.gtm_id} placeholder="GTM-AB12CD3" onChange={(e) => set('gtm_id', e.target.value)} />
            {fe('gtm_id')}
          </div>
          <small style={{ color: '#777', display: 'block', marginTop: '8px' }}>The website sends these events to Tag Manager: spouzy_booking, spouzy_payment, spouzy_order, spouzy_lead, spouzy_signup, spouzy_whatsapp, spouzy_call.</small>
        </ToolCard>

        <div className="sp-card" style={{ padding: '14px 16px', marginBottom: '14px' }}>
          <strong style={{ fontSize: '15px' }}><i className="fa fa-lock" style={{ marginRight: '6px' }}></i>Private pages</strong>
          <p style={{ fontSize: '12.5px', color: '#6B5A5E', margin: '6px 0 10px' }}>One page per line. Clarity never records these pages.</p>
          <textarea className="sp-textarea" rows="5" value={form.clarity_skip_pages} onChange={(e) => set('clarity_skip_pages', e.target.value)} placeholder={(cfg?.default_skip_pages || []).join('\n')} />
          <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13px', marginTop: '10px' }}>
            <input type="checkbox" checked={form.ads_on_private} onChange={(e) => set('ads_on_private', e.target.checked)} style={{ marginTop: '3px' }} />
            <span><strong>Allow Meta Pixel and Google Ads on private pages.</strong> Needed to count bookings, payments and accounts made there right away. When unticked, the ad tags stay off these pages and those conversions are sent on the visitor's next page (Google Analytics still counts them at once).</span>
          </label>
        </div>

        <p style={{ fontSize: '12.5px', color: '#777' }}><i className="fa fa-shield"></i> The website never sends names, emails, phone numbers or health details to these tools. Only the IDs are stored here; no passwords are needed.</p>
        <button type="submit" disabled={saving} className="sp-btn sp-btn-primary">{saving ? 'Saving…' : 'Save Tracking & Ads'}</button>
      </form>

      <div className="sp-card" style={{ padding: '14px 16px', margin: '22px 0 10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: '15px' }}><i className="fa fa-map-signs" style={{ marginRight: '6px' }}></i>Where customers come from</strong>
          <select className="sp-select" style={{ width: 'auto' }} value={days} onChange={(e) => setDays(parseInt(e.target.value, 10))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last 12 months</option>
          </select>
        </div>
        <p style={{ fontSize: '12.5px', color: '#6B5A5E', margin: '6px 0 10px' }}>From our own database: the ad campaign, search engine or website each booking, enquiry, account and order came from. Works even when a visitor declines cookies (only the campaign name is kept, never personal data).</p>
        {reportLoading ? (
          <div style={{ textAlign: 'center', padding: '20px', color: '#666' }}><i className="fa fa-spinner fa-spin"></i></div>
        ) : !report || !report.rows.length ? (
          <p style={{ color: '#999', fontSize: '13px', margin: 0 }}>Nothing yet for this period.</p>
        ) : (
          <div className="sp-table-container" style={{ overflowX: 'auto' }}>
            <table className="sp-table">
              <thead><tr><th>Channel</th><th>Campaign</th><th>Bookings</th><th>Enquiries</th><th>Accounts</th><th>Orders</th><th>Paid</th><th>Revenue</th></tr></thead>
              <tbody>
                {report.rows.map((r, i) => (
                  <tr key={i}>
                    <td><strong>{r.channel}</strong></td>
                    <td>{r.campaign || <span style={{ color: '#aaa' }}>—</span>}</td>
                    <td>{r.appointments}</td><td>{r.enquiries}</td><td>{r.customers}</td><td>{r.orders}</td><td>{r.paid}</td>
                    <td>₹{Number(r.revenue_inr || 0).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 700, background: '#FFFAF6' }}>
                  <td colSpan="2">Total</td>
                  <td>{report.totals.appointments}</td><td>{report.totals.enquiries}</td><td>{report.totals.customers}</td><td>{report.totals.orders}</td><td>{report.totals.paid}</td>
                  <td>₹{Number(report.totals.revenue_inr || 0).toLocaleString('en-IN')}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="sp-card" style={{ padding: '14px 16px', background: '#FFFAF6' }}>
        <strong style={{ fontSize: '14px' }}>How to check that it works</strong>
        <ol style={{ fontSize: '13px', margin: '8px 0 0', paddingLeft: '18px', lineHeight: 1.7 }}>
          <li>Open the website in a private window, press <em>Accept</em> on the cookie banner.</li>
          <li>Google Analytics → Reports → Realtime: your visit shows within a minute. Admin → DebugView shows each event.</li>
          <li>Google Ads: use Google Tag Assistant (tagassistant.google.com) on your website; conversions show as "Recording" after the first one (it can take a few hours).</li>
          <li>Meta: Events Manager → your Pixel → Test events → enter the website address.</li>
          <li>Clarity: the Dashboard shows "Live" visitors; recordings appear after about 30 minutes.</li>
        </ol>
      </div>
    </div>
  );
}
