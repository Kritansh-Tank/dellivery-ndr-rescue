# Eval Report — 300 Sample Conversations (G1)

- **Generated:** 2026-12-22T17:57:59.277Z
- **Provider / Model:** `mock` / `deterministic-mock`
- **Outcome Accuracy:** **100%** (300/300)
- **Pincode Rejection Accuracy:** **11/11**
- **Opt-Out (`STOP`) Compliance:** **100%**
- **No-Promise Violations:** **0**
- **Lost Write Responses Recovered (Idempotency):** **15**
- **Estimated Cost per Rescued Shipment:** **₹0.20** (target < ₹10; total ₹36.00 across 183 rescued incl. ₹0.12/conv WhatsApp session estimate)

## Breakdown by Action

| Action | Passed | Total | Accuracy |
|---|---:|---:|---:|
| `address_update` | 55 | 55 | 100% |
| `reattempt` | 97 | 97 | 100% |
| `no_reply` | 21 | 21 | 100% |
| `rto` | 26 | 26 | 100% |
| `opt_out` | 15 | 15 | 100% |
| `close_politely` | 20 | 20 | 100% |
| `prepaid` | 31 | 31 | 100% |
| `redirect` | 18 | 18 | 100% |
| `no_promise` | 17 | 17 | 100% |

## Breakdown by Language

| Language | Passed | Total | Accuracy |
|---|---:|---:|---:|
| `en` | 94 | 94 | 100% |
| `hinglish` | 88 | 88 | 100% |
| `hi` | 69 | 69 | 100% |
| `ta` | 49 | 49 | 100% |

## Failures
None — 100% pass rate on the 300-conversation benchmark.