// Robot connection client (SPEC 8) against a fake fetch. Run through all.test.js.
import { test, section, ok, eq, throws } from './harness.js';
import { DEFAULT_ROBOT_ADDRESS, defaultAddress, servedByRobot, normalizeAddress, isRemoteFileName, pathFileRel,
  RemoteError, explainError, blockedByHttps, newTrace, mergeTrace, isFresh, createRemote } from '../js/core/remote.js';

/** Settle a promise synchronously (jsc drains its microtask queue on request). */
function wait(p) {
  let out, err, done = false;
  p.then((v) => { out = v; done = true; }, (e) => { err = e; done = true; });
  drainMicrotasks();
  if (!done) throw new Error('promise still pending');
  if (err) throw err;
  return out;
}
function failsWith(kind, p) {
  let got = null;
  try { wait(p); } catch (e) { got = e; }
  ok(got instanceof RemoteError, 'expected a RemoteError, got ' + got);
  eq(got.kind, kind);
  return got;
}
/** A fake robot: routes is { 'GET info': (url, init) => [status, body] }. Records every call. */
function fakeFetch(routes) {
  const calls = [];
  const fn = (url, init) => {
    calls.push({ url, init });
    const path = url.replace(/^.*\/blupathing\/api\//, '').replace(/\?.*$/, '');
    const route = routes[init.method + ' ' + path];
    if (!route) return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('<html>Not Found</html>') });
    const r = route(url, init);
    if (r === 'down') return Promise.reject(new TypeError('Failed to fetch'));
    const body = typeof r[1] === 'string' ? r[1] : JSON.stringify(r[1]);
    return Promise.resolve({ ok: r[0] >= 200 && r[0] < 300, status: r[0], text: () => Promise.resolve(body) });
  };
  fn.calls = calls;
  return fn;
}
const INFO = { format: 'blucru-remote', version: 1, name: 'Blu Pathing', dev: true };
const remote = (routes) => { const f = fakeFetch(routes); return { f, r: createRemote('http://robot:8080', { fetch: f, timeoutMs: 0 }) }; };

export function remoteTests() {
  section('robot connection client (SPEC 8)');

  test('default address: own origin under /blupathing/, else the Control Hub', () => {
    eq(defaultAddress({ protocol: 'http:', origin: 'http://192.168.43.1:8080', pathname: '/blupathing/index.html' }), 'http://192.168.43.1:8080');
    eq(defaultAddress({ protocol: 'http:', origin: 'http://127.0.0.1:8080', pathname: '/blupathing/' }), 'http://127.0.0.1:8080');
    eq(defaultAddress({ protocol: 'http:', origin: 'http://127.0.0.1:8418', pathname: '/visualizer/index.html' }), DEFAULT_ROBOT_ADDRESS);
    eq(defaultAddress({ protocol: 'https:', origin: 'https://example.org', pathname: '/docs/blupathing/index.html' }), DEFAULT_ROBOT_ADDRESS);
    eq(defaultAddress({ protocol: 'file:', origin: 'null', pathname: '/blupathing/index.html' }), DEFAULT_ROBOT_ADDRESS);
    eq(DEFAULT_ROBOT_ADDRESS, 'http://192.168.43.1:8080');
    ok(!servedByRobot(undefined));
  });
  test('normalizeAddress adds http:// and drops any path', () => {
    eq(normalizeAddress(' 192.168.43.1:8080 '), 'http://192.168.43.1:8080');
    eq(normalizeAddress('http://192.168.43.1:8080/blupathing/index.html'), 'http://192.168.43.1:8080');
    eq(normalizeAddress('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080');
    eq(normalizeAddress('https://robot.local'), 'https://robot.local');
    eq(normalizeAddress(''), '');
    eq(normalizeAddress('ftp://x'), '');
  });
  test('file names: only robot.json, follower.json, paths/*.path.json, logs/*.csv', () => {
    for (const good of ['robot.json', 'follower.json', 'paths/close_blue.path.json', 'paths/a.b-c_1.path.json', 'logs/run-3.csv'])
      ok(isRemoteFileName(good), good);
    for (const bad of ['', 'Robot.json', 'paths/close blue.path.json', 'paths/../robot.json', 'paths/a..b.path.json', 'paths/x.json', 'logs/x.txt',
      '/robot.json', 'paths/' + 'a'.repeat(81) + '.path.json', 'paths/.path.json', 'paths/sub/x.path.json', 'logs/x.csv?y', null])
      ok(!isRemoteFileName(bad), String(bad));
    ok(isRemoteFileName('paths/' + 'a'.repeat(80) + '.path.json'));
  });
  test('pathFileRel always makes a name the robot accepts', () => {
    eq(pathFileRel('close_blue'), 'paths/close_blue.path.json');
    for (const name of ['my path!', '../../etc', '', '....', 'a'.repeat(200), 'über ünïcode', 'x..y'])
      ok(isRemoteFileName(pathFileRel(name)), name + ' -> ' + pathFileRel(name));
  });

  test('info: GET /blupathing/api/info, no headers, checks the format', () => {
    const { f, r } = remote({ 'GET info': () => [200, INFO] });
    eq(wait(r.info()), INFO);
    eq(f.calls[0].url, 'http://robot:8080/blupathing/api/info');
    eq(f.calls[0].init.method, 'GET');
    eq(f.calls[0].init.headers, undefined);
    eq(f.calls[0].init.body, undefined);
  });
  test('info: wrong address answers are told apart from no answer', () => {
    failsWith('not-blupathing', remote({ 'GET info': () => [200, { format: 'something-else' }] }).r.info());
    failsWith('not-blupathing', remote({ 'GET info': () => [200, '<html>FTC Robot Controller</html>'] }).r.info());
    failsWith('not-blupathing', remote({}).r.info()); // 404 page from another server
    failsWith('unreachable', remote({ 'GET info': () => 'down' }).r.info());
  });
  test('address is normalized; an empty one is refused', () => {
    const f = fakeFetch({ 'GET info': () => [200, INFO] });
    const r = createRemote('robot:8080/blupathing/', { fetch: f, timeoutMs: 0 });
    eq(r.address, 'http://robot:8080');
    wait(r.info());
    eq(f.calls[0].url, 'http://robot:8080/blupathing/api/info');
    throws(() => createRemote('', { fetch: f }));
  });

  test('files: list with missing fields filled in', () => {
    const list = { paths: [{ name: 'a.path.json', size: 10, modified: 5 }], logs: [], robot: true, follower: false };
    eq(wait(remote({ 'GET files': () => [200, list] }).r.files()), list);
    eq(wait(remote({ 'GET files': () => [200, {}] }).r.files()), { paths: [], logs: [], robot: false, follower: false });
  });
  test('getFile: name is URL-encoded, text comes back as is, 404 is not-found', () => {
    const { f, r } = remote({ 'GET file': (url) => (/name=paths%2Fa\.path\.json$/.test(url) ? [200, '{"x":1}\n'] : [404, { error: 'No such file: logs/b.csv' }]) });
    eq(wait(r.getFile('paths/a.path.json')), '{"x":1}\n');
    eq(f.calls[0].url, 'http://robot:8080/blupathing/api/file?name=paths%2Fa.path.json');
    const e = failsWith('not-found', r.getFile('logs/b.csv'));
    eq(e.message, 'No such file: logs/b.csv'); eq(e.status, 404);
  });
  test('putFile: POST text/plain with the raw body; bad names never reach the robot', () => {
    const { f, r } = remote({ 'POST file': () => [200, { ok: true, name: 'paths/a.path.json', size: 9 }] });
    eq(wait(r.putFile('paths/a.path.json', '{"a":1}\n')).ok, true);
    const c = f.calls[0];
    eq(c.url, 'http://robot:8080/blupathing/api/file?name=paths%2Fa.path.json');
    eq(c.init.method, 'POST'); eq(c.init.headers, { 'Content-Type': 'text/plain' }); eq(c.init.body, '{"a":1}\n');
    failsWith('bad-name', r.putFile('logs/a.csv', 'x'));        // logs are read-only
    failsWith('bad-name', r.putFile('paths/../robot.json', 'x'));
    failsWith('bad-name', r.getFile('secrets.txt'));
    eq(f.calls.length, 1);
  });
  test('putFile: the robot\'s own error message is passed on', () => {
    const e = failsWith('http', remote({ 'POST file': () => [400, { error: 'robot.json must have "format": "blucru-robot"' }] }).r.putFile('robot.json', '{}'));
    eq(e.message, 'robot.json must have "format": "blucru-robot"'); eq(e.status, 400);
  });
  test('deleteFile: POST delete, only for paths/ and logs/', () => {
    const { f, r } = remote({ 'POST delete': () => [200, { ok: true }] });
    eq(wait(r.deleteFile('logs/run1.csv')), { ok: true });
    eq(f.calls[0].url, 'http://robot:8080/blupathing/api/delete?name=logs%2Frun1.csv');
    eq(f.calls[0].init.method, 'POST');
    failsWith('bad-name', r.deleteFile('robot.json'));
    eq(f.calls.length, 1);
  });

  test('command: button and select bodies; 409 means no OpMode', () => {
    const { f, r } = remote({ 'POST command': () => [200, { ok: true }] });
    wait(r.button('a')); wait(r.select(2));
    eq(JSON.parse(f.calls[0].init.body), { cmd: 'button', name: 'a' });
    eq(JSON.parse(f.calls[1].init.body), { cmd: 'select', index: 2 });
    eq(f.calls[0].init.headers, { 'Content-Type': 'text/plain' });
    eq(f.calls[0].url, 'http://robot:8080/blupathing/api/command');
    failsWith('bad-name', r.button('start'));
    eq(f.calls.length, 2);
    failsWith('no-opmode', remote({ 'POST command': () => [409, { error: 'No Blu Pathing OpMode is running.' }] }).r.button('b'));
  });

  const snap = (id, next, t, extra) => ({ ageMs: 10, opMode: 'Blu Pathing Tuning', screen: 'running', pose: { x: 0, y: 0, heading: 0 }, path: null,
    trace: { id, next, t, x: t.map((v) => v / 10), y: t.map(() => 0), heading: t.map(() => 90), left: t.map(() => 0.5), right: t.map(() => 0.4), speed: t.map(() => 12) }, ...(extra || {}) });
  test('state: pages the trace with ?trace=<next>&id=<id> and appends', () => {
    const answers = [snap(7, 3, [0, 20, 40]), snap(7, 5, [60, 80]), snap(7, 5, [])];
    const { f, r } = remote({ 'GET state': () => [200, answers.shift()] });
    let s = wait(r.state());
    ok(s.fresh); ok(!s.reset);
    eq(f.calls[0].url, 'http://robot:8080/blupathing/api/state?trace=0'); // no id seen yet
    wait(r.state()); wait(r.state());
    eq(f.calls[1].url, 'http://robot:8080/blupathing/api/state?trace=3&id=7');
    eq(f.calls[2].url, 'http://robot:8080/blupathing/api/state?trace=5&id=7');
    eq(r.trace.t, [0, 20, 40, 60, 80]); eq(r.trace.x, [0, 2, 4, 6, 8]); eq(r.trace.speed.length, 5); eq(r.trace.next, 5); eq(r.trace.id, 7);
  });
  test('state: a new trace id means drop everything and take the new trace from its start', () => {
    // the robot answers a stale id with the whole new trace, even though we asked from 3
    const answers = [snap(7, 3, [0, 20, 40]), snap(8, 2, [0, 20]), snap(8, 3, [40])];
    const { f, r } = remote({ 'GET state': () => [200, answers.shift()] });
    ok(!wait(r.state()).reset);
    const s = wait(r.state());
    ok(s.reset); eq(r.trace.t, [0, 20]); eq(r.trace.next, 2); eq(r.trace.id, 8); eq(r.trace.resets, 1);
    ok(!wait(r.state()).reset);
    eq(f.calls[2].url, 'http://robot:8080/blupathing/api/state?trace=2&id=8');
    eq(r.trace.t, [0, 20, 40]);
  });
  test('state: the reset is detected by id alone, even when next has moved on', () => {
    const buf = newTrace();
    ok(!mergeTrace(buf, snap(1, 3, [0, 20, 40]).trace)); // first answer is not a reset
    ok(mergeTrace(buf, snap(2, 9, [0, 20, 40, 60, 80, 100, 120, 140, 160]).trace));
    eq(buf.t.length, 9); eq(buf.next, 9);
    ok(mergeTrace(buf, snap(3, 0, []).trace)); // a new item that has not produced samples yet
    eq(buf.t, []); eq(buf.next, 0); eq(buf.id, 3);
  });
  test('state: the buffer is capped, and odd snapshots do no harm', () => {
    const buf = newTrace();
    mergeTrace(buf, snap(1, 5, [0, 20, 40, 60, 80]).trace, 3);
    eq(buf.t, [40, 60, 80]); eq(buf.next, 5);
    ok(!mergeTrace(buf, undefined)); ok(!mergeTrace(buf, { next: 'x' })); ok(!mergeTrace(buf, { next: 7 }));
    eq(buf.next, 5);
    mergeTrace(buf, { id: 1, next: 6, t: [100] }); // arrays missing: filled with NaN, lengths stay equal
    eq(buf.t, [40, 60, 80, 100]); eq(buf.x.length, 4); ok(isNaN(buf.x[3]));
  });
  test('state: idle or stale means not fresh', () => {
    ok(isFresh({ ageMs: 12, screen: 'menu' })); ok(isFresh({ ageMs: 1000, screen: 'done' }));
    ok(!isFresh({ ageMs: 1001, screen: 'menu' })); ok(!isFresh({ ageMs: 5, screen: 'idle' })); ok(!isFresh(null)); ok(!isFresh({}));
    const { r } = remote({ 'GET state': () => [200, { ageMs: 60000, opMode: '', screen: 'idle' }] });
    const s = wait(r.state());
    ok(!s.fresh); ok(!s.reset); eq(r.trace.t, []);
  });

  test('errors are explained in plain words', () => {
    const un = new RemoteError('unreachable', 'x');
    ok(/Wi-Fi/.test(explainError(un, 'http://192.168.43.1:8080', 'http:').hint));
    const https = explainError(un, 'http://192.168.43.1:8080', 'https:').hint;
    ok(/https/.test(https) && /http:\/\/192\.168\.43\.1:8080\/blupathing\//.test(https) && /local http server/.test(https));
    ok(/Wi-Fi/.test(explainError(un, 'http://127.0.0.1:8080', 'https:').hint)); // this computer is allowed from https
    ok(blockedByHttps('http://192.168.43.1:8080', 'https:')); ok(!blockedByHttps('http://192.168.43.1:8080', 'http:'));
    ok(!blockedByHttps('http://localhost:8080', 'https:')); ok(!blockedByHttps('https://robot.example', 'https:'));
    ok(/address/.test(explainError(new RemoteError('not-blupathing', 'x'), 'http://a', 'http:').hint));
    ok(/Blu Pathing Tuning/.test(explainError(new RemoteError('no-opmode', 'x'), 'http://a', 'http:').hint));
    eq(explainError(new RemoteError('http', 'Disk full'), 'http://a', 'http:').title, 'Disk full');
  });
}
