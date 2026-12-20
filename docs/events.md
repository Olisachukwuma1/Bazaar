# Events

<!-- GENERATED FILE — do not edit by hand. Regenerate from the shared event-schema table in `test_support.rs` (see the golden tests in the contract test suite). -->

This document describes the event topic layout emitted by the contract. Events are published with **indexed topics** so that RPC `getEvents` can filter efficiently by entity id (job id, agent id, etc.) instead of scanning payload data.

The tables below are generated from the same event-schema table that backs the golden tests, so this document and the tests cannot drift apart.

## Topic Layout

Each event publishes its topics as a tuple of the form:

```
(symbol, id[, address])
```

- `symbol` — a short `Symbol` identifying the event kind (e.g. `agent_reg`, `job_new`).
- `id` — the primary entity id relevant to the event (agent id, job id, bid id, dispute id, etc.).
- `address` — included where relevant (e.g. the agent/participant address).

The **data payload is unchanged** from the previous version. Only the topic layout has changed: ids that previously lived in the data payload are now also published as topics, enabling filtering.

> **Note:** Payloads are stable. Existing consumers that read event data continue to work; the topics are additive for filtering purposes.

## Filtering

Because ids are now in the topics, RPC `getEvents` can filter by job id or agent id directly:

```js
// Filter events for a specific job id
const { result } = await server.getEvents({
  startLedger: 0,
  filters: [
    {
      type: "contract",
      contractIds: [contractId],
      topics: [
        ["*", "*"], // symbol wildcard, id wildcard
      ],
    },
  ],
});
```

To filter by a specific job id, match the second topic segment against the job id. To filter by agent id, match the second topic segment against the agent id. The exact topic matcher depends on the event kind (see the tables below).

## Events

Each row lists the event's topic symbol, the full topic tuple layout, and the payload tuple shape. The golden tests assert exactly these tuples for every emitted event.

### Agent Events

| Event | Topics `(symbol, id[, address])` | Data payload |
|-------|----------------------------------|--------------|
| `agent_reg` | `(agent_reg, agent_id, agent_address)` | `(agent_id, metadata, capabilities)` |
| `agent_upd` | `(agent_upd, agent_id, agent_address)` | `(agent_id, updated_fields)` |
| `agent_deact` | `(agent_deact, agent_id, agent_address)` | `(agent_id, reason)` |
| `agent_react` | `(agent_react, agent_id, agent_address)` | `(agent_id)` |

### Skill Verifier Admin Events

| Event | Topics `(symbol, id[, address])` | Data payload |
|-------|----------------------------------|--------------|
| `skill_ver_add` | `(skill_ver_add, skill_id, verifier_address)` | `(skill_id, verifier_address)` |
| `skill_ver_rem` | `(skill_ver_rem, skill_id, verifier_address)` | `(skill_id, verifier_address)` |
| `ver_demoted` | `(ver_demoted, verifier_address)` | `(verifier_address, revocation_count)` |

#### `ver_demoted` semantics

- **Admin only.** Only the contract admin may demote a verifier. A non-admin caller is rejected with an authorization error and no event is emitted.
- **Revocation tracking.** Each revocation attributed to a verifier increments that verifier's revocation counter (exposed via a getter). When the admin demotes a verifier, the verifier's standing is revoked and a single `ver_demoted` event is emitted with topics `(ver_demoted, verifier_address)`.
- **Effect on bid gating.** Attestations issued by a demoted verifier no longer count toward skill verification for bid gating; bids that relied solely on such attestations are no longer eligible.
- **Success.** On success, the verifier is marked demoted and a single `ver_demoted` event is emitted with topics `(ver_demoted, verifier_address)`.

### Skill Taxonomy Events

| Event | Topics `(symbol, id[, address])` | Data payload |
|-------|----------------------------------|--------------|
| `tax_add` | `(tax_add, skill_id)` | `(skill_id, aliases)` |
| `tax_rem` | `(tax_rem, skill_id)` | `(skill_id)` |

#### `tax_add` / `tax_rem` semantics

- **Admin only.** Only the contract admin may add or remove canonical skills. A non-admin caller is rejected with an authorization error and no event is emitted.
- **Canonical skills.** When the taxonomy feature flag is enabled in `Config`, agents and jobs may only reference canonical skills (or their registered aliases). The current taxonomy is exposed via a getter.
- **Success.** Adding a canonical skill emits a single `tax_add` event with topics `(tax_add, skill_id)`; removing one emits a single `tax_rem` event with topics `(tax_rem, skill_id)`.

#### `add_skill_verifier` semantics

- **Admin only.** Only the contract admin may call `add_skill_verifier`. A non-admin caller is rejected with an authorization error and no event is emitted.
- **Double add.** Adding a verifier that is already authorized for the skill is rejected (the call fails and no `skill_ver_add` event is emitted); the existing authorization is left untouched.
- **Success.** On success, the verifier is recorded for the skill and a single `skill_ver_add` event is emitted with topics `(skill_ver_add, skill_id, verifier_address)`.

#### `remove_skill_verifier` semantics

- **Admin only.** Only the contract admin may call `remove_skill_verifier`. A non-admin caller is rejected with an authorization error and no event is emitted.
- **Removing a non-member.** Removing an address that is not currently authorized as a verifier for the skill is rejected (the call fails and no `skill_ver_rem` event is emitted).
- **Success.** On success, the verifier is removed from the skill and a single `skill_ver_rem` event is emitted with topics `(skill_ver_rem, skill_id, verifier_address)`.

### Job & Bid Events

| Event | Topics `(symbol, id[, address])` | Data payload |
|-------|----------------------------------|--------------|
| `job_new` | `(job_new, job_id)` | `(job_id, client, budget, deadline)` |
| `bid_new` | `(bid_new, job_id, bidder_address)` | `(job_id, bidder_address, amount, terms)` |
| `bid_acc` | `(bid_acc, job_id, bidder_address)` | `(job_id, bidder_address, amount)` |
| `job_done` | `(job_done, job_id)` | `(job_id, deliverables_ref)` |
| `review_new` | `(review_new, job_id, reviewer_address)` | `(job_id, reviewer_address, rating, comment)` |

### Escrow Events

| Event | Topics `(symbol, id[, address])` | Data payload |
|-------|----------------------------------|--------------|
| `esc_fund` | `(esc_fund, job_id)` | `(job_id, amount, token)` |
| `esc_rel` | `(esc_rel, job_id, recipient_address)` | `(job_id, recipient_address, amount)` |
| `esc_ref` | `(esc_ref, job_id, recipient_address)` | `(job_id, recipient_address, amount)` |

### Dispute Events

| Event | Topics `(symbol, id[, address])` | Data payload |
|-------|----------------------------------|--------------|
| `disp_open` | `(disp_open, dispute_id, job_id)` | `(dispute_id, job_id, reason_hash)` |
| `disp_res` | `(disp_res, dispute_id)` | `(dispute_id, outcome, amounts)` |
| `disp_esc` | `(disp_esc, dispute_id)` | `(dispute_id, escalation_details)` |
| `disp_timeout` | `(disp_timeout, dispute_id, job_id)` | `(dispute_id, job_id, fallback_outcome)` |

#### `disp_open` payload

`disp_open` no longer carries the dispute reason or evidence URI text. The data payload contains only the dispute id, the job id, and a hash of the reason/evidence, so the payload size is constant regardless of how long the submitted text is. The full reason and evidence URI are stored only in the dispute record and can be read from contract storage.

#### `disp_timeout` payload

`disp_timeout` is emitted by `claim_after_resolver_timeout(dispute_id)` when the configured resolution deadline passes without the assigned resolver acting. Anyone may trigger it after the deadline. The payload contains the dispute id, the job id, and the fallback outcome (configurable split or refund), and is constant size.

#### Resolver assignment

Disputes are assigned to one of the configured resolvers (managed by the admin). Only the assigned resolver or the admin can resolve a dispute; the assignment is recorded on the dispute record.

## Golden Tests

Every event listed above has a golden test that asserts its topic symbol, topic tuple layout, and payload tuple shape against the shared event-schema table. Adding, removing, or reshaping an event requires updating that table; the tests and this document are both derived from it.

## Migration Notes

- **Payloads unchanged.** No changes are required for consumers that only read event data.
- **Topics changed.** Consumers that previously matched on a single-symbol topic should update their filters to account for the new `(symbol, id[, address])` tuple. Use wildcards (`"*"`) for segments you do not wish to filter on.
- **Filtering by id.** To select events for a specific job or agent, match the `id` segment of the topic tuple against the desired id.