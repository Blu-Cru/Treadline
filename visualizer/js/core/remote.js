// Robot connection client (SPEC 8). No DOM: pass a fetch in, or it uses the global one.
// Nothing here runs until a caller asks; the visualizer only calls it after the user connects.

export const DEFAULT_ROBOT_ADDRESS = 'http://192.168.43.1:8080';
export const API_PATH = '/blupathing/api/';
export const REMOTE_FORMAT = 'blucru-remote';
export const BUTTONS = ['a', 'b', 'x', 'y', 'up', 'down'];
/** State older than this means no OpMode is publishing (SPEC 8.4). */
export const FRESH_MS = 1000;
export const TRACE_KEYS = ['t', 'x', 'y', 'heading', 'left', 'right', 'speed'];
const NAME = '[A-Za-z0-9._-]{1,80}';
const FILE_RE = new RegExp('^(robot\\.json|follower\\.json|paths/' + NAME + '\\.path\\.json|logs/' + NAME + '\\.csv)$');

/**
 * Where the robot is, by default: the page's own origin when the page itself came from the
 * robot's /blupathing/ folder, otherwise the Control Hub's usual address.
 * `loc` is window.location or anything with { protocol, origin, pathname }.
 */
export function defaultAddress(loc) {
  if (servedByRobot(loc)) return loc.origin;
  return DEFAULT_ROBOT_ADDRESS;
}
export function servedByRobot(loc) {
  return !!(loc && /^https?:$/.test(loc.protocol || '') && typeof loc.pathname === 'string' && loc.pathname.indexOf('/blupathing/') === 0 && loc.origin);
}

/** Tidy what the user typed: add http://, drop a trailing path. Returns '' when nothing usable is left. */
export function normalizeAddress(text) {
  let s = String(text || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
  const m = /^(https?:\/\/[^\/?#\s]+)/i.exec(s);
  return m ? m[1] : '';
}

/** True for the only names the robot accepts (SPEC 8.2). */
export function isRemoteFileName(rel) {
  return typeof rel === 'string' && rel.indexOf('..') < 0 && FILE_RE.test(rel);
}
/** paths/<name>.path.json for a path called `name` (already made file-safe by the caller). */
export function pathFileRel(name) {
  const safe = String(name || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/\.{2,}/g, '.').replace(/^[._]+|[._]+$/g, '').slice(0, 80) || 'untitled';
  return 'paths/' + safe + '.path.json';
}

/**
 * kind: 'unreachable' (no answer), 'not-blupathing' (something answered that is not this API),
 * 'no-opmode' (409: nothing is running to take the command), 'not-found' (404 for a file),
 * 'bad-name' (refused before sending), 'http' (any other error the robot reported).
 */
export class RemoteError extends Error {
  constructor(kind, message, status) {
    super(message);
    this.name = 'RemoteError';
    this.kind = kind;
    this.status = status || 0;
  }
}

/**
 * The error in words a student can act on: { title, hint }.
 * `pageProtocol` is location.protocol; an https page cannot reach an http robot at all.
 */
export function explainError(err, address, pageProtocol) {
  const kind = err && err.kind;
  if (kind === 'unreachable') {
    if (blockedByHttps(address, pageProtocol)) return { title: 'The browser blocked the connection.', hint: HTTPS_HINT };
    return { title: 'No robot answered at ' + address + '.',
      hint: 'Check that the robot is on, and that this computer is joined to the robot’s Wi-Fi network (not the school or venue Wi-Fi).' };
  }
  if (kind === 'not-blupathing') {
    return { title: 'Something answered at ' + address + ', but it is not a Blu Pathing robot.',
      hint: 'Check the address. A Control Hub is http://192.168.43.1:8080 and a phone Robot Controller is http://192.168.49.1:8080. The robot’s code also has to include Blu Pathing.' };
  }
  if (kind === 'no-opmode') {
    return { title: 'No OpMode is running to take that.',
      hint: 'Start the “Blu Pathing Tuning” OpMode on the Driver Station (INIT, then START) and try again. Sending and fetching files works without it.' };
  }
  if (kind === 'not-found') return { title: 'That file is not on the robot.', hint: (err && err.message) || '' };
  return { title: (err && err.message) || 'The robot reported an error.', hint: '' };
}

/**
 * An https page may not talk to an http robot (mixed content); browsers only allow it for this
 * computer's own loopback address. True when that is the situation.
 */
export function blockedByHttps(address, pageProtocol) {
  return pageProtocol === 'https:' && /^http:/i.test(address || '') && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(address);
}
export const HTTPS_HINT = 'This page was loaded over https, and browsers do not let an https page talk to a robot, which only speaks http. '
  + 'Open the visualizer from the robot itself (' + DEFAULT_ROBOT_ADDRESS + '/blupathing/) or from a local http server on this computer.';

/** id: the robot's trace id as last seen (null before the first answer). next: the sample index to ask for. */
export function newTrace() {
  const tr = { id: null, next: 0, resets: 0 };
  for (const k of TRACE_KEYS) tr[k] = [];
  return tr;
}
function clearTrace(buf) { for (const k of TRACE_KEYS) buf[k].length = 0; buf.next = 0; }

/**
 * Fold a state snapshot's `trace` into the buffer. Returns true when the robot started a new
 * trace, which it signals by changing `trace.id` (SPEC 8.4): the answer then holds the new trace
 * from its start, so the buffer is emptied and refilled from it.
 */
export function mergeTrace(buf, incoming, maxSamples) {
  if (!incoming || typeof incoming.next !== 'number' || !Array.isArray(incoming.t)) return false;
  const n = incoming.t.length;
  const id = incoming.id === undefined ? null : incoming.id;
  let reset = false;
  if (id !== buf.id) {
    reset = buf.id !== null || buf.t.length > 0;
    clearTrace(buf);
    buf.id = id;
    if (reset) buf.resets++;
  }
  for (const k of TRACE_KEYS) {
    const src = Array.isArray(incoming[k]) ? incoming[k] : [];
    for (let i = 0; i < n; i++) buf[k].push(typeof src[i] === 'number' ? src[i] : NaN);
  }
  buf.next = incoming.next;
  const cap = maxSamples || 15000;
  if (buf.t.length > cap) for (const k of TRACE_KEYS) buf[k].splice(0, buf[k].length - cap);
  return reset;
}

/** True when an OpMode has published recently enough for the snapshot to be live. */
export function isFresh(state) {
  return !!state && typeof state.ageMs === 'number' && state.ageMs <= FRESH_MS && state.screen !== 'idle';
}

/**
 * opts: { fetch, timeoutMs (default 4000, 0 = none), maxSamples }.
 * Every method returns a promise and rejects with a RemoteError.
 */
export function createRemote(address, opts) {
  opts = opts || {};
  const base = normalizeAddress(address);
  const fetchFn = opts.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const timeoutMs = opts.timeoutMs === undefined ? 4000 : opts.timeoutMs;
  const trace = newTrace();
  if (!base) throw new RemoteError('unreachable', 'No robot address.');
  if (!fetchFn) throw new RemoteError('unreachable', 'This browser has no fetch.');

  async function request(method, path, body) {
    const init = { method, cache: 'no-store' };
    // text/plain keeps the POST a "simple" request, so the browser sends no CORS preflight (SPEC 8.2)
    if (method === 'POST') { init.headers = { 'Content-Type': 'text/plain' }; init.body = body === undefined ? '' : body; }
    let timer = null;
    if (timeoutMs > 0 && typeof AbortController === 'function' && typeof setTimeout === 'function') {
      const ac = new AbortController();
      init.signal = ac.signal;
      timer = setTimeout(() => ac.abort(), timeoutMs);
    }
    let res, text;
    try {
      res = await fetchFn(base + API_PATH + path, init);
      text = await res.text();
    } catch (e) {
      throw new RemoteError('unreachable', 'No answer from ' + base + '.');
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
    if (!res.ok) {
      let msg = '';
      try { const j = JSON.parse(text); if (j && typeof j.error === 'string') msg = j.error; } catch (e) { /* not this API's error body */ }
      const kind = res.status === 409 ? 'no-opmode' : !msg ? 'not-blupathing' : res.status === 404 ? 'not-found' : 'http';
      throw new RemoteError(kind, msg || 'HTTP ' + res.status + ' from ' + base + '.', res.status);
    }
    return text;
  }
  async function json(method, path, body) {
    const text = await request(method, path, body);
    try { return JSON.parse(text); } catch (e) { throw new RemoteError('not-blupathing', 'The answer from ' + base + ' was not JSON.'); }
  }
  const checkName = (rel, re, what) => {
    if (!isRemoteFileName(rel) || (re && !re.test(rel))) throw new RemoteError('bad-name', '"' + rel + '" is not a file the robot ' + what + '.');
    return encodeURIComponent(rel);
  };

  return {
    address: base,
    trace,
    /** GET info. Rejects with 'not-blupathing' unless the answer is this API. */
    async info() {
      const j = await json('GET', 'info');
      if (!j || j.format !== REMOTE_FORMAT) throw new RemoteError('not-blupathing', 'The answer from ' + base + ' was not a Blu Pathing robot.');
      return j;
    },
    /** GET files: { paths: [{name, size, modified}], logs: [...], robot: bool, follower: bool }. */
    async files() {
      const j = await json('GET', 'files');
      return { paths: Array.isArray(j.paths) ? j.paths : [], logs: Array.isArray(j.logs) ? j.logs : [], robot: !!j.robot, follower: !!j.follower };
    },
    /** The file's text. */
    async getFile(rel) { return request('GET', 'file?name=' + checkName(rel, null, 'serves')); },
    /** Write robot.json, follower.json or a paths/ file. */
    async putFile(rel, text) { return json('POST', 'file?name=' + checkName(rel, /^(robot\.json|follower\.json|paths\/)/, 'accepts'), String(text)); },
    /** Delete a paths/ or logs/ file. */
    async deleteFile(rel) { return json('POST', 'delete?name=' + checkName(rel, /^(paths|logs)\//, 'can delete')); },
    /**
     * One poll: GET state?trace=<next>&id=<id last seen>, with the new samples folded into `trace`.
     * Resolves { state, fresh, reset } where reset says the trace was started over.
     */
    async state() {
      const st = await json('GET', 'state?trace=' + trace.next + (trace.id === null ? '' : '&id=' + encodeURIComponent(trace.id)));
      const reset = mergeTrace(trace, st && st.trace, opts.maxSamples);
      return { state: st, fresh: isFresh(st), reset };
    },
    resetTrace() { clearTrace(trace); trace.id = null; },
    command(cmd) { return json('POST', 'command', JSON.stringify(cmd)); },
    /** Press a gamepad button: a, b, x, y, up or down. */
    button(name) {
      if (BUTTONS.indexOf(name) < 0) return Promise.reject(new RemoteError('bad-name', '"' + name + '" is not a button.'));
      return this.command({ cmd: 'button', name });
    },
    /** Highlight and open a tuning menu item. */
    select(index) { return this.command({ cmd: 'select', index: Math.round(index) }); },
  };
}
