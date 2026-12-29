// Pure health rules: is each part of the site still running? No network, no database, so node can test it.
import { eat } from '../alerts/rules.js';

const MIN = 60e3;
const clock = (t) => { const m = eat(t).min; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const when = (t, now) => (!Number.isFinite(t) ? 'an unknown time' : eat(t).date === eat(now).date ? clock(t) : `${clock(t)} on ${eat(t).date.split('-').reverse().join('/')}`);
const sheetTime = (s) => { const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)/.exec(s || ''); return m ? Date.parse(`${m[1]}T${m[2]}+03:00`) : NaN; };
const closeMin = (date) => (date >= '2027-01-04' ? 16 : 15) * 60;     // the NSE close moves to 16:00 on 4 January 2027

/** Weekday, no known holiday, and the sheet has not marked today as one (Idd-ul-Fitr, elections). */
export function isTradingDay(now, holiday, status) {
  const t = eat(now); if (t.dow === 0 || t.dow === 6 || holiday(t.date)) return false;
  if (!status || !String(status.sheetTime || '').startsWith(t.date)) return true;
  const day = String(status.dayStatus || ''); const why = String(status.reason || '');
  return !(/holiday/i.test(`${day} ${why}`) || (/closed/i.test(day) && /day$/i.test(why) && !/trading day|weekend/i.test(why)));
}

/**
 * One entry per part: ok true, false, or null when it cannot be judged now (outside its hours, or hidden by a bigger fault).
 * @param {{ now: number, snap: any, holiday: (key: string) => string | null, expected?: (key: string) => string | null, lastRun?: string, lastDailyAt?: string | null, backup?: { at?: string, error?: string } | null, daily?: { status: string }[] }} o
 *   backup: alert_state 'backup'.
 *   expected: names a date that may turn out to be a holiday.
 *   snap: latest.json, or null if the site did not answer. daily: today's daily report rows.
 */
export function health({ now, snap, holiday, expected = () => null, lastRun, lastDailyAt, backup, daily = [] }) {
  const t = eat(now); const at = (min) => Date.parse(`${t.date}T00:00:00+03:00`) + min * MIN;
  const part = { timer: null, prices: null, alerts: null, report: null, backup: null };
  const problems = [];
  const judge = (id, ok, title, body) => { part[id] = ok; if (!ok) problems.push({ id, title, body }); };
  if (t.min < 7 * 60 || t.min >= 21 * 60 + 30 || !isTradingDay(now, holiday, snap?.status)) return { part, problems };

  const built = Date.parse(snap?.generatedAt);
  if (!snap) judge('timer', false, 'The website is not answering', 'Its data file could not be read. Check GitHub Pages and the last site build.');
  else judge('timer', now - built <= 40 * MIN, 'The website has stopped updating', `Its last update was at ${when(built, now)}. Check the refresh timer and the last site build on GitHub.`);

  // Compared with the build time, not with now, so that a stopped timer is not reported as stopped prices too
  const close = at(closeMin(t.date)); const pulled = sheetTime(snap?.sections?.equities?.feedAsOf || snap?.sections?.equities?.asOf); // feedAsOf: official closes replaced a stopped feed's prices
  // Idd and other dates that wait for a notice: with no price of the day, the market is most likely closed
  const quiet = expected(t.date) && !(pulled >= at(9 * 60));
  if (!quiet && part.timer && built >= at(10 * 60)) {
    judge('prices', Math.min(built, close) - pulled <= 25 * MIN, 'NSE prices have stopped updating', `The last prices are from ${when(pulled, now)}. Check the DigiTrader feed in the Google Sheet.`);
  }

  if (snap) {
    const ran = Date.parse(lastRun);
    judge('alerts', now - ran <= 20 * MIN, 'Market alerts have stopped', `The last check ran at ${when(ran, now)}. Price, auction and news alerts are not being sent.`);
  }

  // Weekly, and tried again every morning after a miss, so nine days means at least two failures
  const saved = Date.parse(backup?.at);
  judge('backup', now - saved <= 9 * 1440 * MIN, 'The weekly backup has stopped', `The last copy of accounts and portfolios is from ${when(saved, now)}.${backup?.error ? ` Reason: ${backup.error}` : ''}`);

  // The run starts at about 16:00, waits for the NSE price list until 17:10, and has a second try at 17:30 (all an hour later from 4 January 2027)
  if (!quiet && t.min >= closeMin(t.date) + 3 * 60 + 45) {
    const ran = Date.parse(lastDailyAt); const missed = daily.filter((r) => r.status !== 'sent').length;
    if (!Number.isFinite(ran) || eat(ran).date !== t.date) judge('report', false, 'The daily report did not run today', 'No PDF was sent. Open the Google Sheet and check the script\'s log.');
    else judge('report', !missed, 'Some daily report emails were not sent', `${missed} of ${daily.length} did not go out. Check the script's log in the Google Sheet.`);
  }
  return { part, problems };
}

export const BACK = { timer: 'The website is updating again', prices: 'NSE prices are updating again', alerts: 'Market alerts are running again', report: 'The daily report has now been sent', backup: 'The weekly backup is working again' };
