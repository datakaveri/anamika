# SPIDEr LLM Service

Internal microservice for the SPIDEr data privacy platform.  
Receives a CSV dataset and returns a privacy configuration JSON that tells the data pipeline how to anonymize each column.

---

## Architecture

```
Frontend
   │  POST /suggest-config (multipart CSV or JSON)
   ▼
Middleware  :4000   (thin proxy, forwards raw request)
   │  POST /suggest-config
   ▼
LLM Service :5000   (this repo)
   ├── Rule engine   → classifies known columns instantly
   └── Groq LLM     → classifies unknown columns (llama-3.1-8b-instant)
```

This service is **internal only** — port 5000 is firewalled to accept connections from the middleware VM IP only.

---

## API

### `POST /suggest-config`

**Inputs (one of):**

| Format | Field |
|--------|-------|
| `multipart/form-data` | `file` or `dataset` (CSV file) |
| `application/json` | `{ "dataset_url": "https://..." }` |
| `application/json` | `{ "dataset_path": "/absolute/path.csv" }` |

**Response `200`:**
```json
{
  "suppress": ["Customer ID"],
  "encrypt": [
    { "Phone": { "format_preserving": false } },
    { "Email": { "format_preserving": true } }
  ],
  "hashing_with_salt": ["Full Name"],
  "masking": [{ "column": "Date of Birth", "masking_char": "*" }],
  "tokenization": [{ "column": "Street Address", "prefix": "TK-", "digits": 8 }],
  "charcloak": ["IFSC Code"],
  "quasi_identifiers": {
    "categorical": [{ "column": "Gender" }],
    "numerical": [{ "column": "Age", "type": "int" }]
  },
  "notes": ["Suggested identifiers based on re-identification risk and utility."]
}
```

**Response `400/500`:**
```json
{ "title": "Error", "description": "..." }
```

### `GET /suggest-config/health`
```json
{ "status": "ok", "llm": "groq" }
```
`"llm"` is `"rules-only"` when `GROQ_API_KEY` is not set.

---

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GROQ_API_KEY` | No | — | Enables LLM path. Rules-only if not set. |
| `GROQ_MODEL` | No | `llama-3.1-8b-instant` | Groq model ID |
| `GROQ_TIMEOUT` | No | `30` | Groq request timeout in seconds |

---

## Local Setup

```bash
git clone <repo-url> llm-service && cd llm-service
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

export GROQ_API_KEY="gsk_..."      # optional — skip for rules-only mode
python app.py
```

Test:
```bash
curl http://localhost:5000/suggest-config/health

curl -X POST http://localhost:5000/suggest-config \
  -F "file=@your_dataset.csv"
```

---

## Azure VM Setup

### Recommended VM spec

| Parameter | Value |
|-----------|-------|
| **Size** | `Standard_B2s` (2 vCPU, 4 GB RAM) |
| **OS** | Ubuntu 22.04 LTS |
| **Disk** | 30 GB Standard SSD |
| **Public IP** | Not needed (internal service) |
| **NSG inbound** | Port 5000 — source: middleware VM private IP only |

A `B2s` is sufficient because Groq handles all LLM inference remotely. The VM only profiles CSVs and makes HTTP calls.

### First-time deploy

```bash
# 1. Prerequisites
sudo apt update && sudo apt install -y python3 python3-venv git

# 2. Clone
git clone <repo-url> ~/llm-service
cd ~/llm-service

# 3. Virtualenv + dependencies
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 4. Set your Groq key in the service file
nano llm-service.service
#   → fill in: Environment=GROQ_API_KEY=gsk_...

# 5. Install and enable the systemd service
sudo cp llm-service.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now llm-service

# 6. Verify
sudo systemctl status llm-service
curl http://localhost:5000/suggest-config/health
```

### Firewall (allow only middleware VM)

```bash
sudo ufw allow from <MIDDLEWARE_VM_PRIVATE_IP> to any port 5000
sudo ufw enable
sudo ufw status
```

### Auto-start on VM boot

`systemctl enable` (step 5 above) creates a boot symlink — the service starts automatically every time the VM boots, including after the nightly autoshutdown.

To verify auto-start is registered:
```bash
sudo systemctl is-enabled llm-service   # should print: enabled
```

### Updating the service

```bash
cd ~/llm-service
git pull
.venv/bin/pip install -r requirements.txt   # only if requirements changed
sudo systemctl restart llm-service
sudo systemctl status llm-service
```

### Useful commands

```bash
# Live logs
sudo journalctl -u llm-service -f

# Last 100 lines
sudo journalctl -u llm-service -n 100

# Restart / stop
sudo systemctl restart llm-service
sudo systemctl stop llm-service
```

---

## Project Structure

```
llm-service/
├── app.py                      # Flask entry point, port 5000
├── requirements.txt
├── llm-service.service         # systemd unit
├── models/
│   └── types.py                # ColumnStats, DatasetProfile, SuggestConfigResponse
└── services/
    ├── profiler.py             # CSV → DatasetProfile
    ├── rule_suggester.py       # Rule engine (no LLM, instant)
    ├── llm_classifier.py       # Groq API call for unknown columns
    └── config_suggester.py     # Orchestrates rule engine + LLM
```
