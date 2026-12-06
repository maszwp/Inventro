FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 STORE_DB=/data/store.db INVENTRO_WEB=/srv/inventro/web
WORKDIR /srv/inventro
COPY deployment/requirements-host.txt .
RUN pip install --no-cache-dir -r requirements-host.txt \
    && groupadd --system --gid 10001 inventro \
    && useradd --system --uid 10001 --gid inventro inventro \
    && install -d -o inventro -g inventro /data /srv/inventro/instance
COPY backend/app ./app
COPY deployment/server.py deployment/accounts.py ./
COPY frontend/dist ./web
RUN test -s web/manifest.webmanifest && test -s web/downloads/Inventro-Setup.exe
USER inventro
EXPOSE 8000
CMD ["waitress-serve", "--listen=0.0.0.0:8000", "--threads=6", "--max-request-body-size=1048576", "--call", "server:create_service"]
