---
name: system-design-studio
description: Design, inspect, validate, and evolve isolated System Design architectures in Spec Kit Studio using the sd_* MCP tools and human-reviewed ChangeProposals. Use when asked to model C4 systems, containers, components, relationships, bounded contexts, trust boundaries, deployment topologies, runtime flows, NFRs, capacity estimates, or ADRs, or when auditing architecture diagnostics.
license: MIT
compatibility: Requires speckit-mcp connected to speckit-system-design (read-write mode required for sd_propose_changes).
metadata:
  author: speckit-studio
  version: "1.0.0"
allowed-tools: sd_get_summary sd_search_architecture sd_get_element_neighborhood sd_get_flow sd_list_governance sd_list_diagnostics sd_propose_changes
---

# System Design Studio

Use this skill whenever working on an isolated System Design project in Spec Kit Studio.

## Core Rules

1. **Never mutate canonical architecture directly.** Submit all edits through `sd_propose_changes`, which stages a validated `pending` ChangeProposal for human review and approval in Studio. If MCP write tools are unavailable, emit a fenced ```` ```sd-proposal ```` JSON block.
2. **Read before proposing.** Always inspect the current landscape (`sd_get_summary`, `sd_search_architecture`, `sd_get_element_neighborhood`, `sd_get_flow`, `sd_list_governance`, `sd_list_diagnostics`) before staging changes so you never duplicate keys or break existing references.
3. **Use canonical lowercase keys for batch cross-referencing.** Every newly created entity should provide a readable project-unique `key` matching `^[a-z0-9][a-z0-9_-]{0,63}$` (e.g., `bc_orders`, `tb_dmz`, `api_gateway`, `order_db`, `flow_checkout`). Later operations in the same `operations` array may reference earlier entities by `key` or `id` in array order.
4. **Target 0 errors and 0 warnings.** Validate every proposal against the 10-rule diagnostic checklist below and inspect `validation.errors`, `validation.warnings`, and `validation.postApplyDiagnosticsDelta` in the `sd_propose_changes` response.
5. **Cite architecture artifacts with clickable links.** Always cite elements as `[[element:<key>]]`, runtime flows as `[[flow:<key>]]`, and ADRs as `[[adr:<number>]]` (e.g., `[[element:api_gateway]]`, `[[flow:checkout]]`, `[[adr:1]]`). Pass `projectId` (and `conversationId` when provided in prompt context) to `sd_propose_changes`.

## 8-Stage Agentic System Design Lifecycle

Progress through these stages (adapting to existing project state discovered in Stage 1):

1. **Requirements & Scope** — Orient with `sd_get_summary(projectId)` and `sd_list_governance(projectId)`. Clarify functional scope, actors, external systems, and bounded contexts.
2. **NFRs & Capacity Sizing** — Capture measurable targets (`create_nfr`) across availability, latency, throughput, security, consistency, durability, observability, and cost, plus back-of-the-envelope workloads (`upsert_capacity_estimate`, where the server deterministically derives avg/peak RPS, ingress/egress Mbps, daily/total storage GB, and cache GB).
3. **Context & Container Modeling** — Establish `create_bounded_context` and `create_trust_boundary` frames first, then model `actor`, `external_system`, `system`, and `container` elements (`create_element`) and typed `create_relationship` edges with protocols, auth, encryption, and latency budgets.
4. **Component Decomposition** — Decompose complex or critical containers into internal `component` elements (`parentKeyOrId` pointing to their owning `container`) and scoped `component` views (`create_view`).
5. **Runtime Flows** — Trace critical end-to-end journeys using `create_flow` / `replace_flow_steps` with sequential, branch, parallel, or async steps linked to canonical elements and relationships, including payload summaries and failure modes.
6. **Deployment Topology** — Model cloud environments, regions, AZs, VPCs, subnets, clusters, compute nodes, and managed services (`create_deployment_node`), then map containers via `upsert_deployment_placement` with replica counts and scaling/redundancy modes.
7. **Threat & Bottleneck Review** — Run `sd_list_diagnostics(projectId)`, inspect cross-boundary traffic and critical paths with `sd_get_element_neighborhood`, verify zero SPOFs, zero direct public-to-datastore paths, and zero synchronous dependency cycles.
8. **ADR Drafting** — Record significant trade-offs, technology selections, and structural decisions via `create_adr` (or `update_adr`) linked to affected elements via `linkedElementKeys`.

## Flexible C4 Hierarchy Rules

Every `parentKeyOrId` must obey non-cyclic downward C4 containment (violating these triggers `INVALID_HIERARCHY`):

| Child `kind` | Allowed `parentKeyOrId` target `kind` | Notes |
| --- | --- | --- |
| `actor` | `null` (top-level only) | Actors cannot be nested inside another element. |
| `external_system` | `null` (top-level only) | External systems are top-level context participants. |
| `system` | `null` or `system` | Top-level software system or nested sub-system. |
| `container` | `null`, `system`, or `container` | Deployable app/service/store inside a system OR embedded inside a host container (e.g., local SQLite inside mobile/desktop app). |
| `component` | `container` or `component` | Internal module inside a container OR nested sub-module inside a parent component (modular monoliths, SDKs, firmware). |

- Circular `parentElementId` chains are forbidden (`INVALID_HIERARCHY`).
- Use per-kind `subtype` values across all 5 kinds (or `customStereotype` for specialized domain constructs like `"SWIFT Gateway"` or `"FPGA"`).

## Context-Aware Diagnostic Checklist & Waivers

All proposals are dry-run validated against the deterministic `SdValidatorService`:

| # | Code | Severity | How to Satisfy (Zero-Warning Target) |
| --- | --- | --- | --- |
| 1 | `PUBLIC_TO_DATASTORE` | `error` | Route external/public traffic through an intermediary. Valid local on-device stores (`embedded_db`/`file_system` via `local_ipc`) and authenticated+encrypted broker/warehouse ingress are automatically exempted. |
| 2 | `TRUST_BOUNDARY_UNSECURED` | `warning` | Whenever source and target have different `trustBoundaryId` values (including one `null`), set `authMechanism` and/or `encryptionNote`. |
| 3 | `CIRCULAR_SYNC_DEPENDENCY` | `error` | Eliminate cycles across blocking `communicationMode: "sync"` edges. Non-blocking modes (`async`, `bidirectional`, `pubsub`, `streaming`, `offline_sync`, `local_ipc`) do not trigger false sync-cycle errors. |
| 4 | `CRITICAL_SPOF` | `warning` | Every shared server `critical` `container` needs redundant deployment placement (`>= 2` placements/replicas or redundant scaling). Client apps (`web_app`, `mobile_app`, `desktop_app`, `cli_app`, `browser_extension`), embedded devices, and `per_user_device`/`embedded_single_node`/`batch_ephemeral` placements are automatically exempted. For intentional exceptions (e.g., licensed single HSM), record an audited waiver via `upsert_diagnostic_waiver`. |
| 5 | `ORPHAN_ELEMENT` | `warning` | Every element must participate in at least one relationship or parent/child hierarchy link. |
| 6 | `BROKEN_FLOW_REFERENCE` | `error` | Every runtime flow step must reference existing `sourceElementId`, `targetElementId`, and (when set) `relationshipId`. |
| 7 | `INVALID_HIERARCHY` | `error` | Strictly follow flexible C4 containment rules with no parent cycles. |
| 8 | `MISSING_PROTOCOL` | `warning` | Populate `protocol` on every relationship (e.g., `HTTPS/REST`, `gRPC`, `WebSocket`, `MQTT`, `Kafka`, `SQLite`, `BLE`, `PKCS#11`). |
| 9 | `MISSING_OWNER_CRITICAL` | `warning` | Set both `owner` and `technology` on every `container` with `criticality: "critical"` or `"high"`. |
| 10 | `DUPLICATE_KEY` | `error` | Keep every element `key` and every `adrNumber` unique within the project. |

## Available MCP Tools

| Tool | Mode | Purpose |
| --- | --- | --- |
| `sd_get_summary` | Read-only | Compact project overview (bounded contexts, trust boundaries, element counts by kind, views, flows, NFR/capacity counts, ADRs, diagnostics summary). Safe for 250+ elements. |
| `sd_search_architecture` | Read-only | Search elements, relationships, deployment nodes, runtime flows, NFRs, capacity estimates, and ADRs. |
| `sd_get_element_neighborhood` | Read-only | Full element metadata, parent/children, placements, linked NFRs & ADRs, participating flows, diagnostics, and 1-hop or 2-hop neighbors. |
| `sd_get_flow` | Read-only | Inspect a named Runtime Flow and its ordered steps with resolved source/target elements and relationships. |
| `sd_list_governance` | Read-only | Retrieve NFRs, capacity estimates (with server-derived metrics), and ADRs (filterable by `section`). |
| `sd_list_diagnostics` | Read-only | Retrieve automated structural, security, and reliability diagnostics (filterable by `severity`). |
| `sd_propose_changes` | Staged write | Stage a validated `pending` ChangeProposal (1–2,000 operations) for human approval. Never mutates canonical architecture directly. |

## Operation Quick List (All 35 `op` Values)

- **Project Profiles**: `update_project_profiles`
- **Bounded Contexts**: `create_bounded_context`, `update_bounded_context`, `delete_bounded_context`
- **Trust Boundaries**: `create_trust_boundary`, `update_trust_boundary`, `delete_trust_boundary`
- **Elements**: `create_element`, `update_element`, `delete_element`
- **Relationships**: `create_relationship`, `update_relationship`, `delete_relationship`
- **Deployment Topology**: `create_deployment_node`, `update_deployment_node`, `delete_deployment_node`, `upsert_deployment_placement`, `delete_deployment_placement`
- **Runtime Flows**: `create_flow`, `update_flow`, `replace_flow_steps`, `delete_flow`
- **Architecture Views**: `create_view`, `update_view`, `delete_view`
- **Governance — NFRs**: `create_nfr`, `update_nfr`, `delete_nfr`
- **Governance — Capacity (5 Workload Models)**: `upsert_capacity_estimate`, `delete_capacity_estimate`
- **Governance — ADRs**: `create_adr`, `update_adr`, `delete_adr`
- **Governance — Diagnostic Waivers**: `upsert_diagnostic_waiver`, `delete_diagnostic_waiver`

## Detailed Reference (Load On Demand)

Before constructing `operations` for `sd_propose_changes`, read the full schema reference via MCP `resources/read`:

- **Complete 32-operation schema, enums & batch examples**: [references/operations-schema.md](references/operations-schema.md) (`skill://system-design-studio/references/operations-schema.md`)
