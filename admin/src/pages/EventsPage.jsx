import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';
import HelpBox from '../components/HelpBox';
import PageLinkField from '../components/PageLinkField';
import { ImageField, Thumb, Toggle, errorText, previewSrc } from '../components/content/common';
import { formatDateTimeIST } from '../constants/statuses';

const TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York'
];

function toDatetimeLocalValue(isoOrDate) {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function emptyForm(defaultType = 'webinar') {
  const start = new Date(Date.now() + 7 * 24 * 3600 * 1000);
  start.setHours(18, 0, 0, 0);
  const end = new Date(start.getTime() + 90 * 60 * 1000);
  return {
    id: null,
    title: '',
    slug: '',
    subtitle: '',
    event_type: defaultType,
    delivery_mode: 'online',
    short_description: '',
    description_html: '',
    banner_image_path: '',
    banner_image_alt: '',
    start_at_local: toDatetimeLocalValue(start),
    end_at_local: toDatetimeLocalValue(end),
    timezone: 'Asia/Kolkata',
    is_free: true,
    price_rupees: '',
    currency: 'INR',
    speaker_name: '',
    speaker_role: '',
    registration_url: 'contact',
    cta_label: '',
    online_platform: 'Zoom Live Webinar',
    meeting_url: '',
    meeting_visibility: 'after_registration',
    joining_instructions: '',
    venue_name: '',
    venue_address: '',
    venue_city: '',
    venue_state: '',
    venue_map_url: '',
    venue_notes: '',
    capacity: '',
    seats_label: '',
    target_audience: '',
    status: 'draft',
    is_hidden: false,
    is_featured: false,
    popup_enabled: false,
    popup_priority: 0,
    popup_start_local: '',
    popup_end_local: ''
  };
}

function eventToForm(ev) {
  return {
    id: ev.id,
    title: ev.title || '',
    slug: ev.slug || '',
    subtitle: ev.subtitle || '',
    event_type: ev.event_type || 'webinar',
    delivery_mode: ev.delivery_mode || 'online',
    short_description: ev.short_description || '',
    description_html: ev.description_html || '',
    banner_image_path: ev.banner_image_path || '',
    banner_image_alt: ev.banner_image_alt || '',
    start_at_local: toDatetimeLocalValue(ev.start_at),
    end_at_local: toDatetimeLocalValue(ev.end_at),
    timezone: ev.timezone || 'Asia/Kolkata',
    is_free: Boolean(ev.is_free),
    price_rupees: !ev.is_free && ev.price_minor ? String(Math.round(ev.price_minor / 100)) : '',
    currency: ev.currency || 'INR',
    speaker_name: ev.speaker_name || '',
    speaker_role: ev.speaker_role || '',
    registration_url: ev.registration_url || '',
    cta_label: ev.cta_label || '',
    online_platform: ev.online_platform || '',
    meeting_url: ev.meeting_url || '',
    meeting_visibility: ev.meeting_visibility || 'after_registration',
    joining_instructions: ev.joining_instructions || '',
    venue_name: ev.venue_name || '',
    venue_address: ev.venue_address || '',
    venue_city: ev.venue_city || '',
    venue_state: ev.venue_state || '',
    venue_map_url: ev.venue_map_url || '',
    venue_notes: ev.venue_notes || '',
    capacity: ev.capacity != null ? String(ev.capacity) : '',
    seats_label: ev.seats_label || '',
    target_audience: ev.target_audience || '',
    status: ev.status || 'draft',
    is_hidden: Boolean(ev.is_hidden),
    is_featured: Boolean(ev.is_featured),
    popup_enabled: Boolean(ev.popup_enabled),
    popup_priority: Number(ev.popup_priority || 0),
    popup_start_local: toDatetimeLocalValue(ev.popup_start_at),
    popup_end_local: toDatetimeLocalValue(ev.popup_end_at)
  };
}

function StatusPill({ ev }) {
  const map = {
    published: { label: 'Published', bg: '#E7F6EC', color: '#1F6A3B' },
    draft: { label: 'Draft', bg: '#F4EFE6', color: '#6E4F28' },
    cancelled: { label: 'Cancelled', bg: '#FDECEC', color: '#A32020' },
    archived: { label: 'Archived', bg: '#ECECEC', color: '#555555' }
  };
  const s = map[ev.status] || map.draft;
  return (
    <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: '999px', fontSize: '11.5px', fontWeight: 700, background: s.bg, color: s.color }}>
      {s.label}
    </span>
  );
}

function visibilityNote(ev) {
  const now = Date.now();
  if (ev.status === 'draft') return 'Not shown publicly (Draft)';
  if (ev.status === 'archived') return 'Archived — hidden from website';
  if (ev.status === 'cancelled') return 'Cancelled — removed from public listings';
  if (ev.is_hidden) return 'Hidden manually — not shown publicly';
  if (ev.is_past) return 'Shown under Past Sessions only (not popup)';
  if (!ev.popup_enabled) return 'Live on page · Popup off';
  const startMs = new Date(ev.start_at).getTime();
  if (startMs <= now) return 'Ongoing on page · Popup stopped (already started)';
  if (ev.popup_start_at && new Date(ev.popup_start_at).getTime() > now) return 'Live on page · Popup scheduled for promo start';
  if (ev.popup_end_at && new Date(ev.popup_end_at).getTime() < now) return 'Live on page · Popup window ended';
  return 'Live on page & eligible for popup';
}

function FieldError({ msg }) {
  if (!msg) return null;
  return <div style={{ color: '#b42318', fontSize: '12px', fontWeight: 600, marginTop: '4px' }}>{msg}</div>;
}

function EventPreviewCard({ form }) {
  const isOnline = form.delivery_mode === 'online';
  const feeText = form.is_free ? 'Free' : (form.price_rupees ? `₹${Number(form.price_rupees).toLocaleString('en-IN')}` : 'Paid');
  return (
    <div style={{ border: '1px solid rgba(138, 64, 47, 0.25)', borderRadius: '16px', overflow: 'hidden', background: '#fffdf8', maxWidth: '520px', margin: '0 auto' }}>
      <div style={{ aspectRatio: '16 / 9', background: '#63292E', position: 'relative' }}>
        {form.banner_image_path ? (
          <img src={previewSrc(form.banner_image_path)} alt={form.banner_image_alt || form.title} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        ) : (
          <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFACD', fontWeight: 700 }}>No banner selected (shows clean fallback card)</div>
        )}
        <div style={{ position: 'absolute', top: '10px', left: '10px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <span style={{ background: '#fff', color: '#63292E', padding: '4px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700 }}>{form.event_type === 'training' ? 'Training' : 'Webinar'}</span>
          <span style={{ background: isOnline ? '#e8f4f1' : '#fdf1e6', color: isOnline ? '#195b4b' : '#8b3f1a', padding: '4px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700 }}>{isOnline ? 'Online Live' : 'Offline / In Person'}</span>
          <span style={{ background: '#63292E', color: '#fff', padding: '4px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700 }}>{feeText}</span>
        </div>
      </div>
      <div style={{ padding: '16px 18px' }}>
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#8A402F', marginBottom: '6px' }}>
          {form.start_at_local ? new Date(form.start_at_local).toLocaleString('en-IN') : 'Schedule pending'} ({form.timezone})
        </div>
        <h3 style={{ margin: '0 0 6px', color: '#271219', fontFamily: 'Georgia, serif' }}>{form.title || 'Untitled session'}</h3>
        {form.subtitle && <div style={{ fontSize: '13.5px', color: '#5c3d42', marginBottom: '8px' }}>{form.subtitle}</div>}
        <p style={{ margin: '0 0 12px', fontSize: '14px', color: '#4a2e32', lineHeight: 1.5 }}>{form.short_description || 'Short summary appears here.'}</p>
        <div style={{ background: '#faf4ef', padding: '10px 12px', borderRadius: '10px', fontSize: '13px', color: '#4d2b2e' }}>
          {isOnline ? (
            <>
              <div><strong>Platform:</strong> {form.online_platform || 'Not specified'}</div>
              <div><strong>Meeting link visibility:</strong> {form.meeting_visibility === 'public' ? 'Public (shown on event page)' : 'Hidden until after registration (recommended)'}</div>
            </>
          ) : (
            <>
              <div><strong>Venue:</strong> {form.venue_name || '—'} ({form.venue_city || '—'})</div>
              <div><strong>Address:</strong> {form.venue_address || '—'}</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function EventsPage() {
  const { user } = useAuth();
  const canCreate = user?.can('events:create');
  const canEdit = user?.can('events:edit');
  const canPublish = user?.can('events:publish');
  const canDelete = user?.can('events:delete');

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState(null);
  const [filters, setFilters] = useState({ search: '', type: 'all', mode: 'all', status: 'all', timeframe: 'all', include_archived: false });

  const [editing, setEditing] = useState(null);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const [previewing, setPreviewing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  async function load() {
    setLoading(true);
    setLoadError('');
    try {
      const qs = new URLSearchParams();
      if (filters.include_archived) qs.set('include_archived', 'true');
      const res = await api.get(`/admin/events${qs.toString() ? `?${qs.toString()}` : ''}`);
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setLoadError(errorText(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [filters.include_archived]);

  const filtered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return rows.filter(ev => {
      if (filters.type !== 'all' && ev.event_type !== filters.type) return false;
      if (filters.mode !== 'all' && ev.delivery_mode !== filters.mode) return false;
      if (filters.status !== 'all' && ev.status !== filters.status) return false;
      if (filters.timeframe === 'upcoming' && !ev.is_upcoming) return false;
      if (filters.timeframe === 'past' && !ev.is_past) return false;
      if (q) {
        const hay = `${ev.title} ${ev.subtitle || ''} ${ev.speaker_name || ''} ${ev.venue_city || ''} ${ev.venue_name || ''} ${ev.online_platform || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, filters]);

  const stats = useMemo(() => ({
    total: rows.length,
    published: rows.filter(r => r.status === 'published' && !r.is_hidden).length,
    upcoming: rows.filter(r => r.status === 'published' && !r.is_hidden && r.is_upcoming).length,
    drafts: rows.filter(r => r.status === 'draft').length,
    popupActive: rows.filter(r => r.status === 'published' && !r.is_hidden && r.popup_enabled && new Date(r.start_at) > new Date()).length
  }), [rows]);

  function openNew(type = 'webinar') {
    setFormError('');
    setFieldErrors({});
    setMessage(null);
    setEditing(emptyForm(type));
  }

  function openEdit(ev) {
    setFormError('');
    setFieldErrors({});
    setMessage(null);
    setEditing(eventToForm(ev));
  }

  function handleModeSwitch(newMode) {
    if (!editing || editing.delivery_mode === newMode) return;
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.online_platform;
      delete next.meeting_url;
      delete next.venue_name;
      delete next.venue_address;
      delete next.venue_city;
      delete next.venue_map_url;
      return next;
    });
    if (newMode === 'online') {
      setEditing({
        ...editing,
        delivery_mode: 'online',
        venue_name: '', venue_address: '', venue_city: '', venue_state: '', venue_map_url: '', venue_notes: '',
        online_platform: editing.online_platform || 'Zoom Live Webinar'
      });
    } else {
      setEditing({
        ...editing,
        delivery_mode: 'offline',
        online_platform: '', meeting_url: '', meeting_visibility: 'after_registration', joining_instructions: ''
      });
    }
  }

  function validateClient(form) {
    const errs = {};
    if (!String(form.title || '').trim()) errs.title = 'Enter a title for the webinar or training.';
    if (!String(form.short_description || '').trim()) errs.short_description = 'Enter a short summary (1–2 sentences).';

    const startIso = fromDatetimeLocalValue(form.start_at_local);
    const endIso = fromDatetimeLocalValue(form.end_at_local);
    if (!startIso) errs.start_at = 'Enter a valid start date and time.';
    if (!endIso) errs.end_at = 'Enter a valid end date and time.';
    if (startIso && endIso && new Date(endIso) <= new Date(startIso)) {
      errs.end_at = 'End date and time must be strictly after the start date and time.';
    }

    if (!form.is_free) {
      const fee = Number(form.price_rupees);
      if (!Number.isFinite(fee) || fee <= 0) {
        errs.price_minor = 'Paid events require a fee greater than ₹0.';
      }
    }

    if (form.delivery_mode === 'online') {
      if (!String(form.online_platform || '').trim() && !String(form.meeting_url || '').trim() && !String(form.joining_instructions || '').trim()) {
        errs.online_platform = 'Enter an online platform (e.g. Zoom) or joining instructions.';
      }
    } else {
      if (!String(form.venue_name || '').trim()) errs.venue_name = 'Enter the venue name.';
      if (!String(form.venue_address || '').trim()) errs.venue_address = 'Enter the venue address.';
      if (!String(form.venue_city || '').trim()) errs.venue_city = 'Enter the city.';
    }

    if (form.popup_enabled && form.popup_start_local && form.popup_end_local) {
      const pStart = fromDatetimeLocalValue(form.popup_start_local);
      const pEnd = fromDatetimeLocalValue(form.popup_end_local);
      if (pStart && pEnd && new Date(pEnd) <= new Date(pStart)) {
        errs.popup_end_at = 'Popup end date and time must be after popup start.';
      }
    }
    return { errs, startIso, endIso };
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!editing || savingRef.current) return;

    setFormError('');
    setFieldErrors({});
    const { errs, startIso, endIso } = validateClient(editing);
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setFormError('Please correct the highlighted fields below.');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        title: String(editing.title || '').trim(),
        slug: editing.slug ? String(editing.slug).trim() : undefined,
        subtitle: editing.subtitle,
        event_type: editing.event_type,
        delivery_mode: editing.delivery_mode,
        short_description: String(editing.short_description || '').trim(),
        description_html: editing.description_html,
        banner_image_path: editing.banner_image_path,
        banner_image_alt: editing.banner_image_alt,
        start_at: startIso,
        end_at: endIso,
        timezone: editing.timezone || 'Asia/Kolkata',
        is_free: editing.is_free,
        price_rupees: editing.is_free ? 0 : editing.price_rupees,
        currency: editing.currency || 'INR',
        speaker_name: editing.speaker_name,
        speaker_role: editing.speaker_role,
        registration_url: editing.registration_url,
        cta_label: editing.cta_label,
        capacity: editing.capacity ? Number(editing.capacity) : null,
        seats_label: editing.seats_label,
        target_audience: editing.target_audience,
        status: canPublish ? editing.status : (editing.id ? editing.status : 'draft'),
        is_hidden: editing.is_hidden,
        is_featured: editing.is_featured,
        popup_enabled: editing.popup_enabled,
        popup_priority: Number(editing.popup_priority || 0),
        popup_start_at: fromDatetimeLocalValue(editing.popup_start_local),
        popup_end_at: fromDatetimeLocalValue(editing.popup_end_local),
        ...(editing.delivery_mode === 'online'
          ? {
              online_platform: editing.online_platform,
              meeting_url: editing.meeting_url,
              meeting_visibility: editing.meeting_visibility,
              joining_instructions: editing.joining_instructions
            }
          : {
              venue_name: editing.venue_name,
              venue_address: editing.venue_address,
              venue_city: editing.venue_city,
              venue_state: editing.venue_state,
              venue_map_url: editing.venue_map_url,
              venue_notes: editing.venue_notes
            })
      };

      if (editing.id) {
        await api.put(`/admin/events/${editing.id}`, payload);
        setMessage({ text: 'Event updated successfully.', error: false });
      } else {
        await api.post('/admin/events', payload);
        setMessage({ text: 'Event created successfully.', error: false });
      }
      setEditing(null);
      await load();
    } catch (err) {
      const serverFields = err?.data?.errors && typeof err.data.errors === 'object' ? err.data.errors : {};
      setFieldErrors(serverFields);
      setFormError(err?.message || errorText(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function runAction(url, body, okText) {
    try {
      await api.patch(url, body);
      setMessage({ text: okText, error: false });
      await load();
    } catch (err) {
      setMessage({ text: errorText(err), error: true });
    }
  }

  async function handleDelete() {
    if (!confirmDelete) return;
    try {
      await api.delete(`/admin/events/${confirmDelete.id}`);
      setMessage({ text: 'Event deleted.', error: false });
      setConfirmDelete(null);
      await load();
    } catch (err) {
      setMessage({ text: errorText(err), error: true });
    }
  }

  const hasActiveFilter = filters.search.trim() !== '' || filters.type !== 'all' || filters.mode !== 'all' || filters.status !== 'all' || filters.timeframe !== 'all';

  return (
    <div className="sp-page-stack">
      <div className="sp-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="sp-page-title">Webinars &amp; Trainings</h1>
          <p className="sp-page-subtitle">Schedule online webinars and in-person workshops, manage visibility and popup promotions.</p>
        </div>
        {canCreate && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="sp-btn sp-btn-primary" onClick={() => openNew('webinar')}>
              <i className="fa fa-plus" aria-hidden="true"></i> Add Webinar
            </button>
            <button type="button" className="sp-btn" onClick={() => openNew('training')}>
              <i className="fa fa-plus" aria-hidden="true"></i> Add Training
            </button>
          </div>
        )}
      </div>

      <HelpBox pageKey="events" />

      {message && (
        <div className={`sp-inline-alert ${message.error ? 'error' : 'success'}`}>
          {message.text}
        </div>
      )}

      <div className="sp-stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <div className="sp-stat-card"><div className="sp-stat-icon wine"><i className="fa fa-microphone"></i></div><div><div className="sp-stat-value">{stats.total}</div><div className="sp-stat-label">Active List</div></div></div>
        <div className="sp-stat-card"><div className="sp-stat-icon green"><i className="fa fa-check-circle"></i></div><div><div className="sp-stat-value">{stats.published}</div><div className="sp-stat-label">Published &amp; Visible</div></div></div>
        <div className="sp-stat-card"><div className="sp-stat-icon copper"><i className="fa fa-calendar"></i></div><div><div className="sp-stat-value">{stats.upcoming}</div><div className="sp-stat-label">Upcoming Live</div></div></div>
        <div className="sp-stat-card"><div className="sp-stat-icon blue"><i className="fa fa-bullhorn"></i></div><div><div className="sp-stat-value">{stats.popupActive}</div><div className="sp-stat-label">In Website Popup</div></div></div>
      </div>

      <div className="sp-card" style={{ padding: '16px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '16px', alignItems: 'center' }}>
          <input
            type="search"
            className="sp-input"
            style={{ maxWidth: '260px' }}
            placeholder="Search title, speaker, city…"
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
          />
          <select className="sp-select" style={{ width: 'auto' }} value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
            <option value="all">All Types</option>
            <option value="webinar">Webinars</option>
            <option value="training">Trainings</option>
          </select>
          <select className="sp-select" style={{ width: 'auto' }} value={filters.mode} onChange={(e) => setFilters({ ...filters, mode: e.target.value })}>
            <option value="all">All Formats</option>
            <option value="online">Online</option>
            <option value="offline">Offline / In Person</option>
          </select>
          <select className="sp-select" style={{ width: 'auto' }} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="all">All Statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="cancelled">Cancelled</option>
            {filters.include_archived && <option value="archived">Archived</option>}
          </select>
          <select className="sp-select" style={{ width: 'auto' }} value={filters.timeframe} onChange={(e) => setFilters({ ...filters, timeframe: e.target.value })}>
            <option value="all">All Dates</option>
            <option value="upcoming">Upcoming Only</option>
            <option value="past">Past Only</option>
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', marginLeft: 'auto' }}>
            <input type="checkbox" checked={filters.include_archived} onChange={(e) => setFilters({ ...filters, include_archived: e.target.checked })} />
            Show archived
          </label>
        </div>

        {loading ? (
          <p>Loading events…</p>
        ) : loadError ? (
          <div className="sp-inline-alert error" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
            <span>Could not load webinars and trainings: {loadError}</span>
            <button type="button" className="sp-btn sp-btn-sm" onClick={load}>Retry</button>
          </div>
        ) : rows.length === 0 ? (
          <div style={{ padding: '28px', textAlign: 'center', color: '#666' }}>
            No webinars or trainings have been added yet.{canCreate ? ' Use Add Webinar or Add Training above to create one.' : ''}
          </div>
        ) : !filtered.length ? (
          <div style={{ padding: '24px', textAlign: 'center', color: '#666' }}>
            No events match the selected filters.{' '}
            {hasActiveFilter && (
              <button
                type="button"
                className="sp-btn sp-btn-sm"
                style={{ marginLeft: '8px' }}
                onClick={() => setFilters({ ...filters, search: '', type: 'all', mode: 'all', status: 'all', timeframe: 'all' })}
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="sp-table">
              <thead>
                <tr>
                  <th>Banner</th>
                  <th>Session</th>
                  <th>Schedule (IST)</th>
                  <th>Location / Mode</th>
                  <th>Status &amp; Popup</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((ev) => (
                  <tr key={ev.id} style={ev.is_hidden ? { opacity: 0.65 } : undefined}>
                    <td>{ev.banner_image_path ? <Thumb src={ev.banner_image_path} width={96} height={54} /> : <span style={{ fontSize: '12px', color: '#888' }}>No banner</span>}</td>
                    <td>
                      <div style={{ fontWeight: 700, color: '#271219' }}>{ev.title}</div>
                      <div style={{ fontSize: '12px', color: '#666', marginTop: '2px' }}>
                        <span style={{ textTransform: 'capitalize', fontWeight: 600 }}>{ev.event_type}</span> &middot;{' '}
                        {ev.is_free ? 'Free' : `₹${Math.round((ev.price_minor || 0) / 100).toLocaleString('en-IN')}`}
                        {ev.speaker_name ? ` · ${ev.speaker_name}` : ''}
                        {ev.is_demo && <span style={{ marginLeft: '6px', background: '#eee', padding: '1px 6px', borderRadius: '4px', fontSize: '10.5px' }}>Demo</span>}
                      </div>
                    </td>
                    <td style={{ fontSize: '12.5px', whiteSpace: 'nowrap' }}>
                      <div>{formatDateTimeIST(ev.start_at)}</div>
                      <div style={{ color: '#777' }}>{ev.is_past ? 'Past' : 'Upcoming'}</div>
                    </td>
                    <td style={{ fontSize: '12.5px' }}>
                      <div><strong>{ev.delivery_mode === 'online' ? 'Online' : 'Offline / In Person'}</strong></div>
                      <div style={{ color: '#666' }}>
                        {ev.delivery_mode === 'online'
                          ? (ev.online_platform || 'Virtual')
                          : [ev.venue_name, ev.venue_city].filter(Boolean).join(', ')}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        <StatusPill ev={ev} />
                        {ev.is_hidden && <span style={{ padding: '3px 8px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: '#eee', color: '#555' }}>Hidden</span>}
                        {ev.popup_enabled && <span style={{ padding: '3px 8px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: '#fff1e0', color: '#9a4b00' }}>Popup</span>}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#6b5559', marginTop: '4px' }}>{visibilityNote(ev)}</div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        <button type="button" className="sp-btn sp-btn-sm" onClick={() => setPreviewing(eventToForm(ev))}>Preview</button>
                        {canEdit && (
                          <button type="button" className="sp-btn sp-btn-sm" onClick={() => openEdit(ev)}>Edit</button>
                        )}
                        {canPublish && ev.status !== 'archived' && ev.status !== 'cancelled' && (
                          <button
                            type="button"
                            className="sp-btn sp-btn-sm"
                            onClick={() => runAction(`/admin/events/${ev.id}/publish`, { publish: ev.status !== 'published' }, ev.status === 'published' ? 'Moved to draft.' : 'Event published.')}
                          >
                            {ev.status === 'published' ? 'Unpublish' : 'Publish'}
                          </button>
                        )}
                        {canEdit && ev.status !== 'archived' && (
                          <button
                            type="button"
                            className="sp-btn sp-btn-sm"
                            onClick={() => runAction(`/admin/events/${ev.id}/hide`, { hidden: !ev.is_hidden }, ev.is_hidden ? 'Event restored to public listings.' : 'Event hidden from website.')}
                          >
                            {ev.is_hidden ? 'Restore' : 'Hide'}
                          </button>
                        )}
                        {canEdit && ev.status === 'published' && !ev.is_hidden && !ev.is_past && (
                          <button
                            type="button"
                            className="sp-btn sp-btn-sm"
                            onClick={() => runAction(`/admin/events/${ev.id}/popup`, { popup_enabled: !ev.popup_enabled }, ev.popup_enabled ? 'Popup disabled.' : 'Popup enabled.')}
                          >
                            {ev.popup_enabled ? 'Popup Off' : 'Popup On'}
                          </button>
                        )}
                        {canPublish && ev.status !== 'archived' && (
                          <button
                            type="button"
                            className="sp-btn sp-btn-sm"
                            onClick={() => runAction(`/admin/events/${ev.id}/cancel`, { cancel: ev.status !== 'cancelled' }, ev.status === 'cancelled' ? 'Event restored.' : 'Event marked cancelled.')}
                          >
                            {ev.status === 'cancelled' ? 'Uncancel' : 'Cancel'}
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            className="sp-btn sp-btn-sm"
                            onClick={() => runAction(`/admin/events/${ev.id}/archive`, { archive: ev.status !== 'archived' }, ev.status === 'archived' ? 'Moved back to draft.' : 'Event archived.')}
                          >
                            {ev.status === 'archived' ? 'Unarchive' : 'Archive'}
                          </button>
                        )}
                        {canDelete && (
                          <button type="button" className="sp-btn sp-btn-sm sp-btn-danger" onClick={() => setConfirmDelete(ev)}>Delete</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        isOpen={Boolean(editing)}
        maxWidth="840px"
        title={editing?.id ? 'Edit Webinar / Training' : (editing?.event_type === 'training' ? 'Add Training' : 'Add Webinar')}
        onClose={() => { if (!saving && !previewing) setEditing(null); }}
      >
        {editing && (
          <form onSubmit={handleSave} noValidate>
            {formError && (
              <div className="sp-inline-alert error" role="alert" style={{ marginBottom: '14px' }}>
                {formError}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evTypeSelect">Event Type *</label>
                <select id="evTypeSelect" className="sp-select" value={editing.event_type} onChange={(e) => setEditing({ ...editing, event_type: e.target.value })}>
                  <option value="webinar">Webinar</option>
                  <option value="training">Training</option>
                </select>
                <FieldError msg={fieldErrors.event_type} />
              </div>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evModeSelect">Delivery Mode *</label>
                <select id="evModeSelect" className="sp-select" value={editing.delivery_mode} onChange={(e) => handleModeSwitch(e.target.value)}>
                  <option value="online">Online Live Session</option>
                  <option value="offline">Offline / In-Person Venue</option>
                </select>
                <FieldError msg={fieldErrors.delivery_mode} />
              </div>
            </div>

            <div className="sp-form-group">
              <label className="sp-form-label" htmlFor="evTitleInput">Title *</label>
              <input id="evTitleInput" type="text" maxLength={160} className="sp-input" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
              <FieldError msg={fieldErrors.title} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evSubtitleInput">Subtitle</label>
                <input id="evSubtitleInput" type="text" maxLength={240} className="sp-input" value={editing.subtitle} onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })} />
              </div>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evSlugInput">Custom URL Slug (optional)</label>
                <input id="evSlugInput" type="text" maxLength={180} className="sp-input" placeholder="auto-generated-from-title" value={editing.slug} onChange={(e) => setEditing({ ...editing, slug: e.target.value })} />
              </div>
            </div>

            <div className="sp-form-group">
              <label className="sp-form-label" htmlFor="evShortDesc">Short Summary (1–2 sentences) *</label>
              <textarea id="evShortDesc" maxLength={500} rows={2} className="sp-textarea" value={editing.short_description} onChange={(e) => setEditing({ ...editing, short_description: e.target.value })} />
              <FieldError msg={fieldErrors.short_description} />
            </div>

            <div className="sp-form-group">
              <label className="sp-form-label" htmlFor="evDescHtml">Detailed Agenda / Description (HTML or paragraphs)</label>
              <textarea id="evDescHtml" rows={4} className="sp-textarea" value={editing.description_html} onChange={(e) => setEditing({ ...editing, description_html: e.target.value })} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <ImageField
                  label="Event Banner"
                  spec="eventBanner"
                  value={editing.banner_image_path}
                  onChange={(v) => setEditing({ ...editing, banner_image_path: v })}
                />
                <FieldError msg={fieldErrors.banner_image_path} />
              </div>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evBannerAlt">Banner Alt Text</label>
                <input id="evBannerAlt" type="text" maxLength={180} className="sp-input" value={editing.banner_image_alt} onChange={(e) => setEditing({ ...editing, banner_image_alt: e.target.value })} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evStartInput">Start Date &amp; Time *</label>
                <input id="evStartInput" type="datetime-local" className="sp-input" value={editing.start_at_local} onChange={(e) => setEditing({ ...editing, start_at_local: e.target.value })} />
                <FieldError msg={fieldErrors.start_at} />
              </div>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evEndInput">End Date &amp; Time *</label>
                <input id="evEndInput" type="datetime-local" className="sp-input" value={editing.end_at_local} onChange={(e) => setEditing({ ...editing, end_at_local: e.target.value })} />
                <FieldError msg={fieldErrors.end_at} />
              </div>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evTzSelect">Timezone *</label>
                <select id="evTzSelect" className="sp-select" value={editing.timezone} onChange={(e) => setEditing({ ...editing, timezone: e.target.value })}>
                  {TIMEZONES.map(tz => <option key={tz} value={tz}>{tz}</option>)}
                </select>
                <FieldError msg={fieldErrors.timezone} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px', alignItems: 'end' }}>
              <div className="sp-form-group">
                <Toggle label="Free event (₹0)" checked={editing.is_free} onChange={(v) => setEditing({ ...editing, is_free: v, price_rupees: v ? '' : editing.price_rupees })} />
              </div>
              {!editing.is_free && (
                <div className="sp-form-group">
                  <label className="sp-form-label" htmlFor="evPriceInput">Fee (INR ₹) *</label>
                  <input id="evPriceInput" type="number" min="1" className="sp-input" value={editing.price_rupees} onChange={(e) => setEditing({ ...editing, price_rupees: e.target.value })} />
                  <FieldError msg={fieldErrors.price_minor} />
                </div>
              )}
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evCtaLabel">Button Text</label>
                <input id="evCtaLabel" type="text" maxLength={50} placeholder="Register / Enquire" className="sp-input" value={editing.cta_label} onChange={(e) => setEditing({ ...editing, cta_label: e.target.value })} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evSpeakerName">Speaker / Facilitator Name</label>
                <input id="evSpeakerName" type="text" maxLength={120} className="sp-input" value={editing.speaker_name} onChange={(e) => setEditing({ ...editing, speaker_name: e.target.value })} />
              </div>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evSpeakerRole">Speaker Role / Credentials</label>
                <input id="evSpeakerRole" type="text" maxLength={120} className="sp-input" value={editing.speaker_role} onChange={(e) => setEditing({ ...editing, speaker_role: e.target.value })} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
              <div className="sp-form-group">
                <label className="sp-form-label">Registration / Action Link</label>
                <PageLinkField value={editing.registration_url} onChange={(v) => setEditing({ ...editing, registration_url: v })} emptyLabel="Default contact enquiry" />
                <FieldError msg={fieldErrors.registration_url} />
              </div>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evSeatsLabel">Seats Label</label>
                <input id="evSeatsLabel" type="text" maxLength={80} placeholder="e.g. Max 30 Participants" className="sp-input" value={editing.seats_label} onChange={(e) => setEditing({ ...editing, seats_label: e.target.value })} />
              </div>
              <div className="sp-form-group">
                <label className="sp-form-label" htmlFor="evAudience">Target Audience</label>
                <input id="evAudience" type="text" maxLength={200} placeholder="e.g. Couples, HR Teams" className="sp-input" value={editing.target_audience} onChange={(e) => setEditing({ ...editing, target_audience: e.target.value })} />
              </div>
            </div>

            {editing.delivery_mode === 'online' ? (
              <div style={{ background: '#f5fbf9', border: '1px solid #cce7df', borderRadius: '12px', padding: '14px', margin: '12px 0' }}>
                <h4 style={{ margin: '0 0 10px', color: '#195b4b' }}>Online Session Details</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="sp-form-group">
                    <label className="sp-form-label" htmlFor="evOnlinePlatform">Online Platform *</label>
                    <input id="evOnlinePlatform" type="text" className="sp-input" placeholder="Zoom / Google Meet" value={editing.online_platform} onChange={(e) => setEditing({ ...editing, online_platform: e.target.value })} />
                    <FieldError msg={fieldErrors.online_platform} />
                  </div>
                  <div className="sp-form-group">
                    <label className="sp-form-label" htmlFor="evMeetingVis">Meeting Link Visibility</label>
                    <select id="evMeetingVis" className="sp-select" value={editing.meeting_visibility} onChange={(e) => setEditing({ ...editing, meeting_visibility: e.target.value })}>
                      <option value="after_registration">Private — share after registration (recommended)</option>
                      <option value="public">Public — display link on website</option>
                    </select>
                  </div>
                </div>
                <div className="sp-form-group">
                  <label className="sp-form-label" htmlFor="evMeetingUrl">Meeting URL (https://…)</label>
                  <input id="evMeetingUrl" type="url" className="sp-input" placeholder="https://zoom.us/j/..." value={editing.meeting_url} onChange={(e) => setEditing({ ...editing, meeting_url: e.target.value })} />
                  <FieldError msg={fieldErrors.meeting_url} />
                </div>
                <div className="sp-form-group" style={{ marginBottom: 0 }}>
                  <label className="sp-form-label" htmlFor="evJoiningInst">Joining Instructions</label>
                  <textarea id="evJoiningInst" rows={2} className="sp-textarea" value={editing.joining_instructions} onChange={(e) => setEditing({ ...editing, joining_instructions: e.target.value })} />
                </div>
              </div>
            ) : (
              <div style={{ background: '#fdf7f2', border: '1px solid #edd4c2', borderRadius: '12px', padding: '14px', margin: '12px 0' }}>
                <h4 style={{ margin: '0 0 10px', color: '#8b3f1a' }}>Offline / In-Person Venue Details</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="sp-form-group">
                    <label className="sp-form-label" htmlFor="evVenueName">Venue Name *</label>
                    <input id="evVenueName" type="text" className="sp-input" value={editing.venue_name} onChange={(e) => setEditing({ ...editing, venue_name: e.target.value })} />
                    <FieldError msg={fieldErrors.venue_name} />
                  </div>
                  <div className="sp-form-group">
                    <label className="sp-form-label" htmlFor="evVenueCity">City *</label>
                    <input id="evVenueCity" type="text" className="sp-input" value={editing.venue_city} onChange={(e) => setEditing({ ...editing, venue_city: e.target.value })} />
                    <FieldError msg={fieldErrors.venue_city} />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                  <div className="sp-form-group">
                    <label className="sp-form-label" htmlFor="evVenueAddr">Venue Address *</label>
                    <input id="evVenueAddr" type="text" className="sp-input" value={editing.venue_address} onChange={(e) => setEditing({ ...editing, venue_address: e.target.value })} />
                    <FieldError msg={fieldErrors.venue_address} />
                  </div>
                  <div className="sp-form-group">
                    <label className="sp-form-label" htmlFor="evVenueState">State</label>
                    <input id="evVenueState" type="text" className="sp-input" value={editing.venue_state} onChange={(e) => setEditing({ ...editing, venue_state: e.target.value })} />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="sp-form-group" style={{ marginBottom: 0 }}>
                    <label className="sp-form-label" htmlFor="evVenueMap">Map Link (https://…)</label>
                    <input id="evVenueMap" type="url" className="sp-input" value={editing.venue_map_url} onChange={(e) => setEditing({ ...editing, venue_map_url: e.target.value })} />
                    <FieldError msg={fieldErrors.venue_map_url} />
                  </div>
                  <div className="sp-form-group" style={{ marginBottom: 0 }}>
                    <label className="sp-form-label" htmlFor="evVenueNotes">Arrival Notes</label>
                    <input id="evVenueNotes" type="text" className="sp-input" value={editing.venue_notes} onChange={(e) => setEditing({ ...editing, venue_notes: e.target.value })} />
                  </div>
                </div>
              </div>
            )}

            <div style={{ background: '#faf5ef', border: '1px solid #e6d7cb', borderRadius: '12px', padding: '14px', margin: '12px 0' }}>
              <h4 style={{ margin: '0 0 10px', color: '#63292E' }}>Publishing &amp; Right-Side Popup</h4>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
                <div className="sp-form-group">
                  <label className="sp-form-label" htmlFor="evStatusSelect">Status</label>
                  <select id="evStatusSelect" className="sp-select" disabled={!canPublish} value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })}>
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div className="sp-form-group">
                  <label className="sp-form-label" htmlFor="evPopupPriority">Popup Priority</label>
                  <input id="evPopupPriority" type="number" className="sp-input" value={editing.popup_priority} onChange={(e) => setEditing({ ...editing, popup_priority: e.target.value })} />
                </div>
                <div className="sp-form-group" style={{ display: 'flex', flexDirection: 'column', gap: '6px', justifyContent: 'center' }}>
                  <Toggle label="Show in website popup" checked={editing.popup_enabled} onChange={(v) => setEditing({ ...editing, popup_enabled: v })} />
                  <Toggle label="Hide from website" checked={editing.is_hidden} onChange={(v) => setEditing({ ...editing, is_hidden: v })} />
                </div>
              </div>
              {editing.popup_enabled && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '8px' }}>
                  <div className="sp-form-group" style={{ marginBottom: 0 }}>
                    <label className="sp-form-label" htmlFor="evPopupStart">Popup Window Start (optional)</label>
                    <input id="evPopupStart" type="datetime-local" className="sp-input" value={editing.popup_start_local} onChange={(e) => setEditing({ ...editing, popup_start_local: e.target.value })} />
                    <FieldError msg={fieldErrors.popup_start_at} />
                  </div>
                  <div className="sp-form-group" style={{ marginBottom: 0 }}>
                    <label className="sp-form-label" htmlFor="evPopupEnd">Popup Window End (optional)</label>
                    <input id="evPopupEnd" type="datetime-local" className="sp-input" value={editing.popup_end_local} onChange={(e) => setEditing({ ...editing, popup_end_local: e.target.value })} />
                    <FieldError msg={fieldErrors.popup_end_at} />
                  </div>
                </div>
              )}
            </div>

            {formError && (
              <div className="sp-inline-alert error" style={{ marginTop: '10px' }}>
                {formError}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginTop: '16px' }}>
              <button type="button" className="sp-btn" onClick={() => setPreviewing(editing)}>Preview Card</button>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button type="button" className="sp-btn" onClick={() => setEditing(null)} disabled={saving}>Cancel</button>
                <button type="submit" className="sp-btn sp-btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : (editing.id ? 'Save Changes' : 'Save Event')}
                </button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Preview Modal */}
      <Modal isOpen={Boolean(previewing)} maxWidth="580px" title="Website Event Preview" onClose={() => setPreviewing(null)}>
        {previewing && <EventPreviewCard form={previewing} />}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal isOpen={Boolean(confirmDelete)} maxWidth="460px" title="Delete Event Permanently?" onClose={() => setConfirmDelete(null)}>
        {confirmDelete && (
          <>
            <p>Are you sure you want to delete <strong>{confirmDelete.title}</strong>? If you want to keep records without displaying it publicly, use Hide or Archive instead.</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
              <button type="button" className="sp-btn" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button type="button" className="sp-btn sp-btn-danger" onClick={handleDelete}>Delete Forever</button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
