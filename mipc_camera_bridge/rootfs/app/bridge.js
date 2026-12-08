// MIPC IP Camera Bridge
// Logs into MIPC-firmware cameras (proprietary /ccm/ protocol), serves a live
// H.264 MPEG-TS stream + JPEG snapshots, and exposes pan/tilt, night vision,
// image and motion-sensitivity controls over a simple HTTP API.
const http = require('http');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { URL } = require('url');
const { MipcClient } = require('./lib/mipc.js');
const { FrameSource } = require('./lib/streamer.js');
const { startMqtt, clearMqtt } = require('./lib/mqtt_discovery.js');

const VERSION = '1.2.0';
// Last camera we connected to, kept in the add-on's persistent /data folder so a
// restart reconnects straight away (and /info can report it while it is offline).
const SAVED_FILE = process.env.SAVED_CAMERA_FILE || '/data/camera.json';

const CFG = {
  host: (process.env.CAM_HOST || '').trim(),       // empty => auto-discover
  user: process.env.CAM_USER || 'admin',
  pass: process.env.CAM_PASS || '',
  profile: process.env.CAM_PROFILE || 'p0',
  fps: parseInt(process.env.STREAM_FPS || '6', 10),
  ptzSteps: parseInt(process.env.PTZ_STEPS || '4', 10),
  ptzSpeed: parseInt(process.env.PTZ_SPEED || '1', 10),
  httpPort: parseInt(process.env.HTTP_PORT || '8099', 10),
  ffmpeg: process.env.FFMPEG_BIN || 'ffmpeg',
  mqttUrl: (process.env.MQTT_URL || '').trim(),       // e.g. mqtt://core-mosquitto:1883
  mqttUser: process.env.MQTT_USER || '',
  mqttPass: process.env.MQTT_PASS || '',
  mqttSnapMs: parseInt(process.env.MQTT_SNAPSHOT_MS || '2000', 10),
  mqttDiscovery: (process.env.MQTT_DISCOVERY || 'true') !== 'false',
  retryMs: parseInt(process.env.RETRY_MS || '60000', 10),
};
const log = (...a) => console.log(new Date().toISOString(), ...a);

// --- Discovery: scan local /24 subnets for MIPC cameras (unauthenticated info probe) ---
function localSubnets() {
  const subs = [];
  const nets = os.networkInterfaces();
  for (const name in nets) for (const ni of nets[name]) {
    // Only real LAN IPv4 interfaces: skip loopback and 169.254.x link-local.
    if (ni.family === 'IPv4' && !ni.internal && !ni.address.startsWith('169.254.')) {
      subs.push(ni.address.split('.').slice(0, 3).join('.'));
    }
  }
  return [...new Set(subs)];
}
function probeCamera(ip) {
  return new Promise(resolve => {
    const req = http.get({ host: ip, port: 80, path: '/ccm/ccm_info_get.js?hfrom_handle=1', timeout: 1200 }, r => {
      let d = ''; r.on('data', c => (d += c.length > 4096 ? '' : c)); r.on('end', () => {
        if (/ccm_info_get_ack/.test(d) && /\btype:"IPC"/.test(d)) {
          resolve({ ip, sn: (d.match(/\bsn:"([^"]*)"/) || [])[1] || '', nick: (d.match(/\bnick:"([^"]*)"/) || [])[1] || '' });
        } else resolve(null);
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
async function scanSubnet(sub) {
  const found = [];
  for (let start = 1; start <= 254; start += 64) {
    const batch = [];
    for (let i = start; i < start + 64 && i <= 254; i++) batch.push(probeCamera(sub + '.' + i));
    for (const r of await Promise.all(batch)) if (r) found.push(r);
  }
  return found;
}
async function discover() {
  const subs = localSubnets();
  log('scanning for cameras on', subs.map(s => s + '.0/24').join(', ') || '(no LAN interfaces)');
  // Scan every LAN subnet in parallel so an empty/dead one never blocks.
  const results = await Promise.all(subs.map(scanSubnet));
  return [].concat(...results);
}

// --- ffmpeg: H.264 (Annex-B) stdin -> MPEG-TS stdout, fanned out to all /stream.ts clients ---
const tsClients = new Set();
let ff = null;
function startFfmpeg() {
  ff = spawn(CFG.ffmpeg, [
    '-hide_banner', '-loglevel', 'error',
    '-fflags', '+genpts', '-f', 'h264', '-r', String(CFG.fps), '-i', 'pipe:0',
    '-c:v', 'copy', '-f', 'mpegts', '-muxdelay', '0', 'pipe:1',
  ], { stdio: ['pipe', 'pipe', 'inherit'] });
  ff.stdin.on('error', () => {});
  ff.stdout.on('data', chunk => { for (const res of tsClients) { try { res.write(chunk); } catch {} } });
  ff.on('exit', c => { log('ffmpeg exited', c, '- restart 1s'); ff = null; setTimeout(startFfmpeg, 1000); });
}
function feed(h264) { if (ff && ff.stdin.writable) { try { ff.stdin.write(h264); } catch {} } }

function frameToJpeg(h264) {
  return new Promise((resolve, reject) => {
    const p = spawn(CFG.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'h264', '-i', 'pipe:0', '-frames:v', '1', '-f', 'mjpeg', 'pipe:1']);
    const out = []; p.stdout.on('data', d => out.push(d));
    p.on('error', reject);
    p.on('exit', () => { const b = Buffer.concat(out); b.length > 3 ? resolve(b) : reject(new Error('jpeg fail')); });
    p.stdin.on('error', () => {}); p.stdin.end(h264);
  });
}

async function resolveSn(host) {
  const c = new MipcClient({ host, user: CFG.user, password: CFG.pass });
  await c.login();
  const info = await c.call('ccm_dev_info_get', {});
  if (!(info && info.data && info.data.sn)) throw new Error('login ok but could not read device serial');
  return info.data.sn;
}

function loadSaved() {
  try { return JSON.parse(fs.readFileSync(SAVED_FILE, 'utf8')) || {}; } catch { return {}; }
}
function saveCamera(c) {
  try { fs.writeFileSync(SAVED_FILE, JSON.stringify(c)); } catch (e) { log('could not save camera info:', e.message); }
}

// Connection state, reported by /info. status: starting | searching | connecting | online
const cam = { status: 'starting', host: '', sn: '', nick: '', error: '', src: null, ctrl: null, ctrlReady: null };
let saved = loadSaved();
if (saved.sn) { cam.sn = saved.sn; cam.nick = saved.nick || ''; }

async function withCtrl(fn) {
  if (cam.status !== 'online') { const e = new Error('camera not connected'); e.offline = true; throw e; }
  if (!(await cam.ctrlReady)) {
    cam.ctrlReady = cam.ctrl.login().then(() => true).catch(() => false);
    if (!(await cam.ctrlReady)) throw new Error('camera login failed');
  }
  try { return await fn(); } catch (e) { cam.ctrlReady = cam.ctrl.login().then(() => true).catch(() => false); throw e; }
}

// Last known value of every setting; the camera sometimes answers with a partial config.
let lastState = {};
async function readState() {
  const [img, misc, alert] = await withCtrl(() => Promise.all([cam.ctrl.getImaging(), cam.ctrl.getMisc(), cam.ctrl.getAlert()]));
  const conf = (img && img.conf) || {};
  const fresh = {
    night_vision: conf.mode, brightness: conf.brightness, contrast: conf.contrast,
    color_saturation: conf.color_saturation, sharpness: conf.sharpness,
    flip: ((misc && misc.info) || {}).flip, motion_level: (alert || {}).motion_level,
    motion_level_night: (alert || {}).motion_level_night,
  };
  for (const k of Object.keys(fresh)) if (fresh[k] === undefined) delete fresh[k];
  lastState = Object.assign({}, lastState, fresh);
  return Object.assign({}, lastState, { frames: cam.src ? cam.src.frameCount : 0 });
}

// Find the camera: configured IP, else the last one we used, else scan the LAN.
async function locateCamera() {
  if (CFG.host) return { ip: CFG.host, nick: '' };
  if (saved.host) {
    const p = await probeCamera(saved.host);
    if (p) { log('found the saved camera at', saved.host); return p; }
  }
  cam.status = 'searching';
  const found = await discover();
  if (!found.length) return null;
  if (found.length > 1) log('found', found.length, 'cameras:', found.map(f => f.ip).join(', ') + ' - using the first. Set a specific IP to choose.');
  return found[0];
}

async function connectCamera() {
  for (;;) {
    try {
      const where = await locateCamera();
      if (!where) throw new Error('no MIPC camera found on the network (is it powered and on Wi-Fi?). Set the camera IP in the add-on options if it is on another subnet.');
      cam.status = 'connecting'; cam.host = where.ip;
      const sn = await resolveSn(where.ip);
      const probe = where.nick ? where : await probeCamera(where.ip).catch(() => null);
      cam.sn = sn; cam.nick = (probe && probe.nick) || cam.nick || '';
      saved = { host: where.ip, sn, nick: cam.nick }; saveCamera(saved);
      return;
    } catch (e) {
      cam.status = 'searching'; cam.error = e.message;
      log('camera not available:', e.message, '- retrying in', Math.round(CFG.retryMs / 1000) + 's');
      await new Promise(r => setTimeout(r, CFG.retryMs));
    }
  }
}

function startHttp() {
  const needCam = (res) => {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'camera not connected', status: cam.status }));
  };
  http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try {
      if (u.pathname === '/healthz') { res.end('ok status=' + cam.status + ' frames=' + (cam.src ? cam.src.frameCount : 0)); return; }
      if (u.pathname === '/info') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          version: VERSION, status: cam.status, error: cam.status === 'online' ? '' : cam.error,
          host: cam.host || saved.host || '', sn: cam.sn, nick: cam.nick,
          profile: CFG.profile, fps: CFG.fps, mqtt_discovery: CFG.mqttDiscovery && !!CFG.mqttUrl,
        })); return;
      }
      if (cam.status !== 'online') { needCam(res); return; }
      const { src, ctrl } = cam;
      if (u.pathname === '/stream.ts') {
        res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store', 'Connection': 'keep-alive' });
        tsClients.add(res); req.on('close', () => tsClients.delete(res)); return;
      }
      if (u.pathname === '/snapshot.jpg') {
        if (!src.lastFrame) { res.writeHead(503); res.end('no frame yet'); return; }
        const jpg = await frameToJpeg(src.lastFrame);
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }); res.end(jpg); return;
      }
      if (u.pathname === '/ptz') {
        const dir = (u.searchParams.get('dir') || '').toLowerCase();
        const steps = parseInt(u.searchParams.get('steps') || CFG.ptzSteps, 10);
        const map = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };
        if (!map[dir]) { res.writeHead(400); res.end('dir must be left|right|up|down'); return; }
        const [x, y] = map[dir];
        await withCtrl(async () => { for (let i = 0; i < steps; i++) { await ctrl.ptz(x, y, CFG.ptzSpeed); await new Promise(r => setTimeout(r, 120)); } });
        res.end('moved ' + dir + ' x' + steps); return;
      }
      if (u.pathname === '/nightvision') {
        const mode = (u.searchParams.get('mode') || '').toLowerCase();
        if (!['day', 'night', 'auto'].includes(mode)) { res.writeHead(400); res.end('mode must be day|night|auto'); return; }
        await withCtrl(() => ctrl.setImaging({ mode })); res.end('nightvision=' + mode); return;
      }
      if (u.pathname === '/image') {
        const patch = {};
        for (const k of ['brightness', 'contrast', 'color_saturation', 'sharpness']) { const v = u.searchParams.get(k); if (v != null) patch[k] = parseInt(v, 10); }
        if (!Object.keys(patch).length) { res.writeHead(400); res.end('no image params'); return; }
        res.end(JSON.stringify(await withCtrl(() => ctrl.setImaging(patch)))); return;
      }
      if (u.pathname === '/flip') {
        const on = u.searchParams.get('on') === '1' ? 1 : 0;
        await withCtrl(() => ctrl.setMisc({ flip: on })); res.end('flip=' + on); return;
      }
      if (u.pathname === '/motion') {
        const patch = {};
        const l = u.searchParams.get('level'); if (l != null) patch.motion_level = parseInt(l, 10);
        const n = u.searchParams.get('night'); if (n != null) patch.motion_level_night = parseInt(n, 10);
        if (!Object.keys(patch).length) { res.writeHead(400); res.end('no motion params'); return; }
        res.end(JSON.stringify(await withCtrl(() => ctrl.setAlert(patch)))); return;
      }
      if (u.pathname === '/reboot') { await withCtrl(() => ctrl.reboot()); res.end('rebooting'); return; }
      if (u.pathname === '/state') {
        const st = await readState();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(st)); return;
      }
      res.writeHead(404); res.end('not found');
    } catch (e) {
      if (e.offline) { needCam(res); return; }
      res.writeHead(500); res.end('err: ' + e.message);
    }
  }).listen(CFG.httpPort, () => log('bridge on :' + CFG.httpPort + '  stream=/stream.ts  snapshot=/snapshot.jpg  info=/info'));
}

async function main() {
  if (!CFG.pass) { log('ERROR: camera password not set'); process.exit(1); }

  // Serve the API right away so Home Assistant can see the bridge even while the camera is offline.
  startHttp();
  await connectCamera();
  log('camera', cam.host, 'ready. profile', CFG.profile, 'fps', CFG.fps, '- TIP: give it a DHCP reservation so the IP never changes.');
  startFfmpeg();

  cam.src = new FrameSource({ host: cam.host, user: CFG.user, password: CFG.pass, sn: cam.sn, profile: CFG.profile });
  cam.ctrl = new MipcClient({ host: cam.host, user: CFG.user, password: CFG.pass, sn: cam.sn });
  cam.ctrlReady = cam.ctrl.login().then(() => true).catch(() => false);
  cam.status = 'online'; cam.error = '';

  cam.src.start(feed);
  setInterval(() => log('frames', cam.src.frameCount, 'tsClients', tsClients.size, 'errs', cam.src.errCount), 60000);

  if (!CFG.mqttUrl) {
    log('MQTT not configured - using the HTTP API only (the MIPC Camera integration or your own YAML).');
  } else if (!CFG.mqttDiscovery) {
    // Remove any device an earlier version created over MQTT, so it is not duplicated
    // by the MIPC Camera integration.
    clearMqtt({ url: CFG.mqttUrl, username: CFG.mqttUser, password: CFG.mqttPass, sn: cam.sn, log });
  } else {
    try {
      startMqtt({
        url: CFG.mqttUrl, username: CFG.mqttUser, password: CFG.mqttPass, version: VERSION,
        sn: cam.sn, nick: cam.nick || 'MIPC Camera', ctrl: cam.ctrl, src: cam.src, frameToJpeg, snapshotMs: CFG.mqttSnapMs,
        ptzSteps: CFG.ptzSteps, ptzSpeed: CFG.ptzSpeed, log,
      });
      log('MQTT discovery enabled ->', CFG.mqttUrl);
    } catch (e) { log('MQTT setup failed:', e.message); }
  }
}
main().catch(e => { log('FATAL', e.message); process.exit(1); });
