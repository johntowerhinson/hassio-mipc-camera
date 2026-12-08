# Changelog

## 1.2.0

- **New: MIPC Camera integration** (in this repository, installable with HACS).
  It gives Home Assistant one proper camera device with the **live video stream**
  and every control in one place: pan/tilt, night vision, image settings, flip,
  motion sensitivity (day and night) and reboot.
- New option `mqtt_discovery` (default on). Turn it off when you use the
  integration; the old MQTT device is then removed so nothing is duplicated.
- The add-on no longer stops when the camera is unreachable. It keeps the HTTP
  API up, reports the camera as offline, and retries every minute.
- The last camera found is remembered, so restarts reconnect immediately instead
  of scanning the network.
- New `/info` endpoint (bridge version, connection status, camera serial).
  `/state` now also reports night-time motion sensitivity and never returns
  partial settings.

## 1.1.1

- Fix: a partial reply from the camera no longer publishes a state message with
  missing fields. Missing values keep their last known value, which stops the
  flood of "dict object has no attribute" template warnings in the HA log.

## 1.1.0

- **MQTT discovery**: the camera now appears in Home Assistant as a single
  **device** with all entities grouped under it — no YAML needed. Includes the
  camera, pan/tilt buttons, night-vision select, image sliders (brightness,
  contrast, saturation, sharpness), motion-sensitivity slider, flip switch, and a
  reboot button.
- Automatically connects to the Mosquitto broker add-on (no broker config needed).
- New option: `mqtt_snapshot_interval` (seconds between camera snapshots over MQTT).
- Discovery now skips link-local (169.254.x) interfaces and scans LAN subnets in
  parallel, so it finds the camera quickly even with a VPN adapter present.

## 1.0.0

- Initial release.
- Live H.264 MPEG-TS stream and JPEG snapshots.
- Pan/tilt control.
- Night vision mode (day/night/auto).
- Image controls: brightness, contrast, saturation, sharpness, flip.
- Motion sensitivity (day/night).
- Camera reboot.
- Automatic network discovery when no IP is configured.
- Automatic session keep-alive and reconnect.
