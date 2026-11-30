import { useEffect, useState } from 'react';
import { WEBSITE_PAGES, findWebsitePage } from '../constants/websitePages';

const OTHER = '__other__';

/**
 * Choose where a button goes by page name ("Pre-Marriage Guidance") instead of typing a file name.
 * "Other link…" still allows any address, for example an outside website.
 * value / onChange work with the saved link text, exactly as before.
 */
export default function PageLinkField({ value, onChange, allowEmpty = true, emptyLabel = 'No button', disabled = false }) {
  const page = findWebsitePage(value);
  const exact = page && page.file.toLowerCase() === String(value || '').trim().replace(/^\/+/, '').toLowerCase();
  const [custom, setCustom] = useState(!!value && !exact);

  useEffect(() => { if (value && !exact) setCustom(true); }, [value, exact]);

  const selectValue = custom ? OTHER : (value ? page?.file : '');

  return (
    <div className="sp-pagelink">
      <select className="sp-input" value={selectValue || ''} disabled={disabled}
        onChange={(e) => {
          const v = e.target.value;
          if (v === OTHER) { setCustom(true); return; }
          setCustom(false); onChange(v);
        }}>
        {allowEmpty && <option value="">{emptyLabel}</option>}
        {WEBSITE_PAGES.map(g => (
          <optgroup key={g.group} label={g.group}>
            {g.items.map(p => <option key={p.file} value={p.file}>{p.label}</option>)}
          </optgroup>
        ))}
        <option value={OTHER}>Other link…</option>
      </select>
      {custom && (
        <input className="sp-input" style={{ marginTop: '6px' }} maxLength={255} disabled={disabled}
          placeholder="Paste a link, for example https://…" value={value || ''} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}
