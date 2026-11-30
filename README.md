# MIPC Camera Add-ons for Home Assistant

A Home Assistant add-on repository for using cheap **MIPC-firmware** pan/tilt IP
cameras without their cloud app.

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

## Installation

In Home Assistant: **Settings → Add-ons → Add-on Store → ⋮ (top-right) →
Repositories**, and add this repository's URL. Then install **MIPC IP Camera
Bridge** and follow its documentation.

## Home Assistant configuration

Ready-to-use examples (camera entity, go2rtc stream, control entities) are in
[`examples/homeassistant/`](./examples/homeassistant).

## License

MIT — see [LICENSE](./LICENSE).

## Contributing

Issues and pull requests welcome. If your MIPC-based camera reports a different
field layout, please open an issue with the (redacted) output of `/state` and the
add-on log.
