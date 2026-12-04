"""Evechain Web4 SDK for Python."""

from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from enum import Enum
from typing import Any, Mapping, Protocol

import blake3
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

SUPPORTED_PROTOCOL_VERSION = "vector-network/2.0.0"


class EntityType(str, Enum):
    PERSONAL = "PERSONAL"
    ORGANIZATION = "ORGANIZATION"
    BUSINESS = "BUSINESS"
    DAO = "DAO"
    PROJECT = "PROJECT"
    GROUP = "GROUP"
    INSTITUTION = "INSTITUTION"
    OTHER = "OTHER"


class EvechainError(RuntimeError):
    def __init__(self, message: str, status: int | None = None, details: Any = None):
        super().__init__(message)
        self.status = status
        self.details = details


class Signer(Protocol):
    public_key_hex: str

    def sign(self, message: bytes) -> str: ...


class NonceProvider(Protocol):
    def reserve(self, network_id: str, actor_public_key: str, minimum_next_nonce: int = 1) -> int: ...


class InMemoryNonceProvider:
    """Process-local nonce allocator. Supply durable storage in production."""

    def __init__(self) -> None:
        self._next: dict[str, int] = {}
        self._lock = threading.Lock()

    def reserve(self, network_id: str, actor_public_key: str, minimum_next_nonce: int = 1) -> int:
        if minimum_next_nonce < 1:
            raise ValueError("minimum nonce must be positive")
        key = f"{network_id}:{actor_public_key.lower()}"
        with self._lock:
            nonce = max(minimum_next_nonce, self._next.get(key, 1))
            self._next[key] = nonce + 1
            return nonce


@dataclass
class Ed25519Keypair:
    """Ed25519 signer. Store private_key_hex in an OS-backed secret store."""

    private_key_hex: str
    public_key_hex: str
    _private_key: Ed25519PrivateKey

    @classmethod
    def generate(cls) -> "Ed25519Keypair":
        private_key = Ed25519PrivateKey.generate()
        seed = private_key.private_bytes(
            serialization.Encoding.Raw,
            serialization.PrivateFormat.Raw,
            serialization.NoEncryption(),
        )
        public = private_key.public_key().public_bytes(
            serialization.Encoding.Raw,
            serialization.PublicFormat.Raw,
        )
        return cls(seed.hex(), public.hex(), private_key)

    @classmethod
    def from_private_hex(cls, value: str) -> "Ed25519Keypair":
        try:
            seed = bytes.fromhex(value)
        except ValueError as exc:
            raise ValueError("private seed must be hexadecimal") from exc
        if len(seed) != 32:
            raise ValueError("Ed25519 private seed must be exactly 32 bytes")
        private_key = Ed25519PrivateKey.from_private_bytes(seed)
        public = private_key.public_key().public_bytes(
            serialization.Encoding.Raw,
            serialization.PublicFormat.Raw,
        )
        return cls(seed.hex(), public.hex(), private_key)

    def sign(self, message: bytes) -> str:
        return self._private_key.sign(message).hex()


def canonical_json_bytes(value: Any) -> bytes:
    return json.dumps(
        value,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")


def blake3_hex(value: bytes) -> str:
    return blake3.blake3(value).hexdigest()


def build_entity_bot_metadata(
    provider: str,
    model_id: str,
    scope: str = "NETWORK",
    directory_visibility: str = "PRIVATE",
    *,
    space_id: str | None = None,
    region_id: str | None = None,
    ghost: bool = False,
    policy_profile: str = "default-v1",
) -> dict[str, str]:
    if not provider.strip() or not model_id.strip():
        raise ValueError("Entity model provider and model ID are required")
    if scope not in {"NETWORK", "SPACE", "REGION", "GHOST"}:
        raise ValueError("Unsupported Entity scope")
    if directory_visibility not in {"PUBLIC", "PRIVATE"}:
        raise ValueError("directory_visibility must be PUBLIC or PRIVATE")
    if scope == "SPACE" and not space_id:
        raise ValueError("SPACE scope requires space_id")
    if scope == "REGION" and not region_id:
        raise ValueError("REGION scope requires region_id")
    metadata = {
        "bots.schema": "1",
        "bots.directory_visibility": directory_visibility,
        "bots.scope.kind": scope,
        "bots.ghost": str(ghost or scope == "GHOST").lower(),
        "bots.model.provider": provider,
        "bots.model.id": model_id,
        "bots.model.profile": "entity-adaptation-v1",
        "bots.agent_policy": policy_profile,
    }
    if space_id:
        metadata["bots.scope.space_id"] = space_id
    if region_id:
        metadata["bots.scope.region_id"] = region_id
    return metadata


class EvechainClient:
    def __init__(
        self,
        base_url: str,
        *,
        expected_network_id: str | None = None,
        nonce_provider: NonceProvider | None = None,
        timeout: float = 20.0,
    ) -> None:
        if not base_url.lower().startswith(("http://", "https://")):
            raise ValueError("Evechain API URL must use http or https")
        self.base_url = base_url.rstrip("/")
        self.expected_network_id = expected_network_id
        self.nonce_provider = nonce_provider or InMemoryNonceProvider()
        self.timeout = timeout
        self._network_info: dict[str, Any] | None = None

    def _request(self, route: str, payload: Any = None) -> Any:
        data = None if payload is None else json.dumps(payload, separators=(",", ":")).encode("utf-8")
        request = urllib.request.Request(
            self.base_url + route,
            data=data,
            headers={"content-type": "application/json"},
            method="GET" if payload is None else "POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                body = response.read()
                return json.loads(body.decode("utf-8")) if body else None
        except urllib.error.HTTPError as exc:
            raw = exc.read()
            try:
                details = json.loads(raw.decode("utf-8")) if raw else None
            except (UnicodeDecodeError, json.JSONDecodeError):
                details = raw.decode("utf-8", errors="replace")
            message = details.get("message") if isinstance(details, dict) else None
            raise EvechainError(message or f"Evechain API request failed ({exc.code})", exc.code, details) from exc
        except urllib.error.URLError as exc:
            raise EvechainError(f"Could not reach Evechain API: {exc.reason}") from exc

    def connect(self) -> dict[str, Any]:
        info = self._request("/v1/network/info")
        if not isinstance(info, dict) or not info.get("network_id") or not info.get("protocol_version"):
            raise EvechainError("Core returned incomplete network identity")
        if info["protocol_version"] != SUPPORTED_PROTOCOL_VERSION:
            raise EvechainError(f"Unsupported Evechain protocol version: {info['protocol_version']}")
        if self.expected_network_id and info["network_id"] != self.expected_network_id:
            raise EvechainError("Connected network ID differs from configured network")
        if info.get("web4_enabled") is False:
            raise EvechainError("Web4 is disabled on this network")
        self._network_info = info
        return info

    def network_info(self) -> dict[str, Any]:
        return self._network_info or self.connect()

    def submit_operation(self, operation: Mapping[str, Any], signer: Signer) -> Any:
        info = self.network_info()
        actor = signer.public_key_hex.strip().lower()
        if len(actor) != 64:
            raise ValueError("Signer must expose a 32-byte Ed25519 public key")
        try:
            bytes.fromhex(actor)
        except ValueError as exc:
            raise ValueError("Signer public key must be hexadecimal") from exc
        request_id = "req_" + uuid.uuid4().hex
        nonce = self.nonce_provider.reserve(info["network_id"], actor, 1)
        timestamp = int(time.time() * 1000)
        payload_hash = blake3_hex(canonical_json_bytes(dict(operation)))
        signing_bytes = canonical_json_bytes({
            "actor_pubkey": actor,
            "network_id": info["network_id"],
            "nonce": nonce,
            "payload_hash": payload_hash,
            "request_id": request_id,
            "timestamp_ms": timestamp,
        })
        envelope = {
            "request_id": request_id,
            "network_id": info["network_id"],
            "actor_pubkey": actor,
            "nonce": nonce,
            "timestamp_ms": timestamp,
            "signature": signer.sign(signing_bytes),
            "operation": operation,
        }
        return self._request("/v1/transactions", envelope)

    def create_entity(
        self,
        name: str,
        entity_type: EntityType | str,
        signer: Signer,
        *,
        entity_id: str | None = None,
        parent_entity_id: str | None = None,
        metadata: Mapping[str, str] | None = None,
    ) -> Any:
        if not name.strip():
            raise ValueError("Entity name is required")
        operation = {
            "op": "CreateEntity",
            "payload": {
                "entity_id": entity_id or "ent_" + uuid.uuid4().hex,
                "entity_type": entity_type.value if isinstance(entity_type, EntityType) else entity_type,
                "name": name.strip(),
                "parent_entity_id": parent_entity_id,
                "metadata": dict(metadata or {}),
            },
        }
        return self.submit_operation(operation, signer)


__all__ = [
    "SUPPORTED_PROTOCOL_VERSION", "EntityType", "EvechainError",
    "Ed25519Keypair", "EvechainClient", "InMemoryNonceProvider",
    "canonical_json_bytes", "blake3_hex", "build_entity_bot_metadata",
]
