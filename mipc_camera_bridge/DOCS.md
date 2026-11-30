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

## Add the camera + stream to Home Assistant

The add-on serves an MPEG-TS stream that Home Assistant's built-in **go2rtc** turns
into a camera entity. See the `examples/homeassistant/` folder in the repository for
ready-to-use `go2rtc.yaml` and a package that defines the camera plus every control
entity (night vision select, image sliders, flip switch, pan/tilt + reboot buttons).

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
| `/state` | Current settings as JSON |
| `/healthz` | Liveness check |

## Behaviour & stability

- Auto-discovers the camera if no IP is set.
- Keeps the session alive and re-authenticates automatically after camera reboots
  or network blips.
- ffmpeg and the camera session restart themselves on failure.

## Known limitations

- ~4-6 fps ceiling (see above).
- Human/face detection and motion tracking are read-only on this firmware and are
  intentionally not exposed.
