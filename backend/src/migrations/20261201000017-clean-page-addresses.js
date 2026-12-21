/**
 * Migration 17: clean, keyword website addresses (no ".htm").
 * Links already saved in the admin are updated: "pre-marriage.htm" -> "pre-marriage-counselling",
 * "packages.htm" -> "packages", "index.htm" -> "/", and so on. Old addresses also keep working through
 * 301 redirects (middlewares/seo.middleware.js), so nothing breaks if a link is missed.
 * Text only; safe to run again.
 */
const fs = require('fs');
const path = require('path');
const { MOVED_PAGES } = require('../config/moved-pages');

// [table, column]
const FIELDS = [
  ['hero_banners', 'cta_url'], ['hero_banners', 'secondary_cta_url'], ['hero_banners', 'description'],
  ['tips', 'cta_url'], ['tips', 'tip_text'],
  ['homepage_sections', 'body_text'], ['homepage_sections', 'content_json'],
  ['faqs', 'answer_html'], ['visitor_questions', 'answer_html'],
  ['blog_articles', 'body_html'], ['blog_articles', 'excerpt'],
  ['packages', 'description'], ['packages', 'features'],
  ['offers', 'cta_url'], ['offers', 'description'], ['offers', 'terms'],
  ['career_openings', 'summary'],
  ['site_settings', 'setting_value'],
  ['tracking_configs', 'clarity_skip_pages']
];

function pairs() {
  const websiteDir = path.resolve(__dirname, '../../../website');
  const out = [];
  // homepage first, so "/index.htm" does not become "//"
  for (const p of ['/index.html', '/index.htm', 'index.html', 'index.htm']) out.push([p, '/']);
  const map = {};
  for (const [from, to] of Object.entries(MOVED_PAGES)) {
    if (/^index\.html?$/.test(from)) continue;
    map[from] = to;
  }
  try {
    for (const f of fs.readdirSync(websiteDir)) {
      if (f.endsWith('.htm') && f !== 'index.htm') map[f] = f.replace(/\.htm$/, '');
    }
  } catch (e) { /* website folder not on this server */ }
  Object.keys(map).sort((a, b) => b.length - a.length).forEach(from => out.push([from, map[from]]));
  return out;
}

module.exports = {
  name: '20261201000017-clean-page-addresses.js',
  pairs,

  async up({ sequelize }) {
    console.log('Running migration: 20261201000017-clean-page-addresses.js...');
    const list = pairs();
    let changed = 0;
    for (const [table, column] of FIELDS) {
      try {
        const [rows] = await sequelize.query(`SELECT CAST(\`${column}\` AS CHAR) AS v FROM \`${table}\`;`);
        const text = rows.map(r => (r.v == null ? '' : String(r.v))).join('\n');
        if (!text.includes('.htm')) continue;
        for (const [from, to] of list) {
          if (!text.includes(from)) continue;
          const [r] = await sequelize.query(
            `UPDATE \`${table}\` SET \`${column}\` = REPLACE(\`${column}\`, ?, ?) WHERE INSTR(\`${column}\`, ?) > 0;`,
            { replacements: [from, to, from] }
          );
          changed += (r && r.affectedRows) || 0;
        }
      } catch (e) {
        console.log(`  - skipped ${table}.${column}: ${e.message}`);
      }
    }
    console.log(`Migration 17 completed successfully (${changed} updates).`);
  },

  async down() {
    console.log('Migration 17 has no automatic rollback (old addresses keep working through redirects).');
  }
};
