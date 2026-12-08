"""Constants for the MIPC Camera integration."""

from datetime import timedelta
import logging

DOMAIN = "mipc_camera"
LOGGER = logging.getLogger(__package__)

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8099
DEFAULT_NAME = "MIPC Camera"

UPDATE_INTERVAL = timedelta(seconds=30)
