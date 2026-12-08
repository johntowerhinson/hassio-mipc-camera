"""Image settings and motion sensitivity."""

from __future__ import annotations

from dataclasses import dataclass

from homeassistant.components.number import NumberEntity, NumberEntityDescription, NumberMode
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import MipcConfigEntry
from .entity import MipcEntity


@dataclass(frozen=True, kw_only=True)
class MipcNumberDescription(NumberEntityDescription):
    path: str
    param: str


NUMBERS = (
    MipcNumberDescription(key="brightness", name="Brightness", icon="mdi:brightness-6", native_max_value=100, path="/image", param="brightness"),
    MipcNumberDescription(key="contrast", name="Contrast", icon="mdi:contrast-box", native_max_value=100, path="/image", param="contrast"),
    MipcNumberDescription(key="color_saturation", name="Saturation", icon="mdi:palette", native_max_value=100, path="/image", param="color_saturation"),
    MipcNumberDescription(key="sharpness", name="Sharpness", icon="mdi:triangle", native_max_value=15, path="/image", param="sharpness"),
    MipcNumberDescription(key="motion_level", name="Motion sensitivity", icon="mdi:motion-sensor", native_max_value=100, path="/motion", param="level"),
    MipcNumberDescription(key="motion_level_night", name="Motion sensitivity (night)", icon="mdi:motion-sensor", native_max_value=100, path="/motion", param="night"),
)


async def async_setup_entry(hass: HomeAssistant, entry: MipcConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    async_add_entities(MipcNumber(entry.runtime_data, d) for d in NUMBERS)


class MipcNumber(MipcEntity, NumberEntity):
    entity_description: MipcNumberDescription
    _attr_native_min_value = 0
    _attr_native_step = 1
    _attr_mode = NumberMode.SLIDER
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, coordinator, description: MipcNumberDescription) -> None:
        super().__init__(coordinator, description.key)
        self.entity_description = description

    @property
    def native_value(self) -> float | None:
        return self._state.get(self.entity_description.key)

    async def async_set_native_value(self, value: float) -> None:
        d = self.entity_description
        await self.coordinator.client.command(d.path, {d.param: int(value)})
        self.coordinator.set_local(d.key, int(value))
        await self.coordinator.async_request_refresh()
