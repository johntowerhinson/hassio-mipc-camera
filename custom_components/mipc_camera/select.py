"""Night vision mode."""

from __future__ import annotations

from homeassistant.components.select import SelectEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import MipcConfigEntry
from .entity import MipcEntity


async def async_setup_entry(hass: HomeAssistant, entry: MipcConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    async_add_entities([NightVisionSelect(entry.runtime_data)])


class NightVisionSelect(MipcEntity, SelectEntity):
    _attr_name = "Night vision"
    _attr_icon = "mdi:weather-night"
    _attr_options = ["day", "night", "auto"]
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "night_vision")

    @property
    def current_option(self) -> str | None:
        value = self._state.get("night_vision")
        return value if value in self._attr_options else None

    async def async_select_option(self, option: str) -> None:
        await self.coordinator.client.command("/nightvision", {"mode": option})
        self.coordinator.set_local("night_vision", option)
        await self.coordinator.async_request_refresh()
