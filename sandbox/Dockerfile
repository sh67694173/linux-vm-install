# NEXUS Studio — CPU-Only Linux Sandbox VM (0 €/month)
# Works on Oracle Cloud Always Free (ARM64) and local PC (AMD64 / ARM64)
FROM node:22-bookworm-slim

ARG WITH_DESKTOP=false

ENV DEBIAN_FRONTEND=noninteractive \
    WORKSPACE_DIR=/workspace \
    PYTHONUNBUFFERED=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    PATH="/home/nexus/.local/bin:${PATH}"

# Core developer & automation toolchain (no GPU required)
RUN apt-get update && apt-get install -y --no-install-recommends \
    bash \
    ca-certificates \
    curl \
    wget \
    git \
    jq \
    ripgrep \
    unzip \
    zip \
    tar \
    build-essential \
    python3 \
    python3-pip \
    python3-venv \
    sqlite3 \
    procps \
    iputils-ping \
    && rm -rf /var/lib/apt/lists/*

# Optional headless Linux desktop (XFCE + Xvfb + x11vnc + noVNC) for visual computer use
RUN if [ "$WITH_DESKTOP" = "true" ]; then \
      apt-get update && apt-get install -y --no-install-recommends \
        xvfb \
        xfce4 \
        xfce4-terminal \
        x11vnc \
        novnc \
        websockify \
        xdotool \
        scrot \
        dbus-x11 \
      && rm -rf /var/lib/apt/lists/*; \
    fi

# Install Playwright + Chromium (optional, CPU-only headless browser for autonomous web testing)
RUN npm install -g pnpm playwright-core \
    && npx playwright-core install --with-deps chromium || true

# Create dedicated non-root user
RUN useradd -m -s /bin/bash -u 1001 nexus \
    && mkdir -p /workspace /opt/nexus-control /ms-playwright \
    && chown -R nexus:nexus /workspace /opt/nexus-control /ms-playwright

COPY --chown=nexus:nexus control-server.mjs /opt/nexus-control/control-server.mjs

USER nexus
WORKDIR /workspace

EXPOSE 8080 6080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/health || exit 1

CMD ["node", "/opt/nexus-control/control-server.mjs"]
