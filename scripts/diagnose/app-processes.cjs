'use strict';
// Read-only (2026-12-20): the deploy of update-erp-quotes-order stopped before the switch with STOP: APP_OR_DATA_STILL_IN_USE (the
// activator's ensureStopped found a process of the account inside the app or its data after stopping the app; none of the day's four
// earlier deploys met one) and started the unchanged app again. This lists, the same way ensureStopped looks, every process of the
// account whose working folder is inside the app (yourrest-crm) or its data (yourrest-crm-data), whose command names one of them, or
// which holds a file of the data open; for each: the program's name, whether the activator counts it as the app's own server (and stops
// it), its age, its state, which of the tests found it and how many data files it holds. No path, argument, file name or id is printed.
// Then whether the site answers (one GET of a public route: its status and time). Nothing is written, signalled or changed.
//   node app-processes.cjs                                   on the hosting account (HOME is the account)
//   YR_DIAG_HOME=<dir> YR_DIAG_PROC=<dir> node ...           on a copy (tests; YR_DIAG_SITE=<url> or 'none')
const fs = require('node:fs');
const path = require('node:path');

const SERVER_PROCESS = /^(?:lsnode\b|(?:.*\/)?node(?:js)?\d*$)/; // portable/activate-ui-refresh-update.cjs
const inside = (p, root) => p === root || p.startsWith(root + path.sep);
/** A program's name as the kernel keeps it, reduced to plain characters (never a path or an argument). */
const programName = text => String(text || '').trim().split('/')[0].replace(/[^A-Za-z0-9._:+-]/g, '').slice(0, 32) || 'unknown';

function stat(procRoot, id) {
  try {
    const text = fs.readFileSync(path.join(procRoot, id, 'stat'), 'utf8'), rest = text.slice(text.lastIndexOf(')') + 2).split(' ');
    return {state: rest[0], parent: Number(rest[1]), startTicks: Number(rest[19])};
  } catch { return null; }
}

function processes({home, procRoot = '/proc', self = process.pid, parent = process.ppid, uid = process.getuid()}) {
  const app = path.join(home, 'yourrest-crm'), data = path.join(home, 'yourrest-crm-data');
  const own = new Set([String(self)]);
  for (let id = String(parent), hops = 0; /^\d+$/.test(id) && Number(id) > 1 && hops < 64 && !own.has(id); hops++) { own.add(id); const s = stat(procRoot, id); if (!s) break; id = String(s.parent); }
  let uptime = NaN; try { uptime = Number(fs.readFileSync(path.join(procRoot, 'uptime'), 'utf8').split(' ')[0]); } catch { /* a copy may have none */ }
  const found = [];
  let skippedOwn = 0;
  for (const id of fs.readdirSync(procRoot).filter(name => /^\d+$/.test(name))) {
    const base = path.join(procRoot, id);
    try {
      if (fs.statSync(base).uid !== uid) continue;
      const cwd = fs.readlinkSync(path.join(base, 'cwd'));
      const argv = fs.readFileSync(path.join(base, 'cmdline'), 'utf8').split('\0'), cmd = argv.join(' ');
      let openData = 0;
      for (const fd of fs.readdirSync(path.join(base, 'fd'))) { try { if (inside(fs.readlinkSync(path.join(base, 'fd', fd)), data)) openData++; } catch { /* closed meanwhile */ } }
      const tests = {workingInApp: inside(cwd, app), workingInData: inside(cwd, data), commandNamesApp: cmd.includes(app + '/'), commandNamesData: cmd.includes(data + '/'), openDataFiles: openData};
      if (!tests.workingInApp && !tests.workingInData && !tests.commandNamesApp && !tests.commandNamesData && !openData) continue;
      if (own.has(id)) { skippedOwn++; continue; }
      let comm = ''; try { comm = fs.readFileSync(path.join(base, 'comm'), 'utf8').trim(); } catch { /* ended meanwhile */ }
      const s = stat(procRoot, id), age = s && Number.isFinite(uptime) ? Math.max(0, Math.round(uptime - s.startTicks / 100)) : null;
      found.push({program: programName(comm || path.basename(argv[0] || '')), appServer: SERVER_PROCESS.test(argv[0]) || SERVER_PROCESS.test(comm), ageSeconds: age, state: s ? s.state : 'unknown', ...tests});
    } catch { /* ended meanwhile, or not ours to read */ }
  }
  found.sort((a, b) => (b.ageSeconds ?? 0) - (a.ageSeconds ?? 0));
  return {count: found.length, appServers: found.filter(p => p.appServer).length, others: found.filter(p => !p.appServer).length, processes: found, skippedOwn};
}

async function site(url) {
  if (url === 'none') return {asked: false};
  const started = Date.now();
  try {
    const response = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(15000)});
    await response.arrayBuffer();
    return {asked: true, status: response.status, ms: Date.now() - started};
  } catch (error) { return {asked: true, status: 0, error: error && error.name ? error.name : 'Error', ms: Date.now() - started}; }
}

async function run() {
  const home = path.resolve(process.env.YR_DIAG_HOME || process.env.HOME || '/home/youriedx');
  const held = processes({home, procRoot: process.env.YR_DIAG_PROC || '/proc'});
  const answer = await site(process.env.YR_DIAG_SITE || 'https://crm.yourrest.org/api/app-update');
  const verdict = `HOLDING THE APP OR ITS DATA: ${held.count} (APP SERVERS: ${held.appServers}, OTHERS: ${held.others})`
    + (answer.asked ? ` / SITE: ${answer.status === 200 ? 'ANSWERS 200' : 'STATUS ' + answer.status}` : '');
  return {checkedAt: new Date().toISOString(), readOnly: true, held, site: answer, verdict};
}

if (require.main === module) {
  run().then(report => { console.log(JSON.stringify(report, null, 2)); console.log(report.verdict); })
    .catch(error => { console.log('DIAGNOSE STOP: ' + (error && error.message ? error.message : String(error))); process.exitCode = 1; });
}
module.exports = {run, processes, programName};
