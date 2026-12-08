"""Polls the bridge for connection status and camera settings."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import BridgeClient, BridgeError
from .const import DOMAIN, LOGGER, UPDATE_INTERVAL


class MipcCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Data is {"info": {...}, "state": {...}}; state keeps the last known values."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, client: BridgeClient) -> None:
        super().__init__(hass, LOGGER, name=DOMAIN, config_entry=entry, update_interval=UPDATE_INTERVAL)
        self.client = client

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            info = await self.client.info()
        except BridgeError as err:
            raise UpdateFailed(str(err)) from err

        state: dict[str, Any] = dict((self.data or {}).get("state") or {})
        if info.get("status") == "online":
            try:
                fresh = await self.client.state()
            except BridgeError as err:
                LOGGER.debug("Could not read camera settings: %s", err)
            else:
                state.update({k: v for k, v in fresh.items() if v is not None})
        return {"info": info, "state": state}

    @property
    def camera_online(self) -> bool:
        return bool(self.data) and self.data["info"].get("status") == "online"

    def set_local(self, key: str, value: Any) -> None:
        """Show a change straight away, before the next poll confirms it."""
        if self.data:
            self.data["state"][key] = value
            self.async_update_listeners()
