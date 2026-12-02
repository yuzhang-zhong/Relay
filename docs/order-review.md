# Order review: approval evidence and a scoped rerun

This November 16, 2026 development run used the real Codex CLI and a [nine-row synthetic CSV](examples/order-review/orders.csv). `A03` appeared twice; `A06` had no amount.

After profile and quality checks, the user approved keeping the first duplicate and retaining `A06` in the order count. Its missing amount would remain blank and be excluded from monetary statistics. The approval covered `profile v1` and `quality v1`.

## What changed after the private message

The user requested a channel reconciliation table in private chat. The preview named the amount calculation and brief: **“Rerun 2 tasks.”** The recorded rework affected exactly those two tasks.

![Historical Codex run: the private-message composer lists the amount calculation and brief, with a Rerun 2 tasks button](images/codex-order-rework.png)

*Original November 16 interface, immediately before the v1 → v2 revision. This is a pixel-for-pixel crop of the recorded screenshot; the draft's scroll position is unchanged.*

| Stage | Profile | Quality | Amount calculation | Brief |
| --- | --- | --- | --- | --- |
| First run | v1 | v1 | v1 | v1 |
| Confirmed private-message revision | v1 | v1 | v2 | v2 |
| Approval-evidence repair and explicit rerun | v1 | v1 | v3 | v3 |

The run exposed a bug: the interface had recorded approval, but the model received only the quality report's earlier “awaiting approval” text. The v1 calculation declined to proceed; v2 marked its numbers provisional.

After Relay included the dated approval and covered versions in the task input, the two downstream tasks were explicitly rerun as v3. The calculation cites `profile v1` and `quality v1`; the brief cites `totals v3`. Earlier versions remain available. Approval of the rule does not separately approve the final brief.

## Final result

The [original v3 brief (Simplified Chinese)](examples/order-review/brief-v3.zh-CN.md) reports the known amounts by channel and identifies the one order still missing an amount.

| Channel | Orders | Known amounts | Known subtotal | Share of known total |
| --- | ---: | ---: | ---: | ---: |
| Online | 4 | 4 | 570 | 63.33% |
| Store | 4 | 3 | 330 | 36.67% |
| Total | 8 | 7 | **900** | 100.00% |

Mean: **128.57**. Median: **120**. Reconciliation: `570 + 330 = 900`. Currency was unspecified; the missing `A06` amount is excluded.

## Evidence and reproduction

The [sanitized record](examples/order-review/record.json) preserves revisions, rework scope, pinned inputs, approval evidence, original summaries and source-file hashes. Raw logs and session IDs remain private. This extraction is not a complete Codex trace; the exact requested model was not recorded.

Check the arithmetic and record consistency from the repository root:

```sh
node docs/examples/order-review/verify.cjs
```

No model is called. The separate UI fixture runs with `node tests/ui/verify.cjs` on Windows with Node.js 22+ and Edge.

The current-interface overview, handoff and revision screenshots share a different [local-demo capture](media/capture-ui.cjs): five tasks, an `A002` duplicate and authored chat. They do not depict this Codex run. All displayed results remain v1 because the revision preview is not submitted.
