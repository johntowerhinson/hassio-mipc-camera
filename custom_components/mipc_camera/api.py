"""Small client for the MIPC IP Camera Bridge add-on's HTTP API."""

from __future__ import annotations

import asyncio
from typing import Any

import aiohttp


class BridgeError(Exception):
    """The bridge could not be reached or returned an error."""


class CameraOffline(BridgeError):
    """The bridge is up but the camera is not connected."""


class BridgeClient:
    """Talks to the bridge add-on (default http://127.0.0.1:8099)."""

    def __init__(self, session: aiohttp.ClientSession, host: str, port: int) -> None:
        self._session = session
        self.base_url = f"http://{host}:{port}"

    @property
    def stream_url(self) -> str:
        return f"{self.base_url}/stream.ts"

    async def _request(self, path: str, params: dict[str, Any] | None = None, timeout: float = 15) -> aiohttp.ClientResponse:
        try:
            resp = await self._session.get(
                self.base_url + path,
                params={k: str(v) for k, v in (params or {}).items()},
                timeout=aiohttp.ClientTimeout(total=timeout),
            )
        except (aiohttp.ClientError, asyncio.TimeoutError) as err:
            raise BridgeError(f"cannot reach the bridge at {self.base_url}: {err}") from err
        if resp.status == 503:
            resp.release()
            raise CameraOffline("camera not connected")
        if resp.status >= 400:
            text = await resp.text()
            raise BridgeError(f"{path} failed ({resp.status}): {text[:200]}")
        return resp

    async def info(self) -> dict[str, Any]:
        resp = await self._request("/info", timeout=10)
        return await resp.json(content_type=None)

    async def state(self) -> dict[str, Any]:
        resp = await self._request("/state")
        return await resp.json(content_type=None)

    async def snapshot(self) -> bytes:
        resp = await self._request("/snapshot.jpg", timeout=20)
        return await resp.read()

    async def command(self, path: str, params: dict[str, Any] | None = None) -> None:
        resp = await self._request(path, params, timeout=30)
        await resp.read()
