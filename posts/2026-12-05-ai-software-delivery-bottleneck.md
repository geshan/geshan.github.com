---
layout: post
title: "As coding gets faster with AI, it is time to fix the software delivery bottleneck"
date: 2026-12-05T21:25:00.000+11:00
comments: true
tags:
- Software Engineering
- AI
- Gen AI
- devops
cover: "/images/ai-software-delivery-bottleneck/01ai-software-delivery-bottleneck.jpg"
pagetitle: "As coding gets faster with AI, it is time to fix the software delivery bottleneck"
description: "As coding gets faster with AI, writing code is no longer the constraint. Learn why the software delivery bottleneck has shifted to code review, CI/CD, and verification, and where to invest."
keywords: software delivery bottleneck, ai software delivery bottleneck, ai software delivery, ai code review bottleneck, software delivery pipeline, ai sdlc, ci cd bottleneck, engineering productivity
---
Engineering teams adopted AI coding agents expecting faster delivery. Code output went up, yet many teams are not shipping value faster, and some are seeing more production regressions. Writing code is no longer the constraint. Everything after the code is generated is now the software delivery bottleneck. Let’s get started!

<!-- more -->

<img class="center" src="/images/ai-software-delivery-bottleneck/01ai-software-delivery-bottleneck.jpg" title="As coding gets faster with AI, the constraint shifts to the software delivery bottleneck" alt="As coding gets faster with AI, the constraint shifts to the software delivery bottleneck" fetchpriority="high">

## Table of contents

- [Faster coding does not mean faster shipping](#faster-coding-does-not-mean-faster-shipping)
- [Where the software delivery bottleneck lives](#where-the-software-delivery-bottleneck-lives)
  - [Code review and the human context window](#code-review-and-the-human-context-window)
  - [CI and CD queues built for human speed](#ci-and-cd-queues-built-for-human-speed)
  - [Verification and QA falling behind generation](#verification-and-qa-falling-behind-generation)
  - [Code ownership and rising maintenance liability](#code-ownership-and-rising-maintenance-liability)
- [Where engineering leaders should invest](#where-engineering-leaders-should-invest)
  - [Treat verification harnesses as core infrastructure](#treat-verification-harnesses-as-core-infrastructure)
  - [Redesign code review around tiered gates](#redesign-code-review-around-tiered-gates)
  - [Optimize CI and CD for concurrency and fast feedback](#optimize-ci-and-cd-for-concurrency-and-fast-feedback)
  - [Decouple deployment from release](#decouple-deployment-from-release)
  - [Measure delivery flow instead of code volume](#measure-delivery-flow-instead-of-code-volume)
- [My experience after the AI coding agents boom](#my-experience-after-the-ai-coding-agents-boom)
- [Conclusion](#conclusion)

## Faster coding does not mean faster shipping

Eliyahu Goldratt’s [Theory of Constraints](https://www.tocinstitute.org/theory-of-constraints.html) says optimizing a non-bottleneck never increases total throughput. Speeding up an upstream step only causes a pileup downstream.

For years, boilerplate, docs, and syntax debugging took up much of an engineer's week. As I wrote in [how software engineering has changed in 2026](/blog/2026/10/ai-software-engineering/), coding agents compressed that work. A task that took two engineers a sprint can now be drafted by one in an afternoon.

> Generating code faster without upgrading your delivery pipeline does not ship more software. It only builds a bigger inventory of unmerged pull requests and more work in progress.

Push 3x to 5x more changes into the same pipeline, and downstream stages break. Code review, tests, CI, staging, and releases worked at human scale, not human plus AI agent scale. Earlier, [unblocking software engineers](/blog/2024/10/unblock-software-engineers/) meant clarifying tickets or fixing local snags. Today, the blockers sit between "code written" and "safely running in production."

## Where the software delivery bottleneck lives

If your team uses coding agents and still ships slowly, the friction usually sits in four places.

### Code review and the human context window

AI models can write 1,500 lines of plausible code in two minutes. A senior engineer cannot review 1,500 lines carefully in two minutes.

> Your human reviewers have a small context window too, and it did not grow just because LLMs got faster.

When PR volume and diff size spike, teams hit one of two failure modes:

1. **Stalled queues:** Senior engineers spend half their week reviewing diffs instead of solving hard problems. Wait times stretch to days, and merge conflicts multiply.
2. **Rubber-stamping:** Overloaded reviewers skim large PRs, see green checks, and approve with `LGTM`. Bugs, security gaps, and architectural drift slip into `main`.

Code generation got faster, while human attention stayed just as scarce, making code review one of the biggest bottlenecks.

### CI and CD queues built for human speed

A 20-minute CI pipeline was annoying when six engineers opened five PRs a day.

> It becomes a serious traffic jam when engineers and coding agents open 30 pull requests a day and push multiple automated fix-up commits on every branch.

Slow CI creates compounding delays. Engineers switch contexts while waiting, start prompting another task, and lose track of what is ready to merge. Even with a good [Git branching strategy for continuous delivery](/blog/2026/03/git-branching-strategy-for-continuous-delivery/), slow builds turn short-lived branches into long-lived headaches.

### Verification and QA falling behind generation

Writing code got faster, but proving it works did not. Many teams still rely on flaky integration suites, slow end-to-end tests, or manual QA.

When generation outpaces verification:

> Either software engineers become full-time manual testers checking agent output by hand, or teams cut corners on testing to meet the business's heightened expectations of "AI speed."

Without reliable automated checks, faster coding just ships bugs faster.

### Code ownership and rising maintenance liability

Code is a liability you must maintain, secure, and debug for years. Near-zero generation cost tempts teams to add extra abstractions, helpers, and edge-case features they do not need.

It also creates shallow ownership. When an engineer prompts a module in 20 minutes and merges after a quick scan, nobody truly understands it.

> Three months later, when that service fails during peak traffic at 2 AM, the time you "saved" writing the code gets paid back with interest during incident response.

AI cannot be held accountable. Humans are always responsible for the systems we run.

## Where engineering leaders should invest

Buying more agent licenses or running more parallel agents will not clear a downstream clog. Invest in the delivery system around your agents instead.

### Treat verification harnesses as core infrastructure

When code is cheap, your verification harness is your edge. If agents and engineers can run fast tests, security scans, and browser checks before opening a PR, review load drops fast.

* Keep tests deterministic so nobody wastes hours on flaky failures.
* Spin up preview environments per PR for quick product and engineering checks.
* Automate critical user journeys (including browser QA) instead of relying on manual checklists.

The stronger your automated verification, the less human effort it takes to merge with confidence.

### Redesign code review around tiered gates

Stop using humans as linters and syntax checkers. Split review into two tiers: an AI agent handles the first pass, then a human reviews what matters.

> Engineers focus strictly on architecture, domain correctness, failure modes, and whether the change solves the right problem at the right layer, which are the fundamentals of [good software engineering](/blog/2023/12/good-software-engineering/).

Small PRs still help. Just because an agent can refactor 40 files in one prompt does not mean a teammate should review all 40 at once. Push for logical commits and incremental PRs where possible, even if fighting 1,000+ line PRs is already an uphill battle.

### Optimize CI and CD for concurrency and fast feedback

Treat pipeline speed as a core priority. Shaving even 5 minutes off a 25-minute CI run unlocks more delivery throughput than upgrading to a newer LLM.

Focus on test parallelization, dependency and Docker layer caching, affected-only builds, and scalable runners to avoid queues.

> High-velocity teams need boring, predictable, single-digit-minute feedback loops.

If your suite is too slow, running tests only for changed files is a practical first step.

### Decouple deployment from release

Adding manual release gates or weekly trains as change volume grows only makes the bottleneck worse. Bigger batches mean bigger blast radii and more fear.

Use proven continuous delivery safety nets instead:

* Use [feature flags](/blog/2018/10/deployment-is-not-release/) to merge incomplete or risky work safely.
* Roll out gradually with canary deploys and strong observability.
* Keep rollbacks fast and automated so recovery takes minutes, not hours.

Build [software resilience](/blog/2020/12/software-resilience/) through fast recovery, not slow bureaucracy.

### Measure delivery flow instead of code volume

What leaders measure drives behavior. Celebrating lines of code, PR counts, or "AI-written code percentage" rewards bloated diffs and AI slop.

Track flow and stability instead:

* **Lead time for changes:** Commit to production time.
* **PR review wait time:** How long ready PRs sit waiting for review.
* **Change failure rate:** Whether AI-driven changes increase incidents or rollbacks.
* **Time to restore service:** How quickly the team diagnoses and fixes breaks.

If code volume climbs while lead time or failure rate worsens, you have a delivery bottleneck, not a productivity win.

## My experience after the AI coding agents boom

After a decade on the same IDE, I switched to Cursor (now Grok bot) and started using Claude Code. Around Feb/Mar this year, the focus shifted to AI agent skills, MCP, and CLI tools. After a few pair ~~programming~~ (ahem) prompting sessions with an AI-pilled teammate, one lesson stood out:

> I already knew AI coding agents were powerful, but if you configure them properly, tweak the settings (and relevant MD files), and use multiple skills in the same prompt, they can get more done.

I now use skills like `grill-with-docs` by [Matt Pocock](https://github.com/mattpocock/skills), code review workflows from [Superpower skills by Obra](https://github.com/obra/superpowers), plus [Ponytail](https://github.com/dietrichgebert/ponytail) and [Caveman](https://github.com/juliusbrussee/caveman). After pairing with another engineer, I also had an agent write a custom `/short-bullets` skill that turns walls of text into 3 to 5 clear bullets.

For massive PRs (3K+ lines), I use `/show-me` by [HumanLayer](https://github.com/humanlayer/skills/tree/main) with a few tweaks to summarize changes visually. I also recently read a great post by Edward Anderson on [reviewing 9000-line PRs](https://technology.doximity.com/articles/how-i-stopped-dreading-9000-line-prs-and-remain-the-engineer).

Next up seems to be the "software factory". Even if we debate the name, it will change how we work again. It is time to fix the pipeline after the code is written, whether via Claude in Chrome for browser QA or an AI agent running first-pass code review and security checks.

## Conclusion

AI coding agents solved typing, not software delivery. As code generation gets faster, the bottleneck shifts to code review, CI/CD speed, verification, release safety, and human comprehension.

The winning teams will not be the ones generating the most code. They will treat their delivery pipeline as a product: small diffs, fast feedback loops, automated checks, and boring, safe releases. Look past code generation, find your real bottleneck, and fix it. Keep experimenting!
