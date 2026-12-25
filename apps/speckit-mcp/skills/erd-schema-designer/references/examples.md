# ERD Proposal Examples

## 1. Greenfield Multi-Table Design (`erd_propose_changes`)

Creates a domain, enum, two linked tables with explicit IDs, a covering FK index, a unique constraint, a relationship, and a focused sub-diagram in a single atomic proposal (0 errors, 0 warnings):

```json
{
  "projectId": "identity-core",
  "conversationId": "conv_abc123",
  "title": "Add identity realms and users",
  "rationale": "Establishes multi-tenant realms with per-realm unique usernames and indexed foreign keys.",
  "operations": [
    {
      "op": "create_domain",
      "id": "dom_identity",
      "name": "Identity",
      "description": "Tenants and user accounts",
      "colorToken": "blue"
    },
    {
      "op": "create_enum",
      "id": "enum_user_status",
      "name": "user_status",
      "values": ["active", "disabled", "locked"]
    },
    {
      "op": "create_table",
      "id": "tbl_realms",
      "domainId": "dom_identity",
      "name": "realms",
      "note": "Tenant isolation boundary",
      "columns": [
        { "id": "col_realms_id", "name": "id", "dataType": "uuid", "isPrimaryKey": true, "isNullable": false },
        { "id": "col_realms_slug", "name": "slug", "dataType": "varchar", "length": 120, "isNullable": false, "isUnique": true },
        { "id": "col_realms_created_at", "name": "created_at", "dataType": "timestamptz", "isNullable": false, "defaultValue": "now()" }
      ]
    },
    {
      "op": "create_table",
      "id": "tbl_users",
      "domainId": "dom_identity",
      "name": "users",
      "note": "Users scoped to a realm",
      "columns": [
        { "id": "col_users_id", "name": "id", "dataType": "uuid", "isPrimaryKey": true, "isNullable": false },
        { "id": "col_users_realm_id", "name": "realm_id", "dataType": "uuid", "isNullable": false },
        { "id": "col_users_username", "name": "username", "dataType": "varchar", "length": 120, "isNullable": false },
        { "id": "col_users_status", "name": "status", "dataType": "user_status", "isNullable": false, "defaultValue": "'active'" },
        { "id": "col_users_created_at", "name": "created_at", "dataType": "timestamptz", "isNullable": false, "defaultValue": "now()" }
      ]
    },
    {
      "op": "create_constraint",
      "id": "uq_users_realm_username",
      "tableId": "tbl_users",
      "name": "uq_users_realm_username",
      "kind": "unique",
      "columnIds": ["col_users_realm_id", "col_users_username"],
      "note": "Enforces unique username per realm and covers the realm_id FK prefix"
    },
    {
      "op": "create_relationship",
      "id": "rel_users_realm",
      "name": "fk_users_realm_id",
      "sourceTableId": "tbl_users",
      "sourceColumnIds": ["col_users_realm_id"],
      "targetTableId": "tbl_realms",
      "targetColumnIds": ["col_realms_id"],
      "cardinality": "1:N",
      "onDelete": "CASCADE",
      "onUpdate": "NO ACTION"
    },
    {
      "op": "create_sub_diagram",
      "id": "identity-overview",
      "name": "Identity Core",
      "mode": "domain",
      "domainIds": ["dom_identity"],
      "tableIds": ["tbl_realms", "tbl_users"]
    }
  ]
}
```

## 2. Extending an Existing Table

After calling `erd_get_table_neighborhood(projectId, "users", 1)` to get existing IDs (`tbl_users`, `col_users_id`):

```json
{
  "projectId": "identity-core",
  "title": "Add user_credentials table and audit timestamp",
  "rationale": "Stores password hashes and WebAuthn credentials per user.",
  "operations": [
    {
      "op": "add_column",
      "tableId": "tbl_users",
      "column": {
        "id": "col_users_updated_at",
        "name": "updated_at",
        "dataType": "timestamptz",
        "isNullable": false,
        "defaultValue": "now()"
      }
    },
    {
      "op": "create_table",
      "id": "tbl_user_credentials",
      "name": "user_credentials",
      "columns": [
        { "id": "col_cred_id", "name": "id", "dataType": "uuid", "isPrimaryKey": true, "isNullable": false },
        { "id": "col_cred_user_id", "name": "user_id", "dataType": "uuid", "isNullable": false },
        { "id": "col_cred_type", "name": "credential_type", "dataType": "varchar", "length": 32, "isNullable": false },
        { "id": "col_cred_secret", "name": "secret_hash", "dataType": "text", "isNullable": false }
      ]
    },
    {
      "op": "create_index",
      "id": "idx_user_credentials_user_id",
      "tableId": "tbl_user_credentials",
      "name": "idx_user_credentials_user_id",
      "columnIds": ["col_cred_user_id"]
    },
    {
      "op": "create_relationship",
      "id": "rel_user_credentials_user",
      "name": "fk_user_credentials_user_id",
      "sourceTableId": "tbl_user_credentials",
      "sourceColumnIds": ["col_cred_user_id"],
      "targetTableId": "tbl_users",
      "targetColumnIds": ["col_users_id"],
      "cardinality": "1:N",
      "onDelete": "CASCADE"
    }
  ]
}
```

## 3. Zero-MCP Fallback & Table Citations

If `erd_propose_changes` is unavailable (e.g. read-only mode), wrap the proposal JSON in a fenced `erd-proposal` block so Studio's chat panel can stage it with one click:

````markdown
I prepared a proposal connecting [[table:users]] and [[table:realms]]:

```erd-proposal
{
  "title": "Add user_sessions table",
  "rationale": "Tracks active refresh sessions per user",
  "operations": [
    {
      "op": "create_table",
      "id": "tbl_user_sessions",
      "name": "user_sessions",
      "columns": [
        { "id": "col_sess_id", "name": "id", "dataType": "uuid", "isPrimaryKey": true, "isNullable": false },
        { "id": "col_sess_user_id", "name": "user_id", "dataType": "uuid", "isNullable": false }
      ]
    }
  ]
}
```
````
