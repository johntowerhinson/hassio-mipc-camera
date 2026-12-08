"""Live camera: full-rate stream from the bridge, snapshots for stills."""

from __future__ import annotations

from homeassistant.components.camera import Camera, CameraEntityFeature
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import MipcConfigEntry
from .api import BridgeError
from .coordinator import MipcCoordinator
from .entity import MipcEntity


async def async_setup_entry(hass: HomeAssistant, entry: MipcConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    async_add_entities([MipcCamera(entry.runtime_data)])


class MipcCamera(MipcEntity, Camera):
    _attr_name = "Camera"
    _attr_supported_features = CameraEntityFeature.STREAM

    def __init__(self, coordinator: MipcCoordinator) -> None:
        MipcEntity.__init__(self, coordinator, "camera")
        Camera.__init__(self)

    async def stream_source(self) -> str | None:
        return self.coordinator.client.stream_url

    async def async_camera_image(self, width: int | None = None, height: int | None = None) -> bytes | None:
        try:
            return await self.coordinator.client.snapshot()
        except BridgeError:
            return None
