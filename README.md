# MIPC Camera Add-ons for Home Assistant

A Home Assistant add-on and integration for using cheap **MIPC-firmware** pan/tilt
IP cameras without their cloud app.

## Add-ons

### [MIPC IP Camera Bridge](./mipc_camera_bridge)

Logs into the camera's native `/ccm/` protocol and provides, inside Home Assistant:

- 📹 Live **H.264** video stream + JPEG snapshots
- 🕹️ Pan / tilt
- 🌙 Night vision (day / night / auto)
- 🎚️ Image — brightness, contrast, saturation, sharpness, flip
- 🏃 Motion-detection sensitivity (day / night)
- 🔁 Reboot

No cloud, no companion app. Auto-discovers the camera on your network.

> **Note:** these cameras cap at ~4-6 fps over this protocol — good for monitoring,
> not buttery-smooth. See the add-on docs for details.

### [MIPC Camera integration](./custom_components/mipc_camera)

Turns the bridge into **one Home Assistant camera device** with everything in one
place: the live video stream, snapshots, pan/tilt buttons, night vision, image
settings, flip, motion sensitivity, reboot and a connection-status sensor.

## Installation

1. **Add-on:** in Home Assistant go to **Settings → Add-ons → Add-on Store → ⋮
   (top-right) → Repositories** and add this repository's URL. Install **MIPC IP
   Camera Bridge**, set the camera password and start it.
2. **Integration:** in HACS, add this repository as a custom repository of type
   **Integration** and download **MIPC Camera** (or copy
   `custom_components/mipc_camera` into your `config/custom_components`). Restart
   Home Assistant, then **Settings → Devices & Services → Add Integration → MIPC
   Camera**. On Home Assistant OS the defaults (`127.0.0.1`, port `8099`) work.
3. In the add-on options, turn **Create MQTT device** off so the older MQTT device
   is removed and not duplicated.

Prefer YAML or MQTT? The add-on still works on its own: see the add-on
documentation and [`examples/homeassistant/`](./examples/homeassistant).

## License

MIT — see [LICENSE](./LICENSE).

## Contributing

Issues and pull requests welcome. If your MIPC-based camera reports a different
field layout, please open an issue with the (redacted) output of `/state` and the
add-on log.
