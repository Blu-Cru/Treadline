// Robot panel: connect to the robot over its Wi-Fi (SPEC 8), move files, watch it live and run
// the tuning menu. Nothing is requested until the user presses Connect; the one exception is a
// single `info` check when this page was itself served from the robot's /treadline/ folder.
import { S, on, emit, mutate, loadDoc, setUi } from './store.js';
import { h, clear, toast, theme, iconBtn, labelBtn, holdBtn, segmented, confirmDialog, fmtNum } from './dom.js';
import { icon } from './icons.js';
import { createRemote, defaultAddress, servedByRobot, normalizeAddress, explainError, blockedByHttps, HTTPS_HINT, pathFileRel, isRemoteFileName, BUTTONS } from '../core/remote.js';
import { serializePathFile, fromPathFile, fileSafeName, parseRobotFile, parseFollowerFile, followerFileText } from '../core/pathfile.js';
import { DEFAULT_CONFIG, DEFAULT_ROBOT, diffFromDefaults, withDefaults } from '../core/defaults.js';

const ADDRESS_KEY = 'blucru-pathing-visualizer.robotAddress';
const FAST_MS = 100, SLOW_MS = 2000;   // panel open: about 10 polls a second; otherwise just keep the dot honest
const CHART_WINDOW_MS = 15000;
const PAD = { a: 'A', b: 'B', x: 'X', y: 'Y', up: '▲', down: '▼' };
const PAD_NAME = { a: 'A', b: 'B', x: 'X', y: 'Y', up: 'Dpad up', down: 'Dpad down' };
const SCREEN = { menu: 'Menu', running: 'Running', done: 'Finished', idle: 'Idle' };

export function createRobot(app) {
  const R = {
    address: '', status: 'off', error: null, found: false,
    client: null, info: null, files: null, state: null, fresh: false,
    tab: 'files', busy: false,
    saved: { robot: null, follower: null },   // text of robot.json / follower.json as last seen, to spot new tuning results
    offer: { robot: false, follower: false }, // results a finished tuning item left behind
    fails: 0,
  };
  try { R.address = localStorage.getItem(ADDRESS_KEY) || ''; } catch (e) { /* private mode */ }
  if (!R.address || servedByRobot(location)) R.address = defaultAddress(location);

  let timer = null, inFlight = false, lastKey = '', lastScreen = '';
  const live = {}; // elements the poll updates in place, so the panel is not rebuilt ten times a second
  const changed = () => emit('remote');
  const explain = (e) => explainError(e, R.client ? R.client.address : normalizeAddress(R.address), location.protocol);
  const fail = (e) => { const x = explain(e); toast(x.title + (x.hint ? ' ' + x.hint : ''), 'error'); };
  const panelOpen = () => S.ui.view === 'remote' && !S.ui.rightCollapsed;

  // ---- connection ---------------------------------------------------------------------------
  async function connect() {
    const addr = normalizeAddress(R.address);
    if (!addr) { R.error = { title: 'Type the robot’s address first.', hint: 'A Control Hub is http://192.168.43.1:8080.' }; changed(); return; }
    disconnect(true);
    R.address = addr; R.status = 'connecting'; R.error = null; changed();
    let client;
    try {
      client = createRemote(addr);
      R.client = client;
      R.info = await client.info();
      if (R.client !== client) return;
      R.files = await client.files();
      if (R.client !== client) return;
      await snapshotResults(client, true);
      if (R.client !== client) return;
    } catch (e) {
      if (client && R.client !== client) return;
      R.error = explain(e); R.client = null; R.status = 'off'; changed();
      return;
    }
    try { localStorage.setItem(ADDRESS_KEY, addr); } catch (e) { /* private mode */ }
    R.status = 'on'; R.fails = 0; R.offer = { robot: false, follower: false };
    changed();
    poll();
  }
  function disconnect(quiet) {
    clearTimeout(timer); timer = null;
    R.client = null; R.status = 'off'; R.info = null; R.files = null; R.state = null; R.fresh = false; lastScreen = '';
    if (S.live) { S.live = null; emit('live'); }
    if (!quiet) { R.error = null; changed(); }
  }
  /** Read robot.json and follower.json. With `remember`, just note them; otherwise report which ones changed. */
  async function snapshotResults(client, remember) {
    const out = { robot: false, follower: false };
    for (const [key, rel] of [['robot', 'robot.json'], ['follower', 'follower.json']]) {
      if (!R.files || !R.files[key]) continue;
      let text = null;
      try { text = await client.getFile(rel); } catch (e) { continue; }
      if (!remember && text !== R.saved[key]) out[key] = true;
      if (remember) R.saved[key] = text;
    }
    return out;
  }
  async function refreshFiles() {
    const c = R.client;
    if (!c) return;
    try { const f = await c.files(); if (c === R.client) { R.files = f; changed(); } } catch (e) { if (c === R.client) fail(e); }
  }

  // ---- polling ------------------------------------------------------------------------------
  function schedule() {
    clearTimeout(timer); timer = null;
    if (!R.client || (R.status !== 'on' && R.status !== 'lost') || inFlight || document.hidden) return;
    timer = setTimeout(poll, R.status === 'on' && panelOpen() ? FAST_MS : SLOW_MS);
  }
  async function poll() {
    const c = R.client;
    if (!c || inFlight) return;
    inFlight = true;
    try {
      const r = await c.state();
      if (c !== R.client) return;
      R.fails = 0;
      if (R.status === 'lost') { R.status = 'on'; R.error = null; refreshFiles(); }
      onState(r);
    } catch (e) {
      if (c !== R.client) return;
      if (++R.fails >= 3 && R.status === 'on') {
        R.status = 'lost'; R.error = explain(e); R.fresh = false;
        if (S.live) { S.live = null; emit('live'); }
        changed();
      }
    } finally {
      inFlight = false;
      if (c === R.client) schedule();
    }
  }
  function onState(r) {
    const st = r.state || {}, c = R.client;
    R.state = st; R.fresh = r.fresh;
    S.live = { fresh: r.fresh, pose: r.fresh && st.pose && isFinite(st.pose.x) && isFinite(st.pose.y) ? st.pose : null,
      path: r.fresh && Array.isArray(st.path) ? st.path.filter((p) => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])) : null,
      x: r.fresh ? c.trace.x : null, y: r.fresh ? c.trace.y : null };
    emit('live');
    // A tuning item that just finished may have saved new numbers: look, and offer to pull them in.
    const screen = r.fresh ? st.screen : 'idle';
    if (screen === 'done' && lastScreen !== 'done') {
      c.files().then((f) => { if (c !== R.client) return null; R.files = f; return snapshotResults(c, false); })
        .then((diff) => { if (diff && c === R.client) { R.offer = { robot: R.offer.robot || diff.robot, follower: R.offer.follower || diff.follower }; changed(); } })
        .catch(() => { /* the next poll reports a lost connection */ });
    }
    lastScreen = screen;
    // Rebuild the panel only when its structure changes; text that moves every loop is patched in place.
    const key = [R.status, r.fresh, st.opMode, screen, st.title, st.selected, JSON.stringify(st.menu || null), JSON.stringify(st.buttons || null)].join('|');
    if (key !== lastKey) { lastKey = key; changed(); } else patch();
  }
  on('ui', schedule);
  document.addEventListener('visibilitychange', schedule);

  // ---- actions ------------------------------------------------------------------------------
  /** Run one file action at a time, with the buttons disabled meanwhile. */
  async function act(fn, what) {
    if (R.busy || !R.client) return;
    R.busy = what || true; changed();
    try { await fn(R.client); } catch (e) { fail(e); } finally { R.busy = false; changed(); }
  }
  const sendPath = () => act(async (c) => {
    const rel = pathFileRel(fileSafeName(S.doc.name));
    await c.putFile(rel, serializePathFile(S.doc));
    toast('Sent ' + rel + ' to the robot.' + (S.resolved.issues.length ? ' Zero-length paths were left out.' : ''));
    R.files = await c.files();
  }, 'send');
  const loadPath = (name) => act(async (c) => {
    const text = await c.getFile('paths/' + name);
    let doc;
    try { doc = fromPathFile(JSON.parse(text)); } catch (e) { toast('Could not read ' + name + ': ' + e.message, 'error'); return; }
    loadDoc(doc); app.fit();
    toast('Loaded ' + name + ' from the robot. Undo brings your path back.');
  });
  // The delete button has to be held, so there is no dialog to click through.
  const deletePath = (name) => act(async (c) => { await c.deleteFile('paths/' + name); toast('Deleted ' + name + ' from the robot.'); R.files = await c.files(); });
  const getProfile = () => act(async (c) => {
    const text = await c.getFile('robot.json');
    let r;
    try { r = parseRobotFile(text, DEFAULT_ROBOT); } catch (e) { toast(e.message, 'error'); return; }
    mutate((d) => { d.robot = diffFromDefaults(DEFAULT_ROBOT, withDefaults(DEFAULT_ROBOT, { ...d.robot, ...r.values })); });
    R.saved.robot = text; R.offer.robot = false;
    toast('Robot profile' + (r.name ? ' "' + r.name + '"' : '') + ' is now the simulated robot. Undo restores the old one.');
  });
  const getGains = () => act(async (c) => {
    const text = await c.getFile('follower.json');
    let v;
    try { v = parseFollowerFile(text, DEFAULT_CONFIG); } catch (e) { toast(e.message, 'error'); return; }
    mutate((d) => { d.config = diffFromDefaults(DEFAULT_CONFIG, withDefaults(DEFAULT_CONFIG, { ...d.config, ...v })); });
    R.saved.follower = text; R.offer.follower = false;
    toast('Got ' + Object.keys(v).length + ' gains from the robot. Undo restores the old ones.');
  });
  const sendGains = async () => {
    if (R.files && R.files.follower && !(await confirmDialog('Replace the gains on the robot?', 'The robot already has a follower.json, most likely from its own tuning. Sending replaces it with the gains from this page.', 'Replace'))) return;
    act(async (c) => {
      const text = followerFileText(S.cfg);
      await c.putFile('follower.json', text);
      R.saved.follower = text; R.offer.follower = false;
      toast('Sent the gains to the robot as follower.json.');
      R.files = await c.files();
    });
  };
  const replayLog = (name) => act(async (c) => {
    const text = await c.getFile('logs/' + name);
    app.openLogText(text, name);
  });
  const press = (name) => { if (R.client) R.client.button(name).catch(fail); };
  const pick = (index) => { if (R.client) R.client.select(index).catch(fail); };

  // ---- drawing ------------------------------------------------------------------------------
  const fmtSize = (n) => (n >= 1024 ? (n / 1024).toFixed(1) + ' kB' : n + ' B');
  const fmtWhen = (ms) => { const d = new Date(ms); return isFinite(ms) && ms > 0 ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : ''; };
  const notice = (kind, title, hint) => h('div.notice.' + kind, { role: kind === 'error' ? 'alert' : undefined }, h('b', null, title), hint ? h('span', null, hint) : null);

  function fileRows(list, dir, buttons, emptyText) {
    const ok = (list || []).filter((f) => f && isRemoteFileName(dir + '/' + f.name));
    if (!ok.length) return h('p.muted.small', null, emptyText);
    return h('div.files', null, ok.map((f) => h('div.file-row', null,
      h('div.file-text', null, h('span.file-name', null, f.name.replace(/\.path\.json$|\.csv$/, '')), h('span.file-meta', null, [fmtWhen(f.modified), fmtSize(f.size || 0)].filter(Boolean).join(' · '))),
      h('div.btn-row', null, buttons(f.name)))));
  }

  function renderFiles(body) {
    const f = R.files || { paths: [], logs: [], robot: false, follower: false };
    const rel = pathFileRel(fileSafeName(S.doc.name));
    const exists = f.paths.some((p) => 'paths/' + p.name === rel);
    body.append(
      h('div.sect', null,
        labelBtn('upload', R.busy === 'send' ? 'Sending…' : 'Send this path to the robot', sendPath, { cls: '.primary.block' + (R.busy === 'send' ? '.working.unknown' : ''), disabled: R.busy }),
        h('p.muted.small', null, (exists ? 'Replaces ' : 'Saves it as ') + rel + '. Run it with “Follow a path file” in the tuning menu, or load it in your own OpMode.')),
      h('div.sect', null,
        h('div.sect-head', null, h('h3', null, 'Paths on the robot'), iconBtn('refresh', 'Refresh the lists', refreshFiles, { cls: '.sm' })),
        fileRows(f.paths, 'paths', (name) => [
          h('button.small', { type: 'button', disabled: R.busy, onclick: () => loadPath(name) }, 'Load'),
          holdBtn('trash', 'Delete ' + name + ' from the robot', () => deletePath(name), { cls: '.sm.danger', disabled: R.busy })],
        'No path files on the robot yet.')),
      h('div.sect', null,
        h('h3', null, 'Tuning results'),
        h('div.file-row', null,
          h('div.file-text', null, h('span', null, 'Robot profile'), h('span.file-meta', null, f.robot ? 'robot.json' : 'No robot.json yet. “Characterize robot” makes it.')),
          h('div.btn-row', null, h('button.small', { type: 'button', disabled: R.busy || !f.robot, onclick: getProfile }, 'Get robot profile'))),
        h('div.file-row', null,
          h('div.file-text', null, h('span', null, 'Follower gains'), h('span.file-meta', null, f.follower ? 'follower.json' : 'No follower.json yet. “Tune PD gains” makes it.')),
          h('div.btn-row', null,
            h('button.small', { type: 'button', disabled: R.busy || !f.follower, onclick: getGains }, 'Get gains'),
            h('button.small', { type: 'button', disabled: R.busy, onclick: sendGains }, 'Send gains')))),
      h('div.sect', null,
        h('h3', null, 'Logs'),
        fileRows(f.logs, 'logs', (name) => [h('button.small', { type: 'button', disabled: R.busy, onclick: () => replayLog(name) }, 'Replay')],
          'No logs yet. Turn logging on in “Follow a path file” (X) and run a path.')));
  }

  const idleNotice = () => notice('info', 'No OpMode is running.',
    'Start “Treadline Tuning” on the Driver Station (INIT, then START). The Driver Station still starts and stops OpModes; this panel is its screen and buttons. Sending and fetching files works without it.');

  function renderLive(body) {
    if (!R.fresh) { body.append(h('div.sect', null, idleNotice())); return; }
    live.pose = h('div.stats');
    live.traceInfo = h('span.muted.small');
    live.chart = h('canvas.live-chart', { 'aria-label': 'Live chart: wheel powers and speed from the robot' });
    body.append(
      h('div.sect', null,
        h('div.live-line', null, h('i.dot.live'), h('span', null, R.state.opMode || 'OpMode'), h('span.chip', null, SCREEN[R.state.screen] || R.state.screen || '')),
        live.pose,
        h('label.check', null, h('input', { type: 'checkbox', checked: S.ui.liveOnField, dataset: { k: 'liveon' }, onchange: (e) => setUi({ liveOnField: e.target.checked }) }),
          h('span', null, 'Draw the robot on the field (green), with the path it is following'))),
      h('div.sect', null,
        h('div.sect-head', null, h('h3', null, 'Live trace'), live.traceInfo),
        live.chart,
        h('div.legend', null, h('span', null, h('i', { style: { background: 'var(--series-left)' } }), 'left power'), h('span', null, h('i', { style: { background: 'var(--series-right)' } }), 'right power'),
          h('span', null, h('i', { style: { background: 'var(--fg)' } }), 'speed (in/s)'))));
  }

  function renderTuning(body) {
    if (!R.fresh) { body.append(h('div.sect', null, idleNotice())); return; }
    const st = R.state;
    const offer = [];
    if (R.offer.robot) offer.push(labelBtn('download', 'Use the new robot profile', getProfile, { cls: '.primary.block', disabled: R.busy }));
    if (R.offer.follower) offer.push(labelBtn('download', 'Use the new gains', getGains, { cls: (R.offer.robot ? '' : '.primary') + '.block', disabled: R.busy }));
    live.lines = h('pre.ds', { 'aria-label': 'Driver Station telemetry' });
    const pads = BUTTONS.filter((b) => st.buttons && typeof st.buttons[b] === 'string');
    body.append(...[
      offer.length ? h('div.sect', null, notice('good', 'New tuning results are on the robot.', 'Pull them in so the simulation matches what was just measured.'), offer) : null,
      h('div.sect', null,
        h('div.live-line', null, h('i.dot.live'), h('span', null, st.title || st.opMode || 'Tuning'), h('span.chip', null, SCREEN[st.screen] || st.screen || '')),
        st.screen === 'menu' && Array.isArray(st.menu) && st.menu.length ? h('div.tune-menu', { role: 'group', 'aria-label': 'Tuning menu' }, st.menu.map((label, i) =>
          h('button.tune-item' + (i === st.selected ? '.sel' : ''), { type: 'button', dataset: { k: 'tm' + i }, onclick: () => pick(i) }, h('span.tune-n', null, String(i + 1)), h('span', null, String(label)), icon('chevronRight', 16)))) : null),
      h('div.sect', null, h('h3', null, 'Driver Station'), live.lines),
      pads.length ? h('div.sect', null, h('h3', null, 'Gamepad'),
        h('div.pads', null, pads.map((b) => h('button.pad', { type: 'button', dataset: { k: 'pad' + b }, 'aria-label': PAD_NAME[b] + ': ' + st.buttons[b], onclick: () => press(b) },
          h('span.pad-glyph.' + b, { 'aria-hidden': 'true' }, PAD[b]), h('span', null, String(st.buttons[b])))))) : null,
    ].filter(Boolean));
  }

  /** Update the parts that change every poll without rebuilding the panel. */
  function patch() {
    if (!panelOpen() || !R.client) return;
    const st = R.state || {};
    if (live.lines && live.lines.isConnected) {
      const text = Array.isArray(st.lines) ? st.lines.join('\n') : '';
      if (live.lines.textContent !== text) live.lines.textContent = text;
    }
    if (live.pose && live.pose.isConnected) {
      const p = st.pose || {};
      clear(live.pose).append(
        h('div', null, h('b', null, fmtNum(p.x, 1)), h('span', null, 'x (in)')),
        h('div', null, h('b', null, fmtNum(p.y, 1)), h('span', null, 'y (in)')),
        h('div', null, h('b', null, fmtNum(p.heading, 1) + '°'), h('span', null, 'heading')));
    }
    if (live.traceInfo && live.traceInfo.isConnected) {
      const t = R.client.trace.t;
      live.traceInfo.textContent = t.length ? t.length + ' samples, ' + ((t[t.length - 1] - t[0]) / 1000).toFixed(1) + ' s' : 'waiting for a run';
    }
    if (live.chart && live.chart.isConnected) drawChart(live.chart, R.client.trace);
  }

  function drawChart(cv, tr) {
    const T = theme(), r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (r.width < 10) return;
    const W = r.width, H = r.height;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const n = tr.t.length, padL = 40, padR = 8, gap = 14;
    const ph = (H - gap - 4) / 2;
    const tEnd = n ? tr.t[n - 1] : CHART_WINDOW_MS, t0 = Math.max(n ? tr.t[0] : 0, tEnd - CHART_WINDOW_MS), span = Math.max(1000, tEnd - t0);
    let from = 0;
    while (from < n - 1 && tr.t[from] < t0) from++;
    let vmax = 10;
    for (let i = from; i < n; i++) if (tr.speed[i] > vmax) vmax = tr.speed[i];
    vmax = Math.ceil(vmax / 10) * 10;
    const plots = [{ y: 2, lo: -1, hi: 1, series: [['left', T.left], ['right', T.right]] }, { y: 2 + ph + gap, lo: 0, hi: vmax, series: [['speed', T.chalk]] }];
    c.font = '12px ' + T.mono; c.textAlign = 'right'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (const pl of plots) {
      const yOf = (v) => pl.y + ph - ((Math.max(pl.lo, Math.min(pl.hi, v)) - pl.lo) / (pl.hi - pl.lo)) * ph;
      c.strokeStyle = T.tile; c.lineWidth = 1; c.beginPath();
      c.moveTo(padL + 0.5, pl.y); c.lineTo(padL + 0.5, pl.y + ph);
      const yz = Math.round(yOf(0)) + 0.5; c.moveTo(padL, yz); c.lineTo(W - padR, yz);
      c.stroke();
      c.fillStyle = T.chalk2;
      c.fillText(String(pl.hi), padL - 6, pl.y + 7); c.fillText(String(pl.lo), padL - 6, pl.y + ph - 7);
      for (const [key, color] of pl.series) {
        c.beginPath();
        let pen = false;
        for (let i = from; i < n; i++) {
          const v = tr[key][i];
          if (!isFinite(v)) { pen = false; continue; }
          const x = padL + ((tr.t[i] - t0) / span) * (W - padL - padR), y = yOf(v);
          if (pen) c.lineTo(x, y); else { c.moveTo(x, y); pen = true; }
        }
        c.strokeStyle = color; c.lineWidth = 1.5; c.stroke();
      }
    }
  }

  function render(body) {
    for (const k of Object.keys(live)) delete live[k];
    const connected = R.status === 'on' || R.status === 'lost';
    const addr = h('input.txt', { type: 'text', value: R.address, spellcheck: false, inputMode: 'url', autocomplete: 'off', disabled: connected || R.status === 'connecting', dataset: { k: 'raddr' }, 'aria-label': 'Robot address', placeholder: 'http://192.168.43.1:8080' });
    addr.addEventListener('input', () => { R.address = addr.value; });
    addr.addEventListener('keydown', (e) => { if (e.key === 'Enter') connect(); e.stopPropagation(); });
    const statusLine = R.status === 'connecting' ? h('span.conn', null, h('i.dot.connecting'), 'Connecting…')
      : R.found ? h('span.conn', null, h('i.dot.found'), 'This page came from your robot.') : null;
    if (connected) {
      // Once connected the address is settled: one quiet line, then the three sections.
      body.append(...[
        h('div.sect.tight', null,
          h('div.row.between', null,
            h('span.conn', null, h('i.dot.' + (R.status === 'lost' ? 'error' : R.fresh ? 'live' : 'idle')),
              h('span', null, R.status === 'lost' ? 'Connection lost. Retrying… ' : 'Connected to ' + (R.info && R.info.dev ? 'the dev robot at ' : ''), h('span.mono', null, R.client.address.replace(/^https?:\/\//, '')))),
            h('button.small', { type: 'button', dataset: { k: 'rconn' }, onclick: () => disconnect() }, 'Disconnect')),
          R.error ? notice('error', R.error.title, R.error.hint) : null,
          segmented('rtab', R.tab, [['files', 'Files'], ['live', 'Live'], ['tuning', 'Tuning']], (v) => { R.tab = v; changed(); }, 'Robot panel section')),
      ]);
    } else {
      body.append(h('div.sect', null,
        h('p.muted', null, 'Join this computer to the robot’s Wi-Fi, then connect to send paths, fetch tuning results and logs, and run the tuning menu from here.'),
        h('label.field', null, h('span.field-label', null, 'Robot address'), addr),
        h('div.row.between', null,
          R.status === 'connecting'
            ? h('button', { type: 'button', dataset: { k: 'rconn' }, onclick: () => disconnect() }, 'Cancel')
            : h('button.primary', { type: 'button', dataset: { k: 'rconn' }, onclick: connect }, 'Connect'),
          statusLine),
        R.error ? notice('error', R.error.title, R.error.hint)
          : blockedByHttps(normalizeAddress(R.address), location.protocol) ? notice('info', 'This page cannot reach a robot from here.', HTTPS_HINT) : null));
    }
    if (!connected) return;
    if (R.tab === 'files') renderFiles(body);
    else if (R.tab === 'live') renderLive(body);
    else renderTuning(body);
    setTimeout(patch, 0);
  }

  /** For the top bar: which dot to show and what to say about it. */
  function status() {
    const addr = R.client ? R.client.address : '';
    if (R.status === 'on') return R.fresh ? { dot: 'live', tip: 'Connected to ' + addr + '. ' + ((R.state && R.state.opMode) || 'An OpMode') + ' is running.' }
      : { dot: 'idle', tip: 'Connected to ' + addr + '. No OpMode is running.' };
    if (R.status === 'lost') return { dot: 'error', tip: 'Lost the connection to ' + addr + '. Retrying.' };
    if (R.status === 'connecting') return { dot: 'connecting', tip: 'Connecting to the robot…' };
    if (R.found) return { dot: 'found', tip: 'This page came from your robot. Click to connect.' };
    return { dot: 'off', tip: 'Not connected. Click to connect to your robot.' };
  }

  /** Called once at startup. Only a page served by the robot itself looks for the robot unasked, and only once. */
  function start() {
    if (!servedByRobot(location)) return;
    let c;
    try { c = createRemote(location.origin); } catch (e) { return; }
    c.info().then(() => { if (R.status === 'off') { R.found = true; changed(); } }, () => { /* not a robot after all */ });
  }

  return { view: { title: 'Robot', render }, status, start, connect, disconnect, state: R };
}
