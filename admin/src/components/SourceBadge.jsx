import React from 'react';

const COLORS = {
  'Google Ads': ['#E8F0FE', '#1A56C5'],
  'Microsoft Ads': ['#E6F4EA', '#137333'],
  'Meta Ads': ['#EDE7F6', '#5E35B1'],
  'Facebook / Instagram': ['#F3E5F5', '#8E24AA'],
  'Search (free)': ['#FFF8E1', '#9A6B00'],
  'Social (free)': ['#FCE4EC', '#AD1457'],
  Email: ['#E0F7FA', '#00838F'],
  Direct: ['#F1F1F1', '#666']
};

/**
 * Where a booking / enquiry / account / order came from (ad campaign, search, social, direct).
 * `source` is the ad_source object the admin API adds to list items.
 */
export default function SourceBadge({ source, block = true }) {
  if (!source) return null;
  const [bg, fg] = COLORS[source.channel] || ['#FFF3E0', '#B45309'];
  const detail = [source.campaign, source.term].filter(Boolean).join(' · ');
  const title = [
    `Came from: ${source.channel}`,
    source.campaign ? `Campaign: ${source.campaign}` : '',
    source.term ? `Keyword: ${source.term}` : '',
    source.referrer_host ? `Website: ${source.referrer_host}` : '',
    source.landing_page ? `First page: ${source.landing_page}` : '',
    source.first_channel && source.first_channel !== source.channel ? `First visit came from: ${source.first_channel}${source.first_campaign ? ` (${source.first_campaign})` : ''}` : ''
  ].filter(Boolean).join('\n');
  const badge = (
    <span title={title} style={{ display: 'inline-block', background: bg, color: fg, borderRadius: '999px', padding: '1px 8px', fontSize: '11px', fontWeight: 600, marginTop: block ? '3px' : 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'middle' }}>
      <i className="fa fa-map-signs" aria-hidden="true" style={{ marginRight: '4px' }}></i>
      {source.channel}{detail ? ` · ${detail}` : ''}
    </span>
  );
  return block ? <div>{badge}</div> : badge;
}
