// Minimal test harness for JavaScriptCore's `jsc` shell (no node on competition laptops).
const results = { pass: 0, fail: 0, skip: 0, failures: [] };
let current = '';

export function test(name, fn) {
  current = name;
  try {
    const r = fn();
    if (r === 'skip') { results.skip++; print('  skip  ' + name); return; }
    results.pass++; print('  ok    ' + name);
  } catch (e) {
    results.fail++;
    results.failures.push(name + ': ' + (e && e.message ? e.message : e));
    print('  FAIL  ' + name + '\n        ' + (e && e.message ? e.message : e) + (e && e.stack ? '\n        ' + String(e.stack).split('\n').slice(0, 3).join('\n        ') : ''));
  }
}
export function section(name) { print('\n' + name); }
export function note(msg) { print('        ' + msg); }

export function ok(cond, msg) { if (!cond) throw new Error(msg || 'expected truthy'); }
export function eq(a, b, msg) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) throw new Error((msg ? msg + ': ' : '') + 'expected ' + sb + ', got ' + sa);
}
export function near(a, b, tol, msg) {
  tol = tol === undefined ? 1e-9 : tol;
  if (!(Math.abs(a - b) <= tol)) throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ' +/- ' + tol + ', got ' + a);
}
export function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  if (!threw) throw new Error(msg || 'expected an exception');
}
/** Read a file relative to the visualizer folder (the runner's cwd); null if missing. */
export function readText(path) {
  try { return readFile(path); } catch (e) { return null; }
}
export function finish() {
  print('\n' + results.pass + ' passed, ' + results.fail + ' failed, ' + results.skip + ' skipped');
  if (results.fail) { print('\nFailures:'); for (const f of results.failures) print('  - ' + f); quit(1); }
}
