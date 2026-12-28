# Anamika main server for one machine. Build from the REPO ROOT:
#   docker build -f services/standalone/Dockerfile -t anamika-server .
ARG SKALD_IMAGE=ghcr.io/datakaveri/skald@sha256:c9b30987e18ee8e2e4b7c2f0ddcdb4876b65188c77e7ad34381351cd07e82972
FROM ${SKALD_IMAGE} AS skald

FROM python:3.12-slim
WORKDIR /srv
COPY services/standalone/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# SKALD's image holds nothing but this one static program.
COPY --from=skald /skald_pipeline /usr/local/bin/skald_pipeline
# Reused unchanged from the fleet, so there is one copy of each to maintain.
COPY services/middleware/jobs jobs
COPY services/middleware/routes/__init__.py services/middleware/routes/jobs.py services/middleware/routes/privacy.py routes/
COPY services/middleware/net_guard.py .
COPY enclave/se-manager/enclave/enclave_direct_upload.py enclave/se-manager/lib/output_renames.py ./
COPY services/standalone/auth.py services/standalone/runner.py services/standalone/hierarchies.py services/standalone/server.py services/standalone/manage.py services/standalone/wsgi.py ./
RUN useradd --uid 10001 --no-create-home anamika && install -d -m 0700 -o anamika -g anamika /var/lib/anamika
USER anamika
ENV DATA_ROOT=/var/lib/anamika PYTHONUNBUFFERED=1
VOLUME ["/var/lib/anamika"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)"]
# ONE worker: the runner is a thread inside it, and two would run two jobs at once.
CMD ["gunicorn", "--workers", "1", "--threads", "16", "--timeout", "600", "--bind", "0.0.0.0:8000", "wsgi:app"]
