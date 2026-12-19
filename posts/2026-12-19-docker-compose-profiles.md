---
layout: post
title: "How to use Docker Compose Profiles to run optional dev and debug services"
date: 2026-12-19T16:45:00.000+11:00
comments: true
tags:
- Docker
- Software Engineering
cover: "/images/docker-compose-profiles/01docker-compose-profiles.jpg"
pagetitle: "How to use Docker Compose Profiles to run optional dev and debug services"
description: "Learn how to use Docker Compose profiles to start optional dev and debug services like Adminer only when you need them with a Node.js and Postgres example."
keywords: docker compose profiles, docker compose profiles example, docker compose optional services, docker compose debug profile, compose_profiles
---
As a project grows, its `compose.yaml` file quickly fills up with helper containers. You start with your app and database, then add a database UI or other debugging tools you only open occasionally. Running every helper container all day wastes RAM and CPU when you do not need it. With Docker Compose Profiles, you can keep everything in one `compose.yaml` file and opt into debug services like Adminer only when you actually need them. Let's get started!

<!-- more -->

<img class="center" src="/images/docker-compose-profiles/01docker-compose-profiles.jpg" title="How to use Docker Compose Profiles to run optional dev and debug services" alt="How to use Docker Compose Profiles to run optional dev and debug services" fetchpriority="high">

## Table of contents

- [What are Docker Compose Profiles](#what-are-docker-compose-profiles)
- [Prerequisites](#prerequisites)
- [Quotes app compose.yaml with profiles](#quotes-app-compose.yaml-with-profiles)
- [How to run services with profiles](#how-to-run-services-with-profiles)
  - [Start only the default services](#start-only-the-default-services)
  - [Enable the debug profile](#enable-the-debug-profile)
  - [Enable multiple profiles or all profiles](#enable-multiple-profiles-or-all-profiles)
  - [Set profiles using COMPOSE_PROFILES in .env](#set-profiles-using-compose_profiles-in-.env)
- [Stopping and inspecting profiled containers](#stopping-and-inspecting-profiled-containers)
- [Common gotchas with Docker Compose Profiles](#common-gotchas-with-docker-compose-profiles)
- [Conclusion](#conclusion)

## What are Docker Compose Profiles

[Docker Compose Profiles](https://docs.docker.com/compose/how-tos/profiles/) let you assign services to named groups (such as `debug`) directly inside `compose.yaml`. Instead of maintaining separate `compose.debug.yaml` and `compose.override.yaml` files, you keep a single source of truth and activate optional services on demand.

The rules are simple:

* Services **without** a `profiles` attribute always start with `docker compose up`.
* Services **with** a `profiles` attribute are skipped by default and only start when at least one of their profiles is enabled.
* A single service can belong to **multiple profiles** (for example, `["debug", "admin"]`) if you group tools in more than one way.

## Prerequisites

Before trying the examples below, make sure you have:

1. Docker and Docker Compose v2 installed (`docker compose version`).
2. Basic familiarity with Docker Compose files. If you want a refresher, read [Docker for Beginners](/blog/2024/04/docker-for-beginners/) and [Getting Started with Docker Compose](/blog/2024/04/docker-compose-tutorial/).
3. Familiarity with the [Node.js PostgreSQL Quotes API](/blog/2021/01/nodejs-postgresql-tutorial/) (code available on [GitHub](https://github.com/geshan/nodejs-posgresql)), which we will use for the example below.

Let's get your hands dirty, next!

## Quotes app compose.yaml with profiles

Let's extend the [Quotes API](https://github.com/geshan/nodejs-posgresql) Docker Compose setup used in [=docker compose depends_on](/blog/2024/02/docker-compose-depends-on/) post:

* **Core services (always on):** PostgreSQL (`db`) and the Node.js Quotes API (`api`).
* **Optional debug service (`debug` profile):** [Adminer](https://hub.docker.com/_/adminer) (`adminer`), a lightweight web UI to inspect and query the Postgres database from your browser when debugging.

Here is the `compose.yaml` file (or `docker-compose.yml` in the repository):

```yaml
services:
  db:
    image: postgres:19-alpine
    restart: unless-stopped
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 5s
      timeout: 5s
      retries: 5
    environment:
      - POSTGRES_USER=postgres
      - POSTGRES_PASSWORD=postgres
    ports:
      - "5432:5432"
    volumes:
      - db:/var/lib/postgresql
      - ./db/init.sql:/docker-entrypoint-initdb.d/create_tables.sql

  api:
    container_name: quotes-api
    build:
      context: ./
      target: production
    image: quotes-api
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
      DB_HOST: db
      DB_PORT: 5432
      DB_USER: postgres
      DB_PASSWORD: postgres
      DB_NAME: postgres
    volumes:
      - ./:/src
      - /src/node_modules

  adminer:
    image: adminer:latest
    profiles: ["debug"]
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    ports:
      - "8080:8080"

volumes:
  db:
    driver: local
```

Notice how `db` and `api` have no `profiles` key, so they form your always-on core stack. Only `adminer` has `profiles: ["debug"]`, keeping it out of the way until you ask for it. Both `api` and `adminer` wait for `db` to pass its `pg_isready` healthcheck using `depends_on` with `condition: service_healthy`.

The above compose file is in the [docker compose profiles branch](https://github.com/geshan/nodejs-posgresql/tree/docker-compose-profiles) in the GitHub repository.

## How to run services with profiles

With `compose.yaml` saved inside the Quotes API repository, you can control whether `adminer` starts alongside your Node.js app and Postgres database.

### Start only the default services

Run the standard command with no extra flags:

```bash
docker compose up -d
```

Check running containers with `docker compose ps`. Only `db` and `api` (`quotes-api`) start. You can hit `http://localhost:3000/quotes` right away, while `adminer` is not created so not running with this command.

It looks like the below when run:

<img class="center" src="/images/docker-compose-profiles/02nodejs-postgres-docker-compose-app-working.jpg" loading="lazy" title="Node.js and Postgres containers running with default docker compose up" alt="Node.js and Postgres containers running with default docker compose up">

### Enable the debug profile

When you need to inspect rows in the `quote` table or test SQL queries visually, pass `--profile debug`:

```bash
docker compose --profile debug up -d
```

Now Docker Compose starts `db`, `api`, and `adminer`. As seen below:

<img class="center" src="/images/docker-compose-profiles/03docker-compose-debug-profile-adminer-running.jpg" loading="lazy" title="Docker Compose debug profile starting Adminer alongside Postgres and Quotes API" alt="Docker Compose debug profile starting Adminer alongside Postgres and Quotes API">

Open `http://localhost:8080` in your browser and log in to Adminer with:

* **System:** PostgreSQL
* **Server:** `db`
* **Username:** `postgres`
* **Password:** `postgres`
* **Database:** `postgres`

After you login go to this URL: `http://localhost:8080/?pgsql=db&username=postgres&db=postgres&ns=public&select=quote` to see the contents of the quote table as follows:

<img class="center" src="/images/docker-compose-profiles/04docker-compose-debug-profile-adminer-table-view.jpg" loading="lazy" title="Adminer table view showing rows from the Postgres quote table" alt="Adminer table view showing rows from the Postgres quote table">

You can also enable multiple profiles, it is explained in the next section.

### Enable multiple profiles or all profiles

If your project later adds more profiles, you can repeat `--profile` to combine them (for example, `docker compose --profile debug --profile tools up -d`).

To start every service in `compose.yaml` regardless of profile, use the wildcard `*`:

```bash
docker compose --profile "*" up -d
```

### Set profiles using COMPOSE_PROFILES in .env

Typing `--profile debug` on every command gets tedious when you want Adminer running all week. Docker Compose reads a comma-separated `COMPOSE_PROFILES` environment variable automatically.

Add it to your local `.env` file (keep `.env` in `.gitignore` so each teammate chooses their own defaults, as covered in [Setting up environment variables in Docker Compose](/blog/2023/08/docker-compose-environment-variables/)):

```env
COMPOSE_PROFILES=debug
```

Now plain `docker compose up -d` starts `db`, `api`, and `adminer` without needing any CLI flags. You can also pass it inline for a single run:

```bash
COMPOSE_PROFILES=debug docker compose up -d
```

You can seen the running containers with `docker compose ps`. It is good to learn about other [docker commands](/blog/2022/05/docker-commands/) too.

## Stopping and inspecting profiled containers

One detail that surprises developers the first time they use profiles is how `docker compose ps` and `docker compose down` behave.

If you started containers with `--profile debug` and later run plain `docker compose down`, Compose only targets services in the active profiles. That can leave `adminer` still running (or trigger an orphan container warning).

To reliably inspect or stop every container across all profiles, pass `--profile "*"`:

```bash
docker compose --profile "*" ps
docker compose --profile "*" down
```

If you only want to stop Adminer while keeping Postgres and the Node.js Quotes API running:

```bash
docker compose --profile debug stop adminer
```

## Common gotchas with Docker Compose Profiles

Keep these three rules in mind to avoid confusing errors:

1. **Core services cannot depend on profiled services:** If a non-profiled service (like `api`) lists a profiled service (like `adminer`) in `depends_on`, plain `docker compose up` will fail unless the `debug` profile is also enabled. Only make profiled services depend on core services, or put both in the same profile.
2. **Profile names have strict characters:** Stick to lowercase letters, digits, hyphens, and underscores (`[a-zA-Z0-9][a-zA-Z0-9_.-]+`). Spaces or special characters will fail Compose validation.
3. **Explicit service names ignore profiles:** Running `docker compose up -d adminer` starts `adminer` (and its `db` dependency) even if you did not pass `--profile debug`.

This tutorial give you a good introduciton on how to use `docker compose profiles` command.

## Conclusion

Docker Compose Profiles give you a clean way to keep optional debugging containers like Adminer inside your main `compose.yaml` file without running them every day. By leaving core services (`db` and `api`) unprofiled, assigning `adminer` to `profiles: ["debug"]`, and toggling it with `--profile debug` or `COMPOSE_PROFILES`, your team stays productive with one clean Compose file.

To build further on this Quotes API Docker setup, check out the use of [docker compose depends_on](/blog/2024/02/docker-compose-depends-on/), and using [Postgres with Docker and Docker Compose](/blog/2021/12/docker-postgres/). Happy containerizing!
