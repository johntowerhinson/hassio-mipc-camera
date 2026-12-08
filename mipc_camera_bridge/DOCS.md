# MIPC IP Camera Bridge

Use cheap MIPC-firmware pan/tilt IP cameras with Home Assistant without the cloud
app. The add-on speaks the camera's native `/ccm/` protocol directly: it logs in,
pulls live **H.264** frames, and serves them as an MPEG-TS stream plus JPEG
snapshots, and it exposes pan/tilt, night vision, image and motion controls over a
small HTTP API.

## Compatibility

Works with IP cameras running **MIPC firmware v5.x** (sold under many budget
brands). If the camera's web UI reports device type `IPC` and uses `/ccm/`
endpoints, it should work. Tested against a GrainMedia GM8135 pan/tilt model.

> **Frame rate:** these cameras only expose single keyframes over this protocol,
> which caps the stream at roughly **4-6 fps at full resolution**. That is fine for
> monitoring and motion recording, but it is not smooth like a native-RTSP camera.
> The limit is the camera, not the add-on.

## Prerequisites

1. The camera must already have a password set (done once during the camera's
   initial setup). After that the app is never needed again.
2. Recommended: give the camera a **DHCP reservation** in your router so its IP
   never changes.

## Installation

1. Add this repository to Home Assistant:
   **Settings → Add-ons → Add-on Store → ⋮ → Repositories**, paste the repo URL.
2. Install **MIPC IP Camera Bridge** and open its **Configuration** tab.
3. Set **Password** (and **Username** if not `admin`). Leave **Camera IP** blank to
   auto-discover, or set it explicitly for reliability.
4. **Start** the add-on and check the **Log** tab. You should see the camera's IP
   and `bridge on :8099`.
5. Verify in a browser: `http://<HA-host-ip>:8099/snapshot.jpg` shows the camera.

## The camera + controls in Home Assistant

**Recommended: the MIPC Camera integration** (included in this repository). It
creates one camera device with the **live video stream** and every control:
pan/tilt, night vision, brightness/contrast/saturation/sharpness, flip, motion
sensitivity (day and night), reboot, plus a connection-status sensor that shows
why the camera is unavailable when it is offline.

1. Install it with HACS (custom repository, type *Integration*) or copy
   `custom_components/mipc_camera` into `config/custom_components`, then restart
   Home Assistant.
2. **Settings → Devices & Services → Add Integration → MIPC Camera.** On Home
   Assistant OS keep host `127.0.0.1` and port `8099` (the add-on's HTTP port).
3. Turn the add-on option **Create MQTT device** off. The old MQTT device is
   removed the next time the add-on connects to the camera.

**Alternative: MQTT device.** With the Mosquitto broker installed and **Create MQTT
device** on, the add-on creates a device over MQTT discovery. MQTT cameras can only
show still images, so that device's camera updates every `mqtt_snapshot_interval`
seconds rather than showing live video.

No MQTT broker and no integration? The add-on still serves the stream and the HTTP
control API; you can wire controls with the YAML package in `examples/homeassistant/`.

## HTTP API

Base URL: `http://<HA-host-ip>:<http_port>` (default port `8099`).

| Path | Description |
|------|-------------|
| `/stream.ts` | Live MPEG-TS (H.264) |
| `/snapshot.jpg` | Current frame as JPEG |
| `/ptz?dir=left\|right\|up\|down` | Pan/tilt |
| `/nightvision?mode=day\|night\|auto` | Night vision mode |
| `/image?brightness=&contrast=&color_saturation=&sharpness=` | Image settings (0-100) |
| `/flip?on=0\|1` | Flip image |
| `/motion?level=&night=` | Motion sensitivity (0-100) |
| `/reboot` | Reboot the camera |
| `/state` | Current settings as JSON (503 while the camera is offline) |
| `/info` | Bridge version, connection status (`searching`/`connecting`/`online`), camera IP and serial |
| `/healthz` | Liveness check |

## Behaviour & stability

- Auto-discovers the camera if no IP is set, and remembers it for the next start.
- Keeps running while the camera is offline (the API answers `503` and `/info`
  shows the status) and retries every minute.
- Keeps the session alive and re-authenticates automatically after camera reboots
  or network blips.
- ffmpeg and the camera session restart themselves on failure.

## Known limitations

- ~4-6 fps ceiling (see above).
- Human/face detection and motion tracking are read-only on this firmware and are
  intentionally not exposed.
