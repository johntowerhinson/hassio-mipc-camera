"""MIPC Camera: one Home Assistant device for a camera served by the MIPC IP Camera Bridge add-on."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_HOST, CONF_PORT, Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import BridgeClient
from .coordinator import MipcCoordinator

PLATFORMS = [Platform.CAMERA, Platform.SELECT, Platform.NUMBER, Platform.SWITCH, Platform.BUTTON, Platform.SENSOR]

type MipcConfigEntry = ConfigEntry[MipcCoordinator]


async def async_setup_entry(hass: HomeAssistant, entry: MipcConfigEntry) -> bool:
    client = BridgeClient(async_get_clientsession(hass), entry.data[CONF_HOST], entry.data[CONF_PORT])
    coordinator = MipcCoordinator(hass, entry, client)
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: MipcConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
