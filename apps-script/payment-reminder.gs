/**
 * Daily payment reminder (runs every day at 10:00)
 *
 * Looks at this month's billing tab and sends ONE reminder email to every
 * family that:
 *   - got a Grow payment link (column O starts with http)
 *   - has not paid yet (column N is empty)
 *   - got the first email more than 23 hours ago (column Q)
 *   - has not had a reminder yet (column R is empty)
 * After sending, it writes the time into column R, so nobody is reminded twice.
 *
 * Why 23 hours and not 24: the first email goes out at about 10:00 on the 1st and
 * this check runs at about 10:00 every day. With "more than 23 hours" the reminder
 * goes out on the 2nd, not a day late.
 *
 * Functions to run:
 * - sendPaymentReminders    Runs the check now (safe to run any time)
 * - installReminderTrigger  Runs sendPaymentReminders every day at 10:00. Run once.
 */

const REM_CONFIG = {
  SHEET_ID: 'YOUR_SPREADSHEET_ID',
  TAB_PREFIX: 'Billing ',
  FIRST_ROW: 4,          // rows 1-3 are the header block of the billing tab
  MIN_HOURS: 23,
  HOUR_TO_RUN: 10,       // in the script's time zone (File > Project settings)
  SUBJECT: 'Reminder: English lessons payment',
  // 1-based column numbers in the billing tab
  COL: { PARENT: 1, PAID: 14, LINK: 15, EMAIL: 16, SENT_AT: 17, REMINDED_AT: 18 },
};

const REM_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function sendPaymentReminders() {
  const ss = SpreadsheetApp.openById(REM_CONFIG.SHEET_ID);
  const now = new Date();
  const tabName = REM_CONFIG.TAB_PREFIX + REM_MONTHS[now.getMonth()] + ' ' + now.getFullYear();
  const sh = ss.getSheetByName(tabName);
  if (!sh) { console.log('No billing tab yet: ' + tabName); return; }

  const lastRow = sh.getLastRow();
  if (lastRow < REM_CONFIG.FIRST_ROW) return;
  const C = REM_CONFIG.COL;
  const rows = sh.getRange(REM_CONFIG.FIRST_ROW, 1, lastRow - REM_CONFIG.FIRST_ROW + 1, C.REMINDED_AT).getValues();
  const cutoff = new Date(now.getTime() - REM_CONFIG.MIN_HOURS * 60 * 60 * 1000);
  let sent = 0;

  rows.forEach((r, i) => {
    const parent = String(r[C.PARENT - 1]).trim();
    const link = String(r[C.LINK - 1]).trim();
    const email = String(r[C.EMAIL - 1]).trim();
    const paid = String(r[C.PAID - 1]).trim();
    const reminded = String(r[C.REMINDED_AT - 1]).trim();
    const sentAt = remToDate_(r[C.SENT_AT - 1]);

    if (link.indexOf('http') !== 0) return;   // no Grow link (other payment method)
    if (paid || reminded || !email) return;   // paid, already reminded, or no address
    if (!sentAt || sentAt > cutoff) return;   // first email too recent (or missing)

    const firstName = parent.split(' ')[0] || parent;
    const html =
      '<p>Hi ' + firstName + ',</p>' +
      '<p>Just a friendly reminder that this month\'s payment for English lessons is still open.</p>' +
      '<p><a href="' + link + '">Pay here</a></p>' +
      '<p>If you already paid, please ignore this message. Thank you!</p>';
    GmailApp.sendEmail(email, REM_CONFIG.SUBJECT, 'Pay here: ' + link, { htmlBody: html });

    sh.getRange(REM_CONFIG.FIRST_ROW + i, C.REMINDED_AT).setValue(new Date());
    sent++;
  });
  console.log('Reminders sent: ' + sent);
}

/** Every day at about 10:00. Run once; running it again replaces the old trigger. */
function installReminderTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'sendPaymentReminders')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendPaymentReminders')
    .timeBased().everyDays(1).atHour(REM_CONFIG.HOUR_TO_RUN).create();
}

/** The "email sent at" cell can hold a real date or text like 2026-12-01T08:00:12.000Z */
function remToDate_(v) {
  if (v instanceof Date) return v;
  if (!v) return null;
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? null : d;
}
