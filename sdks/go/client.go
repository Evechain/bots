// Package evechainbots is the Go SDK for Evechain Web4 Entity operations.
package evechainbots

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/zeebo/blake3"
)

const Version = "v0.0.1"
const SupportedProtocolVersion = "vector-network/2.0.0"

type EntityType string

const (
	EntityPersonal EntityType = "PERSONAL"
	EntityOrganization EntityType = "ORGANIZATION"
	EntityBusiness EntityType = "BUSINESS"
	EntityDAO EntityType = "DAO"
	EntityProject EntityType = "PROJECT"
	EntityGroup EntityType = "GROUP"
	EntityInstitution EntityType = "INSTITUTION"
	EntityOther EntityType = "OTHER"
)

type NetworkInfo struct {
	NetworkID string `json:"network_id"`
	ProtocolVersion string `json:"protocol_version"`
	Web4Enabled *bool `json:"web4_enabled,omitempty"`
	Height uint64 `json:"height,omitempty"`
}

type Signer interface {
	PublicKeyHex() string
	Sign(message []byte) []byte
}

type Ed25519Signer struct {
	private ed25519.PrivateKey
	public ed25519.PublicKey
}

func NewEd25519Signer() (*Ed25519Signer, error) {
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil { return nil, fmt.Errorf("generate Ed25519 key: %w", err) }
	return &Ed25519Signer{private: private, public: public}, nil
}

func Ed25519SignerFromSeed(seed []byte) (*Ed25519Signer, error) {
	if len(seed) != ed25519.SeedSize { return nil, errors.New("Ed25519 seed must be exactly 32 bytes") }
	private := ed25519.NewKeyFromSeed(seed)
	public := private.Public().(ed25519.PublicKey)
	return &Ed25519Signer{private: private, public: public}, nil
}

func (s *Ed25519Signer) PublicKeyHex() string { return hex.EncodeToString(s.public) }
func (s *Ed25519Signer) PrivateSeedHex() string { return hex.EncodeToString(s.private.Seed()) }
func (s *Ed25519Signer) Sign(message []byte) []byte { return ed25519.Sign(s.private, message) }

type NonceProvider interface {
	Reserve(networkID, actorPublicKey string, minimumNextNonce uint64) (uint64, error)
}

// InMemoryNonceProvider is process-local and should be replaced by durable storage in long-lived services.
type InMemoryNonceProvider struct {
	mu sync.Mutex
	next map[string]uint64
}

func NewInMemoryNonceProvider() *InMemoryNonceProvider {
	return &InMemoryNonceProvider{next: make(map[string]uint64)}
}

func (p *InMemoryNonceProvider) Reserve(networkID, actorPublicKey string, minimumNextNonce uint64) (uint64, error) {
	if minimumNextNonce < 1 { return 0, errors.New("minimum nonce must be positive") }
	key := networkID + ":" + strings.ToLower(actorPublicKey)
	p.mu.Lock()
	defer p.mu.Unlock()
	nonce := p.next[key]
	if nonce < minimumNextNonce { nonce = minimumNextNonce }
	if nonce == ^uint64(0) { return 0, errors.New("nonce space exhausted") }
	p.next[key] = nonce + 1
	return nonce, nil
}

type Client struct {
	BaseURL string
	ExpectedNetworkID string
	HTTP *http.Client
	Nonces NonceProvider
	mu sync.Mutex
	info *NetworkInfo
}

func NewClient(baseURL string) (*Client, error) {
	if !(strings.HasPrefix(strings.ToLower(baseURL), "http://") || strings.HasPrefix(strings.ToLower(baseURL), "https://")) {
		return nil, errors.New("Evechain API URL must use http or https")
	}
	return &Client{
		BaseURL: strings.TrimRight(baseURL, "/"),
		HTTP: &http.Client{Timeout: 20 * time.Second},
		Nonces: NewInMemoryNonceProvider(),
	}, nil
}

func canonicalJSON(value any) ([]byte, error) {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil { return nil, err }
	return bytes.TrimSuffix(buffer.Bytes(), []byte("\n")), nil
}

func newID(prefix string) (string, error) {
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil { return "", err }
	return prefix + "_" + hex.EncodeToString(random), nil
}

func (c *Client) request(ctx context.Context, route string, payload any, output any) error {
	var body io.Reader
	if payload != nil {
		encoded, err := json.Marshal(payload)
		if err != nil { return err }
		body = bytes.NewReader(encoded)
	}
	method := "GET"
	if payload != nil { method = "POST" }
	req, err := http.NewRequestWithContext(ctx, method, c.BaseURL+route, body)
	if err != nil { return err }
	req.Header.Set("Content-Type", "application/json")
	httpClient := c.HTTP
	if httpClient == nil { httpClient = http.DefaultClient }
	response, err := httpClient.Do(req)
	if err != nil { return fmt.Errorf("Evechain request: %w", err) }
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, 8<<20))
	if err != nil { return err }
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		var detail map[string]any
		_ = json.Unmarshal(data, &detail)
		if message, ok := detail["message"].(string); ok {
			return fmt.Errorf("Evechain API %d: %s", response.StatusCode, message)
		}
		return fmt.Errorf("Evechain API request failed with status %d", response.StatusCode)
	}
	if output == nil || len(data) == 0 { return nil }
	if err := json.Unmarshal(data, output); err != nil { return fmt.Errorf("decode Evechain response: %w", err) }
	return nil
}

func (c *Client) Connect(ctx context.Context) (NetworkInfo, error) {
	var info NetworkInfo
	if err := c.request(ctx, "/v1/network/info", nil, &info); err != nil { return info, err }
	if info.NetworkID == "" || info.ProtocolVersion == "" { return info, errors.New("core returned incomplete network identity") }
	if info.ProtocolVersion != SupportedProtocolVersion {
		return info, fmt.Errorf("unsupported Evechain protocol version: %s", info.ProtocolVersion)
	}
	if c.ExpectedNetworkID != "" && c.ExpectedNetworkID != info.NetworkID {
		return info, errors.New("connected network ID differs from configured network")
	}
	if info.Web4Enabled != nil && !*info.Web4Enabled { return info, errors.New("Web4 is disabled on this network") }
	c.mu.Lock()
	c.info = &info
	c.mu.Unlock()
	return info, nil
}

func (c *Client) networkInfo(ctx context.Context) (NetworkInfo, error) {
	c.mu.Lock()
	if c.info != nil { info := *c.info; c.mu.Unlock(); return info, nil }
	c.mu.Unlock()
	return c.Connect(ctx)
}

type CreateEntityInput struct {
	EntityID string
	EntityType EntityType
	Name string
	ParentEntityID *string
	Metadata map[string]string
}

func (c *Client) CreateEntity(ctx context.Context, input CreateEntityInput, signer Signer) (map[string]any, error) {
	if strings.TrimSpace(input.Name) == "" { return nil, errors.New("Entity name is required") }
	if signer == nil { return nil, errors.New("Entity signer is required") }
	info, err := c.networkInfo(ctx)
	if err != nil { return nil, err }
	actor := strings.ToLower(strings.TrimSpace(signer.PublicKeyHex()))
	publicBytes, err := hex.DecodeString(actor)
	if err != nil || len(publicBytes) != ed25519.PublicKeySize {
		return nil, errors.New("signer must expose a 32-byte Ed25519 public key")
	}
	entityID := input.EntityID
	if entityID == "" { entityID, err = newID("ent"); if err != nil { return nil, err } }
	requestID, err := newID("req")
	if err != nil { return nil, err }
	if c.Nonces == nil { return nil, errors.New("a nonce provider must be configured") }
	nonce, err := c.Nonces.Reserve(info.NetworkID, actor, 1)
	if err != nil { return nil, err }
	timestamp := time.Now().UnixMilli()
	parentID := any(nil)
	if input.ParentEntityID != nil { parentID = *input.ParentEntityID }
	metadata := input.Metadata
	if metadata == nil { metadata = map[string]string{} }
	operation := map[string]any{
		"op": "CreateEntity",
		"payload": map[string]any{
			"entity_id": entityID, "entity_type": input.EntityType,
			"name": strings.TrimSpace(input.Name), "parent_entity_id": parentID,
			"metadata": metadata,
		},
	}
	operationBytes, err := canonicalJSON(operation)
	if err != nil { return nil, err }
	hash := blake3.Sum256(operationBytes)
	signingValue := map[string]any{
		"actor_pubkey": actor, "network_id": info.NetworkID, "nonce": nonce,
		"payload_hash": hex.EncodeToString(hash[:]), "request_id": requestID, "timestamp_ms": timestamp,
	}
	signingBytes, err := canonicalJSON(signingValue)
	if err != nil { return nil, err }
	signature := hex.EncodeToString(signer.Sign(signingBytes))
	envelope := map[string]any{
		"request_id": requestID, "network_id": info.NetworkID, "actor_pubkey": actor,
		"nonce": nonce, "timestamp_ms": timestamp, "signature": signature, "operation": operation,
	}
	var result map[string]any
	if err := c.request(ctx, "/v1/transactions", envelope, &result); err != nil { return nil, err }
	return result, nil
}

func BuildEntityBotMetadata(provider, modelID string) (map[string]string, error) {
	if strings.TrimSpace(provider) == "" || strings.TrimSpace(modelID) == "" {
		return nil, errors.New("Entity model provider and model ID are required")
	}
	return map[string]string{
		"bots.schema": "1",
		"bots.directory_visibility": "PRIVATE",
		"bots.scope.kind": "NETWORK",
		"bots.ghost": "false",
		"bots.model.provider": provider,
		"bots.model.id": modelID,
		"bots.model.profile": "entity-adaptation-v1",
		"bots.agent_policy": "default-v1",
	}, nil
}
