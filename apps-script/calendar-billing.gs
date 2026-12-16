/**
 * Monthly billing from the tutor's Google Calendar
 *
 * What it does:
 * 1. Counts every lesson this month in the calendar, using the lines
 *    "Kid (Parent)" written in each lesson's description  -> lessons to bill
 * 2. Counts last month's lines marked with "$" (missed lessons)  -> credit
 * 3. Creates a new billing tab from the "Month template" tab, with every
 *    student from the "Students" tab, their parent's email and price per lesson
 *
 * Functions to run:
 * - calTestDecember    Test run: reads December 2026 and builds a "Test – calendar December" tab
 * - calRunThisMonth    Real run: this month's lessons + last month's "$" credits
 * - calInstallTrigger  Runs calRunThisMonth automatically on the 1st of every month at 05:00
 *
 * After this script builds the tab, the Make scenarios take over:
 * Grow payment link -> Gmail to the parent -> 24h follow-up if still unpaid.
 */

const CAL_CONFIG = {
  SHEET_ID: 'YOUR_SPREADSHEET_ID',
  CALENDAR_ID: 'YOUR_CALENDAR_ID@group.calendar.google.com',
  ROSTER_SHEET: 'Students',
  TEMPLATE_SHEET: 'Month template',
  TAB_PREFIX: 'Billing ',
  MARK: '$',                              // put "$" before a kid's line in the event = missed lesson
  TITLE_PREFIXES: ['Private', 'Group'],   // only events whose title starts with these count as lessons
  FIRST_ROW: 4,                           // rows 1-3 are the header block of the template
};

const CAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/** Test on December 2026 – sends nothing, only builds a tab */
function calTestDecember() {
  const dec = new Date(2026, 11, 1);
  calBuildBillingTab_(dec, dec, 'Test – calendar December', true);
}

/** The real monthly run */
function calRunThisMonth() {
  const now = new Date();
  const billing = new Date(now.getFullYear(), now.getMonth(), 1);
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const name = CAL_CONFIG.TAB_PREFIX + CAL_MONTHS[billing.getMonth()] + ' ' + billing.getFullYear();
  calBuildBillingTab_(billing, prev, name, false);
}

/** Installs the monthly trigger. Run once, only when everything is ready */
function calInstallTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'calRunThisMonth')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('calRunThisMonth').timeBased().onMonthDay(1).atHour(5).create();
}

// ---------------------------------------------------------------------------

function calBuildBillingTab_(billingStart, absenceStart, tabName, overwrite) {
  const ss = SpreadsheetApp.openById(CAL_CONFIG.SHEET_ID);
  const tz = ss.getSpreadsheetTimeZone();
  const cal = CalendarApp.getCalendarById(CAL_CONFIG.CALENDAR_ID);
  if (!cal) throw new Error('Calendar not found: ' + CAL_CONFIG.CALENDAR_ID);

  const lessons = calScan_(cal, billingStart, calMonthEnd_(billingStart), tz);
  const absences = calScan_(cal, absenceStart, calMonthEnd_(absenceStart), tz);

  // Students tab: A parent | B phone | C kid | D private/group | E last name |
  //               F calendar line | G payment method | H parent email | I price per lesson
  const roster = ss.getSheetByName(CAL_CONFIG.ROSTER_SHEET);
  const rData = roster.getRange(2, 1, Math.max(roster.getLastRow() - 1, 1), 9).getValues()
    .filter(r => String(r[2]).trim() !== '');

  // New tab from the template
  let sh = ss.getSheetByName(tabName);
  if (sh) {
    if (!overwrite) throw new Error('Tab "' + tabName + '" already exists – not overwriting it.');
    ss.deleteSheet(sh);
  }
  const tpl = ss.getSheetByName(CAL_CONFIG.TEMPLATE_SHEET);
  sh = tpl.copyTo(ss).setName(tabName);
  try { ss.setActiveSheet(sh); ss.moveActiveSheet(3); } catch (e) { /* tab position is not critical */ }

  sh.getRange('B1').setValue(CAL_MONTHS[billingStart.getMonth()] + ' ' + billingStart.getFullYear());
  sh.getRange('E1').setValue(new Date()).setNumberFormat('d/M/yyyy HH:mm');
  sh.getRange('H1').setValue(CAL_CONFIG.CALENDAR_ID);

  const ah = [], price = [], absDates = [], pay = [], email = [], notes = [];
  const seen = {};
  rData.forEach(r => {
    const [parent, phone, kid, type, last, rawKey, payMethod, parentEmail, lessonPrice] = r;
    const key = calNormKey_(rawKey);
    seen[key] = true;
    const L = lessons[key], A = absences[key];
    const nLessons = L ? L.all.length : 0;
    const nAbs = A ? A.marked.length : 0;
    const n = [];
    if (!key) n.push('!! missing "Calendar line" in the Students tab');
    else if (nLessons === 0) n.push('!! not found in the calendar this month');
    if (payMethod === 'Grow' && !parentEmail) n.push('!! missing parent email');

    ah.push([parent, phone, kid, type, last, rawKey, nLessons, nAbs]);   // A:H
    price.push([lessonPrice]);                                            // J
    absDates.push([A ? A.marked.join(', ') : '']);                        // K
    pay.push([payMethod]);                                                // M
    email.push([parentEmail]);                                            // P
    notes.push([n.join(' ')]);                                            // S
  });

  // I (lessons to bill) and L (amount) are ARRAYFORMULAs in the template.
  const n = ah.length, r0 = CAL_CONFIG.FIRST_ROW;
  if (n) {
    sh.getRange(r0, 1, n, 8).setValues(ah);
    sh.getRange(r0, 10, n, 1).setValues(price);
    sh.getRange(r0, 11, n, 1).setValues(absDates);
    sh.getRange(r0, 13, n, 1).setValues(pay);
    sh.getRange(r0, 16, n, 1).setValues(email);
    sh.getRange(r0, 19, n, 1).setValues(notes);
  }

  // Calendar lines with no match in the Students tab (usually a typo)
  const unknown = Object.keys(Object.assign({}, lessons, absences)).filter(k => !seen[k]);
  sh.getRange('A2').setValue(unknown.length
    ? '⚠️ Calendar lines not found in the Students tab (check spelling): ' + unknown.join(' | ')
    : '✓ All calendar lines match the Students tab');
  SpreadsheetApp.flush();
}

/** Goes over every lesson in the range and returns: key -> {all: [dates], marked: [dates with $]} */
function calScan_(cal, start, end, tz) {
  const out = {};
  cal.getEvents(start, end).forEach(ev => {
    const title = String(ev.getTitle()).trim();
    if (!CAL_CONFIG.TITLE_PREFIXES.some(p => title.indexOf(p) === 0)) return;
    const d = Utilities.formatDate(ev.getStartTime(), tz, 'd/M');
    calLines_(ev.getDescription()).forEach(line => {
      const marked = line.indexOf(CAL_CONFIG.MARK) !== -1;
      const key = calNormKey_(line);
      if (!key) return;
      if (!out[key]) out[key] = { all: [], marked: [] };
      out[key].all.push(d);
      if (marked) out[key].marked.push(d);
    });
  });
  return out;
}

/** Cleans the description (also when edited from the phone and saved as HTML) and splits it into lines */
function calLines_(desc) {
  return String(desc || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(s => s);
}

/** " $ Noam(Maya Levi) " -> "Noam (Maya Levi)" */
function calNormKey_(s) {
  return String(s || '')
    .replace(/[‎‏‪-‮]/g, '')   // invisible RTL/LTR marks from Hebrew keyboards
    .split(CAL_CONFIG.MARK).join('')
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)/g, ')')
    .replace(/\s+/g, ' ')
    .trim();
}

function calMonthEnd_(d) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 1);
}
