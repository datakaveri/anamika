# 5 million rows through the browser, 2026-12-28

Made-up claims table, 603 MB CSV. Server and browser on one 8-core, 32 GB VM, containers without internet.
Server time: from starting the run to the encrypted result.

| Settings | Server | Upload | Result |
|---|---|---|---|
| `settings/pmjay-claims.json` | 432 s | 46 s | every group of age, State, District, gender, claim year has 10 or more records; 3.5% of records blanked |
| Privacy Assistant's suggestion (qwen3:8b, k = 10 set by hand) | 146 s | 47 s | IDs replaced, date masked, age and amount generalised; S NO, State, District and gender unchanged |
