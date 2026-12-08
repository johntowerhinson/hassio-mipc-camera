// MQTT discovery: publishes one Home Assistant device with camera + control entities.
const mqtt = require('mqtt');

// Every entity this module creates, as [component, object_id]. Used to publish and to clear.
const ENTITIES = [
  ['camera', 'cam'], ['select', 'night_vision'],
  ['number', 'brightness'], ['number', 'contrast'], ['number', 'color_saturation'], ['number', 'sharpness'], ['number', 'motion_level'],
  ['switch', 'flip'],
  ['button', 'ptz_left'], ['button', 'ptz_right'], ['button', 'ptz_up'], ['button', 'ptz_down'], ['button', 'reboot'],
  ['sensor', 'frames'],
];
const configTopic = (sn, component, obj) => 'homeassistant/' + component + '/mipc_' + sn + '/' + obj + '/config';

// Remove the MQTT device (empty retained discovery payloads) and its retained state.
function clearMqtt(opts) {
  const { url, username, password, sn, log } = opts;
  const base = 'mipc_camera/' + sn;
  const client = mqtt.connect(url, { username: username || undefined, password: password || undefined, reconnectPeriod: 0 });
  client.on('connect', () => {
    const topics = ENTITIES.map(([c, o]) => configTopic(sn, c, o)).concat([base + '/state', base + '/availability', base + '/snapshot']);
    let left = topics.length;
    for (const t of topics) client.publish(t, '', { retain: true, qos: 1 }, () => { if (--left === 0) { client.end(); log('MQTT device removed (mqtt_discovery is off)'); } });
  });
  client.on('error', e => { log('mqtt clear error', e.message); client.end(); });
}

function startMqtt(opts) {
  const { url, username, password, sn, nick, ctrl, src, frameToJpeg, snapshotMs, log } = opts;
  const SW = opts.version || '';
  const base = 'mipc_camera/' + sn;
  const avail = base + '/availability';
  const stateT = base + '/state';
  const imgT = base + '/snapshot';
  const device = {
    identifiers: ['mipc_' + sn],
    name: nick || 'MIPC Camera',
    manufacturer: 'MIPC',
    model: 'IP Camera Bridge',
    sw_version: SW,
  };
  const availability = [{ topic: avail }];

  const client = mqtt.connect(url, {
    username: username || undefined, password: password || undefined,
    will: { topic: avail, payload: 'offline', retain: true, qos: 1 },
    reconnectPeriod: 5000,
  });

  const cmd = (name) => base + '/' + name + '/set';
  const disc = []; // {component, object_id, config}

  // Camera (image via MQTT topic)
  disc.push(['camera', 'cam', { name: 'Camera', topic: imgT, image_encoding: 'b64' }]);

  // Night vision select
  disc.push(['select', 'night_vision', {
    name: 'Night Vision', options: ['day', 'night', 'auto'],
    command_topic: cmd('nightvision'), state_topic: stateT, value_template: '{{ value_json.night_vision }}',
    icon: 'mdi:weather-night',
  }]);

  // Image numbers
  const numbers = [
    ['brightness', 'Brightness', 0, 100, 'mdi:brightness-6'],
    ['contrast', 'Contrast', 0, 100, 'mdi:contrast-box'],
    ['color_saturation', 'Saturation', 0, 100, 'mdi:palette'],
    ['sharpness', 'Sharpness', 0, 15, 'mdi:triangle'],
    ['motion_level', 'Motion Sensitivity', 0, 100, 'mdi:motion-sensor'],
  ];
  for (const [key, name, min, max, icon] of numbers) {
    disc.push(['number', key, {
      name, min, max, step: 1, mode: 'slider', icon,
      command_topic: cmd(key), state_topic: stateT, value_template: '{{ value_json.' + key + ' }}',
    }]);
  }

  // Flip switch
  disc.push(['switch', 'flip', {
    name: 'Flip Image', command_topic: cmd('flip'), state_topic: stateT,
    value_template: "{{ 'ON' if value_json.flip == 1 else 'OFF' }}", payload_on: 'ON', payload_off: 'OFF',
    icon: 'mdi:flip-vertical',
  }]);

  // PTZ + reboot buttons
  for (const [key, name, icon] of [
    ['ptz_left', 'Pan Left', 'mdi:arrow-left-bold'],
    ['ptz_right', 'Pan Right', 'mdi:arrow-right-bold'],
    ['ptz_up', 'Tilt Up', 'mdi:arrow-up-bold'],
    ['ptz_down', 'Tilt Down', 'mdi:arrow-down-bold'],
    ['reboot', 'Reboot Camera', 'mdi:restart'],
  ]) {
    disc.push(['button', key, { name, command_topic: base + '/' + key + '/press', icon }]);
  }

  // Frames sensor (diagnostic)
  disc.push(['sensor', 'frames', {
    name: 'Frames', state_topic: stateT, value_template: '{{ value_json.frames }}',
    entity_category: 'diagnostic', icon: 'mdi:filmstrip',
  }]);

  function publishDiscovery() {
    for (const [component, obj, cfg] of disc) {
      const topic = configTopic(sn, component, obj);
      const full = Object.assign({ unique_id: 'mipc_' + sn + '_' + obj, device, availability }, cfg);
      client.publish(topic, JSON.stringify(full), { retain: true, qos: 1 });
    }
  }

  // Last known value of every field. The camera sometimes answers with a partial
  // config; publishing that would leave keys out of the state JSON and make every
  // entity template fail, so missing fields keep their previous value instead.
  let lastState = {};

  async function publishState() {
    try {
      const [img, misc, alert] = await Promise.all([ctrl.getImaging(), ctrl.getMisc(), ctrl.getAlert()]);
      const conf = (img && img.conf) || {};
      const fresh = {
        night_vision: conf.mode, brightness: conf.brightness, contrast: conf.contrast,
        color_saturation: conf.color_saturation, sharpness: conf.sharpness,
        flip: ((misc && misc.info) || {}).flip, motion_level: (alert || {}).motion_level, frames: src.frameCount,
      };
      for (const k of Object.keys(fresh)) if (fresh[k] === undefined) delete fresh[k];
      lastState = Object.assign({}, lastState, fresh);
      const required = ['night_vision', 'brightness', 'contrast', 'color_saturation', 'sharpness', 'flip', 'motion_level'];
      if (required.some((k) => lastState[k] === undefined)) {
        log('mqtt state incomplete, not publishing yet');
        return;
      }
      client.publish(stateT, JSON.stringify(lastState), { retain: true });
    } catch (e) { log('mqtt state err', e.message); }
  }

  client.on('connect', () => {
    log('mqtt connected');
    client.publish(avail, 'online', { retain: true, qos: 1 });
    publishDiscovery();
    client.subscribe(base + '/+/set');
    client.subscribe(base + '/+/press');
    publishState();
  });

  client.on('message', async (topic, payload) => {
    const p = payload.toString().trim();
    const m = topic.slice(base.length + 1); // "<key>/set" or "<key>/press"
    try {
      if (m === 'nightvision/set') await ctrl.setImaging({ mode: p.toLowerCase() });
      else if (m === 'flip/set') await ctrl.setMisc({ flip: p === 'ON' ? 1 : 0 });
      else if (m === 'motion_level/set') await ctrl.setAlert({ motion_level: parseInt(p, 10) });
      else if (/^(brightness|contrast|color_saturation|sharpness)\/set$/.test(m)) {
        await ctrl.setImaging({ [m.split('/')[0]]: parseInt(p, 10) });
      } else if (m.startsWith('ptz_') && m.endsWith('/press')) {
        const dir = m.slice(4, -6); const map = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };
        if (map[dir]) for (let i = 0; i < (opts.ptzSteps || 4); i++) { await ctrl.ptz(map[dir][0], map[dir][1], opts.ptzSpeed || 1); await new Promise(r => setTimeout(r, 120)); }
      } else if (m === 'reboot/press') await ctrl.reboot();
      await publishState();
    } catch (e) { log('mqtt cmd err', m, e.message); }
  });

  client.on('error', e => log('mqtt error', e.message));

  // Periodic state + snapshot publishing
  setInterval(publishState, 30000);
  setInterval(async () => {
    if (!src.lastFrame || !client.connected) return;
    try { const jpg = await frameToJpeg(src.lastFrame); client.publish(imgT, jpg.toString('base64')); } catch {}
  }, Math.max(1000, snapshotMs || 2000));

  return client;
}

module.exports = { startMqtt, clearMqtt, ENTITIES };
