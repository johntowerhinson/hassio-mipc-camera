// MIPC camera client: Diffie-Hellman login + authenticated /ccm/ requests.
// Crypto lifted verbatim from the camera's own firmware JS (codec.js, md5ex.js).
const http = require('http');
const crypto = require('crypto');
const codec = require('./codec.js');
const md5ex = require('./md5ex.js');

const PRIME = 791658605174853458830696113306796803n;
const G = 5n;

function powmod(base, exp, mod) {
  base %= mod; let r = 1n;
  while (exp > 0n) { if (exp & 1n) r = (r * base) % mod; base = (base * base) % mod; exp >>= 1n; }
  return r;
}
function md5buf(buf) { return crypto.createHash('md5').update(buf).digest(); }

// f(a,b): CryptoJS.DES.encrypt(MD5(password), key=MD5(share_key), iv=0, NoPadding).ciphertext.hex()
function desPass(passMd5Buf /*16 bytes*/, shareKeyStr) {
  const key = md5buf(Buffer.from(shareKeyStr, 'utf8')).slice(0, 8); // DES uses 8 bytes
  const c = crypto.createCipheriv('des-cbc', key, Buffer.alloc(8));
  c.setAutoPadding(false);
  return Buffer.concat([c.update(passMd5Buf), c.final()]).toString('hex');
}

let HANDLE = Math.floor(Math.random() * 900000) + 100000;
function nextHandle() { return (HANDLE++) & 0xffffff; }

function parseMessage(body) {
  const i = body.indexOf('('), j = body.lastIndexOf(')');
  const inner = (i >= 0 && j > i) ? body.slice(i + 1, j) : body;
  return Function('return (' + inner + ')')();
}

class MipcClient {
  constructor(opts) {
    this.host = opts.host; this.port = opts.port || 80;
    this.user = opts.user || 'admin'; this.password = opts.password || '';
    this.sn = opts.sn; // device serial, filled after info if not given
    this.s = { tid: 0, lid: 0, sid: 0, seq: 0, share_key: '' };
    this.priv = 0n;
  }
  _get(path) {
    return new Promise((resolve, reject) => {
      const req = http.get({ host: this.host, port: this.port, path, timeout: 8000 }, res => {
        let d = ''; res.setEncoding('utf8');
        res.on('data', c => d += c); res.on('end', () => resolve(d));
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(new Error('timeout')); });
    });
  }
  _url(cmd, data, srv) {
    const q = 'hfrom_handle=' + nextHandle() + '&' + codec.obj_2_url(data, '&');
    return (srv || '/ccm/') + cmd + '.js?' + q;
  }
  createNid()      { this.s.seq++; return codec.nid(this.s.seq, '0x' + this.s.sid.toString(16), this.s.share_key, 0, null, null, md5ex, 'hex'); }
  createNidBaseLid(){ this.s.seq++; return codec.nid(this.s.seq, '0x' + this.s.lid.toString(16), this.s.share_key, 2, null, null, md5ex, 'hex'); }

  async dh() {
    this.priv = BigInt('0x' + crypto.randomBytes(8).toString('hex')) | 1n;
    const pub = powmod(G, this.priv, PRIME).toString();
    const body = await this._get(this._url('cacs_dh_req', {
      bnum_prime: PRIME.toString(), root_num: G.toString(), key_a2b: pub, tid: this.s.tid
    }));
    const m = parseMessage(body);
    if (!m || !m.data) throw new Error('dh: bad response: ' + body.slice(0, 200));
    if (m.data.result !== '' && m.data.result !== undefined && m.data.result !== 'ok' && !m.data.key_b2a)
      throw new Error('dh result=' + m.data.result);
    const keyB2A = BigInt(m.data.key_b2a);
    this.s.share_key = powmod(keyB2A, this.priv, PRIME).toString();
    this.s.tid = m.data.tid; this.s.lid = parseInt(m.data.lid, 16) || parseInt(m.data.lid) || 0;
    return m.data;
  }
  _getBuf(path) {
    return new Promise((resolve, reject) => {
      const req = http.get({ host: this.host, port: this.port, path, timeout: 8000 }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', buf: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('timeout')));
    });
  }
  _authData(extra) { return Object.assign({ sess: { nid: this.createNid(), sn: this.sn } }, extra || {}); }
  // Authenticated .js command -> parsed message object
  async call(cmd, extra) {
    const body = await this._get(this._url(cmd, this._authData(extra)));
    return parseMessage(body);
  }
  // Authenticated binary fetch (e.g. ccm_pic_get.jpg) -> {status,type,buf}
  async getBinary(cmd, ext, extra) {
    const q = 'hfrom_handle=' + nextHandle() + '&' + codec.obj_2_url(this._authData(extra), '&');
    return this._getBuf('/ccm/' + cmd + '.' + ext + '?' + q);
  }
  // Two-step snapshot: ccm_snapshot -> per-snapshot token -> ccm_pic_get.jpg (session + dtoken)
  async snapshot(profile) {
    const m = await this.call('ccm_snapshot', { token: profile || 'p0' });
    const tok = m && m.data && m.data.token;
    if (!tok) throw new Error('snapshot: no token (' + JSON.stringify(m && m.data) + ')');
    const r = await this.getBinary('ccm_pic_get', 'jpg', { token: tok });
    if (!(r.buf.length > 3 && r.buf[0] === 0xFF && r.buf[1] === 0xD8))
      throw new Error('snapshot: not JPEG (status ' + r.status + '): ' + r.buf.slice(0, 160).toString('utf8').replace(/\s+/g, ' '));
    return r.buf;
  }
  // Relative pan/tilt move. x>0 right, x<0 left, y>0 up(or down), magnitude ~ step size.
  async ptz(x, y, speed) {
    const sp = speed == null ? 1 : speed;
    return this.call('ccm_ptz_ctl', {
      token: 'p0',
      trans: { pan_tilt: { x, y, space: '' }, _deprecated_zoom: { x: 0, space: '' } },
      speed: { pan_tilt: { x: sp, y: sp, space: '' }, _deprecated_zoom: { x: 0, space: '' } }
    });
  }
  // --- Imaging (night vision, brightness, etc.) via ccm_img_set on source token vs0 ---
  async getImaging() {
    const m = await this.call('ccm_video_srcs_get', {});
    const vss = m && m.data && m.data.vss && m.data.vss[0];
    return { token: (vss && vss.token) || 'vs0', conf: (vss && vss.extension && vss.extension.conf) || {} };
  }
  async setImaging(patch) {
    const cur = await this.getImaging();
    const conf = Object.assign({ mode: 'day', light_mode: '', brightness: 50, color_saturation: 70, contrast: 60, sharpness: 6 }, cur.conf, patch);
    const m = await this.call('ccm_img_set', { token: cur.token, conf });
    if (m && m.data && m.data.ret && m.data.ret.code) throw new Error('img_set ' + m.data.ret.code + '/' + m.data.ret.sub);
    return conf;
  }
  // --- Misc (flip, power freq) ---
  async getMisc() { const m = await this.call('ccm_misc_get', {}); return (m && m.data) || {}; }
  async setMisc(patch) {
    const cur = await this.getMisc();
    const info = Object.assign({ flip: 0, power_freq: 1 }, cur.info || {}, patch);
    const m = await this.call('ccm_misc_set', { info });
    if (m && m.data && m.data.ret && m.data.ret.code) throw new Error('misc_set ' + m.data.ret.code);
    return info;
  }
  // --- Motion / alert config ---
  async getAlert() { const m = await this.call('ccm_alert_dev_get', {}); return (m && m.data && m.data.conf) || {}; }
  async setAlert(patch) {
    const cur = await this.getAlert();
    // Only send numeric sensitivity/debounce fields; empty io_* modes are rejected by the camera.
    const base = {
      io_in_mode: cur.io_in_mode || 'Close', io_out_mode: cur.io_out_mode || 'Close',
      motion_level: cur.motion_level, motion_level_night: cur.motion_level_night,
      motion_debounce_time: cur.motion_debounce_time || 0, pir_debounce_time: cur.pir_debounce_time || 0,
    };
    const conf = Object.assign(base, patch);
    const m = await this.call('ccm_alert_dev_set', { conf });
    if (m && m.data && m.data.ret && m.data.ret.code) throw new Error('alert_set ' + m.data.ret.code + '/' + (m.data.ret.sub || ''));
    return conf;
  }
  async reboot() { return this.call('ccm_reboot', {}); }

  async login() {
    await this.dh();
    const passMd5 = md5buf(Buffer.from(this.password, 'utf8'));
    const pass = desPass(passMd5, this.s.share_key);
    const nid = this.createNidBaseLid();
    const body = await this._get(this._url('cacs_login_req', {
      lid: '0x' + this.s.lid.toString(16), nid, user: this.user, pass,
      session_req: 1, param: [{ name: 'spv', value: 'v1' }]
    }));
    const m = parseMessage(body);
    if (!m || !m.data) throw new Error('login: bad response: ' + body.slice(0, 200));
    if (m.data.result !== '') throw new Error('login result=' + m.data.result);
    this.s.sid = parseInt(m.data.sid, 16) || 0;
    this.s.seq = parseInt(m.data.seq) || this.s.seq;
    return m.data;
  }
}
module.exports = { MipcClient, powmod, desPass, PRIME, G };
