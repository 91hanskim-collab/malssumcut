FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PORT=8000 MALSSUMCUT_DATA_DIR=/data HOME=/data
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 gosu && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements-local.txt .
RUN pip install torch --index-url https://download.pytorch.org/whl/cpu && pip install -r requirements-local.txt
COPY index.html app.js local-analysis.js styles.css local_server.py hosted_auth.py login.html login.js service_segments.py whisper_worker.py render_video.py config.js hosted-ui.js privacy.html privacy-contact.js README.md sermon-segment-mockup.png ./
RUN useradd --uid 10001 --create-home appuser && mkdir -p /data && chown -R appuser:appuser /data
COPY docker-entrypoint.sh /usr/local/bin/malssumcut-entrypoint
RUN chmod +x /usr/local/bin/malssumcut-entrypoint
ENTRYPOINT ["/usr/local/bin/malssumcut-entrypoint"]
EXPOSE 8000
CMD ["python", "local_server.py"]
