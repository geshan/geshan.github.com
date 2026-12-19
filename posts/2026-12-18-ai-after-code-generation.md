---
layout: post
title: "Using AI after code is generated for QA, code review and production observability"
date: 2026-12-18T22:17:00.000+11:00
comments: true
tags:
- Software Engineering
- AI
- Gen AI
- devops
cover: "/images/ai-after-code-generation/01ai-after-code-generation.jpg"
pagetitle: "Using AI after code is generated for QA, code review and production observability"
description: "Most teams do not leverage AI after code generation to a high degree. Learn how to use AI for first-pass code review, automated QA, and production observability with feature flags."
keywords: ai after code generation, ai automated code review, ai automated qa testing, ai post deployment verification, ai log monitoring observability, qure tests, feature flags ai deployments
---
Most teams do not leverage AI much after code generation. They invest heavily in coding agents to ~write~ generate code faster, then test the changes manually at human speed. In this post, we will explore ways to use AI after code is generated for first-pass code review, automated QA and verification, and post-deployment log and observability checks, with feature flags as your safety net. Let’s get started!

<!-- more -->

<img class="center" src="/images/ai-after-code-generation/01ai-after-code-generation.jpg" title="Using AI after code is generated for QA, code review, and production observability" alt="Using AI after code is generated for QA, code review, and production observability" fetchpriority="high">

## Table of contents

- [Why a bigger ROI lives after code generation](#why-a-bigger-roi-lives-after-code-generation)
- [First-pass automated AI code review](#first-pass-automated-ai-code-review)
- [Automated QA and verification harnesses](#automated-qa-and-verification-harnesses)
- [Post-deployment verification with logs and observability](#post-deployment-verification-with-logs-and-observability)
- [Feature flags as the safety net for AI-speed releases](#feature-flags-as-the-safety-net-for-ai-speed-releases)
- [Guardrails to keep humans accountable](#guardrails-to-keep-humans-accountable)
- [My experience using AI after code is generated](#my-experience-using-ai-after-code-is-generated)
- [Conclusion](#conclusion)

## Why a bigger ROI lives after code generation

Code generation is now the easy part of the software development lifecycle. As I wrote in [fixing the software delivery bottleneck](/blog/2026/12/ai-software-delivery-bottleneck/), generating code 3x to 5x faster does not ship software 3x to 5x faster if everything downstream stays manual.

> If code is generated at AI speed, QA, verification, and production observation should also be AI-aided.

Otherwise, you create an unsustainable mismatch: agents open large pull requests in minutes while humans spend hours reviewing diffs, clicking through staging environments by hand, and scanning dashboards after every deploy. Putting AI to work across the second half of the delivery pipeline **Review → Verify → Deploy Safely → Observe** is where teams can see a bigger return on investment than squeezing another 10% out of code generation.

A feature reaches the customer when it is deployed and released to production, now when the PR is open and ready to review.

## First-pass automated AI code review

Before a teammate reads line one of a pull request, an AI reviewer should handle the first pass. Tools like CodeRabbit, or running Codex or Claude Code in CI with repository-specific review skills, can scan every diff automatically.

> AI code review now is like the linting, and verfying unit tests are passing 2 years ago.

A good first-pass AI review focuses on mechanical and high-risk checks:

* Catching subtle edge cases, unhandled nulls, race conditions, and off-by-one bugs.
* Flagging security gaps such as missing auth checks, injection risks, or leaked secrets.
* Enforcing repo conventions, migration safety rules, and API contract changes defined in your project instructions.

The key is keeping feedback high-signal. Just as teams need to fight [AI slop in engineering communication](/blog/2026/12/addressing-ai-slop-in-engineering-communication/), noisy AI reviewers that drop 40 nitpick comments on every PR get ignored fast. Tune your review rules so the agent flags real defects and risks, not formatting trivia that a linter should catch.

> Let AI clear the mechanical noise on the first pass so human reviewers can spend their limited context window on architecture, domain correctness, and long-term maintainability.

AI code review still does not catch things humans can at times notice. Like a API being called too many times on a page load. Having large pull requests do not help with the scenario, that is where concepts like [small changes](https://lethain.com/small-changes/) can help.  

## Automated QA and verification harnesses

Passing unit tests is no longer enough proof that an AI-generated feature actually works. Coding agents can write 40 green unit tests that mock away the exact integration bug waiting to break in the browser.

That is why automated, end-to-end verification in a running app is becoming essential:

* **Browser QA agents:** Skills like [Browser Agent](https://github.com/vercel-labs/agent-browser) or Claude in Chrome let an agent open your preview or staging environment, click through real user journeys, inspect console and network errors, and verify UI state before a human even looks at the PR. I saw this firsthand when a QA worker verified rendered pages automatically in [updating NPM dependencies with Antigravity /swarm](/blog/2026/11/google-antigravity-swarm/).

* **Spec-to-browser verification with Qure:** Tools like [Qure](https://quretests.com/) take this a step further. Running as a local plugin inside coding agents like Claude Code, Codex, or Cursor, Qure turns your specs, issues, and chat decisions into browser test scenarios, flags hidden assumptions, and runs checks in parallel across browsers so you can replay failures and ask your agent to fix them. Once a scenario proves valuable, you can promote it straight into your repository's CI test suite using your existing fixtures and helpers.

> Combining deterministic unit and integration suites with AI-driven browser QA catches the bugs that heavily mocked tests quietly miss.

When the test cases get large, using AI to determine which tests are relevant to run can also be helpful. You can possibly use decision models like Jev or [Gemini Decision](https://docs.cloud.google.com/gemini/platform/models/capabilities/decisions) to decide which tests to run for a given pull request.

## Post-deployment verification with logs and observability

Shipping to `main/master` and seeing a green CI pipeline does not prove the change worked in production. Real traffic, production data shapes, and downstream dependencies behave differently from staging.

As noted in [how software engineering has changed in 2026](/blog/2026/10/ai-software-engineering/), giving AI agents access to logs and telemetry through CLIs or MCP servers turns post-deployment verification into a fast, repeatable habit. Right after a deploy, an AI agent can compare the post-release window against the pre-release baseline:

* **Log anomaly detection:** Scanning application logs for brand-new error signatures, unexpected warnings, or silent fallback paths introduced since the deployment timestamp.
* **Observability metrics and golden signals:** Keeping a tab on p95/p99 latency, 4xx/5xx error rates, memory and CPU saturation, queue depths, and database query spikes.
* **Diff-to-incident correlation:** Matching a sudden metric regression or stack trace directly against the commits that just landed on `main/master`, cutting diagnosis time from an hour to minutes.

There is one practical prerequisite: **clean, structured telemetry**. Good [application logging best practices](/blog/2019/03/follow-these-logging-best-practices-to-get-the-most-out-of-application-level-logging-slides/) and a solid [structured logging library](/blog/2021/01/nodejs-logging-library/) used to help humans search logs; now they also determine how accurately an AI agent can reason about production health.

## Feature flags as the safety net for AI-speed releases

Even with first pass AI code review, automated browser QA, and AI-assisted observability, production will still surprise you occasionally. That is where [feature flags](/blog/2018/10/deployment-is-not-release/) shine.

Decoupling deployment from release pairs naturally with AI-aided post-deployment verification:

1. Deploy the change to production turned off behind a feature flag.
2. Enable it for internal users or 1% to 5% of live traffic while your AI observability check watches logs and metrics.
3. If an anomaly surfaces, flip the flag off in seconds instead of waiting on a full rollback pipeline, then expand to 100% once the numbers stay clean.

> Feature flags turn a stressful all or nothing deployment into a controlled experiment, giving you [software resilience](/blog/2020/12/software-resilience/) through fast recovery rather than slow release gates.

With a lot of changes being deployed feature flags are the safety net you can rely on to not cause chaos.

## Guardrails to keep humans accountable

Using AI after code is generated does not mean removing humans from production decisions. A few simple guardrails keep automation helpful instead of chaotic:

* **Keep production access read-only by default:** Let observability agents query logs, metrics, and traces freely, while requiring explicit human approval before triggering rollbacks, toggling flags, or mutating infrastructure.

* **Compress alerts and summaries:** Configure review bots and post-deploy checks to output a short pass/fail summary with links to evidence—not ten-paragraph walls of text that cause alert fatigue.

* **Humans stay accountable:** AI can review, test, and monitor, but engineers remain responsible for what ships and runs in production.

## My experience using AI after code is generated

In my day-to-day workflow, the biggest wins lately have come *after* the code is drafted. For large pull requests, pairing automated first-pass AI code reviews with visual diff skills like `/show-me` makes it much easier to spot risky changes before merging. On the verification side, letting an agent run browser QA via `agent-browser` after dependency upgrades in [Antigravity `/swarm`](/blog/2026/11/google-antigravity-swarm/) saved manual clicking while catching issues early.

The next frontier for most teams is wiring observability and logs into that same loop so checking whether a deployment behaved cleanly in production after a deploy is done.

## Conclusion

Most teams already get value from AI while writing code, yet leave bigger gains on the table once the pull request is opened. 

> When code is generated at AI speed, your code review, QA verification, and production observability need AI assistance to keep up.

Start small: add a focused first-pass AI code reviewer, automate browser QA on critical user journeys with tools like `agent-browser` or Qure, connect your logs and metrics to verify changes after shipping to `main/master`, and wrap risky rollouts behind feature flags. Code generation is table stakes; confidence in production is what ships real value. Keep experimenting!
