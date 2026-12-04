//! Evechain Web4 SDK with native HTTP and Ed25519 support.

use ed25519_dalek::{Signer as DalekSigner, SigningKey};
use rand::rngs::OsRng;
use rand::RngCore;
use reqwest::blocking::Client as HttpClient;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub const SUPPORTED_PROTOCOL_VERSION: &str = "vector-network/2.0.0";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct NetworkInfo {
    pub network_id: String,
    pub protocol_version: String,
    #[serde(default)]
    pub web4_enabled: Option<bool>,
    #[serde(default)]
    pub height: Option<u64>,
}

#[derive(Clone, Debug)]
pub struct Ed25519Signer {
    signing_key: SigningKey,
}

impl Ed25519Signer {
    pub fn generate() -> Self {
        let mut seed = [0u8; 32];
        OsRng.fill_bytes(&mut seed);
        Self::from_seed(seed)
    }

    pub fn from_seed(seed: [u8; 32]) -> Self {
        Self { signing_key: SigningKey::from_bytes(&seed) }
    }

    pub fn private_seed_hex(&self) -> String {
        hex::encode(self.signing_key.to_bytes())
    }

    pub fn public_key_hex(&self) -> String {
        hex::encode(self.signing_key.verifying_key().to_bytes())
    }

    pub fn sign(&self, message: &[u8]) -> Vec<u8> {
        self.signing_key.sign(message).to_bytes().to_vec()
    }
}

#[derive(Clone, Debug)]
pub struct CreateEntityInput {
    pub entity_id: Option<String>,
    pub entity_type: String,
    pub name: String,
    pub parent_entity_id: Option<String>,
    pub metadata: HashMap<String, String>,
}

pub trait NonceProvider: Send + Sync {
    fn reserve(&self, network_id: &str, actor_public_key: &str, minimum_next_nonce: u64) -> Result<u64, String>;
}

/// Process-local nonce tracking for tests and short-lived programs.
pub struct InMemoryNonceProvider {
    next: Mutex<HashMap<String, u64>>,
}

impl InMemoryNonceProvider {
    pub fn new() -> Self {
        Self { next: Mutex::new(HashMap::new()) }
    }
}

impl Default for InMemoryNonceProvider {
    fn default() -> Self { Self::new() }
}

impl NonceProvider for InMemoryNonceProvider {
    fn reserve(&self, network_id: &str, actor_public_key: &str, minimum_next_nonce: u64) -> Result<u64, String> {
        if minimum_next_nonce == 0 { return Err("minimum nonce must be positive".into()); }
        let key = format!("{}:{}", network_id, actor_public_key.to_lowercase());
        let mut next = self.next.lock().map_err(|error| error.to_string())?;
        let nonce = (*next.get(&key).unwrap_or(&1)).max(minimum_next_nonce);
        let following = nonce.checked_add(1).ok_or("nonce space exhausted")?;
        next.insert(key, following);
        Ok(nonce)
    }
}

pub struct EvechainClient {
    base_url: String,
    expected_network_id: Option<String>,
    http: HttpClient,
    connected_info: Mutex<Option<NetworkInfo>>,
    nonce_provider: Arc<dyn NonceProvider>,
}

impl EvechainClient {
    pub fn new(base_url: impl Into<String>) -> Result<Self, String> {
        let base_url = base_url.into().trim_end_matches('/').to_string();
        if !(base_url.starts_with("https://") || base_url.starts_with("http://")) {
            return Err("Evechain API URL must use http or https".into());
        }
        let http = HttpClient::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|error| error.to_string())?;
        Ok(Self {
            base_url,
            expected_network_id: None,
            http,
            connected_info: Mutex::new(None),
            nonce_provider: Arc::new(InMemoryNonceProvider::new()),
        })
    }

    pub fn with_expected_network_id(mut self, network_id: impl Into<String>) -> Self {
        let network_id = network_id.into();
        self.expected_network_id = if network_id.is_empty() { None } else { Some(network_id) };
        self
    }

    fn request(&self, route: &str, payload: Option<&Value>) -> Result<Value, String> {
        let url = format!("{}{}", self.base_url, route);
        let response = match payload {
            Some(body) => self.http.post(url).json(body).send(),
            None => self.http.get(url).send(),
        }.map_err(|error| format!("Evechain request failed: {error}"))?;
        let status = response.status();
        let body: Value = response.json().unwrap_or(Value::Null);
        if !status.is_success() {
            let message = body.get("message").and_then(Value::as_str)
                .unwrap_or("Evechain API request failed");
            return Err(format!("Evechain API {}: {}", status.as_u16(), message));
        }
        Ok(body)
    }

    pub fn connect(&self) -> Result<NetworkInfo, String> {
        let value = self.request("/v1/network/info", None)?;
        let info: NetworkInfo = serde_json::from_value(value)
            .map_err(|error| format!("invalid network info: {error}"))?;
        if info.network_id.is_empty() || info.protocol_version.is_empty() {
            return Err("core returned incomplete network identity".into());
        }
        if info.protocol_version != SUPPORTED_PROTOCOL_VERSION {
            return Err(format!("unsupported Evechain protocol version: {}", info.protocol_version));
        }
        if let Some(expected) = &self.expected_network_id {
            if expected != &info.network_id {
                return Err("connected network ID differs from configured network".into());
            }
        }
        if info.web4_enabled == Some(false) {
            return Err("Web4 is disabled on this network".into());
        }
        *self.connected_info.lock().map_err(|error| error.to_string())? = Some(info.clone());
        Ok(info)
    }

    fn network_info(&self) -> Result<NetworkInfo, String> {
        if let Some(info) = self.connected_info.lock().map_err(|error| error.to_string())?.clone() {
            return Ok(info);
        }
        self.connect()
    }

    /// Replace the process-local nonce allocator with durable, actor-scoped storage.
    pub fn with_nonce_provider(mut self, provider: Arc<dyn NonceProvider>) -> Self {
        self.nonce_provider = provider;
        self
    }

    pub fn create_entity(&self, input: CreateEntityInput, signer: &Ed25519Signer) -> Result<Value, String> {
        if input.name.trim().is_empty() {
            return Err("Entity name is required".into());
        }
        let info = self.network_info()?;
        let actor = signer.public_key_hex();
        let nonce = self.nonce_provider.reserve(&info.network_id, &actor, 1)?;
        let request_id = format!("req_{}", Uuid::new_v4().simple());
        let timestamp_ms = SystemTime::now().duration_since(UNIX_EPOCH)
            .map_err(|error| error.to_string())?.as_millis() as u64;

        let mut payload = Map::new();
        payload.insert("entity_id".into(), json!(input.entity_id.unwrap_or_else(|| {
            format!("ent_{}", Uuid::new_v4().simple())
        })));
        payload.insert("entity_type".into(), json!(input.entity_type));
        payload.insert("name".into(), json!(input.name.trim()));
        payload.insert("parent_entity_id".into(), input.parent_entity_id.map_or(Value::Null, Value::String));
        payload.insert("metadata".into(), serde_json::to_value(input.metadata).map_err(|error| error.to_string())?);

        let operation = json!({ "op": "CreateEntity", "payload": Value::Object(payload) });
        // serde_json::Map is key-sorted by default, matching the canonical protocol JSON.
        let operation_bytes = serde_json::to_vec(&operation).map_err(|error| error.to_string())?;
        let payload_hash = blake3::hash(&operation_bytes).to_hex().to_string();

        let mut signing_value = Map::new();
        signing_value.insert("actor_pubkey".into(), json!(actor));
        signing_value.insert("network_id".into(), json!(info.network_id));
        signing_value.insert("nonce".into(), json!(nonce));
        signing_value.insert("payload_hash".into(), json!(payload_hash));
        signing_value.insert("request_id".into(), json!(request_id));
        signing_value.insert("timestamp_ms".into(), json!(timestamp_ms));
        let signing_bytes = serde_json::to_vec(&Value::Object(signing_value))
            .map_err(|error| error.to_string())?;
        let signature = hex::encode(signer.sign(&signing_bytes));

        let envelope = json!({
            "request_id": request_id,
            "network_id": info.network_id,
            "actor_pubkey": actor,
            "nonce": nonce,
            "timestamp_ms": timestamp_ms,
            "signature": signature,
            "operation": operation
        });
        self.request("/v1/transactions", Some(&envelope))
    }

    pub fn web4_summary(&self) -> Result<Value, String> {
        self.request("/v1/web4/summary", None)
    }
}

pub fn build_entity_bot_metadata(provider: &str, model_id: &str) -> Result<HashMap<String, String>, String> {
    if provider.trim().is_empty() || model_id.trim().is_empty() {
        return Err("Entity model provider and model ID are required".into());
    }
    Ok(HashMap::from([
        ("bots.schema".into(), "1".into()),
        ("bots.directory_visibility".into(), "PRIVATE".into()),
        ("bots.scope.kind".into(), "NETWORK".into()),
        ("bots.ghost".into(), "false".into()),
        ("bots.model.provider".into(), provider.into()),
        ("bots.model.id".into(), model_id.into()),
        ("bots.model.profile".into(), "entity-adaptation-v1".into()),
        ("bots.agent_policy".into(), "default-v1".into()),
    ]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ed25519_key_signs_and_verifies() {
        let signer = Ed25519Signer::generate();
        let message = b"Evechain Bots SDK";
        let signature = signer.sign(message);
        let public = signer.signing_key.verifying_key();
        use ed25519_dalek::Verifier;
        let parsed = ed25519_dalek::Signature::from_slice(&signature).unwrap();
        assert!(public.verify(message, &parsed).is_ok());
    }

    #[test]
    fn entity_metadata_defaults_to_private() {
        let metadata = build_entity_bot_metadata("openai-compatible", "deepseek-9b").unwrap();
        assert_eq!(metadata.get("bots.directory_visibility").unwrap(), "PRIVATE");
    }
}
