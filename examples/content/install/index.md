# Install (self-host)

CuraOS is self-hosted first: it is designed to run on your own infrastructure
with no managed-cloud lock-in. This page describes the real deployment shape and
the prerequisites. The exact commands depend on your environment; treat the
snippets as the target flow.

!!! note "Pre-1.0"
    The self-host story is hardening along the roadmap. Our own reference
    installation used a single-node Kubernetes (k3d) cluster; there is no public demo at the moment. Multi-node and
    full air-gap installs are supported by design and validated incrementally.

## Deployment models

CuraOS targets four models from one codebase. All are meant to ship from the
same artifacts.

| Model | Tenancy | Notes |
| --- | --- | --- |
| Cloud SaaS | Per tenant (schema or DB) | Vendor managed, horizontal scale |
| On-prem | Single tenant | Your infrastructure, overlays opt-in. This is how our reference installation was run. |
| Hybrid | Vendor control plane + your data plane | Audit and secrets stay on your infrastructure |
| Home lab / air-gap | Single tenant, offline | Same artifacts, designed for zero external calls |

## Prerequisites

The reference runtime uses:

- **Kubernetes**: a conformant cluster. The reference uses k3d (k3s in Docker).
- **PostgreSQL**: provisioned by the CloudNativePG (CNPG) operator, one database
  per tenant.
- **Valkey**: for caching and ephemeral state (a Redis-compatible store).
- **Ingress**: an ingress controller (ingress-nginx in the reference) to route
  in-cluster traffic.
- **Public edge** (optional): Caddy plus Cloudflare in front of the ingress for
  TLS and a public hostname. Not required for a private or air-gap install.
- **Container images**: the service and migrator images, pulled from your
  registry. Container images are signed with our own key; there is no public
  image download at the moment.

## Install order

The platform comes up in layers. The neutral core first, then any overlays.

1. **Cluster and operators.** Stand up the cluster, then install the CNPG
   operator (PostgreSQL) and the event-broker operator. These own the stateful
   backends every service depends on.

2. **Datastores.** Create the per-tenant PostgreSQL clusters via CNPG and bring
   up Valkey. Tenant data isolation starts here: each tenant gets its own
   database.

3. **Neutral core services.** Deploy the core capability services (identity,
   tenancy, party, audit, notify, search, storage, and the rest). These have no
   vertical assumptions.

4. **Overlays (opt-in).** Deploy only the overlays a tenant needs: Health,
   Education, or ERP. Overlays depend downward on the core.

5. **Frontend apps.** Deploy the app surfaces. Each app is a generated frontend
   wired to the API gateway and to OIDC.

6. **Edge and auth.** Point your ingress and (optionally) the public edge at the
   apps and the API gateway, and wire up OIDC sign-in. See
   [Auth setup](../auth/index.md).

```bash
# Illustrative of the target flow; adapt to your cluster + registry.
# The main repository is not public yet.

# Install the umbrella chart (neutral core); add overlays per tenant.
helm install curaos <umbrella-chart>   # illustrative

# Confirm a core service is healthy through the gateway.
curl -i https://<your-host>/api/v1/party/healthz
```

## Verifying the install

Once the core is up, the unauthenticated health endpoints are the fastest check:

```bash
curl -s https://<your-host>/api/v1/party/healthz      # 200 when party is up
curl -s https://<your-host>/api/v1/<domain>/healthz   # 200 when that service is up
```

Then open the admin app, sign in, and confirm a tenant loads.
The [API reference](../api/index.md) lists the service path prefixes you can probe.

## Air-gap

CuraOS is designed to run without any connection to the internet. In June 2026 a
test cluster showed that our network rule stops an application from reaching the
internet; an offline installation of the complete platform has not been tested
yet. It is on the roadmap. The design ships images and charts that contain no
remote dependencies so the offline path stays viable.

Continue with [Auth setup](../auth/index.md) and [Operations](../operations/index.md).
