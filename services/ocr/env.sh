export R=/data/ocr-redact
export HF_HOME=$R/models/hf
export PADDLE_PDX_CACHE_HOME=$R/models/paddlex
export TMPDIR=$R/tmp PIP_CACHE_DIR=$R/tmp/pip
export FLAGS_allocator_strategy=auto_growth
export PATH=$R/venv/bin:$PATH
export TG_PORT=8095                                  # Telangana land-records UI (app/tg_ui.py) in the ui.py process
