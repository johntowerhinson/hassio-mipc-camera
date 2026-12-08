"""Flip the image (for ceiling-mounted cameras)."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import MipcConfigEntry
from .entity import MipcEntity


async def async_setup_entry(hass: HomeAssistant, entry: MipcConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    async_add_entities([FlipSwitch(entry.runtime_data)])


class FlipSwitch(MipcEntity, SwitchEntity):
    _attr_name = "Flip image"
    _attr_icon = "mdi:flip-vertical"
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "flip")

    @property
    def is_on(self) -> bool | None:
        value = self._state.get("flip")
        return None if value is None else value == 1

    async def _set(self, on: bool) -> None:
        await self.coordinator.client.command("/flip", {"on": 1 if on else 0})
        self.coordinator.set_local("flip", 1 if on else 0)
        await self.coordinator.async_request_refresh()

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self._set(True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._set(False)
