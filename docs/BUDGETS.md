# Resource Budgets & Mainnet Fees

Soroban meters every transaction against network-wide resource limits. An
entrypoint that is close to a limit in local tests can fail on mainnet once
storage grows, so each entrypoint's budget is recorded and checked in CI.

## Limits and the 70% rule

No entrypoint may use more than **70%** of a mainnet per-transaction limit.

| Resource | Mainnet tx limit | 70% ceiling |
|----------|------------------|-------------|
| CPU instructions | 100,000,000 | 70,000,000 |
| Memory | 41,943,040 bytes (40 MiB) | 29,360,128 bytes |

The CPU and memory ceilings are enforced by
`contracts/ai-agent-marketplace/src/budget_test.rs`, which runs as part of
`cargo test` and as a dedicated step in the `Contract Check` CI job. A change
that pushes any entrypoint above 70% fails the build.

### Why 70% (and the 50% target)

Soroban metering limits are **hard failures**: a transaction that exceeds the
CPU or memory limit is rejected outright, not merely made more expensive. The
70% ceiling is the CI-enforced hard cap, leaving a 30% margin for:

- state growth between releases (all marketplace state lives in instance
  storage, so read/write cost grows with the number of agents, jobs, bids and
  reviews);
- differences between the native test meter and real Wasm execution on
  testnet/mainnet;
- per-call overhead added by the transaction envelope and host functions.

The **50% target** is the design goal for the heaviest entrypoints
(`accept_bid`, `resolve_dispute`, `place_bid` with a large bid list). Keeping
them near or below 50% gives a full doubling of headroom before the 70% cap is
reached, so routine state growth does not immediately break the build. The
regression tests assert the 70% ceiling; treat any entrypoint crossing 50% as a
signal to review its storage access pattern.

## Per-entrypoint budget table

The test invokes each entrypoint once on a realistic path (happy path, dispute
path, cancellation, keeper, admin and paginated reads) and prints a Markdown
row per entrypoint. The heaviest paths are measured explicitly: `place_bid`
with a large bid list, `accept_bid` with a large bid list, and
`resolve_dispute`.

```bash
cd contracts/ai-agent-marketplace
cargo test budget -- --nocapture
```

Paste the printed table below when entrypoints change.

| Entrypoint | CPU instructions | % of limit | Memory bytes | % of limit |
|---|---|---|---|---|
| initialize | | | | |
| register_agent | | | | |
| post_job | | | | |
| place_bid | | | | |
| accept_bid | | | | |
| submit_deliverable | | | | |
| approve_deliverable | | | | |
| leave_review | | | | |
| raise_dispute | | | | |
| resolve_dispute | | | | |
| bump_ttl | | | | |
| cancel_job | | | | |
| pause | | | | |
| unpause | | | | |
| add_to_denylist | | | | |
| get_all_jobs (50) | | | | |
| get_all_agents (50) | | | | |

The unit-test budget meters the contract as native code, so it is a
lower bound. Confirm the numbers on testnet with simulation before mainnet:

```bash
stellar contract invoke --id "$(cat .contract-id-testnet)" --network testnet \
  --source-account deployer --sim-only -- <entrypoint> <args>
```

The simulation result reports instructions, read/write bytes, ledger entries
read/written and `minResourceFee` for the call.

## Procedure for updating the budget tests

Follow these steps whenever contract logic, storage layout or the set of
entrypoints changes:

1. **Re-measure.** Run the budget tests and capture the printed table:

   ```bash
   cd contracts/ai-agent-marketplace
   cargo test budget -- --nocapture
   ```

2. **Refresh the table.** Replace the rows in the per-entrypoint budget table
   above with the newly printed values. Add a row for any new entrypoint and
   remove rows for entrypoints that no longer exist.

3. **Check the thresholds.** Confirm every entrypoint is under the 70% ceiling
   (CPU ≤ 70,000,000 instructions, memory ≤ 29,360,128 bytes). If a change
   pushes an entrypoint over 70%, reduce its cost (e.g. avoid loading
   unnecessary state, split large loops, or move data out of instance storage)
   rather than raising the ceiling. If a heavy entrypoint (`accept_bid`,
   `resolve_dispute`, `place_bid` with a large bid list) crosses the 50%
   target, review the change and note the reason in the PR description.

4. **Update the regression thresholds.** If the measured cost legitimately
   changed (e.g. a new required field or an intentional extra storage write),
   update the expected values in
   `contracts/ai-agent-marketplace/src/budget_test.rs` so the test asserts the
   new numbers while still enforcing the 70% ceiling.

5. **Confirm on testnet.** Simulate the changed entrypoints on testnet with
   `--sim-only` (see the command above) and verify instructions, read/write
   bytes and `minResourceFee` are consistent with the local numbers and still
   under 70% of the network limits reported by `stellar network settings` /
   Soroban RPC `getNetwork` config.

6. **Commit together.** Include the updated `docs/BUDGETS.md` table and the
   updated `budget_test.rs` thresholds in the same commit as the contract
   change so CI and the documentation never drift apart.

## Read/write budgets

All marketplace state is kept in **instance storage**, so every entrypoint
reads (and most write) the whole contract instance entry. Read and write bytes
therefore grow with the number of agents, jobs, bids and reviews, not just with
the work done by the call. Re-run the testnet simulation for `accept_bid`,
`approve_deliverable` and `resolve_dispute` (the largest writers) after any
significant growth in on-chain state, and keep them under 70% of the network's
read/write byte limits shown by `stellar network settings` / Soroban RPC
`getNetwork` config.

## Estimating fees in USD

For each entrypoint:

```
fee_xlm = (inclusion_fee + minResourceFee) / 10_000_000
fee_usd = fee_xlm × XLM/USD price
```

- `inclusion_fee` is the base fee you bid (default 100 stroops; raise it during
  surge pricing).
- `minResourceFee` comes from the testnet simulation above and reflects the
  current network fee schedule for CPU, read/write bytes, ledger entries,
  events and rent.
- Use the XLM/USD price at the time of publishing and record it next to the
  table so readers can rescale.
