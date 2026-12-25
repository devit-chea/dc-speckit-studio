# System Design `SystemDesignMutationOp` Reference

Authoritative schema for the `operations` array passed to `sd_propose_changes` (1 to 2,000 operations per proposal). Every canonical change executes deterministically through `SdOpEngine` inside a dry-run sandbox during proposal staging and inside a single SQLite transaction upon human approval.

## Tool Parameters (`sd_propose_changes`)

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `projectId` | `string` | Yes | `^[a-z0-9][a-z0-9._-]{0,63}$` |
| `title` | `string` | Yes | 1–160 chars |
| `rationale` | `string` | No | Max 4,000 chars |
| `conversationId` | `string` | No | Max 128 chars (pass active System Design conversation ID if provided) |
| `sessionId` | `string` | No | Max 128 chars |
| `operations` | `SystemDesignMutationOp[]` | Yes | 1–2,000 items |

## Key Cross-Referencing & Ordering Rules

- **Canonical Keys (`EntityKey`)**: Must match `^[a-z0-9][a-z0-9_-]{0,63}$` (lowercase letters, digits, `_`, `-`; e.g., `bc_payments`, `tb_internal`, `api_gateway`, `order_db`, `flow_checkout`).
- **In-Batch Resolution**: Operations execute in array order. Later operations in the same batch may reference entities created earlier in the batch by either `key` or `id` (fields ending in `KeyOrId`, `includeElementKeys`, `includeDeploymentNodeKeys`, `linkedElementKeys`).
- **Recommended Batch Order**:
  1. `create_bounded_context` / `create_trust_boundary`
  2. `create_element` (parents before children: `actor`, `external_system`, `system` -> `container` -> `component`)
  3. `create_relationship`
  4. `create_deployment_node` (parents before children: `environment` -> `region` -> `vpc` -> `cluster`/`managed_service`)
  5. `upsert_deployment_placement`
  6. `create_flow` / `replace_flow_steps`
  7. `create_view` / `update_view`
  8. `create_nfr` / `upsert_capacity_estimate` / `create_adr`

## Shared Enums & Value Types

- **`SystemProfile`**: `"general_hybrid" | "web_saas" | "modular_monolith" | "mobile_desktop_offline" | "data_streaming" | "ai_ml_agentic" | "iot_embedded_edge" | "enterprise_on_prem" | "realtime_gaming_p2p" | "library_sdk_cli"`
- **`SecurityTier`**: `"public" | "client_device" | "edge_field" | "dmz" | "partner_b2b" | "internal" | "restricted" | "air_gapped" | "external"`
- **`ElementKind`**: `"actor" | "system" | "container" | "component" | "external_system"`
- **`ElementSubtype`**: Per-kind universal catalog — `actor` (`human_user`, `internal_operator`, `organization_partner`, `automated_bot`, `hardware_actor`), `system` (`saas_platform`, `monolith_system`, `client_suite`, `data_platform`, `ai_platform`, `embedded_product`, `enterprise_system`), `container` (`web_app`, `mobile_app`, `desktop_app`, `cli_app`, `browser_extension`, `service`, `worker`, `scheduler`, `serverless_function`, `api_gateway`, `load_balancer`, `cdn`, `firewall_waf`, `service_mesh`, `database`, `embedded_db`, `cache`, `queue`, `event_stream`, `object_storage`, `search_index`, `data_warehouse`, `vector_store`, `file_system`, `ai_agent`, `llm_runtime`, `ml_pipeline`, `tool_server`, `firmware`, `edge_gateway`, `sensor_actuator`, `hsm_security`), `component` (`api_handler`, `domain_service`, `repository_dao`, `adapter_connector`, `ui_module`, `middleware`, `state_store`, `background_processor`, `ml_model`, `driver_hal`, `plugin_extension`), `external_system` (`saas_api`, `payment_clearing`, `identity_provider`, `data_feed`, `regulatory_system`, `legacy_mainframe`, `partner_b2b`), plus shared `"default" | "other"`. Any element also accepts `customStereotype` (0–64 chars).
- **`CriticalityTier`**: `"critical" | "high" | "medium" | "low"`
- **`CommunicationMode`**: `"sync" | "async" | "streaming" | "batch" | "bidirectional" | "pubsub" | "offline_sync" | "local_ipc"`
- **`DataClassification`**: `"public" | "internal" | "confidential" | "pii" | "pci" | "phi" | "financial_regulated" | "secret_key" | "telemetry"`
- **`DeploymentNodeKind`**: `"environment" | "region" | "availability_zone" | "vpc" | "subnet" | "cluster" | "compute_node" | "managed_service" | "on_prem_datacenter" | "physical_host" | "edge_gateway" | "iot_device" | "user_device" | "cdn_edge" | "air_gapped_enclave" | "saas_hosted"`
- **`ScalingMode`**: `"fixed" | "horizontal_auto" | "serverless" | "active_active" | "active_passive" | "per_user_device" | "per_tenant" | "embedded_single_node" | "batch_ephemeral" | "edge_distributed"`
- **`FlowStepType`**: `"sequential" | "branch" | "parallel" | "async"`
- **`ViewType`**: `"context" | "container" | "component" | "deployment" | "flow" | "custom"`
- **`ViewDensity`**: `"auto" | "full" | "compact" | "minimal"`
- **`NfrCategory`**: `"availability" | "latency" | "throughput" | "scalability" | "reliability_dr" | "security" | "compliance" | "consistency" | "durability" | "observability" | "maintainability" | "offline_resilience" | "safety_determinism" | "resource_power" | "usability_accessibility" | "ai_quality" | "cost"`
- **`CapacityWorkloadModel`**: `"user_traffic" | "event_stream" | "batch_pipeline" | "ai_llm_inference" | "client_embedded"`
- **`NfrPriority`**: `"must" | "should" | "could"`
- **`AdrStatus`**: `"proposed" | "accepted" | "deprecated" | "superseded"`

### `SdFlowStepInput` (used in `create_flow.steps` and `replace_flow_steps.steps`)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `stepOrder` | `number` | No | Positive integer (`>= 1`; defaults to 1-based array position) |
| `stepLabel` | `string` | No | Max 24 chars (e.g. `"1"`, `"2a"`, `"3"`) |
| `stepType` | `FlowStepType` | No | Defaults to `"sequential"` |
| `sourceKeyOrId` | `string` | Yes | Canonical key or ID of source element |
| `targetKeyOrId` | `string` | Yes | Canonical key or ID of target element |
| `relationshipKeyOrId` | `string \| null` | No | Optional relationship key or ID traversed by this step |
| `description` | `string` | Yes | 1–500 chars |
| `conditionLabel` | `string` | No | Max 200 chars (for `branch` steps) |
| `payloadSummary` | `string` | No | Max 500 chars |
| `failureModeNote` | `string` | No | Max 500 chars (retries, timeouts, DLQ, circuit breaker) |

---

## All 32 Operations

### Bounded Contexts (1–3)

1. **`create_bounded_context`**:
   `{ op: "create_bounded_context", key: EntityKey, name: string (1..120), description?: string (max 2000), owner?: string (max 120), colorToken?: string (max 32) }`
2. **`update_bounded_context`**:
   `{ op: "update_bounded_context", keyOrId: string, name?: string, description?: string, owner?: string, colorToken?: string }`
3. **`delete_bounded_context`**:
   `{ op: "delete_bounded_context", keyOrId: string }` *(non-destructive: detaches member elements and flows)*

### Trust Boundaries (4–6)

4. **`create_trust_boundary`**:
   `{ op: "create_trust_boundary", key: EntityKey, name: string (1..120), securityTier: SecurityTier, description?: string (max 2000), colorToken?: string (max 32) }`
5. **`update_trust_boundary`**:
   `{ op: "update_trust_boundary", keyOrId: string, name?: string, securityTier?: SecurityTier, description?: string, colorToken?: string }`
6. **`delete_trust_boundary`**:
   `{ op: "delete_trust_boundary", keyOrId: string }` *(non-destructive: detaches elements and deployment nodes)*

### Canonical Architecture Elements (7–9)

7. **`create_element`**:
   ```json
   {
     "op": "create_element",
     "key": "order_service",
     "name": "Order Service",
     "kind": "container",
     "subtype": "service",
     "parentKeyOrId": "commerce_platform",
     "boundedContextKeyOrId": "bc_orders",
     "trustBoundaryKeyOrId": "tb_internal",
     "technology": "TypeScript / Fastify",
     "responsibility": "Validates carts, creates orders, and emits OrderPlaced events",
     "owner": "Checkout Team",
     "criticality": "critical",
     "tags": ["tier-1", "orders"],
     "notes": "Idempotency key enforced on POST /orders"
   }
   ```
   - Required: `op`, `key`, `name`, `kind`.
   - Optional: `subtype`, `parentKeyOrId` (`string | null`), `boundedContextKeyOrId` (`string | null`), `trustBoundaryKeyOrId` (`string | null`), `technology` (max 200), `responsibility` (max 1000), `owner` (max 120), `criticality`, `tags` (max 20 items, 1–40 chars each), `notes` (max 8000).
8. **`update_element`**:
   `{ op: "update_element", keyOrId: string, name?: string, kind?: ElementKind, subtype?: ElementSubtype, parentKeyOrId?: string | null, boundedContextKeyOrId?: string | null, trustBoundaryKeyOrId?: string | null, technology?: string, responsibility?: string, owner?: string, criticality?: CriticalityTier, tags?: string[], notes?: string }`
9. **`delete_element`**:
   `{ op: "delete_element", keyOrId: string }` *(destructive: cascades relationships, placements, flow steps, view nodes, NFR/ADR links; surfaces full blast radius)*

### Relationships (10–12)

10. **`create_relationship`**:
    ```json
    {
      "op": "create_relationship",
      "key": "rel_gw_to_orders",
      "sourceKeyOrId": "api_gateway",
      "targetKeyOrId": "order_service",
      "label": "Forwards authenticated checkout requests",
      "communicationMode": "sync",
      "protocol": "gRPC / HTTP2",
      "authMechanism": "mTLS + JWT",
      "encryptionNote": "TLS 1.3",
      "dataClassification": "pii",
      "latencyBudgetMs": 120,
      "throughputNote": "2,500 peak RPS",
      "notes": "Circuit breaker opens after 5 consecutive 5xx responses"
    }
    ```
    - Required: `op`, `key`, `sourceKeyOrId`, `targetKeyOrId`, `label` (1–200 chars).
    - Optional: `communicationMode`, `protocol` (max 120), `authMechanism` (max 120), `encryptionNote` (max 120), `dataClassification`, `latencyBudgetMs` (`int 0..3600000 | null`), `throughputNote` (max 120), `notes` (max 4000).
11. **`update_relationship`**:
    `{ op: "update_relationship", keyOrId: string, label?: string, communicationMode?: CommunicationMode, protocol?: string, authMechanism?: string, encryptionNote?: string, dataClassification?: DataClassification, latencyBudgetMs?: number | null, throughputNote?: string, notes?: string }`
12. **`delete_relationship`**:
    `{ op: "delete_relationship", keyOrId: string }`

### Deployment Topology (13–17)

13. **`create_deployment_node`**:
    `{ op: "create_deployment_node", key: EntityKey, name: string (1..120), nodeKind: DeploymentNodeKind, environment?: string (max 64), parentNodeKeyOrId?: string | null, technology?: string (max 200), trustBoundaryKeyOrId?: string | null, notes?: string (max 4000) }`
14. **`update_deployment_node`**:
    `{ op: "update_deployment_node", keyOrId: string, name?: string, nodeKind?: DeploymentNodeKind, environment?: string, parentNodeKeyOrId?: string | null, technology?: string, trustBoundaryKeyOrId?: string | null, notes?: string }`
15. **`delete_deployment_node`**:
    `{ op: "delete_deployment_node", keyOrId: string }` *(destructive: cascades child nodes and placements)*
16. **`upsert_deployment_placement`**:
    `{ op: "upsert_deployment_placement", deploymentNodeKeyOrId: string, elementKeyOrId: string, replicas?: number (int 0..100000), scalingMode?: ScalingMode, redundancyNote?: string (max 500) }`
17. **`delete_deployment_placement`**:
    `{ op: "delete_deployment_placement", deploymentNodeKeyOrId: string, elementKeyOrId: string }`

### Runtime Flows (18–21)

18. **`create_flow`**:
    `{ op: "create_flow", key: EntityKey, name: string (1..140), description?: string (max 2000), boundedContextKeyOrId?: string | null, steps?: SdFlowStepInput[] (max 200) }`
19. **`update_flow`**:
    `{ op: "update_flow", keyOrId: string, name?: string, description?: string, boundedContextKeyOrId?: string | null }`
20. **`replace_flow_steps`**:
    `{ op: "replace_flow_steps", flowKeyOrId: string, steps: SdFlowStepInput[] (max 200) }` *(atomic step list replacement/reordering)*
21. **`delete_flow`**:
    `{ op: "delete_flow", keyOrId: string }`

### Architecture Views (22–24)

22. **`create_view`**:
    `{ op: "create_view", key: EntityKey, name: string (1..140), viewType: ViewType, scopeElementKeyOrId?: string | null, boundedContextKeyOrId?: string | null, flowKeyOrId?: string | null, includeElementKeys?: string[] (max 500), includeDeploymentNodeKeys?: string[] (max 500) }`
23. **`update_view`**:
    `{ op: "update_view", keyOrId: string, name?: string, density?: ViewDensity, activePerspective?: string (max 64), includeElementKeys?: string[] (max 500), removeElementKeys?: string[] (max 500) }`
24. **`delete_view`**:
    `{ op: "delete_view", keyOrId: string }`

### Governance — NFRs (25–27)

25. **`create_nfr`**:
    `{ op: "create_nfr", key: EntityKey, category: NfrCategory, title: string (1..160), targetMetric: string (1..200), priority?: NfrPriority, rationale?: string (max 2000), verificationApproach?: string (max 2000), linkedElementKeys?: string[] (max 200) }`
26. **`update_nfr`**:
    `{ op: "update_nfr", keyOrId: string, category?: NfrCategory, title?: string, targetMetric?: string, priority?: NfrPriority, rationale?: string, verificationApproach?: string, linkedElementKeys?: string[] }`
27. **`delete_nfr`**:
    `{ op: "delete_nfr", keyOrId: string }`

### Governance — Capacity Estimates (28–29)

28. **`upsert_capacity_estimate`** (Multi-Model):
    `{ op: "upsert_capacity_estimate", key: EntityKey, name: string (1..140), workloadModel?: CapacityWorkloadModel (default "user_traffic"), inputs?: Record<string, number | string>, dau?: number, requestsPerUserPerDay?: number, ..., notes?: string (max 4000) }`
    - Supports 5 models: `user_traffic`, `event_stream` (`activeProducers`, `eventsPerProducerPerHour`, `burstMultiplier`, `avgEventKb`, `retentionDays`, `replicationFactor`), `batch_pipeline` (`recordsPerRun`, `avgRecordKb`, `runsPerDay`, `batchWindowMinutes`, `retentionDays`, `processingAmplification`), `ai_llm_inference` (`requestsPerMinute`, `avgInputTokens`, `avgOutputTokens`, `peakMultiplier`, `avgLatencySeconds`, `costPer1kInputUsd`, `costPer1kOutputUsd`), `client_embedded` (`localStorageQuotaMb`, `ramBudgetMb`, `offlineHoursMax`, `eventsPerHourOffline`, `avgSyncPayloadKb`, `syncIntervalMinutes`).
29. **`delete_capacity_estimate`**:
    `{ op: "delete_capacity_estimate", keyOrId: string }`

### Governance — ADRs (30–32)

30. **`create_adr`**:
    `{ op: "create_adr", adrNumber?: number (int 1..100000), title: string (1..180), status?: AdrStatus, context?: string (max 8000), decision?: string (max 8000), consequences?: string (max 8000), supersededByAdrNumber?: number | null, linkedElementKeys?: string[] (max 200) }`
31. **`update_adr`**:
    `{ op: "update_adr", idOrNumber: string | number, title?: string, status?: AdrStatus, context?: string, decision?: string, consequences?: string, supersededByAdrNumber?: number | null, linkedElementKeys?: string[] }`
32. **`delete_adr`**:
    `{ op: "delete_adr", idOrNumber: string | number }`

### Project Profiles & Audited Diagnostic Waivers (33–35)

33. **`update_project_profiles`**:
    `{ op: "update_project_profiles", profiles: SystemProfile[] (max 10) }`
34. **`upsert_diagnostic_waiver`**:
    `{ op: "upsert_diagnostic_waiver", code: SdDiagnosticCode, entityType: "element" | "relationship" | "flow" | "adr" | "deployment_node", entityKeyOrId: string, rationale: string (1..2000), adrIdOrNumber?: string | number | null }`
35. **`delete_diagnostic_waiver`**:
    `{ op: "delete_diagnostic_waiver", code: SdDiagnosticCode, entityType: "element" | "relationship" | "flow" | "adr" | "deployment_node", entityKeyOrId: string }`

---

## Zero-Warning Greenfield Batch Example

```json
{
  "projectId": "payments-arch",
  "title": "Bootstrap core checkout architecture with deployment and governance",
  "rationale": "Establishes bounded context, trust boundaries, C4 containers, redundant deployment, checkout runtime flow, NFRs, capacity sizing, and ADR-001.",
  "operations": [
    {
      "op": "create_bounded_context",
      "key": "bc_orders",
      "name": "Orders",
      "owner": "Checkout Team",
      "colorToken": "blue"
    },
    {
      "op": "create_trust_boundary",
      "key": "tb_dmz",
      "name": "Public Edge DMZ",
      "securityTier": "dmz",
      "colorToken": "amber"
    },
    {
      "op": "create_trust_boundary",
      "key": "tb_internal",
      "name": "Internal VPC",
      "securityTier": "internal",
      "colorToken": "teal"
    },
    {
      "op": "create_element",
      "key": "customer",
      "name": "Customer",
      "kind": "actor",
      "responsibility": "Places orders via web and mobile clients"
    },
    {
      "op": "create_element",
      "key": "commerce_platform",
      "name": "Commerce Platform",
      "kind": "system",
      "boundedContextKeyOrId": "bc_orders",
      "owner": "Checkout Team",
      "criticality": "critical"
    },
    {
      "op": "create_element",
      "key": "api_gateway",
      "name": "API Gateway",
      "kind": "container",
      "subtype": "api_gateway",
      "parentKeyOrId": "commerce_platform",
      "boundedContextKeyOrId": "bc_orders",
      "trustBoundaryKeyOrId": "tb_dmz",
      "technology": "Envoy / Kong",
      "owner": "Platform Edge Team",
      "criticality": "critical"
    },
    {
      "op": "create_element",
      "key": "order_service",
      "name": "Order Service",
      "kind": "container",
      "subtype": "service",
      "parentKeyOrId": "commerce_platform",
      "boundedContextKeyOrId": "bc_orders",
      "trustBoundaryKeyOrId": "tb_internal",
      "technology": "TypeScript / Fastify",
      "owner": "Checkout Team",
      "criticality": "critical"
    },
    {
      "op": "create_element",
      "key": "order_db",
      "name": "Orders PostgreSQL",
      "kind": "container",
      "subtype": "database",
      "parentKeyOrId": "commerce_platform",
      "boundedContextKeyOrId": "bc_orders",
      "trustBoundaryKeyOrId": "tb_internal",
      "technology": "PostgreSQL 16 Multi-AZ",
      "owner": "Checkout Team",
      "criticality": "critical"
    },
    {
      "op": "create_relationship",
      "key": "rel_customer_gw",
      "sourceKeyOrId": "customer",
      "targetKeyOrId": "api_gateway",
      "label": "Submits checkout requests",
      "communicationMode": "sync",
      "protocol": "HTTPS/REST",
      "authMechanism": "OAuth2 JWT",
      "encryptionNote": "TLS 1.3",
      "dataClassification": "pii",
      "latencyBudgetMs": 200
    },
    {
      "op": "create_relationship",
      "key": "rel_gw_orders",
      "sourceKeyOrId": "api_gateway",
      "targetKeyOrId": "order_service",
      "label": "Routes authenticated order calls",
      "communicationMode": "sync",
      "protocol": "gRPC",
      "authMechanism": "mTLS + JWT",
      "encryptionNote": "TLS 1.3",
      "dataClassification": "pii",
      "latencyBudgetMs": 120
    },
    {
      "op": "create_relationship",
      "key": "rel_orders_db",
      "sourceKeyOrId": "order_service",
      "targetKeyOrId": "order_db",
      "label": "Persists orders transactionally",
      "communicationMode": "sync",
      "protocol": "PostgreSQL TLS",
      "authMechanism": "IAM DB Auth",
      "encryptionNote": "TLS 1.3",
      "dataClassification": "pii",
      "latencyBudgetMs": 40
    },
    {
      "op": "create_deployment_node",
      "key": "prod_eks",
      "name": "Prod EKS Cluster",
      "nodeKind": "cluster",
      "environment": "production",
      "technology": "AWS EKS (3 AZs)",
      "trustBoundaryKeyOrId": "tb_internal"
    },
    {
      "op": "create_deployment_node",
      "key": "prod_rds",
      "name": "Prod RDS Multi-AZ",
      "nodeKind": "managed_service",
      "environment": "production",
      "technology": "Amazon RDS PostgreSQL",
      "trustBoundaryKeyOrId": "tb_internal"
    },
    {
      "op": "upsert_deployment_placement",
      "deploymentNodeKeyOrId": "prod_eks",
      "elementKeyOrId": "api_gateway",
      "replicas": 3,
      "scalingMode": "horizontal_auto",
      "redundancyNote": "Spread across 3 AZs"
    },
    {
      "op": "upsert_deployment_placement",
      "deploymentNodeKeyOrId": "prod_eks",
      "elementKeyOrId": "order_service",
      "replicas": 3,
      "scalingMode": "horizontal_auto",
      "redundancyNote": "Spread across 3 AZs"
    },
    {
      "op": "upsert_deployment_placement",
      "deploymentNodeKeyOrId": "prod_rds",
      "elementKeyOrId": "order_db",
      "replicas": 2,
      "scalingMode": "active_passive",
      "redundancyNote": "Synchronous Multi-AZ standby"
    },
    {
      "op": "create_flow",
      "key": "flow_checkout",
      "name": "Checkout Order Placement",
      "boundedContextKeyOrId": "bc_orders",
      "steps": [
        {
          "stepOrder": 1,
          "stepType": "sequential",
          "sourceKeyOrId": "customer",
          "targetKeyOrId": "api_gateway",
          "relationshipKeyOrId": "rel_customer_gw",
          "description": "POST /v1/orders with idempotency key"
        },
        {
          "stepOrder": 2,
          "stepType": "sequential",
          "sourceKeyOrId": "api_gateway",
          "targetKeyOrId": "order_service",
          "relationshipKeyOrId": "rel_gw_orders",
          "description": "Verify JWT and forward CreateOrder RPC"
        },
        {
          "stepOrder": 3,
          "stepType": "sequential",
          "sourceKeyOrId": "order_service",
          "targetKeyOrId": "order_db",
          "relationshipKeyOrId": "rel_orders_db",
          "description": "Insert order and outbox event atomically"
        }
      ]
    },
    {
      "op": "create_nfr",
      "key": "nfr_checkout_p99",
      "category": "latency",
      "title": "Checkout p99 latency",
      "targetMetric": "<= 250ms p99",
      "priority": "must",
      "linkedElementKeys": ["api_gateway", "order_service", "order_db"]
    },
    {
      "op": "upsert_capacity_estimate",
      "key": "cap_checkout",
      "name": "Checkout Workload",
      "dau": 500000,
      "requestsPerUserPerDay": 4,
      "readWriteRatio": "4:1",
      "peakMultiplier": 5,
      "avgRequestKb": 4,
      "avgResponseKb": 8,
      "avgRecordKb": 2,
      "retentionYears": 7,
      "cacheHotRatio": 0.2
    },
    {
      "op": "create_adr",
      "adrNumber": 1,
      "title": "Use PostgreSQL Multi-AZ for transactional orders",
      "status": "accepted",
      "context": "Checkout requires ACID durability and strict idempotency guarantees.",
      "decision": "Store canonical orders and transactional outbox rows in PostgreSQL Multi-AZ.",
      "consequences": "Strong consistency with predictable failover; read scaling handled via read replicas.",
      "linkedElementKeys": ["order_service", "order_db"]
    }
  ]
}
```
