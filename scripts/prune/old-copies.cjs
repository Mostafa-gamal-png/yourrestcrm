'use strict';
// Frees space on the hosting account (2026-11-01, asked by the owner): removes the old copies named in a list, and only those, after
// checking that each one is an old copy the app no longer needs and that the data are safe without it. Runs ON the hosting account
// (mode=prune of .github/workflows/deploy.yml uploads it as yourrest-deploy/prune.cjs, with the list as prune.json).
//   node old-copies.cjs <prune.json>        prune.json: {"remove": ["<name in the home folder>", ...], "dryRun": true|false}
//   node old-copies.cjs --auto [keep] [--dry-run]   after every deploy (the owner, 2026-12-02: «موافق على التنظيف»): the activation
//        folders, the unpacked packages and the uploaded packages of earlier updates, the `keep` (2) newest of each kind kept (the current
//        and the previous one, for going back); each other one is checked as a named one is, and one that may not go yet is kept, said why.
// Every check runs before anything is removed; one failed check removes nothing (PRUNE STOP <code>):
//   - each name is a plain name of ours directly in the home folder (yourrest-..., or an uploaded Yourrest-CRM-...zip), a folder or a zip,
//     not a link, not the app, the live data, the nightly backups, the daily index or the deploy work folder;
//   - nothing in it changed in the last 48 hours (today's and yesterday's copies stay), and it is not the checkpoint that holds the
//     newest day's full copy in the activators' daily index;
//   - no link under the app or its Node.js environment points into it, and no cron line names it;
//   - no update, activation or backup is running (their locks), and the last nightly backup succeeded less than 30 hours ago and
//     verifies now with the live release's own restore.mjs.
// A name already gone is reported and skipped, so the same list can run again. Prints names and sizes only, opens no record.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const PROTECTED = new Set(['yourrest-crm', 'yourrest-crm-data', 'yourrest-crm-backups', 'yourrest-crm-daily-backups', 'yourrest-crm-daily-backups.lock', 'yourrest-deploy']);
const OURS = /^(yourrest-[a-z0-9][A-Za-z0-9._-]{0,127}|Yourrest-CRM-[A-Za-z0-9._-]{1,120}\.zip)$/;
const RECENT_MS = 48 * 3600_000, NIGHTLY_MAX_AGE_MS = 30 * 3600_000, LIMIT = 200;

class PruneStop extends Error { constructor(code, detail) { super(code + (detail ? ': ' + detail : '')); this.code = code; } }

function measure(target) {
  let bytes = 0, newest = 0, files = 0;
  const walk = p => {
    let st; try { st = fs.lstatSync(p); } catch { return; }
    newest = Math.max(newest, st.mtimeMs); files++;
    if (st.isDirectory()) { for (const name of fs.readdirSync(p)) walk(path.join(p, name)); }
    else if (st.isFile()) bytes += st.size;
  };
  walk(target);
  return {bytes, newest, files};
}
// Every link under a folder, without following any.
function links(folder, found = []) {
  let entries; try { entries = fs.readdirSync(folder, {withFileTypes: true}); } catch { return found; }
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isSymbolicLink()) found.push(full); else if (entry.isDirectory()) links(full, found);
  }
  return found;
}
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);

function crontab() {
  if (process.env.YR_PRUNE_CRONTAB_FILE) return fs.existsSync(process.env.YR_PRUNE_CRONTAB_FILE) ? fs.readFileSync(process.env.YR_PRUNE_CRONTAB_FILE, 'utf8') : '';
  try { return execFileSync('crontab', ['-l'], {encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore']}); } catch { return ''; }
}

/** What must be true of the account before anything goes: nothing running, last night's backup done and verifying now. Throws PruneStop. */
function accountReady(home, now, node) {
  if (fs.existsSync(path.join(home, 'yourrest-crm-daily-backups.lock'))) throw new PruneStop('ACTIVATION_RUNNING', 'the daily backup lock exists');
  if (fs.existsSync(path.join(home, 'yourrest-crm-data', '.yourrest-backup.lock'))) throw new PruneStop('BACKUP_RUNNING', 'the backup lock exists');
  for (const entry of fs.readdirSync(home, {withFileTypes: true})) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !entry.name.startsWith('yourrest-crm-')) continue;
    let inner = []; try { inner = fs.readdirSync(path.join(home, entry.name)); } catch {}
    if (inner.some(name => name.endsWith('-activation.lock'))) throw new PruneStop('ACTIVATION_RUNNING', entry.name);
  }

  // ---- the data are safe without the old copies: last night's backup succeeded and verifies now
  const nightly = path.join(home, 'yourrest-crm-backups'), status = readJson(path.join(nightly, 'status.json'));
  const completed = status && status.state === 'ok' ? Date.parse(status.completedAt) : NaN;
  if (!Number.isFinite(completed) || now - completed > NIGHTLY_MAX_AGE_MS || now < completed) throw new PruneStop('NO_RECENT_NIGHTLY_BACKUP', status ? `${status.state} ${status.completedAt}` : 'no status.json');
  if (!/^yourrest-backup-[A-Za-z0-9-]+$/.test(status.backupName || '') || !fs.lstatSync(path.join(nightly, status.backupName), {throwIfNoEntry: false})?.isDirectory()) throw new PruneStop('NO_RECENT_NIGHTLY_BACKUP', 'the backup it names is not there');
  try { execFileSync(node, [path.join(home, 'yourrest-crm', 'release', 'operations', 'restore.mjs'), 'verify', path.join(nightly, status.backupName)], {stdio: ['ignore', 'ignore', 'ignore'], timeout: 600_000}); }
  catch { throw new PruneStop('NIGHTLY_BACKUP_DOES_NOT_VERIFY', status.backupName); }

  // ---- what must stay
  const indexRoot = path.join(home, 'yourrest-crm-daily-backups');
  let indexes = []; try { indexes = fs.readdirSync(indexRoot).filter(name => /^\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort(); } catch {}
  const newestIndex = indexes.length ? readJson(path.join(indexRoot, indexes.at(-1))) : null;
  const heldByIndex = newestIndex && typeof newestIndex.transaction === 'string' ? path.basename(newestIndex.transaction) : null;
  const linked = [...links(path.join(home, 'yourrest-crm')), ...links(path.join(home, 'nodevenv'))].map(link => { try { return fs.realpathSync(link); } catch { return null; } }).filter(Boolean);
  return {status, heldByIndex, linked, cron: crontab()};
}

/** Why one name may not go now (a PruneStop), or what it holds; null when it is already gone. */
function checkName(home, name, ready, now) {
  if (typeof name !== 'string' || !OURS.test(name) || name.includes('..') || PROTECTED.has(name)) return new PruneStop('NOT_AN_OLD_COPY', String(name));
  const full = path.join(home, name), st = fs.lstatSync(full, {throwIfNoEntry: false});
  if (!st) return null;
  if (st.isSymbolicLink() || !(st.isDirectory() || (st.isFile() && name.endsWith('.zip')))) return new PruneStop('NOT_AN_OLD_COPY', name + ' is not a folder or a package');
  if (name === ready.heldByIndex) return new PruneStop('HOLDS_THE_NEWEST_DAILY_COPY', name);
  const size = measure(full);
  if (now - Math.max(size.newest, st.mtimeMs) < RECENT_MS) return new PruneStop('CHANGED_IN_THE_LAST_48_HOURS', name);
  const real = fs.realpathSync(full);
  if (ready.linked.some(target => inside(target, real))) return new PruneStop('IN_USE_BY_A_LINK', name);
  if (ready.cron.includes(name)) return new PruneStop('NAMED_BY_A_CRON_LINE', name);
  return {name, bytes: size.bytes, files: size.files};
}

function removeAll(home, plan, dryRun) {
  const removed = [];
  if (!dryRun) {
    for (const item of plan) {
      try { fs.rmSync(path.join(home, item.name), {recursive: true}); }
      catch (error) { throw new PruneStop('REMOVE_FAILED', `${item.name} (${error.code || error.message}); removed before it: ${removed.map(r => r.name).join(', ') || 'nothing'}`); }
      removed.push(item);
    }
  }
  const total = plan.reduce((sum, item) => sum + item.bytes, 0), files = plan.reduce((sum, item) => sum + item.files, 0);
  return {freedBytes: dryRun ? 0 : total, wouldFreeBytes: total, freedFiles: dryRun ? 0 : files, wouldFreeFiles: files};
}

/** Checks the whole list, then removes it (or only says what it would remove). Returns the report; throws PruneStop before removing anything. */
function prune({home, list, now = Date.now(), node = process.execPath}) {
  if (!list || !Array.isArray(list.remove) || typeof list.dryRun !== 'boolean') throw new PruneStop('BAD_LIST', 'remove (names) and dryRun (true or false) are needed');
  const names = list.remove;
  if (!names.length || names.length > LIMIT || new Set(names).size !== names.length) throw new PruneStop('BAD_LIST', `1 to ${LIMIT} different names`);
  const ready = accountReady(home, now, node);
  // ---- every name, checked before anything is removed
  const plan = [], gone = [];
  for (const name of names) {
    const checked = checkName(home, name, ready, now);
    if (checked === null) { gone.push(name); continue; }
    if (checked instanceof PruneStop) throw checked;
    plan.push(checked);
  }
  return {dryRun: list.dryRun, nightlyBackup: {backupName: ready.status.backupName, completedAt: ready.status.completedAt, verified: true}, keptByRule: ready.heldByIndex, alreadyGone: gone, plan, ...removeAll(home, plan, list.dryRun)};
}

// The kinds an update leaves in the home folder: its activation folder (the day's backup and the checkpoint), its unpacked package and the
// package uploaded (Yourrest-CRM-Update-...zip; the older packages uploaded by hand, such as Yourrest-CRM-Rebuild.zip, are not touched).
// The names of the app, the data, the backups and the daily index match none of them (tried on every name the account held on 2026-11-19).
const KINDS = [
  ['activation', /^yourrest-(?:[a-z0-9-]+-)?activation-\d{8}(?:-[A-Za-z0-9]+)?$/],
  ['stage', /^yourrest-crm-[a-z0-9-]+-\d{8}$/],
  ['package', /^Yourrest-CRM-Update-[A-Za-z0-9._-]{1,110}\.zip$/]
];
/** The automatic cleanup: of each kind the `keep` newest stay; every other one is checked as a named one is and removed, or kept with the
 *  reason when it may not go yet (recent, holding the newest daily copy, used by a link, named by cron). Nothing running and last night's
 *  backup verified are still required first (a PruneStop removes nothing). */
function autoPrune({home, keep = 2, now = Date.now(), node = process.execPath, dryRun = false}) {
  if (!Number.isInteger(keep) || keep < 1 || keep > 20) throw new PruneStop('BAD_LIST', 'keep is 1 to 20');
  const byKind = new Map(KINDS.map(([kind]) => [kind, []]));
  for (const entry of fs.readdirSync(home, {withFileTypes: true})) {
    if (entry.isSymbolicLink() || PROTECTED.has(entry.name)) continue;
    const kind = KINDS.find(([, pattern]) => pattern.test(entry.name));
    if (!kind) continue;
    const st = fs.lstatSync(path.join(home, entry.name));
    byKind.get(kind[0]).push({name: entry.name, mtime: st.mtimeMs});
  }
  const kept = [], candidates = [];
  for (const [kind, items] of byKind) {
    items.sort((a, b) => b.mtime - a.mtime || b.name.localeCompare(a.name));
    items.forEach((item, index) => (index < keep ? kept : candidates).push({kind, name: item.name}));
  }
  const base = {dryRun, keep, kept: kept.map(item => item.name), skipped: [], plan: []};
  if (!candidates.length) return {...base, ...removeAll(home, [], dryRun)};
  const ready = accountReady(home, now, node), plan = [], skipped = [];
  for (const {name} of candidates.slice(0, LIMIT)) {
    const checked = checkName(home, name, ready, now);
    if (checked === null) continue;
    if (checked instanceof PruneStop) skipped.push({name, reason: checked.code});
    else plan.push(checked);
  }
  return {...base, nightlyBackup: {backupName: ready.status.backupName, completedAt: ready.status.completedAt, verified: true}, skipped, plan, ...removeAll(home, plan, dryRun)};
}

if (require.main === module) {
  const gb = bytes => (bytes / 1024 ** 3).toFixed(2) + ' GB';
  try {
    const home = path.resolve(process.env.YR_PRUNE_HOME || process.env.HOME);
    if (process.argv[2] === '--auto') {
      const keep = /^\d+$/.test(process.argv[3] || '') ? Number(process.argv[3]) : 2, dryRun = process.argv.includes('--dry-run');
      const report = autoPrune({home, keep, dryRun});
      for (const name of report.kept) console.log(`PRUNE KEPT ${name} (one of the ${report.keep} newest)`);
      for (const item of report.skipped) console.log(`PRUNE KEPT ${item.name} (${item.reason})`);
      for (const item of report.plan) console.log(`${report.dryRun ? 'WOULD REMOVE' : 'REMOVED'} ${item.name} ${item.bytes} bytes, ${item.files} files`);
      if (report.nightlyBackup) console.log(`NIGHTLY BACKUP VERIFIED: ${report.nightlyBackup.backupName} (${report.nightlyBackup.completedAt})`);
      console.log(report.dryRun ? `PRUNE DRY RUN: ${report.plan.length} WOULD BE REMOVED, ${gb(report.wouldFreeBytes)} AND ${report.wouldFreeFiles} FILES WOULD BE FREED; NOTHING WAS REMOVED`
        : `PRUNE DONE: ${report.plan.length} REMOVED, ${gb(report.freedBytes)} AND ${report.freedFiles} FILES FREED`);
    } else {
      const report = prune({home, list: readJson(process.argv[2] || '')});
      for (const item of report.plan) console.log(`${report.dryRun ? 'WOULD REMOVE' : 'REMOVED'} ${item.name} ${item.bytes}`);
      for (const name of report.alreadyGone) console.log(`ALREADY GONE ${name}`);
      console.log(`NIGHTLY BACKUP VERIFIED: ${report.nightlyBackup.backupName} (${report.nightlyBackup.completedAt})`);
      console.log(report.dryRun ? `PRUNE DRY RUN: ${report.plan.length} WOULD BE REMOVED, ${gb(report.wouldFreeBytes)} WOULD BE FREED; NOTHING WAS REMOVED`
        : `PRUNE DONE: ${report.plan.length} REMOVED, ${gb(report.freedBytes)} FREED`);
    }
  } catch (error) {
    console.log('PRUNE STOP ' + (error instanceof PruneStop ? error.message : 'UNEXPECTED: ' + (error && error.message ? error.message : String(error))));
    process.exitCode = error instanceof PruneStop ? 2 : 1;
  }
}
module.exports = {prune, autoPrune, PruneStop};
