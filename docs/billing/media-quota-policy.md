# Media quota policy (provisional, not enabled)

| Plan | Image generations | Video generations | Max seconds per video |
|---|---:|---:|---:|
| basico | 5 | 0 | 0 |
| profesional | 25 | 2 | 5 |
| empresarial | 75 | 5 | 5 |

Separate text, uploads, vision, image generation, video generation and storage counters. Count each requested output, including variations. Reserve quota and estimated maximum provider cost atomically before dispatch; require active entitlement, billing period, idempotency key, configured model pricing and tenant/global budget. Reject when pricing or limits are absent. Do not allow automatic overage, unbounded retries or concurrent quota bypass. Keep ambiguous provider outcomes reserved pending reconciliation. Refund only confirmed nonbillable failures. Track actual provider cost and units; enforce resolution and duration limits. Require explicit user confirmation for paid media generation, including automated campaigns. Pilot tenant also requires finite configurable budgets. Admin can disable media independently and grant audited credits. Do not enable video until provider pricing and margins are validated. Text scripts and concepts are not rendered media. No production migration or provider calls in this change.
