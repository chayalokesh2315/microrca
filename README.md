# MicroRCA-Lab

Root cause analysis (RCA) for microservice failures: finds the failing service from metrics, logs and traces, keeps
working when a signal is missing, explains its ranking, links the service to suspicious code in a GitHub repo, and can
watch a live system and raise alerts by itself.

## Run it
**Windows (PowerShell), Python 3.10+:**
```
cd microrca
python -m venv .venv
.venv\Scripts\Activate.ps1          # if blocked: Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
pip install -r requirements.txt
python run_all.py quick             # tests + benchmark + report, then starts the dashboard at http://127.0.0.1:8000 (homepage); the app is at /app
```
**Mac/Linux:** `./run.sh` does the same (creates `.venv`, installs, runs `python run_all.py quick`). `run.bat` on Windows too.

Other modes: `python run_all.py full` (also generates live incidents, about 20 min), `ci`, `dashboard`, `scan <GitHub URL>`.

### Live monitoring with automatic diagnosis (3 terminals, same folder, venv active)
```
python -m testbed.up                                          # 1: 9 services + steady load (Ctrl+C to stop)
python -m dashboard.server --source testbed --monitor         # 2: dashboard + background monitor, http://127.0.0.1:8000/app
python -m testbed.inject cpu payment                          # 3: break a service (network|error|memory too); "clear payment" to fix
```
The monitor needs about 50 seconds of normal traffic to build its baseline (it says nothing before that). A fault is picked up
within a few seconds: it must stay above the threshold for two checks (3 s apart), then the monitor waits 8 s for evidence,
diagnoses, adds an `auto-NNN` incident, sends the alert/issue if configured, and stores it in `data/history.db`.
One-shot demo with mock Slack/GitHub receivers (takes about 2 minutes): `python -m testbed.e2e_demo --fault network --service catalog`.

### LLM investigation and recovery setup

1. Copy `.env.example` to `.env`.
2. Select `LLM_PROVIDER=openai`, `anthropic`, `gemini` or `ollama`.
3. Set `LLM_API_KEY` and `LLM_MODEL` for hosted providers. For Ollama, start the local Ollama server, set `LLM_PROVIDER=ollama` and choose an installed model; no API key is required.
4. Restart the dashboard, open an incident and choose **Generate AI recovery plan**.
5. Review evidence and hypotheses, then approve or reject each proposed action. Approval is not execution. Apply changes manually and use the before/after verification panel with comparable traffic windows.

The LLM request can contain service names, metrics summaries, error messages, repository findings, small redacted source excerpts and commit metadata. Review your organization's data-handling requirements before enabling a hosted provider. Repository content is treated as untrusted input and is never executed.

### Configuration (environment variables or a `.env` file, see `.env.example`; all optional)
| Variable | Effect |
|---|---|
| `DASHBOARD_PASSWORD` | Optional preferred dashboard password. If omitted, MicroRCA generates a temporary password and prints it in the terminal. Login is always required. |
| `WEBHOOK_TOKEN` | Enables `POST /api/webhook/alert` (header `Authorization: Bearer <token>`); body `{"service": "x"}` or Alertmanager format. |
| `ALERT_WEBHOOK_URL` | Slack-compatible incoming webhook that receives each automatic diagnosis. |
| `GITHUB_TOKEN`, `GITHUB_ISSUE_REPO` | Enables "Create GitHub issue" (fine-grained token with Issues: read/write). `AUTO_ISSUE=1` opens one for every automatic incident. |
| `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_BASE_URL` | Enables provider-independent AI investigation and recovery plans. Providers: OpenAI, Anthropic, Gemini and local Ollama. Incident evidence and bounded repository excerpts are sent only after an in-dashboard confirmation. |

Repository scans also support **on-demand AI code review**. After a static scan, select **Analyze actual code with AI** on an individual finding. MicroRCA sends the finding metadata and a small, redacted excerpt around the flagged line to the configured provider. The response explains the actual code path, likely cause, impact, suggested fix, optional corrected snippet, and regression tests. Results are cached for the current scan. No repository code is executed or modified, and suggested changes always require human review. If no provider is configured, the AI review control remains disabled; the static scanner still works.
| `HISTORY_DB` | SQLite file for automatic incidents (default `data/history.db`). |
Prometheus: copy `prometheus.example.json` to `prometheus.json`, set services, call-graph edges and queries, then use `--source prometheus`.

## Features
- **Live testbed** (`testbed/`): 9 real HTTP services with runtime fault injection (cpu, network delay seen only by callers, errors, memory leak), load generator, telemetry collector. Live incidents in `data/`: 24 (`incidents`) + 16 (`holdout`) used for development, and 24 fresh ones (`holdout2`).
- **Diagnosis** (`microrca/`): per-signal anomaly scores with a noise floor, trace latency converted to per-service self time, missing-signal handling, default dependency-aware ranker (anomalous service whose callees look healthy), optional gradient-boosted ranker trained on simulated data, confidence label (score margin), fault-type inference, text explanation.
- **Several simultaneous faults and a second topology**: `--faults 2`, `--pair adjacent`, `TESTBED_TOPOLOGY=mesh`; `python -m microrca.eval_multi` scores recall of all roots; `python -m microrca.calibration` checks the confidence labels.
- **Investigation view**: the dashboard and report separate the root cause (and any also-suspected services) from affected services (anomalous callers), show when each anomaly started, and list recent Git commits touching the code behind each suspect (clone keeps 200 commits; commits within 24 h before an automatic incident are flagged). A recent commit is a lead, not proof of cause.
- **Repository scan** (`microrca/repo_scan.py`): shallow-clones a public GitHub repo (never executes it), static checks (Python AST rules, secrets, a few JS/Java/Go rules), maps services to code folders (name match or `servicemap.json`), ranks findings by fault type.
- **Dashboard** (`dashboard/`, stdlib only): dependency graph, ranking, explanation, repo scan, code to inspect, Markdown report, live-monitor panel, GitHub issue and LLM recovery planning, login.
- **LLM investigation and recovery** (`microrca/llm/`, `microrca/recovery/`): constructs compact context from the dependency graph, per-service telemetry summaries, symptoms, observed errors, repository findings, bounded source excerpts and recent commits. The selected LLM returns structured hypotheses, evidence, mitigation, permanent fixes, prevention and verification steps.
- **Recovery safety**: proposed actions require human review; approval is recorded for manual execution only. This build does not execute LLM-generated shell commands, deploy changes, restart services or mutate databases. Post-fix verification compares user-supplied before/after measurements; it is a heuristic, not causal proof.
- **Security**: signed HttpOnly SameSite cookie with expiry, login rate limit, refuses non-local listening without a password, POSTs must be JSON, webhook needs a token and is off by default, secrets are never echoed, repo text is HTML-escaped, web box accepts only `https://github.com/<owner>/<repo>`.

## Results (what was measured)
Top-1 accuracy. Full tables in `results/REPORT.md`. Rankers: **dependency heuristic** (no training: anomalous service
whose callees look healthy; `--ranker heuristic`) and **learned GB** (gradient boosting trained only on simulated single- and
two-fault incidents with random signal dropout; the dashboard default since the multi-fault results below, cached in `models/`). The earlier linear learned ranker was the weak one (0 of 10 live network faults) and is kept only as "LR".

| Method | Simulated, all signals (5 seeds) | Live dev (24) | Live fresh set (24, half weak faults) | Fresh set, traces missing | Fresh set, metrics only |
|---|---|---|---|---|---|
| Traces only (self-time) | 0.62 | 0.88 | 0.96 | 0.08 | 0.08 |
| Simple fusion, no graph | 0.69 | 0.67 | 0.75 | 0.46 | 0.63 |
| PageRank (simple) | 0.56 | 0.92 | 1.00 | 0.75 | 0.75 |
| Dependency heuristic | 0.75 | 1.00 | 1.00 | 0.75 | 0.75 |
| Learned GB + dropout | 0.93 | 1.00 | 1.00 | 0.75 | 0.75 |

- On simulated data (new simulator that follows the live system's rules) the learned GB ranker is clearly best, and training with random missing signals beats training without by 5-10 points when a signal is missing (e.g. metrics missing 0.84 vs 0.78, metrics only 0.76 vs 0.66; spread over seeds 0.02-0.04).
- On single-fault live data the heuristic and learned GB tie (a rule fixed in advance chose the heuristic as default then). The default was switched to the learned GB afterwards because of the multi-fault results below; that switch is a post-hoc decision.
- Dev numbers are optimistic: the methods were designed while looking at those 40 incidents (the dev set is `data/incidents` plus the earlier `data/holdout`; the tables above show the 24 in `data/incidents`). The fresh set (`data/holdout2`, 24 incidents, 12 at 0.4x fault strength) was evaluated once before a final scoring fix (noise floor) and once after, with the same conclusion; no method was tuned on its accuracy. 24 incidents means one incident is 4 points, and both rankers got every incident right with all signals, so the data cannot separate them.
- Without traces every method tops out at 0.75 (metrics only is the same): a network delay on a service is invisible to that service's own metrics.
- Confidence labels: on the fresh set no ranker made an error with all signals, so the labels cannot be validated yet.

## Second topology, simultaneous faults, confidence calibration (new)
Fresh live incidents generated after the methods were fixed (`data/mesh_single`, `multi_shop`, `multi_adjacent`, `multi_mesh`; 60 incidents),
each evaluated once. `TESTBED_TOPOLOGY=mesh` selects a 14-service topology with depth 4 and shared dependencies (the models never saw it);
`--faults 2 [--pair adjacent]` injects two simultaneous (or cascading, caller-and-callee) faults. "Both roots found" = recall of the true roots
within the top 2.

| Live set (all signals) | n | Heuristic | GB trained on single faults | GB trained on single+two faults | PageRank (simple) |
|---|---|---|---|---|---|
| Mesh, one fault (top-1) | 20 | 0.95 | 1.00 | 1.00 | 0.80 |
| Shop, two random faults: both roots found | 16 | 0.88 | 0.62 | 0.84 | 0.66 |
| Shop, two adjacent (cascading) faults: both roots found | 12 | 0.71 | 0.79 | 0.96 | 0.79 |
| Mesh, two random faults: both roots found | 12 | 0.96 | 0.75 | 0.88 | 0.83 |

- At least one true root is ranked first in nearly every two-fault incident for every ranker; finding *both* is the hard part, and the heuristic struggles when the faults are adjacent (both roots in the top 3: 0.42, vs 1.00 for the multi-fault-trained GB).
- Training on simulated two-fault incidents is what makes the GB ranker work on live two-fault data (both roots found 0.62 to 0.84 on shop pairs). The GB trained on 12-service simulations also transferred to the unseen 14-service mesh.
- Missing traces: both-roots-found drops clearly (roughly 0.6 to 0.9 depending on the set). These numbers were re-measured after the model was retrained with the API signal; an earlier version of this table (0.91 / 0.92 / 0.96 for the multi-fault-trained GB) came from the previous model and was too optimistic on two of the three sets.
- Sets are small (12-20 incidents, one incident is 5-8 points), one fault pair per incident, four fault types, no unseen fault types, no intermittent or gradual faults, no changing dependencies. The simulator and the testbed still share assumptions about propagation.

**Confidence labels** (`python -m microrca.calibration`): on 770 hard simulated incidents (weak faults, noise, two faults, 14-20 services) the labels track accuracy.
For the GB ranker "high" was right 99% of the time, "medium" 86%, "low" 47% (margin AUROC 0.94); for the heuristic 93% / 57% / 57% (AUROC 0.79); both beat predicting
the overall accuracy (Brier score). On the 124 pooled live incidents the top suspect was right in all but one case, so the labels cannot be validated on live data.

### Operating checks on the live testbed
- Normal traffic (8 requests/s, about 3 minutes): anomaly level median 0.5, max 1.72, no alerts at the 1.8 threshold. The threshold margin is thin: weak faults reach about 2.3, normal peaks near 1.7. One 0.4x fault was invisible (level 0.5).
- A soak test found a bug (zero-variance baselines gave z-scores above 11 on normal traffic); fixed with a noise floor. Another trace showed the level peaks about 6 s after onset and then decays as the sliding baseline absorbs the fault, so the monitor polls every 3 s with a 40 s baseline.
- Final configuration, live: CPU fault on `cart` and network fault on `checkout` were both detected automatically and named correctly; a webhook 50 s after a memory fault on `shipping` named the right service but guessed the wrong fault type. Fault-type inference is a rough heuristic (2 of 3 here, 3 of 4 in an earlier configuration); service localisation does not depend on it.

## API call and response analysis (new)
The testbed services return real JSON bodies. An error body names the service where the failure started and the chain it passed through; a memory-pressure
fallback is a smaller body marked degraded. Only metadata is aggregated (status, size, degraded flag, error origin and message); bodies are never stored.
It is a fourth signal next to metrics, logs and traces, and feeds the "Errors the callers received" panel and the explanation text.
- **What it is good for:** attribution and evidence. On 60 fresh live incidents API alone found 0.67 of error faults and 0.83 of memory faults (top-1) but only 0.17 of CPU and network faults.
- **What it does not do:** improve accuracy here. Adding it left the learned ranker unchanged (0.96 / 1.00 / 1.00 with and without) and slightly lowered the heuristic when averaged in
  (0.83 vs 0.92 on single faults), so the heuristic ignores it for scoring (a post-hoc choice) and only the learned ranker and the explanations use it.
- **Caveat:** the testbed bodies were designed to carry the error origin, so part of the signal is built in. Real APIs vary a lot.
- Compare signals and methods: `python -m microrca.eval_signals data/api_single data/api_multi data/api_mesh`; extra baselines (earliest onset, correlation with entry latency) are in `microrca/evaluate.py`.
Top-1 (any true root), all signals, on the three fresh sets (single fault / two faults / 14-service mesh): learned GB trained on single faults 1.00 / 1.00 / 1.00; learned GB trained on single+two faults
0.96 / 1.00 / 1.00; dependency heuristic 0.92 / 1.00 / 0.83; PageRank 0.83 / 0.96 / 1.00; traces only 0.83 / 0.88 / 0.92; earliest onset 0.75 / 0.83 / 0.75; metrics only 0.75 / 0.67 / 0.58;
correlation with entry latency 0.21 / 0.12 / 0.00.

## Web interface (new)
`python -m dashboard.server` (or `python run_all.py quick`) serves a no-build web app from `dashboard/static/`.
- **Login:** clear messages for wrong password, lock-out after repeated failures, expired session and unreachable server.
- **Home:** one sentence answer ("Nothing is broken right now" or "X is the most likely cause..."), what needs attention (monitor failures, setup problems, errors the tool itself hit), recent incidents, and how often your ratings say it was right.
- **Incident page:** plain-language headline, status (open / acknowledged / resolved), the order in which services started to fail, caller errors, per-signal charts, service dependency relationships, signal toggles, code findings and recent commits, report / issue actions, LLM-generated investigation and recovery plan, per-action review, before/after recovery verification, and "Was this diagnosis right?" feedback.
- **Code** (repository scan) and **Settings and health** (every integration, whether it works, how to fix it, a test-message button, a webhook example, and the log of problems the dashboard ran into).
- Served with a strict Content-Security-Policy (no inline scripts or styles); all data is inserted as text.
- **Tests:** Python unit tests cover dependency graph direction and impact propagation, LLM context assembly and response validation, approval gating, recovery verification and existing RCA behaviour. Browser-style tests run in jsdom after `cd tests/ui && npm install`; they are skipped when jsdom is unavailable.
- **Not verified:** how it looks. I could not open it in a real browser, so layout, spacing, colour contrast and responsiveness are unchecked. Keyboard and screen-reader support follow standard practice but have not been audited.

## Production readiness (what is missing before real use)
Not done: TLS (put a reverse proxy in front), more than one password / roles / per-user audit, multi-tenant data, retention and storage limits for incident history, persistent recovery-plan storage, automated remediation adapters, ingestion from OpenTelemetry, Loki or Tempo
(the live path reads the testbed directly; the Prometheus source is metrics-only and tested only against a mock), scale testing, a security review, packaging for upgrade and backup, and redaction of sensitive data
in logs and response bodies (only metadata is kept, but your own logs may contain more). Treat this as a research prototype with a working demo, not a product.

## Known weaknesses
- **Untested here:** cloning from real GitHub (the `git clone` code path is tested against a local repo), real GitHub issue creation, live API calls to OpenAI / Anthropic / Gemini / Ollama, a real Prometheus server (mock servers only), the Docker files, the GitHub Actions workflow, and Mac runs. Windows: the unit tests were run on Windows 11/Python 3.13 by the user (28 of 29 passed; the one failure, a folder name built from a `file://C:\...` URL, is fixed in this version); the live testbed and dashboard were only run on Linux.
- Alert threshold and polling were set from a handful of runs on one machine at 8 requests/s; normal traffic at other loads was not measured. Tune per system.
- Detection is based on a sliding baseline: a fault must be caught while it is fresh. Webhook diagnosis tries several look-back windows and keeps the clearest, which worked for a 50 s old fault, but a very old fault leaves no clean baseline.
- The learned ranker depends on the simulator; the simulator is harder than live in some ways (heuristic 0.75 there, near 1.0 live), so simulated numbers are not evidence about real systems.
- Testbed services share one machine's CPU, so a CPU fault also slows neighbours. 9 services, 4 fault types, one fault at a time.
- Repo scanner is rule-based: false positives and misses; Python coverage is much deeper than other languages; public repos only. Suppress a line with `# microrca: ignore`.
- Not done: Online Boutique / Train Ticket, RCAEval (`microrca/loaders.py` is a generic adapter), published-method comparison, a real OpenTelemetry/Loki/Tempo pipeline (the live path reads the testbed directly; the Prometheus source is metrics-only and tested only against a mock), unseen fault types, intermittent or gradual faults, changing dependencies, more than two simultaneous faults, causal inference.
- Code correlation is time-window Git history plus static rules, not trace-to-code mapping or proof that a change caused the incident.
- The learned model is trained at first start (about 10-60 s) and cached in `models/`; the cache is rebuilt when numpy or scikit-learn versions change.
- Tests for the new features (Git, multi-fault, calibration, model cache) have only been run on Linux.
\n## Homepage and access\n\n- `/` is the public MicroRCA product homepage with links to sign in and open the dashboard.\n- `/login` is the dashboard sign-in page.\n- `/app` is the authenticated dashboard.\n- Set `DASHBOARD_PASSWORD` in `.env` to require sign-in. Without it, local development runs in no-login mode and the homepage opens the dashboard directly.\n- This build uses a shared dashboard password; it does not provide per-user registration or account recovery. Do not expose a no-password instance to a public network.\n
### Repository findings: explanations and remediation

Each static repository finding now includes a plain-language description of the issue, why the flagged pattern can cause a problem, a recommended remediation, and a safer example where a generic example is appropriate. These are rule-specific guidance notes, not proof that every match is an exploitable or runtime bug. Review the surrounding code and add a regression test before applying a change. The Repository page and incident-linked code findings show these details; source snippets are available separately.
