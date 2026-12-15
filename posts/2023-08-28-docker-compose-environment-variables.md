---
layout: post
title: "Docker Compose environment variables and .env files: precedence and examples"
date: 2023-08-28T22:07:57.000+11:00
lastModified: 2026-12-15T23:10:00.000+11:00
comments: true
tags:
- Software Engineering
- Docker
cover: "/images/docker-compose-environment-variables/01docker-compose-environment-variables.jpg"
pagetitle: "Docker compose environment variables and .env files: precedence and examples"
description: "Learn how to configure, interpolate, and debug Docker Compose environment variables and .env files in Compose v2, including .env vs env_file, fallback defaults, and precedence rules."
keywords: docker compose environment variables, docker compose env file, docker compose env vars, docker compose env_file, docker compose .env precedence, docker compose config
---
Docker Compose gives you several ways to pass environment variables into containers: inline `environment` entries, a root `.env` file, the `env_file` attribute, shell variables, and CLI flags. That flexibility is useful until a container picks up an unexpected value and you have to figure out which source won. In this Compose v2 guide, you will learn the difference between `.env` and `env_file`, how variable interpolation and fallback defaults work with `docker compose config`, and how to debug environment variable precedence without guesswork. Let's get going!

<!-- more -->

<img class="center" src="/images/docker-compose-environment-variables/01docker-compose-environment-variables.jpg" title="Docker Compose Environment Variables and .env Files: Precedence and Examples" alt="Docker Compose Environment Variables and .env Files: Precedence and Examples">

## Table of contents

- [Prerequisites](#prerequisites)
- [Defining environment variables in docker run](#defining-environment-variables-in-docker-run)
- [Setting environment variables in Compose v2](#setting-environment-variables-in-compose-v2)
  - [Inline environment attribute](#inline-environment-attribute)
  - [Substituting values from .env or your shell](#substituting-values-from-.env-or-your-shell)
  - [Passing an alternate file with --env-file](#passing-an-alternate-file-with---env-file)
  - [Loading container variables with env_file](#loading-container-variables-with-env_file)
- [Comparing .env, env_file, and --env-file](#comparing-.env%2C-env_file%2C-and---env-file)
- [Variable interpolation and fallback defaults](#variable-interpolation-and-fallback-defaults)
  - [Verifying resolved values with docker compose config](#verifying-resolved-values-with-docker-compose-config)
- [Precedence rules and debugging](#precedence-rules-and-debugging)
  - [How to debug when a variable has the wrong value](#how-to-debug-when-a-variable-has-the-wrong-value)
- [Best practices for Docker Compose environment variables](#best-practices-for-docker-compose-environment-variables)
- [Conclusion](#conclusion)

## Prerequisites

Before running the examples in this guide, make sure you have:

1. Docker and Docker Compose v2 installed locally (verify with `docker compose version`). All commands below use the Compose v2 CLI (`docker compose` with a space) and omit the deprecated top-level `version` key.
2. Basic familiarity with Docker Compose files. If you are new to Compose, read [Getting Started with Docker Compose](/blog/2024/04/docker-compose-tutorial/) first.
3. Basic knowledge of MySQL is helpful for the examples below, though the same patterns apply to any container image.

All examples in this post target local development and testing workflows. You can also browse the companion files in this [GitHub repository](https://github.com/geshan/docker-compose-env-vars).

## Defining environment variables in docker run

To see what Docker Compose simplifies, start with a standalone MySQL container launched via [docker run](/blog/2022/05/docker-commands/#docker-run). First create a temporary host folder with `mkdir -p /tmp/mysql-data`, then start the container with `-e` flags:

```bash
docker run --name mysql81 --rm \
  -v /tmp/mysql-data:/var/lib/mysql \
  -e MYSQL_ROOT_PASSWORD=mauFJcuf5dhRMQrjj \
  -e MYSQL_DATABASE=testing \
  -p 3306:3306 \
  -it mysql:8.1
```

Here is what each flag does:

- `--name mysql81`: assigns a predictable container name instead of a random one.
- `--rm`: removes the container automatically when it stops.
- `-v /tmp/mysql-data:/var/lib/mysql`: mounts a local directory so data survives container restarts (note that `/tmp` is cleared when your host reboots).
- `-e`: injects `MYSQL_ROOT_PASSWORD` and `MYSQL_DATABASE` into the container environment so MySQL initializes the `testing` database on first boot.
- `-p 3306:3306`: maps port `3306` on your host to port `3306` inside the container.
- `-it`: runs interactively so you can watch startup logs directly in your terminal.

When MySQL starts cleanly, you will see output like this:

<img class="center" loading="lazy" src="/images/docker-compose-environment-variables/02docker-run.jpg" title="Docker run with environment variables" alt="Docker run with environment variables">

You can open a shell inside the running container with [docker exec](/blog/2022/05/docker-commands/#docker-exec). Passing secrets and flags manually on the command line gets error-prone fast, so moving this setup into a Compose file is much cleaner.

## Setting environment variables in Compose v2

Docker Compose v2 follows the Compose Specification: the preferred filename is `compose.yaml` (though `docker-compose.yml` still works), and the top-level `version:` key is obsolete and ignored with a warning in modern Compose releases.

Before picking a method, keep one distinction in mind:

- **Interpolation** resolves `${VAR}` placeholders inside `compose.yaml` before Docker creates containers. It reads from your shell, `--env-file`, or the project `.env` file.
- **Container injection** sets the actual environment variables visible inside a running container. It comes from `environment`, `env_file`, `docker compose run -e`, and image `ENV` directives.

Putting a variable in a root `.env` file does **not** automatically inject it into a container unless your service references it in `environment` or loads that file with `env_file`.

### Inline environment attribute

The simplest way to pass variables to a service is the `environment` key inside `compose.yaml`:

```yaml
services:
  db:
    image: mysql:8.4
    cap_add:
      - SYS_NICE
    restart: unless-stopped
    environment:
      MYSQL_DATABASE: quotes
      MYSQL_ROOT_PASSWORD: mauFJcuf5dhRMQrjj
    ports:
      - "3306:3306"
    volumes:
      - db:/var/lib/mysql
      - ./db/init.sql:/docker-entrypoint-initdb.d/init.sql

volumes:
  db:
    driver: local
```

Compose supports both map syntax (`KEY: value`, shown above) and list syntax (`- KEY=value`). The `init.sql` file seeds a sample quotes table, available in the [GitHub repository](https://github.com/geshan/docker-compose-env-vars/blob/master/db/init.sql) (see [MySQL with Docker Compose](/blog/2022/02/mysql-docker-compose/#running-mysql-with-docker-compose) for a full walkthrough of the database setup).

The downside here is obvious: the database password is hardcoded directly in `compose.yaml`, which usually lives in Git.

### Substituting values from .env or your shell

To keep secrets and per-machine values out of `compose.yaml`, create a `.env` file in the same directory as `compose.yaml`:

```dotenv
MYSQL_DATABASE=quotes
MYSQL_ROOT_PASSWORD=mauFJcuf5dhRMQrjj
```

Then reference those variables in `compose.yaml` with `${VAR}` interpolation:

```yaml
services:
  db:
    image: mysql:8.4
    cap_add:
      - SYS_NICE
    restart: unless-stopped
    environment:
      MYSQL_DATABASE: ${MYSQL_DATABASE}
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
    ports:
      - "3306:3306"
    volumes:
      - db:/var/lib/mysql
      - ./db/init.sql:/docker-entrypoint-initdb.d/init.sql

volumes:
  db:
    driver: local
```

You can also use the pass-through shorthand (`- MYSQL_DATABASE` in list syntax without `=value`) to forward a variable directly from your shell or `.env` file into the container.

Inspect the rendered Compose config without starting any containers by running `docker compose config` (or `-f <file>` if you use a custom filename):

<img class="center" loading="lazy" src="/images/docker-compose-environment-variables/03environment-attr.jpg" title="Docker compose environment variable substituted from file" alt="Docker compose environment variable substituted from file">

Shell environment variables take priority over `.env`. If you run `export MYSQL_DATABASE=test` and then run `docker compose config`, you will see `test` override `quotes`:

<img class="center" loading="lazy" src="/images/docker-compose-environment-variables/04env-from-shell.jpg" title="Docker compose environment variable substituted from shell" alt="Docker compose environment variable substituted from shell">

Interpolation works anywhere in `compose.yaml`, not only under `environment`. You can parameterize image tags (`image: mysql:${MYSQL_VERSION}`), host ports (`"${MYSQL_PORT:-3306}:3306"`), or volume paths the same way.

### Passing an alternate file with --env-file

When you need separate variable sets for local dev, CI, or integration tests, pass a specific interpolation file on the command line with `--env-file`. Create a `.env.test` file:

```dotenv
MYSQL_DATABASE=quotes_test
MYSQL_ROOT_PASSWORD=test
```

Then point Docker Compose at it:

```bash
docker compose --env-file .env.test config
```

Compose v2 also lets you pass `--env-file` more than once; later files override earlier ones:

```bash
docker compose --env-file .env --env-file .env.test up -d
```

Here is the resolved config output when `.env.test` is passed:

<img class="center" loading="lazy" src="/images/docker-compose-environment-variables/05env-test-file.jpg" title="Docker compose environment variable substituted from test env file" alt="Docker compose environment variable substituted from test env file">

### Loading container variables with env_file

If a service needs dozens of variables, listing every key under `environment` creates noise. Instead, load one or more files directly into the container using the service-level [env_file attribute](https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/#use-the-env_file-attribute):

```yaml
services:
  db:
    image: mysql:8.4
    cap_add:
      - SYS_NICE
    restart: unless-stopped
    env_file:
      - path: ./.env
        required: true
      - path: ./.env.local
        required: false
    ports:
      - "3306:3306"
    volumes:
      - db:/var/lib/mysql
      - ./db/init.sql:/docker-entrypoint-initdb.d/init.sql

volumes:
  db:
    driver: local
```

Compose v2 supports the `path` + `required` object syntax shown above. Setting `required: false` on `.env.local` lets teammates create personal overrides without breaking `docker compose up` for developers who do not have that file. When multiple files are listed under `env_file`, later files override earlier ones.

## Comparing .env, env_file, and --env-file

Mixing up `.env` and `env_file` is the most common source of Compose configuration bugs. This table summarizes what each mechanism actually controls:

| Feature | Project `.env` file | `--env-file` CLI flag | `env_file:` service attribute |
| :--- | :--- | :--- | :--- |
| Purpose | Interpolates `${VAR}` in `compose.yaml` | Replaces default `.env` for `${VAR}` interpolation | Injects every `KEY=value` pair into a service container |
| Automatically loaded? | Yes (from project directory) | Only when passed on the CLI | Only for services that declare `env_file:` |
| Automatically injected into containers? | No (must be referenced in `environment:` or `env_file:`) | No (interpolation only) | Yes |
| Scope | Whole Compose project (images, ports, volumes, `environment`) | Whole Compose project for that command | Single service where `env_file:` is declared |
| Multiple files / optional overrides | Single default file | Repeatable flag; later files win | List of files; later files win; supports `required: false` |
| Overridden by shell env vars? | Yes (shell always wins) | Yes (shell always wins) | No, unless the file uses bare `KEY` entries without `=` |

**Rule of thumb:** use `.env` (or `--env-file`) for Compose-level values you interpolate across `compose.yaml` (image tags, ports, shared secrets), and use `env_file:` when you want to bulk-load application config directly into a specific service container.

## Variable interpolation and fallback defaults

Compose v2 supports shell-style parameter expansion inside `compose.yaml`. Using defaults and required-variable checks makes your Compose file self-documenting and prevents silent misconfigurations when a teammate forgets to copy `.env.example`:

| Syntax | Behavior |
| :--- | :--- |
| `${VAR}` | Substitutes `VAR`, or empty string (with a warning) if unset |
| `${VAR:-default}` | Uses `default` if `VAR` is **unset or empty** |
| `${VAR-default}` | Uses `default` only if `VAR` is **unset** (keeps empty string if set to `""`) |
| `${VAR:?err}` | Aborts with `err` if `VAR` is **unset or empty** |
| `${VAR?err}` | Aborts with `err` only if `VAR` is **unset** |
| `$$VAR` | Escapes the dollar sign and outputs a literal `$VAR` |

Here is a practical Compose v2 example combining fallback defaults for non-sensitive settings with a fail-fast check for the root password:

```yaml
services:
  db:
    image: mysql:${MYSQL_VERSION:-8.4}
    restart: unless-stopped
    environment:
      MYSQL_DATABASE: ${MYSQL_DATABASE:-quotes}
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD:?Set MYSQL_ROOT_PASSWORD in .env or your shell}
    ports:
      - "${MYSQL_PORT:-3306}:3306"
    volumes:
      - db:/var/lib/mysql
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "localhost"]
      interval: 5s
      timeout: 5s
      retries: 5

volumes:
  db:
    driver: local
```

If you pair this database with an application service, use [Docker Compose depends_on with service_healthy](/blog/2024/02/docker-compose-depends-on/) so your app waits until MySQL passes its healthcheck.

One subtle trap to watch out for: if a password or string contains a literal `$` inside `compose.yaml` (for example, a bcrypt hash), double it to `$$` so Compose does not try to interpolate it. Inside `.env` or `env_file` files, wrapping the value in single quotes (`PASSWORD='p$ssword'`) keeps it literal.

### Verifying resolved values with docker compose config

Always verify interpolation before starting containers:

```bash
docker compose config
```

If `MYSQL_ROOT_PASSWORD` is missing or empty, `docker compose config` exits immediately with:

```text
error while interpolating services.db.environment.MYSQL_ROOT_PASSWORD: required variable MYSQL_ROOT_PASSWORD is missing a value: Set MYSQL_ROOT_PASSWORD in .env or your shell
```

Once `MYSQL_ROOT_PASSWORD` is set in `.env` (and `MYSQL_VERSION`, `MYSQL_DATABASE`, and `MYSQL_PORT` are left unset), `docker compose config` prints the exact YAML Compose will execute, with all fallback defaults filled in:

```yaml
services:
  db:
    environment:
      MYSQL_DATABASE: quotes
      MYSQL_ROOT_PASSWORD: mauFJcuf5dhRMQrjj
    image: mysql:8.4
    ports:
      - mode: ingress
        target: 3306
        published: "3306"
        protocol: tcp
```

Two helpful flags when auditing larger Compose setups:

- `docker compose config --environment`: lists the interpolation variables Compose resolved from your shell and `.env` / `--env-file`.
- `docker compose config --no-interpolate`: prints the merged Compose files without substituting `${VAR}` values (useful when you want to share or inspect structure without exposing resolved secrets).

## Precedence rules and debugging

When the same variable is defined in multiple places, Docker Compose resolves the final container value in this order (highest priority first):

1. **`docker compose run -e KEY=value`**: one-off CLI override for a single run command.
2. **`environment:` in `compose.yaml`**: explicit service-level key-value entries. If an entry uses `${VAR}` interpolation (or bare `- VAR` pass-through), Compose resolves `${VAR}` in this sub-order:
   1. Host shell environment variable (`export VAR=...` or `VAR=... docker compose up`)
   2. File(s) passed via `--env-file` (last file wins)
   3. Project root `.env` file
   4. Inline fallback default (`${VAR:-default}`)
3. **`env_file:` in `compose.yaml`**: variables loaded from files declared on the service (later files in the list override earlier ones). Any variable also defined under `environment:` overrides `env_file:`.
4. **`ENV` in the `Dockerfile` / image**: image defaults apply only when none of the above set the key.

Because shell variables beat both `--env-file` and `.env` during interpolation, an exported variable lingering in your terminal session will silently override what is written in `.env`.

### How to debug when a variable has the wrong value

When a container receives an unexpected value (or an empty string), run these four checks in order:

1. **Check for a shadowing shell variable:**
   ```bash
   printenv MYSQL_DATABASE
   ```
   If this prints anything, your shell is overriding `.env` and `--env-file`. Run `unset MYSQL_DATABASE` and re-test.
2. **Inspect what Compose interpolated before container creation:**
   ```bash
   docker compose config | grep -A 5 "environment:"
   ```
   This shows the exact values Compose will send to the Docker daemon. If a value is blank here, check for typos in variable names, missing `.env` in the working directory, or unescaped `$` characters.
3. **Inspect what is actually inside the running container:**
   ```bash
   docker compose exec db env | grep MYSQL_
   ```
   If `docker compose config` shows the new value but `docker compose exec db env` still shows the old value, the container was never recreated.
4. **Recreate the container after changing `.env` or `env_file`:**
   Running `docker compose restart` does **not** reload updated environment variables. Apply env changes by recreating the affected service:
   ```bash
   docker compose up -d
   ```
   (Add `--force-recreate` if you modified a referenced `env_file` and want to guarantee recreation.)

## Best practices for Docker Compose environment variables

- **Never commit `.env` files containing secrets.** Add `.env`, `.env.local`, and `.env.*` to both `.gitignore` and `.dockerignore` (so secrets are never baked into image build contexts).
- **Commit a `.env.example` template instead.** Document every required key with safe placeholder values and pair it with `${VAR:?message}` checks in `compose.yaml` so missing config fails fast.
- **Keep Compose-level settings and app config separate.** Use `.env` for interpolation variables (`MYSQL_VERSION`, `HOST_PORT`) and `env_file:` for service-specific app variables so services do not receive secrets they do not need.
- **Use Compose `secrets` or a secret manager outside local dev.** Environment variables show up in `docker inspect` and `docker compose config`; for staging and production, prefer Docker secrets or your cloud provider's secret manager.
- **Verify with `docker compose config` in CI.** Running `docker compose config --quiet` in CI catches missing required variables and broken YAML syntax before deployment.

## Conclusion

In this Compose v2 guide, you saw how inline `environment` entries, root `.env` interpolation, `--env-file`, and service-level `env_file` each fit into Docker Compose without deprecated `version` keys. Understanding the split between YAML interpolation and container injection makes `.env` vs `env_file` straightforward, and pairing `${VAR:-default}` / `${VAR:?error}` with `docker compose config` catches configuration mistakes early.

The next time a container reads the wrong value, check `printenv`, run `docker compose config`, compare against `docker compose exec <service> env`, and recreate the container with `docker compose up -d`. Happy dockerizing!
