"""Base entity: every entity belongs to the one camera device."""

from __future__ import annotations

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import MipcCoordinator


class MipcEntity(CoordinatorEntity[MipcCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, coordinator: MipcCoordinator, key: str) -> None:
        super().__init__(coordinator)
        entry = coordinator.config_entry
        info = coordinator.data["info"]
        self._attr_unique_id = f"{entry.unique_id}_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.unique_id)},
            name=entry.title,
            manufacturer="MIPC",
            model="Pan/Tilt IP Camera",
            serial_number=info.get("sn") or None,
            sw_version=f"bridge {info.get('version', '?')}",
            configuration_url=coordinator.client.base_url + "/info",
        )

    @property
    def available(self) -> bool:
        return super().available and self.coordinator.camera_online

    @property
    def _state(self) -> dict:
        return self.coordinator.data["state"]
