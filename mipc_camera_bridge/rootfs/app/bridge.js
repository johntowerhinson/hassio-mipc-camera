// MIPC IP Camera Bridge
// Logs into MIPC-firmware cameras (proprietary /ccm/ protocol), serves a live
// H.264 MPEG-TS stream + JPEG snapshots, and exposes pan/tilt, night vision,
// image and motion-sensitivity controls over a simple HTTP API.
const http = require('http');
const os = require('os');
const { spawn } = require('child_process');
const { URL } = require('url');
const { MipcClient } = require('./lib/mipc.js');
const { FrameSource } = require('./lib/streamer.js');
const { startMqtt } = require('./lib/mqtt_discovery.js');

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

async function main() {
  if (!CFG.pass) { log('ERROR: camera password not set'); process.exit(1); }

  if (!CFG.host) {
    const found = await discover();
    if (!found.length) { log('ERROR: no MIPC camera found on the network. Set the camera IP in the add-on options.'); process.exit(1); }
    if (found.length > 1) log('found', found.length, 'cameras:', found.map(f => f.ip).join(', ') + ' - using the first. Set a specific IP to choose.');
    CFG.host = found[0].ip;
    log('discovered camera at', CFG.host, found[0].nick ? '(' + found[0].nick + ')' : '');
  }

  const sn = await resolveSn(CFG.host);
  log('camera', CFG.host, 'ready. profile', CFG.profile, 'fps', CFG.fps, '- TIP: give it a DHCP reservation so the IP never changes.');
  startFfmpeg();

  const src = new FrameSource({ host: CFG.host, user: CFG.user, password: CFG.pass, sn, profile: CFG.profile });
  const ctrl = new MipcClient({ host: CFG.host, user: CFG.user, password: CFG.pass, sn });
  let ctrlReady = ctrl.login().then(() => true).catch(() => false);
  async function withCtrl(fn) {
    if (!(await ctrlReady)) { ctrlReady = ctrl.login().then(() => true).catch(() => false); if (!(await ctrlReady)) throw new Error('camera login failed'); }
    try { return await fn(); } catch (e) { ctrlReady = ctrl.login().then(() => true).catch(() => false); throw e; }
  }

  src.start(feed);
  setInterval(() => log('frames', src.frameCount, 'tsClients', tsClients.size, 'errs', src.errCount), 60000);

  // MQTT discovery -> Home Assistant device with camera + control entities
  if (CFG.mqttUrl) {
    try {
      const probe = await probeCamera(CFG.host).catch(() => null);
      startMqtt({
        url: CFG.mqttUrl, username: CFG.mqttUser, password: CFG.mqttPass,
        sn, nick: (probe && probe.nick) || 'MIPC Camera', ctrl, src, frameToJpeg, snapshotMs: CFG.mqttSnapMs,
        ptzSteps: CFG.ptzSteps, ptzSpeed: CFG.ptzSpeed, log,
      });
      log('MQTT discovery enabled ->', CFG.mqttUrl);
    } catch (e) { log('MQTT setup failed:', e.message); }
  } else {
    log('MQTT not configured - control entities disabled (stream + HTTP API still available).');
  }

  http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try {
      if (u.pathname === '/healthz') { res.end('ok frames=' + src.frameCount); return; }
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
        const [img, misc, alert] = await withCtrl(() => Promise.all([ctrl.getImaging(), ctrl.getMisc(), ctrl.getAlert()]));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          night_vision: img.conf.mode, brightness: img.conf.brightness, contrast: img.conf.contrast,
          color_saturation: img.conf.color_saturation, sharpness: img.conf.sharpness,
          flip: (misc.info || {}).flip, motion_level: alert.motion_level, motion_level_night: alert.motion_level_night,
          frames: src.frameCount,
        })); return;
      }
      res.writeHead(404); res.end('not found');
    } catch (e) { res.writeHead(500); res.end('err: ' + e.message); }
  }).listen(CFG.httpPort, () => log('bridge on :' + CFG.httpPort + '  stream=/stream.ts  snapshot=/snapshot.jpg'));
}
main().catch(e => { log('FATAL', e.message); process.exit(1); });
