export const SYSTEM_PROFILE_VALUES = [
  "general_hybrid",
  "web_saas",
  "modular_monolith",
  "mobile_desktop_offline",
  "data_streaming",
  "ai_ml_agentic",
  "iot_embedded_edge",
  "enterprise_on_prem",
  "realtime_gaming_p2p",
  "library_sdk_cli",
] as const;
export type SystemProfile = (typeof SYSTEM_PROFILE_VALUES)[number];

export const ELEMENT_KIND_VALUES = ["actor", "system", "container", "component", "external_system"] as const;
export type ElementKind = (typeof ELEMENT_KIND_VALUES)[number];

export const ELEMENT_SUBTYPE_VALUES = [
  // Shared / general
  "default",
  "other",
  // Actor subtypes
  "human_user",
  "internal_operator",
  "organization_partner",
  "automated_bot",
  "hardware_actor",
  // Software System subtypes
  "saas_platform",
  "monolith_system",
  "client_suite",
  "data_platform",
  "ai_platform",
  "embedded_product",
  "enterprise_system",
  // Container subtypes — Client Apps
  "web_app",
  "mobile_app",
  "desktop_app",
  "cli_app",
  "browser_extension",
  // Container subtypes — Compute & Routing
  "service",
  "worker",
  "scheduler",
  "serverless_function",
  "api_gateway",
  "load_balancer",
  "cdn",
  "firewall_waf",
  "service_mesh",
  // Container subtypes — Data & Messaging
  "database",
  "embedded_db",
  "cache",
  "queue",
  "event_stream",
  "object_storage",
  "search_index",
  "data_warehouse",
  "vector_store",
  "file_system",
  // Container subtypes — AI / ML
  "ai_agent",
  "llm_runtime",
  "ml_pipeline",
  "tool_server",
  // Container subtypes — Edge & Hardware
  "firmware",
  "edge_gateway",
  "sensor_actuator",
  "hsm_security",
  // Component subtypes
  "api_handler",
  "domain_service",
  "repository_dao",
  "adapter_connector",
  "ui_module",
  "middleware",
  "state_store",
  "background_processor",
  "ml_model",
  "driver_hal",
  "plugin_extension",
  // External System subtypes
  "saas_api",
  "payment_clearing",
  "identity_provider",
  "data_feed",
  "regulatory_system",
  "legacy_mainframe",
  "partner_b2b",
] as const;
export type ElementSubtype = (typeof ELEMENT_SUBTYPE_VALUES)[number];

export const COMMUNICATION_MODE_VALUES = [
  "sync",
  "async",
  "streaming",
  "batch",
  "bidirectional",
  "pubsub",
  "offline_sync",
  "local_ipc",
] as const;
export type CommunicationMode = (typeof COMMUNICATION_MODE_VALUES)[number];

export const DATA_CLASSIFICATION_VALUES = [
  "public",
  "internal",
  "confidential",
  "pii",
  "pci",
  "phi",
  "financial_regulated",
  "secret_key",
  "telemetry",
] as const;
export type DataClassification = (typeof DATA_CLASSIFICATION_VALUES)[number];

export const SECURITY_TIER_VALUES = [
  "public",
  "client_device",
  "edge_field",
  "dmz",
  "partner_b2b",
  "internal",
  "restricted",
  "air_gapped",
  "external",
] as const;
export type SecurityTier = (typeof SECURITY_TIER_VALUES)[number];

export const DEPLOYMENT_NODE_KIND_VALUES = [
  "environment",
  "region",
  "availability_zone",
  "vpc",
  "subnet",
  "cluster",
  "compute_node",
  "managed_service",
  "on_prem_datacenter",
  "physical_host",
  "edge_gateway",
  "iot_device",
  "user_device",
  "cdn_edge",
  "air_gapped_enclave",
  "saas_hosted",
] as const;
export type DeploymentNodeKind = (typeof DEPLOYMENT_NODE_KIND_VALUES)[number];

export const SCALING_MODE_VALUES = [
  "fixed",
  "horizontal_auto",
  "serverless",
  "active_active",
  "active_passive",
  "per_user_device",
  "per_tenant",
  "embedded_single_node",
  "batch_ephemeral",
  "edge_distributed",
] as const;
export type ScalingMode = (typeof SCALING_MODE_VALUES)[number];

export const NFR_CATEGORY_VALUES = [
  "availability",
  "latency",
  "throughput",
  "scalability",
  "reliability_dr",
  "security",
  "compliance",
  "consistency",
  "durability",
  "observability",
  "maintainability",
  "offline_resilience",
  "safety_determinism",
  "resource_power",
  "usability_accessibility",
  "ai_quality",
  "cost",
] as const;
export type NfrCategory = (typeof NFR_CATEGORY_VALUES)[number];

export const CAPACITY_WORKLOAD_MODEL_VALUES = [
  "user_traffic",
  "event_stream",
  "batch_pipeline",
  "ai_llm_inference",
  "client_embedded",
] as const;
export type CapacityWorkloadModel = (typeof CAPACITY_WORKLOAD_MODEL_VALUES)[number];

export const DIAGNOSTIC_CODE_VALUES = [
  "PUBLIC_TO_DATASTORE",
  "TRUST_BOUNDARY_UNSECURED",
  "CIRCULAR_SYNC_DEPENDENCY",
  "CRITICAL_SPOF",
  "ORPHAN_ELEMENT",
  "BROKEN_FLOW_REFERENCE",
  "INVALID_HIERARCHY",
  "MISSING_PROTOCOL",
  "MISSING_OWNER_CRITICAL",
  "DUPLICATE_KEY",
] as const;
export type SdDiagnosticCode = (typeof DIAGNOSTIC_CODE_VALUES)[number];

export type SdIconKey =
  | "user"
  | "users"
  | "building"
  | "bot"
  | "cpu"
  | "layers"
  | "globe"
  | "smartphone"
  | "monitor"
  | "terminal"
  | "puzzle"
  | "server"
  | "cog"
  | "clock"
  | "zap"
  | "shield"
  | "network"
  | "database"
  | "hard_drive"
  | "message_queue"
  | "radio"
  | "search"
  | "warehouse"
  | "sparkles"
  | "brain"
  | "workflow"
  | "wrench"
  | "microchip"
  | "router"
  | "gauge"
  | "key_lock"
  | "landmark"
  | "cloud"
  | "server_rack"
  | "lock_enclave"
  | "box"
  | "folder";

export type SdAccentKey = "blue" | "teal" | "green" | "purple" | "orange" | "cyan" | "pink" | "slate";

export interface ElementSubtypeMeta {
  value: ElementSubtype;
  label: string;
  kinds: readonly ElementKind[];
  category: string;
  iconKey: SdIconKey;
  accentKey: SdAccentKey;
  isClientSide?: boolean;
  isDatastore?: boolean;
  isLocalStore?: boolean;
  isBrokerOrAnalytics?: boolean;
  isEmbeddedOrDevice?: boolean;
  profiles?: readonly SystemProfile[];
}

export const ELEMENT_SUBTYPE_CATALOG: readonly ElementSubtypeMeta[] = [
  // Actor subtypes
  { value: "human_user", label: "Human User / Customer", kinds: ["actor"], category: "Actors", iconKey: "user", accentKey: "cyan", profiles: ["web_saas", "mobile_desktop_offline", "realtime_gaming_p2p"] },
  { value: "internal_operator", label: "Internal Operator / Admin", kinds: ["actor"], category: "Actors", iconKey: "users", accentKey: "cyan", profiles: ["enterprise_on_prem", "web_saas", "data_streaming"] },
  { value: "organization_partner", label: "Organization / B2B Partner", kinds: ["actor"], category: "Actors", iconKey: "building", accentKey: "cyan", profiles: ["enterprise_on_prem", "web_saas"] },
  { value: "automated_bot", label: "Automated Bot / External Job", kinds: ["actor"], category: "Actors", iconKey: "bot", accentKey: "cyan", profiles: ["ai_ml_agentic", "data_streaming", "library_sdk_cli"] },
  { value: "hardware_actor", label: "Hardware / IoT Device Actor", kinds: ["actor"], category: "Actors", iconKey: "microchip", accentKey: "cyan", isEmbeddedOrDevice: true, profiles: ["iot_embedded_edge"] },

  // Software System subtypes
  { value: "saas_platform", label: "Web / SaaS Platform", kinds: ["system"], category: "Software Systems", iconKey: "globe", accentKey: "blue", profiles: ["web_saas"] },
  { value: "monolith_system", label: "Monolith / Modular Monolith", kinds: ["system"], category: "Software Systems", iconKey: "layers", accentKey: "blue", profiles: ["modular_monolith"] },
  { value: "client_suite", label: "Mobile / Desktop Client Suite", kinds: ["system"], category: "Software Systems", iconKey: "smartphone", accentKey: "teal", isClientSide: true, profiles: ["mobile_desktop_offline"] },
  { value: "data_platform", label: "Data & Analytics Platform", kinds: ["system"], category: "Software Systems", iconKey: "warehouse", accentKey: "purple", profiles: ["data_streaming"] },
  { value: "ai_platform", label: "AI / ML Platform", kinds: ["system"], category: "Software Systems", iconKey: "brain", accentKey: "pink", profiles: ["ai_ml_agentic"] },
  { value: "embedded_product", label: "Embedded / IoT Product", kinds: ["system"], category: "Software Systems", iconKey: "microchip", accentKey: "orange", isEmbeddedOrDevice: true, profiles: ["iot_embedded_edge"] },
  { value: "enterprise_system", label: "Enterprise / Core Banking System", kinds: ["system"], category: "Software Systems", iconKey: "landmark", accentKey: "blue", profiles: ["enterprise_on_prem"] },

  // Container — Client Apps
  { value: "web_app", label: "Web Application", kinds: ["container"], category: "Client Apps", iconKey: "globe", accentKey: "teal", isClientSide: true, profiles: ["web_saas", "modular_monolith", "realtime_gaming_p2p"] },
  { value: "mobile_app", label: "Mobile App", kinds: ["container"], category: "Client Apps", iconKey: "smartphone", accentKey: "teal", isClientSide: true, profiles: ["mobile_desktop_offline", "web_saas", "realtime_gaming_p2p"] },
  { value: "desktop_app", label: "Desktop Application", kinds: ["container"], category: "Client Apps", iconKey: "monitor", accentKey: "teal", isClientSide: true, profiles: ["mobile_desktop_offline", "library_sdk_cli"] },
  { value: "cli_app", label: "CLI / Developer Tool", kinds: ["container"], category: "Client Apps", iconKey: "terminal", accentKey: "teal", isClientSide: true, profiles: ["library_sdk_cli"] },
  { value: "browser_extension", label: "Browser Extension", kinds: ["container"], category: "Client Apps", iconKey: "puzzle", accentKey: "teal", isClientSide: true, profiles: ["mobile_desktop_offline", "web_saas"] },

  // Container — Compute & Routing
  { value: "service", label: "Service / Backend App", kinds: ["container"], category: "Compute & Routing", iconKey: "server", accentKey: "blue", profiles: ["web_saas", "modular_monolith", "enterprise_on_prem", "realtime_gaming_p2p"] },
  { value: "worker", label: "Background Worker", kinds: ["container"], category: "Compute & Routing", iconKey: "cog", accentKey: "orange", profiles: ["web_saas", "data_streaming", "enterprise_on_prem"] },
  { value: "scheduler", label: "Scheduler / Cron Runner", kinds: ["container"], category: "Compute & Routing", iconKey: "clock", accentKey: "orange", profiles: ["data_streaming", "enterprise_on_prem", "modular_monolith"] },
  { value: "serverless_function", label: "Serverless Function", kinds: ["container"], category: "Compute & Routing", iconKey: "zap", accentKey: "blue", profiles: ["web_saas", "data_streaming", "ai_ml_agentic"] },
  { value: "api_gateway", label: "API Gateway", kinds: ["container"], category: "Compute & Routing", iconKey: "shield", accentKey: "green", profiles: ["web_saas", "enterprise_on_prem", "mobile_desktop_offline"] },
  { value: "load_balancer", label: "Load Balancer / Reverse Proxy", kinds: ["container"], category: "Compute & Routing", iconKey: "network", accentKey: "green", profiles: ["web_saas", "enterprise_on_prem", "realtime_gaming_p2p"] },
  { value: "cdn", label: "CDN / Edge Cache", kinds: ["container"], category: "Compute & Routing", iconKey: "globe", accentKey: "teal", profiles: ["web_saas", "realtime_gaming_p2p"] },
  { value: "firewall_waf", label: "Firewall / WAF", kinds: ["container"], category: "Compute & Routing", iconKey: "shield", accentKey: "green", profiles: ["enterprise_on_prem", "web_saas"] },
  { value: "service_mesh", label: "Service Mesh / Sidecar Proxy", kinds: ["container"], category: "Compute & Routing", iconKey: "network", accentKey: "green", profiles: ["web_saas", "enterprise_on_prem"] },

  // Container — Data & Messaging
  { value: "database", label: "Database", kinds: ["container"], category: "Data & Messaging", iconKey: "database", accentKey: "purple", isDatastore: true, profiles: ["web_saas", "modular_monolith", "enterprise_on_prem"] },
  { value: "embedded_db", label: "Embedded Local Database", kinds: ["container"], category: "Data & Messaging", iconKey: "database", accentKey: "purple", isDatastore: true, isLocalStore: true, isEmbeddedOrDevice: true, profiles: ["mobile_desktop_offline", "iot_embedded_edge", "library_sdk_cli"] },
  { value: "cache", label: "In-Memory Cache", kinds: ["container"], category: "Data & Messaging", iconKey: "zap", accentKey: "orange", isDatastore: true, profiles: ["web_saas", "realtime_gaming_p2p", "enterprise_on_prem"] },
  { value: "queue", label: "Message Queue / Broker", kinds: ["container"], category: "Data & Messaging", iconKey: "message_queue", accentKey: "orange", isDatastore: true, isBrokerOrAnalytics: true, profiles: ["web_saas", "enterprise_on_prem", "iot_embedded_edge"] },
  { value: "event_stream", label: "Event Stream / Log", kinds: ["container"], category: "Data & Messaging", iconKey: "radio", accentKey: "orange", isDatastore: true, isBrokerOrAnalytics: true, profiles: ["data_streaming", "iot_embedded_edge", "web_saas"] },
  { value: "object_storage", label: "Object / Blob Storage", kinds: ["container"], category: "Data & Messaging", iconKey: "hard_drive", accentKey: "purple", isDatastore: true, profiles: ["web_saas", "data_streaming", "ai_ml_agentic"] },
  { value: "search_index", label: "Search Index", kinds: ["container"], category: "Data & Messaging", iconKey: "search", accentKey: "purple", isDatastore: true, isBrokerOrAnalytics: true, profiles: ["web_saas", "data_streaming"] },
  { value: "data_warehouse", label: "Data Warehouse / Lakehouse", kinds: ["container"], category: "Data & Messaging", iconKey: "warehouse", accentKey: "purple", isDatastore: true, isBrokerOrAnalytics: true, profiles: ["data_streaming", "enterprise_on_prem"] },
  { value: "vector_store", label: "Vector Database / Index", kinds: ["container"], category: "Data & Messaging", iconKey: "sparkles", accentKey: "pink", isDatastore: true, profiles: ["ai_ml_agentic"] },
  { value: "file_system", label: "Local File System / Volume", kinds: ["container"], category: "Data & Messaging", iconKey: "folder", accentKey: "purple", isDatastore: true, isLocalStore: true, isEmbeddedOrDevice: true, profiles: ["mobile_desktop_offline", "library_sdk_cli", "iot_embedded_edge"] },

  // Container — AI & ML
  { value: "ai_agent", label: "AI Agent / Orchestrator", kinds: ["container"], category: "AI & ML", iconKey: "bot", accentKey: "pink", profiles: ["ai_ml_agentic"] },
  { value: "llm_runtime", label: "LLM / Model Inference Runtime", kinds: ["container"], category: "AI & ML", iconKey: "brain", accentKey: "pink", profiles: ["ai_ml_agentic"] },
  { value: "ml_pipeline", label: "ML Training / Eval Pipeline", kinds: ["container"], category: "AI & ML", iconKey: "workflow", accentKey: "pink", profiles: ["ai_ml_agentic", "data_streaming"] },
  { value: "tool_server", label: "Tool / Agent Integration Server", kinds: ["container"], category: "AI & ML", iconKey: "wrench", accentKey: "pink", profiles: ["ai_ml_agentic", "library_sdk_cli"] },

  // Container — Edge & Hardware
  { value: "firmware", label: "Embedded Firmware / MCU", kinds: ["container"], category: "Edge & Hardware", iconKey: "microchip", accentKey: "orange", isEmbeddedOrDevice: true, profiles: ["iot_embedded_edge"] },
  { value: "edge_gateway", label: "Edge Gateway / Concentrator", kinds: ["container"], category: "Edge & Hardware", iconKey: "router", accentKey: "green", profiles: ["iot_embedded_edge", "enterprise_on_prem"] },
  { value: "sensor_actuator", label: "Sensor / Actuator Unit", kinds: ["container"], category: "Edge & Hardware", iconKey: "gauge", accentKey: "orange", isEmbeddedOrDevice: true, profiles: ["iot_embedded_edge"] },
  { value: "hsm_security", label: "HSM / Hardware Security Module", kinds: ["container"], category: "Edge & Hardware", iconKey: "key_lock", accentKey: "green", profiles: ["enterprise_on_prem"] },

  // Component subtypes
  { value: "api_handler", label: "API Handler / Controller", kinds: ["component"], category: "Components", iconKey: "network", accentKey: "teal", profiles: ["web_saas", "modular_monolith"] },
  { value: "domain_service", label: "Domain Service / Core Module", kinds: ["component"], category: "Components", iconKey: "cpu", accentKey: "teal", profiles: ["modular_monolith", "enterprise_on_prem", "library_sdk_cli"] },
  { value: "repository_dao", label: "Repository / Data Access", kinds: ["component"], category: "Components", iconKey: "database", accentKey: "purple", profiles: ["modular_monolith", "web_saas"] },
  { value: "adapter_connector", label: "Adapter / External Connector", kinds: ["component"], category: "Components", iconKey: "wrench", accentKey: "teal", profiles: ["modular_monolith", "enterprise_on_prem", "data_streaming"] },
  { value: "ui_module", label: "UI Feature Module / Screen", kinds: ["component"], category: "Components", iconKey: "monitor", accentKey: "teal", profiles: ["mobile_desktop_offline", "web_saas"] },
  { value: "middleware", label: "Middleware / Auth Interceptor", kinds: ["component"], category: "Components", iconKey: "shield", accentKey: "green", profiles: ["web_saas", "modular_monolith"] },
  { value: "state_store", label: "Client State / Sync Engine", kinds: ["component"], category: "Components", iconKey: "hard_drive", accentKey: "teal", profiles: ["mobile_desktop_offline", "realtime_gaming_p2p"] },
  { value: "background_processor", label: "Background Processor / Consumer", kinds: ["component"], category: "Components", iconKey: "cog", accentKey: "orange", profiles: ["data_streaming", "modular_monolith"] },
  { value: "ml_model", label: "ML Model / Guardrail Evaluator", kinds: ["component"], category: "Components", iconKey: "brain", accentKey: "pink", profiles: ["ai_ml_agentic"] },
  { value: "driver_hal", label: "Hardware Driver / HAL", kinds: ["component"], category: "Components", iconKey: "microchip", accentKey: "orange", profiles: ["iot_embedded_edge"] },
  { value: "plugin_extension", label: "Plugin / SDK Extension", kinds: ["component"], category: "Components", iconKey: "puzzle", accentKey: "teal", profiles: ["library_sdk_cli", "modular_monolith"] },

  // External System subtypes
  { value: "saas_api", label: "Third-Party SaaS API", kinds: ["external_system"], category: "External Systems", iconKey: "cloud", accentKey: "slate", profiles: ["web_saas", "ai_ml_agentic"] },
  { value: "payment_clearing", label: "Payment / Clearing Network", kinds: ["external_system"], category: "External Systems", iconKey: "landmark", accentKey: "slate", profiles: ["enterprise_on_prem", "web_saas"] },
  { value: "identity_provider", label: "Identity Provider (IdP / SSO)", kinds: ["external_system"], category: "External Systems", iconKey: "key_lock", accentKey: "slate", profiles: ["web_saas", "enterprise_on_prem"] },
  { value: "data_feed", label: "External Data Feed / Webhook", kinds: ["external_system"], category: "External Systems", iconKey: "radio", accentKey: "slate", profiles: ["data_streaming", "enterprise_on_prem"] },
  { value: "regulatory_system", label: "Regulatory / Compliance Authority", kinds: ["external_system"], category: "External Systems", iconKey: "shield", accentKey: "slate", profiles: ["enterprise_on_prem"] },
  { value: "legacy_mainframe", label: "Legacy Mainframe / ERP", kinds: ["external_system"], category: "External Systems", iconKey: "server_rack", accentKey: "slate", profiles: ["enterprise_on_prem"] },
  { value: "partner_b2b", label: "Partner B2B System", kinds: ["external_system"], category: "External Systems", iconKey: "building", accentKey: "slate", profiles: ["enterprise_on_prem", "mobile_desktop_offline"] },

  // Shared fallbacks (valid for all kinds)
  { value: "default", label: "Default", kinds: ["actor", "system", "container", "component", "external_system"], category: "General", iconKey: "box", accentKey: "blue" },
  { value: "other", label: "Other / Custom", kinds: ["actor", "system", "container", "component", "external_system"], category: "General", iconKey: "box", accentKey: "slate" },
];

const SUBTYPE_MAP = new Map<ElementSubtype, ElementSubtypeMeta>(
  ELEMENT_SUBTYPE_CATALOG.map((item) => [item.value, item]),
);

export function getSubtypeMeta(subtype: ElementSubtype): ElementSubtypeMeta | undefined {
  return SUBTYPE_MAP.get(subtype);
}

export function isSubtypeValidForKind(kind: ElementKind, subtype: ElementSubtype): boolean {
  const meta = SUBTYPE_MAP.get(subtype);
  if (!meta) return false;
  return meta.kinds.includes(kind);
}

export function getDefaultSubtypeForKind(kind: ElementKind): ElementSubtype {
  return kind === "container" ? "service" : "default";
}

/**
 * Returns all valid subtypes for a given ElementKind.
 * When active project profiles are supplied, matching profile subtypes are sorted first
 * while keeping every valid subtype accessible (non-restrictive).
 */
export function getSubtypesForKind(
  kind: ElementKind,
  profiles: readonly SystemProfile[] = [],
): ElementSubtypeMeta[] {
  const valid = ELEMENT_SUBTYPE_CATALOG.filter((m) => m.kinds.includes(kind));
  if (profiles.length === 0) return valid;
  const profileSet = new Set(profiles);
  const prioritized: ElementSubtypeMeta[] = [];
  const rest: ElementSubtypeMeta[] = [];
  for (const item of valid) {
    if (item.value !== "default" && item.value !== "other" && item.profiles?.some((p) => profileSet.has(p))) {
      prioritized.push(item);
    } else {
      rest.push(item);
    }
  }
  return [...prioritized, ...rest];
}

export interface SystemProfileMeta {
  id: SystemProfile;
  label: string;
  description: string;
  starterViewTypes: readonly ("deployment" | "component")[];
  defaultCapacityModels: readonly CapacityWorkloadModel[];
  agentFocusHint: string;
}

export const SYSTEM_PROFILES: readonly SystemProfileMeta[] = [
  {
    id: "general_hybrid",
    label: "General / Hybrid",
    description: "Unrestricted mix of cloud, client, data, enterprise, AI, or edge components.",
    starterViewTypes: [],
    defaultCapacityModels: ["user_traffic"],
    agentFocusHint: "Model hybrid boundaries, protocols, and trade-offs across all involved domains.",
  },
  {
    id: "web_saas",
    label: "Web / SaaS Platform",
    description: "Multi-tenant web applications, API gateways, microservices, and cloud datastores.",
    starterViewTypes: ["deployment"],
    defaultCapacityModels: ["user_traffic"],
    agentFocusHint: "Emphasize multi-AZ availability, API auth/rate-limiting, caching, and horizontal scaling.",
  },
  {
    id: "modular_monolith",
    label: "Modular Monolith",
    description: "Single or few deployables organized into clean internal L3 domain modules and nested components.",
    starterViewTypes: ["component"],
    defaultCapacityModels: ["user_traffic"],
    agentFocusHint: "Emphasize L3 module boundaries, nested components, internal interfaces, and transactional consistency.",
  },
  {
    id: "mobile_desktop_offline",
    label: "Mobile / Desktop Offline-First",
    description: "Client applications with embedded local stores, offline queues, and conflict-reconciling sync.",
    starterViewTypes: ["deployment"],
    defaultCapacityModels: ["client_embedded", "user_traffic"],
    agentFocusHint: "Model on-device embedded stores inside client apps, offline_sync flows, conflict resolution, and local storage/bandwidth budgets.",
  },
  {
    id: "data_streaming",
    label: "Data & Streaming Platform",
    description: "Event streams, CDC, ETL/ELT batch pipelines, data warehouses, lakehouses, and BI analytics.",
    starterViewTypes: ["deployment"],
    defaultCapacityModels: ["event_stream", "batch_pipeline"],
    agentFocusHint: "Model ingestion streams, batch windows, schema evolution, partitioning, retention, and governed warehouse access.",
  },
  {
    id: "ai_ml_agentic",
    label: "AI / ML & Agentic System",
    description: "LLM inference runtimes, AI agents, tool servers, vector stores, RAG, and evaluation pipelines.",
    starterViewTypes: ["deployment"],
    defaultCapacityModels: ["ai_llm_inference"],
    agentFocusHint: "Model agent orchestrators, LLM runtimes, vector stores, guardrails, token budgets, latency/fallback paths, and eval loops.",
  },
  {
    id: "iot_embedded_edge",
    label: "IoT / Embedded & Edge",
    description: "Sensors, firmware/MCUs, edge gateways, hardware buses, and field-to-cloud telemetry.",
    starterViewTypes: ["deployment"],
    defaultCapacityModels: ["event_stream", "client_embedded"],
    agentFocusHint: "Model hardware/firmware containers, local_ipc/BLE/MQTT/CAN links, edge gateways, device deployment nodes, and power/memory budgets.",
  },
  {
    id: "enterprise_on_prem",
    label: "Enterprise / On-Premise HA",
    description: "Private data centers, active-passive HA, HSMs, air-gapped enclaves, legacy mainframes, and strict compliance.",
    starterViewTypes: ["deployment"],
    defaultCapacityModels: ["user_traffic", "batch_pipeline"],
    agentFocusHint: "Model private data center HA topologies, air-gapped/restricted trust zones, HSMs, RPO/RTO disaster recovery, and regulatory compliance NFRs.",
  },
  {
    id: "realtime_gaming_p2p",
    label: "Real-Time / Gaming / P2P",
    description: "Low-latency bidirectional state sync, WebSockets/WebRTC/UDP, edge relays, and authoritative game servers.",
    starterViewTypes: ["deployment"],
    defaultCapacityModels: ["user_traffic", "event_stream"],
    agentFocusHint: "Model bidirectional real-time links, regional edge/relay nodes, authoritative state engines, and p99 jitter/tick-rate budgets.",
  },
  {
    id: "library_sdk_cli",
    label: "Library / SDK / CLI Tool",
    description: "Developer packages, plugins, CLI binaries, and deeply nested internal component/module architectures.",
    starterViewTypes: ["component"],
    defaultCapacityModels: ["client_embedded"],
    agentFocusHint: "Focus on L3 component/sub-component decomposition, plugin extension points, local_ipc/in-process contracts, and maintainability/portability NFRs.",
  },
];

export const SYSTEM_PROFILE_MAP = new Map<SystemProfile, SystemProfileMeta>(
  SYSTEM_PROFILES.map((p) => [p.id, p]),
);

export interface CommunicationModeMeta {
  value: CommunicationMode;
  label: string;
  isBlockingSync: boolean;
  protocolExamples: string;
}

export const COMMUNICATION_MODE_CATALOG: readonly CommunicationModeMeta[] = [
  { value: "sync", label: "Synchronous (Request / Response)", isBlockingSync: true, protocolExamples: "HTTPS/REST, gRPC, GraphQL, SQL" },
  { value: "async", label: "Asynchronous (Message / Command)", isBlockingSync: false, protocolExamples: "AMQP, SQS, RabbitMQ, Webhook" },
  { value: "streaming", label: "Streaming (Unidirectional)", isBlockingSync: false, protocolExamples: "Kafka, Kinesis, SSE, MQTT Stream" },
  { value: "batch", label: "Batch / Scheduled Transfer", isBlockingSync: false, protocolExamples: "SFTP, Parquet/S3, Spark ETL, ISO20022 Batch" },
  { value: "bidirectional", label: "Bidirectional Real-Time", isBlockingSync: false, protocolExamples: "WebSocket, WebRTC, gRPC BiDi, UDP/QUIC" },
  { value: "pubsub", label: "Publish / Subscribe Broadcast", isBlockingSync: false, protocolExamples: "NATS, Redis PubSub, MQTT Topics, SNS" },
  { value: "offline_sync", label: "Offline Sync (Store-and-Forward)", isBlockingSync: false, protocolExamples: "CRDT Sync, Delta Batch HTTPS, PowerSync" },
  { value: "local_ipc", label: "Local / IPC / Hardware Bus", isBlockingSync: false, protocolExamples: "In-Process Call, SQLite, FFI, Unix Socket, BLE, SPI/I2C/CAN" },
];

export const DATA_CLASSIFICATION_CATALOG: readonly { value: DataClassification; label: string }[] = [
  { value: "public", label: "Public" },
  { value: "internal", label: "Internal" },
  { value: "confidential", label: "Confidential" },
  { value: "pii", label: "Personal Data (PII)" },
  { value: "pci", label: "Payment Card (PCI-DSS)" },
  { value: "phi", label: "Healthcare (PHI / HIPAA)" },
  { value: "financial_regulated", label: "Financial / Regulated" },
  { value: "secret_key", label: "Secrets / Cryptographic Keys" },
  { value: "telemetry", label: "Operational Telemetry" },
];

export const SECURITY_TIER_CATALOG: readonly { value: SecurityTier; label: string }[] = [
  { value: "public", label: "Public Internet" },
  { value: "client_device", label: "Client / Untrusted Device" },
  { value: "edge_field", label: "Edge / Field Network" },
  { value: "dmz", label: "DMZ / Edge Perimeter" },
  { value: "partner_b2b", label: "Partner / B2B Extranet" },
  { value: "internal", label: "Internal Private Network" },
  { value: "restricted", label: "Restricted / Regulated Zone" },
  { value: "air_gapped", label: "Air-Gapped Enclave" },
  { value: "external", label: "External Third-Party" },
];

export interface DeploymentNodeKindMeta {
  value: DeploymentNodeKind;
  label: string;
  category: "Cloud" | "On-Premise & Physical" | "Edge & Devices" | "External";
  iconKey: SdIconKey;
}

export const DEPLOYMENT_NODE_KIND_CATALOG: readonly DeploymentNodeKindMeta[] = [
  { value: "environment", label: "Environment", category: "Cloud", iconKey: "layers" },
  { value: "region", label: "Cloud Region", category: "Cloud", iconKey: "globe" },
  { value: "availability_zone", label: "Availability Zone", category: "Cloud", iconKey: "cloud" },
  { value: "vpc", label: "Virtual Private Network (VPC)", category: "Cloud", iconKey: "network" },
  { value: "subnet", label: "Network Subnet", category: "Cloud", iconKey: "shield" },
  { value: "cluster", label: "Container / Compute Cluster", category: "Cloud", iconKey: "server" },
  { value: "compute_node", label: "Compute Node / VM", category: "Cloud", iconKey: "cpu" },
  { value: "managed_service", label: "Managed Cloud Service", category: "Cloud", iconKey: "cloud" },
  { value: "on_prem_datacenter", label: "On-Premise Data Center", category: "On-Premise & Physical", iconKey: "landmark" },
  { value: "physical_host", label: "Physical Host / Server Rack", category: "On-Premise & Physical", iconKey: "server_rack" },
  { value: "air_gapped_enclave", label: "Air-Gapped Enclave", category: "On-Premise & Physical", iconKey: "lock_enclave" },
  { value: "edge_gateway", label: "Edge Gateway / Appliance", category: "Edge & Devices", iconKey: "router" },
  { value: "iot_device", label: "IoT / Embedded Device", category: "Edge & Devices", iconKey: "microchip" },
  { value: "user_device", label: "User Device (Mobile / Desktop / Browser)", category: "Edge & Devices", iconKey: "smartphone" },
  { value: "cdn_edge", label: "CDN Edge PoP", category: "Edge & Devices", iconKey: "globe" },
  { value: "saas_hosted", label: "Third-Party SaaS Host", category: "External", iconKey: "cloud" },
];

export const DEPLOYMENT_NODE_KIND_MAP = new Map<DeploymentNodeKind, DeploymentNodeKindMeta>(
  DEPLOYMENT_NODE_KIND_CATALOG.map((d) => [d.value, d]),
);

export interface ScalingModeMeta {
  value: ScalingMode;
  label: string;
  isRedundant: boolean;
  isNonClusterUnit: boolean;
}

export const SCALING_MODE_CATALOG: readonly ScalingModeMeta[] = [
  { value: "fixed", label: "Fixed Instances", isRedundant: false, isNonClusterUnit: false },
  { value: "horizontal_auto", label: "Horizontal Auto-Scaling", isRedundant: true, isNonClusterUnit: false },
  { value: "serverless", label: "Serverless / Elastic", isRedundant: true, isNonClusterUnit: false },
  { value: "active_active", label: "Active-Active HA", isRedundant: true, isNonClusterUnit: false },
  { value: "active_passive", label: "Active-Passive HA", isRedundant: true, isNonClusterUnit: false },
  { value: "per_user_device", label: "Per-User Device", isRedundant: false, isNonClusterUnit: true },
  { value: "per_tenant", label: "Per-Tenant Isolation", isRedundant: false, isNonClusterUnit: false },
  { value: "embedded_single_node", label: "Single Embedded Unit", isRedundant: false, isNonClusterUnit: true },
  { value: "batch_ephemeral", label: "Ephemeral Batch Job", isRedundant: false, isNonClusterUnit: true },
  { value: "edge_distributed", label: "Edge-Distributed Fleet", isRedundant: true, isNonClusterUnit: false },
];

export const SCALING_MODE_MAP = new Map<ScalingMode, ScalingModeMeta>(
  SCALING_MODE_CATALOG.map((s) => [s.value, s]),
);

export const NFR_CATEGORY_CATALOG: readonly { value: NfrCategory; label: string }[] = [
  { value: "availability", label: "Availability" },
  { value: "latency", label: "Latency" },
  { value: "throughput", label: "Throughput" },
  { value: "scalability", label: "Scalability" },
  { value: "reliability_dr", label: "Reliability & DR (RPO/RTO)" },
  { value: "security", label: "Security" },
  { value: "compliance", label: "Compliance & Data Residency" },
  { value: "consistency", label: "Consistency" },
  { value: "durability", label: "Durability" },
  { value: "observability", label: "Observability" },
  { value: "maintainability", label: "Maintainability" },
  { value: "offline_resilience", label: "Offline Resilience" },
  { value: "safety_determinism", label: "Safety & Real-Time Determinism" },
  { value: "resource_power", label: "Resource & Power Footprint" },
  { value: "usability_accessibility", label: "Usability & Accessibility" },
  { value: "ai_quality", label: "AI / Model Quality" },
  { value: "cost", label: "Cost" },
];

export interface CapacityWorkloadModelMeta {
  value: CapacityWorkloadModel;
  label: string;
  description: string;
}

export const CAPACITY_WORKLOAD_MODELS: readonly CapacityWorkloadModelMeta[] = [
  { value: "user_traffic", label: "User / Request Traffic", description: "DAU, requests/user/day, peak RPS, bandwidth, storage & cache." },
  { value: "event_stream", label: "Event / IoT Telemetry Stream", description: "Connected devices/producers, event rate, burst, ingest bandwidth & replicated retention." },
  { value: "batch_pipeline", label: "Batch / Data Pipeline", description: "Records/run, batch completion window, sustained throughput & cumulative storage." },
  { value: "ai_llm_inference", label: "AI / LLM Inference", description: "Requests/min, input/output tokens, peak TPS, concurrency & estimated monthly token spend." },
  { value: "client_embedded", label: "Client / Embedded Budget", description: "Local storage quota, RAM envelope, offline duration, sync burst bandwidth & backlog." },
];
