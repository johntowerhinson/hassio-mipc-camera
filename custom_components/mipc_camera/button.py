"""Pan/tilt and reboot."""

from __future__ import annotations

from dataclasses import dataclass

from homeassistant.components.button import ButtonDeviceClass, ButtonEntity, ButtonEntityDescription
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import MipcConfigEntry
from .entity import MipcEntity


@dataclass(frozen=True, kw_only=True)
class MipcButtonDescription(ButtonEntityDescription):
    path: str
    params: dict


BUTTONS = (
    MipcButtonDescription(key="ptz_left", name="Pan left", icon="mdi:arrow-left-bold", path="/ptz", params={"dir": "left"}),
    MipcButtonDescription(key="ptz_right", name="Pan right", icon="mdi:arrow-right-bold", path="/ptz", params={"dir": "right"}),
    MipcButtonDescription(key="ptz_up", name="Tilt up", icon="mdi:arrow-up-bold", path="/ptz", params={"dir": "up"}),
    MipcButtonDescription(key="ptz_down", name="Tilt down", icon="mdi:arrow-down-bold", path="/ptz", params={"dir": "down"}),
    MipcButtonDescription(
        key="reboot", name="Reboot camera", device_class=ButtonDeviceClass.RESTART,
        entity_category=EntityCategory.CONFIG, path="/reboot", params={},
    ),
)


async def async_setup_entry(hass: HomeAssistant, entry: MipcConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    async_add_entities(MipcButton(entry.runtime_data, d) for d in BUTTONS)


class MipcButton(MipcEntity, ButtonEntity):
    entity_description: MipcButtonDescription

    def __init__(self, coordinator, description: MipcButtonDescription) -> None:
        super().__init__(coordinator, description.key)
        self.entity_description = description

    async def async_press(self) -> None:
        d = self.entity_description
        await self.coordinator.client.command(d.path, d.params)
