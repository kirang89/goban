# KataGo's analysis engine behind bridge.mjs, for a CPU machine, with the demo page served beside it.
# Build from the repository root (fly.toml says how).
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl unzip libzip4 libgomp1 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# KataGo's CPU (Eigen, AVX2) build; 1.18.2 shipped only CUDA builds for Linux. It's an AppImage,
# unpacked here since a machine has no FUSE to mount it.
ARG KATAGO_VERSION=v1.18.1
RUN curl -fsSL -o katago.zip "https://github.com/lightvector/KataGo/releases/download/${KATAGO_VERSION}/katago-${KATAGO_VERSION}-eigenavx2-linux-x64.zip" \
 && unzip -q katago.zip katago analysis_example.cfg \
 && rm katago.zip \
 && chmod +x katago \
 && ./katago --appimage-extract >/dev/null \
 && mv squashfs-root katago-app \
 && rm katago \
 && ln -s katago-app/AppRun katago \
 && ./katago version

# The network Homebrew's katago installs: strong, and quick enough on CPU at a few hundred visits.
ARG MODEL=kata1-b18c384nbt-s9996604416-d4316597426.bin.gz
RUN curl -fsSL -o model.bin.gz "https://media.katagotraining.org/uploaded/networks/models/kata1/${MODEL}"

# The human network, for rank profiles (humanSLProfile): it plays like people of a given rank.
RUN curl -fsSL -o human.bin.gz "https://github.com/lightvector/KataGo/releases/download/v1.15.0/b18c384nbt-humanv0.bin.gz"

COPY examples/katago/bridge.mjs ./
COPY src site/src
COPY examples site/examples

EXPOSE 8080
# Threads for a 2-core machine: two positions at once, two search threads each.
CMD ["node", "bridge.mjs", "--host", "0.0.0.0", "--port", "8080", "--static", "site", "--", \
     "./katago", "analysis", "-config", "analysis_example.cfg", "-model", "model.bin.gz", "-human-model", "human.bin.gz", \
     "-override-config", "logToStderr=true,numAnalysisThreads=2,numSearchThreadsPerAnalysisThread=2,nnMaxBatchSize=8,nnCacheSizePowerOfTwo=20"]
