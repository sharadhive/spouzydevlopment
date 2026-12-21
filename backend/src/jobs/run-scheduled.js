/**
 * Runs every background job once, then exits.
 *
 * The server runs these jobs on timers while it is awake, but cPanel (Passenger) puts an idle app to
 * sleep and its timers stop. Add this as a cPanel cron job every 5 minutes so nothing is missed:
 *   cd /home/cpaneluser/spouzy && /home/cpaneluser/nodevenv/spouzy/20/bin/node backend/src/jobs/run-scheduled.js
 *
 * Every job here is safe to run again at any time: each one only acts on what is due.
 */
const { sequelize } = require('../models');

const STEPS = [
  ['Release expired payment holds', () => require('./holdCleanup.job').cleanExpiredHolds()],
  ['Secure Chat: waiting messages', () => require('../services/securechat/chat').waitingTick()],
  ['Secure Chat: email the team about unanswered chats', () => require('../services/securechat/chat').sendWaitingAlerts()],
  ['Secure Chat: remove expired photos and videos', () => require('../services/securechat/chat').cleanupMedia()],
  ['Ex-servicemen yearly consultation reminders', () => require('./esmReminder.job').raiseEsmReminders()],
  ['Remove old email codes', () => require('../services/otp.service').cleanup()]
];

async function runAll() {
  let failed = 0;
  for (const [name, fn] of STEPS) {
    try {
      await fn();
    } catch (err) {
      failed++;
      console.error(`[Scheduled] ${name} failed:`, err.message);
    }
  }
  return failed;
}

if (require.main === module) {
  runAll()
    .then(async (failed) => { try { await sequelize.close(); } catch (e) { /* ignore */ } process.exit(failed ? 1 : 0); })
    .catch(() => process.exit(1));
}

module.exports = { runAll };
