"""Diagnostics: connection status and frame counter."""

from __future__ import annotations

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import MipcConfigEntry
from .entity import MipcEntity

STATUSES = ["starting", "searching", "connecting", "online"]


async def async_setup_entry(hass: HomeAssistant, entry: MipcConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    coordinator = entry.runtime_data
    async_add_entities([StatusSensor(coordinator), FramesSensor(coordinator)])


class StatusSensor(MipcEntity, SensorEntity):
    """Stays available while the camera is offline, so you can see why."""

    _attr_name = "Connection"
    _attr_icon = "mdi:lan-connect"
    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = STATUSES
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "connection")

    @property
    def available(self) -> bool:
        return self.coordinator.last_update_success

    @property
    def native_value(self) -> str | None:
        status = self.coordinator.data["info"].get("status")
        return status if status in STATUSES else None

    @property
    def extra_state_attributes(self) -> dict:
        info = self.coordinator.data["info"]
        return {"camera_ip": info.get("host") or None, "last_error": info.get("error") or None}


class FramesSensor(MipcEntity, SensorEntity):
    _attr_name = "Frames"
    _attr_icon = "mdi:filmstrip"
    _attr_state_class = SensorStateClass.TOTAL_INCREASING
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "frames")

    @property
    def native_value(self) -> int | None:
        return self._state.get("frames")
