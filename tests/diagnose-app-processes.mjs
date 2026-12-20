// The read-only list of the processes that hold the app or its data (scripts/diagnose/app-processes.cjs), against real processes of a
// temporary account: one program working inside the app folder, one Node.js process holding a data file open, one elsewhere (not
// listed). Program names, ages and tests only: no path, argument or file name printed. No network (the site is not asked).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {processes, programName} = require('../scripts/diagnose/app-processes.cjs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yr-diagnose-processes-')), app = path.join(home, 'yourrest-crm'), data = path.join(home, 'yourrest-crm-data');
fs.mkdirSync(app); fs.mkdirSync(data); fs.writeFileSync(path.join(data, 'database.sqlite'), 'SECRET-DATA');
const children = [];
process.on('exit', () => { for (const child of children) try { child.kill('SIGKILL'); } catch { /* gone */ } fs.rmSync(home, {recursive: true, force: true}); });
let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };

children.push(spawn('sleep', ['60'], {cwd: app, stdio: 'ignore'}));
children.push(spawn(process.execPath, ['-e', `require('fs').openSync(${JSON.stringify(path.join(data, 'database.sqlite'))},'r');setInterval(()=>{},1000)`], {cwd: home, stdio: 'ignore'}));
children.push(spawn('sleep', ['60'], {cwd: home, stdio: 'ignore'}));
for (let waited = 0; waited < 5000; waited += 100) {
  const seen = processes({home});
  if (seen.count === 2 && seen.processes.every(p => p.ageSeconds !== null) && seen.processes.some(p => p.openDataFiles)) break;
  await new Promise(resolve => setTimeout(resolve, 100));
}
const held = processes({home});
eq([held.count, held.appServers, held.others], [2, 1, 1], 'the program working in the app and the Node.js process holding a data file; the one elsewhere is not listed');
const byName = Object.fromEntries(held.processes.map(p => [p.program, p]));
eq([byName.sleep?.workingInApp, byName.sleep?.appServer, byName.sleep?.openDataFiles], [true, false, 0], 'the program in the app folder: not the app\'s server');
eq([byName.node?.workingInApp, byName.node?.workingInData, byName.node?.commandNamesData, byName.node?.openDataFiles, byName.node?.appServer], [false, false, true, 1, true], 'the Node.js process: names the data and holds one of its files; counted as an app server');
ok(held.processes.every(p => Number.isInteger(p.ageSeconds) && p.ageSeconds >= 0 && p.ageSeconds < 600), 'their ages in seconds');
// The check's own process and its parents are never listed, even inside the app.
const own = processes({home, self: children[0].pid, parent: 1});
eq([own.count, own.skippedOwn, own.processes.map(p => p.program)], [1, 1, ['node']], 'its own process is left out, and counted apart');
eq(programName('lsnode:/home/x/yourrest-crm/app.cjs'), 'lsnode:', 'a name stops before a path');
eq(programName('node 22'), 'node22', 'a name is kept to plain characters');
eq(programName(''), 'unknown', 'no name');
ok(!JSON.stringify(held).includes(home) && !JSON.stringify(held).includes('SECRET') && !JSON.stringify(held).includes('database.sqlite'), 'no path, file name or data printed');
for (const child of children) child.kill('SIGKILL');
console.log(JSON.stringify({ok: true, checks, realHostingTested: false}));
