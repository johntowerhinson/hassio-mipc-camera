// Continuously pulls H.264 keyframes from the camera and writes Annex-B to a sink.
const http = require('http');
const { MipcClient } = require('./mipc.js');

function decodeFrame(frame) {
  const std = frame.replace(/_/g, '+').replace(/\./g, '/').replace(/-/g, '=');
  return Buffer.from(std, 'base64');
}

class FrameSource {
  constructor(opts) {
    this.opts = opts; this.host = opts.host; this.sn = opts.sn;
    this.c = null; this.running = false; this.onFrame = null;
    this.lastFrame = null; this.frameCount = 0; this.errCount = 0;
  }
  _raw(path) {
    return new Promise((res, rej) => {
      const r = http.get({ host: this.host, port: 80, path, timeout: 6000 }, resp => {
        const ch = []; resp.on('data', c => ch.push(c)); resp.on('end', () => res(Buffer.concat(ch)));
      });
      r.on('error', rej); r.on('timeout', () => r.destroy(new Error('timeout')));
    });
  }
  async _connect() {
    this.c = new MipcClient({ host: this.host, user: this.opts.user, password: this.opts.password, sn: this.sn });
    await this.c.login();
  }
  async _grab() {
    const m = await this.c.call('ccm_snapshot', { token: this.opts.profile || 'p0' });
    const tok = m && m.data && m.data.token;
    if (!tok) throw new Error('no snapshot token');
    const nid = this.c.createNid();
    const body = await this._raw('/ccm/ccm_pic_get.jpg?hfrom_handle=887330&dsess=1&dsess_nid=' +
      encodeURIComponent(nid) + '&dsess_sn=' + this.sn + '&dtoken=' + tok);
    const t = body.toString('latin1');
    const frame = (t.match(/<frame>([\s\S]*?)<\/frame>/) || [])[1] || '';
    if (frame.length < 1000) throw new Error('empty frame');
    return decodeFrame(frame);
  }
  async start(onFrame) {
    this.onFrame = onFrame; this.running = true;
    while (this.running) {
      try {
        if (!this.c) { await this._connect(); }
        const h264 = await this._grab();
        this.lastFrame = h264; this.frameCount++; this.errCount = 0;
        if (this.onFrame) this.onFrame(h264);
      } catch (e) {
        this.errCount++;
        if (this.errCount >= 3) { this.c = null; await new Promise(r => setTimeout(r, 1000)); } // force re-login
        else await new Promise(r => setTimeout(r, 200));
      }
    }
  }
  stop() { this.running = false; }
}
module.exports = { FrameSource };
