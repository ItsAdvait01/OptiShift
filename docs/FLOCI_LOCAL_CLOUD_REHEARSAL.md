# Floci Local Cloud Rehearsal

**Status:** Planned — do not start or install as part of the current OptiShift
feature work.

OptiShift remains Oracle-first for the eventual cloud deployment. Floci will be
used later as a local, no-bill compatibility layer for cloud workflow tests:

```text
OptiShift frontend/backend/PostgreSQL on the laptop
                    ↓
        Floci OCI on localhost:4599
```

## OCI-first rehearsal

Use Floci OCI for the first cloud integration labs:

- Object Storage for workforce import documents, exports, and backup artifacts;
- Vault/KMS concepts for secrets and encryption;
- Queue/Streaming concepts for import and notification jobs;
- OCI CLI/SDK endpoint configuration;
- persistence, restart, and local integration tests.

Floci OCI does not replace the local FastAPI server, PostgreSQL, managed
PostgreSQL, OCI Compute, production networking, or real OCI staging. It also
does not prove production IAM, quotas, cost, TLS, backups, or recovery behavior.

## AWS comparison lab

After the OCI-first workflow is understood, repeat the equivalent concepts with
Floci AWS on `http://localhost:4566`:

| OptiShift concern | OCI concept | AWS comparison |
| --- | --- | --- |
| Document storage | Object Storage | S3 |
| Background jobs | Queue | SQS |
| Events | Streaming | EventBridge/Kinesis |
| Secrets | Vault | Secrets Manager |
| Encryption | KMS | KMS |
| Database hosting | Database with PostgreSQL | RDS PostgreSQL |
| Container hosting | OKE | ECS/EKS |

The simulators are learning and integration tools only. Never place production
credentials, customer data, or private leave information in them.

## Planned sequence

1. Finish and verify the local OptiShift application workflows.
2. Learn process, port, Docker, volume, health-check, log, and backup basics.
3. Start Floci OCI for a controlled Object Storage/import lab.
4. Add a provider-neutral storage/queue boundary to OptiShift if the workflow
   proves useful.
5. Repeat the lab with Floci AWS for comparison.
6. Confirm real OCI region, budget, PostgreSQL, identity, retention, and recovery
   inputs before provisioning OCI staging.
