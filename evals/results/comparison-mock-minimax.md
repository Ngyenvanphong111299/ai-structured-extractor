# Mock vs minimax comparison

Measured: **2026-12-03** · model: **MiniMax-M3.1-Flash** · fixtures: **60**

| Mode | Exact match | Field accuracy | Validation OK | Retry rate | Latency p50 | Latency p95 | Tokens (total) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Mock | 80.0% | 91.5% | 100.0% | 0.0% | 0ms | 1ms | — |
| minimax | 86.7% | 96.9% | 96.7% | 3.3% | 2115ms | 8201ms | 46247 |
