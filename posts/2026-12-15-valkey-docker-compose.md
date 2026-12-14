---
layout: post
title: "How to Run Valkey with Docker Compose, with Node.js example"
date: 2026-12-15T21:52:35.000+11:00
comments: true
tags:
- Docker
- Valkey
- Node.js
- Software Engineering
cover: "/images/valkey-docker-compose/01valkey-docker-compose.jpg"
pagetitle: "How to Run Valkey with Docker Compose, with Node.js example"
description: "Learn how to run Valkey with Docker and Docker Compose, configure persistence, password authentication, and healthchecks, and connect it to a Node.js app."
keywords: valkey docker compose, valkey docker, valkey docker-compose, valkey nodejs, valkey docker example
---
Fast in-memory caching is one of the quickest ways to speed up an API and take load off your primary database. Valkey, an open-source in-memory key-value datastore backed by the Linux Foundation, makes running a local cache straightforward with Docker. In this step-by-step guide, you will learn how to run Valkey with Docker and Docker Compose, set up persistence, authentication, and healthchecks, and connect it to a working Node.js application. Let's get going!

<!-- more -->

<img class="center" src="/images/valkey-docker-compose/01valkey-docker-compose.jpg" title="How to Run Valkey with Docker Compose, with Node.js example" alt="How to Run Valkey with Docker Compose, with Node.js example" fetchpriority="high">

## Table of contents

- [What is Valkey](#what-is-valkey)
- [Prerequisites](#prerequisites)
- [Run Valkey quickly with Docker](#run-valkey-quickly-with-docker)
- [Run Valkey with Docker Compose](#run-valkey-with-docker-compose)
  - [Persistence, authentication, and healthchecks](#persistence%2C-authentication%2C-and-healthchecks)
  - [Testing Valkey with valkey-cli](#testing-valkey-with-valkey-cli)
- [Connect Valkey to a Node.js app with Docker Compose](#connect-valkey-to-a-node.js-app-with-docker-compose)
  - [Create the Node.js API](#create-the-node.js-api)
  - [Run Valkey and Node.js together](#run-valkey-and-node.js-together)
- [Conclusion](#conclusion)

## What is Valkey

[Valkey](https://valkey.io/) is an open-source, high-performance in-memory key-value datastore used for caching, session storage, rate limiting, and message queues. It started in 2024 as a community-driven fork of Redis 7.2.4 under the Linux Foundation after Redis changed its license away from BSD. Backed by major cloud providers and contributors including AWS, Google Cloud, Oracle, and Ericsson, Valkey remains under the permissive BSD-3-Clause license while continuing to ship memory and multi-threaded performance improvements. It is available on all [major cloud providers](https://valkey.io/participants/).

| Feature | Valkey | Redis (7.4+) |
| :--- | :--- | :--- |
| Governance | Linux Foundation | Redis Inc. |
| License | BSD-3-Clause (open source) | Dual / source-available |
| Official Docker image | `valkey/valkey:9-alpine` | `redis` |
| Default port | `6379` | `6379` |
| CLI binary | `valkey-cli` | `redis-cli` |
| Wire protocol | RESP2 / RESP3 compatible | RESP2 / RESP3 |

Because Valkey speaks the same wire protocol on port `6379`, existing tools and client libraries work seamlessly.

## Prerequisites

Before running the commands in this tutorial, make sure you have:

1. Docker and Docker Compose v2 installed and running on your machine (check with `docker compose version`).
2. Basic familiarity with containers and Compose files. If you are new to them, check out [Docker for Beginners](/blog/2024/04/docker-for-beginners/) and [Getting Started with Docker Compose](/blog/2024/04/docker-compose-tutorial/).
3. Basic Node.js knowledge for the application example in the second half of the post.

## Run Valkey quickly with Docker

Before writing a Compose file, you can start a standalone Valkey container in one command using the [official Valkey Docker image](https://hub.docker.com/r/valkey/valkey):

```bash
docker run --rm -d \
  --name test-valkey \
  -p 6379:6379 \
  valkey/valkey:9-alpine \
  valkey-server --loglevel warning
```

This command starts an Alpine-based Valkey 8 container named `test-valkey` in detached mode and exposes port `6379` on your host.

Verify it works by opening `valkey-cli` inside the running container:

```bash
docker exec -it test-valkey valkey-cli
```

Inside the CLI prompt, run a quick `PING`, `SET`, and `GET`:

```text
127.0.0.1:6379> PING
PONG
127.0.0.1:6379> SET greeting "Hello Valkey"
OK
127.0.0.1:6379> GET greeting
"Hello Valkey"
127.0.0.1:6379> exit
```

Because no volume is attached and `--rm` is set, stopping the container wipes all stored keys. Stop it before moving on so port `6379` is free for Docker Compose:

```bash
docker stop test-valkey
```

The above stop command will stop the container. Above process when run looks like the following (on a Mac):

<img class="center" src="/images/valkey-docker-compose/02valkey-docker-mac.jpg" loading="lazy" title="Running Valkey with Docker and valkey-cli on Mac" alt="Running Valkey with Docker and valkey-cli on Mac">

Running ValKey with only Docker does not persist data across restarts. To persist data across restarts, you need to use Docker Compose.

## Run Valkey with Docker Compose

For local development, a `compose.yaml` file lets you keep your configuration in version control with persistent storage, password authentication, and a healthcheck.

### Persistence, authentication, and healthchecks

First, create a `.env` file in your project directory to hold the password instead of hardcoding secrets in `compose.yaml` (you can read more in [Setting up environment variables in Docker Compose](/blog/2023/08/docker-compose-environment-variables/)):

```bash
export VALKEY_PASSWORD=super-secret-dev-password
```
Needless to say be careful with your passwords. Next, create `compose.yaml` in the same directory:

```yaml
services:
  valkey:
    image: valkey/valkey:9-alpine
    restart: unless-stopped
    ports:
      - "6379:6379"
    command: >
      valkey-server
      --save 60 1
      --appendonly yes
      --loglevel warning
      --requirepass ${VALKEY_PASSWORD}
    volumes:
      - valkey_data:/data
    healthcheck:
      test: ["CMD", "valkey-cli", "-a", "${VALKEY_PASSWORD}", "--no-auth-warning", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  valkey_data:
```

Here is what each part does:

* `image: valkey/valkey:9-alpine`: Uses the lightweight official Valkey 8 Alpine image.
* `--save 60 1`: Takes an RDB snapshot every 60 seconds if at least 1 key changed.
* `--appendonly yes`: Turns on Append-Only File (AOF) logging for better durability across restarts.
* `--requirepass ${VALKEY_PASSWORD}`: Requires authentication on every client connection using the value from `.env`.
* `volumes: valkey_data:/data`: Mounts a named Docker volume at `/data` so snapshots and AOF files survive container restarts.
* `healthcheck`: Runs `valkey-cli ping` every 10 seconds so other services in Compose know when Valkey is ready to accept connections (covered in detail in [How to use docker compose depends_on](/blog/2024/02/docker-compose-depends-on/)).

Start Valkey with:

```bash
docker compose up -d
```

Check that the container status reports `(healthy)`:

```bash
docker compose ps
```

### Testing Valkey with valkey-cli

Connect to the running Compose service and authenticate with your password:

```bash
docker compose exec valkey valkey-cli -a super-secret-dev-password --no-auth-warning
```

Store a key, exit, restart the container, and read the key back to confirm persistence works:

```text
127.0.0.1:6379> SET app:env "development"
OK
127.0.0.1:6379> exit
```

Now restart the service and verify the key is still there:

```bash
docker compose restart valkey
docker compose exec valkey valkey-cli -a super-secret-dev-password --no-auth-warning GET app:env
```

It returns `"development"`, confirming that data persists safely inside the `valkey_data` volume.

## Connect Valkey to a Node.js app with Docker Compose

Next, let's wire up a small Node.js Express API that caches responses in Valkey with a 60-second time-to-live (TTL). Because Valkey is a drop-in replacement for Redis, standard Node.js clients such as `ioredis` work out of the box without any special protocol changes.

### Create the Node.js API

In the same folder, create a minimal `package.json`:

```json
{
  "name": "valkey-node-demo",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "node server.js"
  },
  "dependencies": {
    "express": "^5.1.0",
    "ioredis": "^5.6.0"
  }
}
```

Create `server.js`:

```javascript
import express from 'express';
import Redis from 'ioredis';

const app = express();
const port = process.env.PORT || 3000;

const valkey = new Redis({
  host: process.env.VALKEY_HOST || 'valkey',
  port: Number(process.env.VALKEY_PORT || 6379),
  password: process.env.VALKEY_PASSWORD,
});

app.get('/quotes', async (req, res) => {
  const cacheKey = 'quotes:featured';

  try {
    const cached = await valkey.get(cacheKey);
    if (cached) {
      return res.json({
        source: 'valkey-cache',
        data: JSON.parse(cached),
      });
    }

    // Simulate a slower database or upstream API query
    await new Promise((resolve) => setTimeout(resolve, 400));
    const quotes = [
      { id: 1, author: 'Martin Fowler', quote: 'Good programmers write code that humans can understand.' },
      { id: 2, author: 'Edsger W. Dijkstra', quote: 'Simplicity is prerequisite for reliability.' },
    ];

    // Store in Valkey with a 60-second TTL
    await valkey.set(cacheKey, JSON.stringify(quotes), 'EX', 60);

    return res.json({
      source: 'origin',
      data: quotes,
    });
  } catch (err) {
    console.error('Cache error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.listen(port, () => {
  console.log(`API running on http://localhost:${port}`);
});
```

Add a `Dockerfile` for the Node.js service:

```dockerfile
FROM node:26-alpine

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY server.js ./

EXPOSE 3000
CMD ["npm", "start"]
```

### Run Valkey and Node.js together

Update `compose.yaml` to add the `api` service and wait for `valkey` to pass its healthcheck before starting:

```yaml
services:
  valkey:
    image: valkey/valkey:9-alpine
    restart: unless-stopped
    ports:
      - "6379:6379"
    command: >
      valkey-server
      --save 60 1
      --appendonly yes
      --loglevel warning
      --requirepass ${VALKEY_PASSWORD}
    volumes:
      - valkey_data:/data
    healthcheck:
      test: ["CMD", "valkey-cli", "-a", "${VALKEY_PASSWORD}", "--no-auth-warning", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

  api:
    build: .
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      PORT: 3000
      VALKEY_HOST: valkey
      VALKEY_PORT: 6379
      VALKEY_PASSWORD: ${VALKEY_PASSWORD}
    depends_on:
      valkey:
        condition: service_healthy

volumes:
  valkey_data:
```

Notice `VALKEY_HOST: valkey`. Inside a Docker Compose network, containers reach each other by their service name rather than `localhost`.

Build and start both containers:

```bash
docker compose up --build -d
```

Test the `/quotes` endpoint twice using `curl` or hit the same URL on your browser of choice:

```bash
curl -s http://localhost:3000/quotes
```

The first request waits ~400 ms and returns `"source": "origin"`. Run the exact same `curl` command a second time within 60 seconds and it returns immediately with `"source": "valkey-cache"`.

You can inspect the cached key and remaining TTL directly in Valkey:

```bash
docker compose exec valkey valkey-cli -a super-secret-dev-password --no-auth-warning TTL quotes:featured
```

When you are done experimenting, stop and clean up the containers (add `-v` only if you want to wipe the `valkey_data` volume as well):

```bash
docker compose down
```

You can find the full working code for this post on this [GitHub respository](https://github.com/geshan/valkey-docker-compose).

## Conclusion

Running Valkey with Docker Compose gives you a fast, open-source in-memory cache for local development with persistence, authentication, and readiness checks configured in a single declarative file. In this tutorial, you started Valkey with `docker run`, configured a persistent and authenticated `compose.yaml` with healthchecks, verified durability using `valkey-cli`, and connected it to a Node.js Express API with automatic TTL caching.

To keep expanding your local Docker Compose stack, check out how to use [docker compose depends_on](/blog/2024/02/docker-compose-depends-on/), and settting up [environment variables in Docker Compose](/blog/2023/08/docker-compose-environment-variables/). Happy caching!
