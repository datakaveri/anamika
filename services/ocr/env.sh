# Source this before running anything:  . ./env.sh
# Same settings as the original deployment, with paths relative to this repo.
export R="${R:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
export HF_HOME=$R/models/hf                          # PaddleOCR-VL-1.6, IndicNER, XLM-R NER
export PADDLE_PDX_CACHE_HOME=$R/models/paddlex       # PP-DocLayoutV3, PP-OCRv5 det + rec
export CHANDRA_HF_HOME="${CHANDRA_HF_HOME:-$R/models/chandra-hf}"   # Chandra 2 weights (mounted into vLLM)
export TMPDIR=$R/tmp PIP_CACHE_DIR=$R/tmp/pip
export FLAGS_allocator_strategy=auto_growth
export PATH=$R/venv/bin:$PATH
mkdir -p "$TMPDIR"
export TG_PORT="${TG_PORT-8095}"                     # Telangana land-records UI (app/tg_ui.py) in the ui.py process; TG_PORT= turns it off
