---
layout: post
title: "Good AI features don't look like a chat box, they just get the job done faster"
date: 2026-12-22T22:17:42.000+11:00
comments: true
tags:
- Software Engineering
- AI
- Gen AI
cover: "/images/good-ai-features-beyond-chatbots/01good-ai-features-beyond-chatbots.jpg"
pagetitle: "Good AI features don't look like a chat box, they just get the job done faster"
description: "Most SaaS apps slapped a chat box in the corner and called it AI. Learn why good AI features work quietly inside existing workflows using structured outputs to get the job done faster."
keywords: ai features beyond chatbots, good ai features, ai ux without chatbots, structured output ai features, designing ai features, practical ai software engineering
---
Over the past few years, almost every SaaS product slapped a sparkle icon and a chat sidebar onto the corner of the screen. Most users clicked it once out of curiosity, got a long generic answer, and went right back to their usual buttons. Good AI features do not force users into a conversation. They quietly remove steps inside the workflow and get the job done faster. Let’s get started!

<!-- more -->

<img class="center" src="/images/good-ai-features-beyond-chatbots/01good-ai-features-beyond-chatbots.jpg" title="Good AI features don't look like a chat box, they just get the job done faster" alt="Good AI features don't look like a chat box, they just get the job done faster" fetchpriority="high">

## Table of contents

- [Why slapping a chat box on your app usually fails](#why-slapping-a-chat-box-on-your-app-usually-fails)
- [What good AI features actually look like](#what-good-ai-features-actually-look-like)
  - [Smart pre-filling and defaults](#smart-pre-filling-and-defaults)
  - [Background triage and sorting](#background-triage-and-sorting)
  - [Quiet error and anomaly checks](#quiet-error-and-anomaly-checks)
  - [One-click actions in context](#one-click-actions-in-context)
- [Why this approach is also better software engineering](#why-this-approach-is-also-better-software-engineering)
  - [Structured outputs over freeform text](#structured-outputs-over-freeform-text)
  - [Testable with safe fallbacks](#testable-with-safe-fallbacks)
  - [Faster and cheaper in production](#faster-and-cheaper-in-production)
- [When a chat box actually makes sense](#when-a-chat-box-actually-makes-sense)
- [My take on building practical AI features](#my-take-on-building-practical-ai-features)
- [Conclusion](#conclusion)

## Why slapping a chat box on your app usually fails

ChatGPT made chat the default mental model for AI. So when product teams were told to "add AI to the product," adding a chat widget felt like the fastest way to check the box. In everyday business software, though, a bolted-on chatbot usually creates more friction than value:

* **The blank-page problem:** Someone trying to file an expense, update a record, or ship an order does not want to pause and figure out what prompt to write.
* **Extra friction, not less:** Explaining your context to a chat box takes longer than clicking two buttons when the application already knows your screen, permissions, and recent records.
* **Slow to verify:** Freeform paragraphs look polite, yet they force the user to read, judge accuracy, and manually copy the result back into the right place.

> If a user has to open a sidebar, type a prompt, read three paragraphs, and copy-paste the answer into a form, your AI feature did not save time. It added a chore.

Users do not open your app because they want to chat with it. They open it to finish a task and move on with their day.

## What good AI features actually look like

The AI features people rely on every day rarely announce themselves with a chat window. They sit directly inside the existing UI and cut out tedious work.

### Smart pre-filling and defaults

Instead of making a user fill out twelve fields by hand, let the model turn a receipt photo, a raw customer email, or pasted notes into pre-filled fields ready for one-click approval. The user stays in control, edits anything that looks off, and hits save in seconds.

### Background triage and sorting

Some of the highest-ROI AI features run before a human even opens the screen. Auto-tagging support tickets, routing incoming bug reports to the right team, or [summarizing and categorizing job listings](/blog/2025/01/controlled-generation-gemini/) removes hours of repetitive sorting without adding a single new button to learn.

### Quiet error and anomaly checks

AI is strong at spotting patterns that rigid rules miss. Flagging a likely duplicate invoice, warning about unusual spend, or catching a missing requirement right before submission prevents costly mistakes quietly inline.

### One-click actions in context

Put a focused action right where the user is already working. A single button to draft an [e-commerce product description](/blog/2024/04/gemini-ecommerce-product-description-generator/) from product attributes, or generate [YouTube video chapters and timings](/blog/2024/09/youtube-chapters-timings-generator-gemini-vertex-ai/) from a video, beats asking the user to prompt a generic sidebar every time.

## Why this approach is also better software engineering

Skipping the generic chatbot is not just better UX. It leads to cleaner, more reliable systems, which aligns with the fundamentals of [good software engineering](/blog/2023/12/good-software-engineering/).

### Structured outputs over freeform text

When AI works inside a workflow, you ask the model for strict JSON matching a defined schema instead of conversational prose. With [controlled generation](/blog/2025/01/controlled-generation-gemini/), AI outputs plug directly into your existing TypeScript types, API validators, database tables, and UI components. Your app stays deterministic at the edges.

### Testable with safe fallbacks

Evaluating an open-ended chatbot is hard because users can ask anything. Evaluating a focused task like ticket classification or invoice extraction is straightforward: you can run a golden test set, measure accuracy, and track regressions whenever you update a prompt or model.

> Narrow, structured AI features fail gracefully. If the model times out or returns low confidence, you simply leave the form blank or skip the auto-tag, and the user keeps working without a broken experience.

Focused tasks are also easier to test and iterate on. You can run a golden test set, measure accuracy, and track regressions whenever you update a prompt or model.

### Faster and cheaper in production

General-purpose chatbots often need large, expensive frontier models to handle unpredictable user prompts safely. Tightly scoped background tasks, by contrast, usually run well on smaller, faster, cheaper models. Latency drops, token bills stay predictable, and caching becomes much easier.

## When a chat box actually makes sense

This does not mean chat interfaces are dead. Chat is still the right tool when the user's goal is open-ended or ambiguous:

* Exploring messy, unstructured company knowledge or documents.
* Coding, debugging, and iterative research where follow-up questions shape the answer.
* Multi-step analysis where no single fixed screen can predict what the user will ask next.

Before adding an AI feature, ask one simple question:

> Does the user want a conversation, or do they want a task finished faster?

If the answer is the second one, skip the chat box and put the AI directly into the workflow.

## My take on building practical AI features

In my experience building AI features, the transition from “let's add a chat box” to “how do we remove three steps from the workflow” has been the most valuable shift in thinking. In my previous workplace, for a hackathon we built a watchlist generator for watching stocks. 

> The user would write `watch list with FAANG companies` and a watchlist for FAANG companies was created in one shot. 

We also worked on a feature to upload a CSV (or even an image) of your stock buy/sell transactions and the LLM would fill up your existing portfolio which would save users from manually entering each transaction.

I can see a daily summary of my stocks and how they performed coming to me in the morning these days on the same app which is a useful feature (without a chat interface).

More recently, we were looking to simplifying form filling within an existing app. The user had to fill a from to nominate who would get their assets on their demise. We were discussing using a decision model like Jev or Gemini Decision to suggest the user to populate the form and make the decision better.

I have seen LLMs being used for forecasting and doing qualitative analysis using quantitative inputs and outputs. LLMs with data has been used to search for a product visually by uploading a picture. One of my first workshops with Gemini and Vertex AI was about how to use Gemini to [generate product description](/blog/2024/04/gemini-ecommerce-product-description-generator/) by uploading the product's images.

You don't need to build another "helpful chatbot" which is essentially an interface on top of your help docs with some RAG and LLM mix. You should think about how AI can make the user's life easier by making the existing workflows easier and faster like filling forms or generating content or analyzing data.

## Conclusion

The novelty of sticking a sparkle icon and a chat sidebar onto every product has worn off. 

> Most users do not want another text box to prompt; they want fewer clicks, cleaner defaults, and faster outcomes.

Start with the boring, repetitive steps in your app, use structured outputs to plug AI cleanly into your existing architecture, and keep a safe fallback ready. Good AI features do not try to start a conversation. They just get the job done faster.
