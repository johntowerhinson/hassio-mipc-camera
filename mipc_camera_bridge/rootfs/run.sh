#!/usr/bin/with-contenv bashio
# Read add-on options and launch the bridge.

export CAM_HOST="$(bashio::config 'camera_host')"
export CAM_USER="$(bashio::config 'camera_user')"
export CAM_PASS="$(bashio::config 'camera_password')"
export CAM_PROFILE="$(bashio::config 'profile')"
export STREAM_FPS="$(bashio::config 'fps')"
export PTZ_STEPS="$(bashio::config 'ptz_steps')"
export PTZ_SPEED="$(bashio::config 'ptz_speed')"
export HTTP_PORT="$(bashio::config 'http_port')"
export MQTT_SNAPSHOT_MS="$(( $(bashio::config 'mqtt_snapshot_interval') * 1000 ))"
export MQTT_DISCOVERY="$(bashio::config 'mqtt_discovery')"

# Auto-wire the Mosquitto broker if it is installed (used for the optional MQTT device).
if bashio::services.available 'mqtt'; then
  export MQTT_URL="mqtt://$(bashio::services 'mqtt' 'host'):$(bashio::services 'mqtt' 'port')"
  export MQTT_USER="$(bashio::services 'mqtt' 'username')"
  export MQTT_PASS="$(bashio::services 'mqtt' 'password')"
  if bashio::config.true 'mqtt_discovery'; then
    bashio::log.info "MQTT broker found - creating the camera device over MQTT discovery."
  else
    bashio::log.info "mqtt_discovery is off - any old MQTT device will be removed. Use the MIPC Camera integration."
  fi
else
  bashio::log.info "No MQTT broker - use the MIPC Camera integration for the Home Assistant device."
fi

if bashio::config.is_empty 'camera_host'; then
  bashio::log.info "No camera IP set - will auto-discover on the local network."
else
  bashio::log.info "Using camera at ${CAM_HOST}"
fi

# Node on Alpine ships OpenSSL 3; the camera's login uses legacy DES.
exec node --openssl-legacy-provider /app/bridge.js
