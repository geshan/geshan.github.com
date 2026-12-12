---
layout: post
title: "Respecting the limited human attention: Addressing AI slop in engineering communication"
date: 2026-12-12T20:32:00.000+11:00
comments: true
tags:
- Software Engineering
- AI
- Gen AI
cover: "/images/addressing-ai-slop-in-engineering-communication/01addressing-ai-slop-in-engineering-communication.jpg"
pagetitle: "Respecting the limited human attention: Addressing AI slop in engineering communication"
description: "AI made writing long docs effortless, but human attention is still limited. Learn how to address AI slop in engineering communication across PRDs, RFCs, PRs, and Slack."
keywords: engineering communication in the ai era, ai slop in software engineering, addressing ai slop, limited human attention, async engineering communication, technical writing with ai
---
Think of good engineering communication like a blueprint: "Detailed enough to build the house, clean enough to read at a glance". Lately, many engineering docs feel less like blueprints and more like walls of text. Everyone talks about AI code slop, yet AI communication slop is quietly slowing teams down just as much. Writing became almost free, while human attention stayed strictly limited. In this post, we look at where AI communication slop creeps in and how to protect your teammates' time. Let’s get started!

<!-- more -->

<img class="center" src="/images/addressing-ai-slop-in-engineering-communication/01addressing-ai-slop-in-engineering-communication.jpg" title="Respecting limited human attention by addressing AI slop in engineering communication" alt="Respecting limited human attention by addressing AI slop in engineering communication" fetchpriority="high">

## Table of contents

- [When writing becomes free, reading becomes the bottleneck](#when-writing-becomes-free%2C-reading-becomes-the-bottleneck)
- [Where AI communication slop creeps into engineering teams](#where-ai-communication-slop-creeps-into-engineering-teams)
  - [RFCs, design docs, and PRDs](#rfcs%2C-design-docs%2C-and-prds)
  - [Pull requests and Jira tickets](#pull-requests-and-jira-tickets)
  - [Meeting notes and automated Slack messages](#meeting-notes-and-automated-slack-messages)
- [The hidden cost of ignoring limited human attention](#the-hidden-cost-of-ignoring-limited-human-attention)
- [How to address AI slop and respect your reader's time](#how-to-address-ai-slop-and-respect-your-reader's-time)
  - [Share the summary and results, not your thought process](#share-the-summary-and-results%2C-not-your-thought-process)
  - [Write for decisions, not word count](#write-for-decisions%2C-not-word-count)
  - [Use AI to compress, not expand](#use-ai-to-compress%2C-not-expand)
  - [Tailor the message to your audience](#tailor-the-message-to-your-audience)
  - [Set a short by default team norm](#set-a-short-by-default-team-norm)
- [My experience managing walls of text](#my-experience-managing-walls-of-text)
- [Conclusion](#conclusion)

## When writing becomes free, reading becomes the bottleneck

Before LLMs, a 10-minute document (roughly 2,400 words) was considered long. Writing that much took hours of thinking and editing, so length usually meant someone had invested significant time in writing it.

Today, anyone can turn five rough bullet points into a 40-minute document in a minute. As I noted in [how software engineering has changed in 2026](/blog/2026/10/ai-software-engineering/), [your reader has a context window too](https://medium.com/@remuslazar/your-reader-has-a-context-window-too-057ca442f3b7), and it is small.

> It takes 30 seconds to prompt a wall of text, and 20 minutes each for five teammates to wade through it. That is not productivity; it is shifting effort from the writer to the reader.

Just as faster code generation created a [software delivery bottleneck](/blog/2026/12/ai-software-delivery-bottleneck/), effortless text generation created an attention backpressure across engineering teams.

## Where AI communication slop creeps into engineering teams

AI communication slop rarely looks broken at first glance. In fact, it usually looks neat, polite, and structured. The problem is a low signal-to-noise ratio. It tends to show up in three main places.

### RFCs, design docs, and PRDs

Product requirements documents (PRDs), RFCs, and technical design docs are growing longer with more AI usage. Instead of stating the problem, constraints, and proposed approach clearly, many docs are padded with generic background sections, repetitive edge cases, and filler prose. When a 2-page decision turns into a 12-page essay, the core trade-offs get lost. Offloading edits to AI agents can introduce inaccurate information into critical documents.

### Pull requests and Jira tickets

Auto-generated PR descriptions often list 30 bullet points describing every renamed variable and refactored helper while burying the one schema change or breaking behavior reviewers actually need to notice. Jira tickets suffer the same fate: long, generic acceptance criteria generated from a prompt without the concrete examples that actually [unblock software engineers](/blog/2024/10/unblock-software-engineers/).

### Meeting notes and automated Slack messages

Auto-transcribed meeting summaries get pasted straight into team channels even though nobody reads all ten paragraphs, drowning out the two decisions that actually matter. 

> Worse, automated and scheduled Slack messages (bot status digests, AI-written standup recaps, scheduled reminders) strip away the human touch from team communication. 

When a channel fills up with robotic updates, engineers stop paying attention and mute the channel altogether. Don’t get me wrong: some updates are useful too, but we need to strike a good balance.

## The hidden cost of ignoring limited human attention

Flooding a team with verbose, AI-generated text does more than annoy people. It actively hurts engineering quality and speed:

* **Skimming replaces real review:** Overwhelmed teammates glance at headings, assume the polished prose makes sense, and approve RFCs or PRDs without catching real gaps.
* **Critical risks get buried:** Important security concerns, scaling limits, or product trade-offs hide on page six of a doc nobody finished reading.
* **Async work breaks down:** Good async reading used to be a huge win for distributed teams across multiple time zones and for saving everyone's calendar. Now, because overly long docs are too painful to parse asynchronously, teams are forced to call synchronous meetings just to align and make basic decisions.

> When a document is too long to read asynchronously, it stops saving time and starts creating meetings.

Respect your team member’s time; if you won’t read it yourself, do not expect someone else to put in their time and energy to read and understand it.

## How to address AI slop and respect your reader's time

Using AI to help you write is fine. Letting AI waste your teammates' attention is not. Five practical habits make a big difference.

### Share the summary and results, not your thought process

A common mistake with LLM-assisted docs is pasting the entire journey of how you explored a problem into the final document. Teammates do not need ten pages of dead ends, raw prompt outputs, and step-by-step reasoning. Keep your exploration in a private scratchpad, and put only the clear summary, key trade-offs, and final results in the shared doc.

### Write for decisions, not word count

Structure every PRD, RFC, or proposal around the decision you need. Put the TL;DR, the problem, the proposed solution, key risks, and open questions on the first screen. If extra background or benchmarks are truly useful, tuck them into an appendix at the bottom.

### Use AI to compress, not expand

Flip your default prompting habit. Instead of asking an LLM to "turn these five bullets into a full design doc," write out your messy thoughts first and ask the model to "cut this down to five clear bullets and remove fluff." AI is much more useful as an editor than as a text expander.

### Tailor the message to your audience

A product manager, an engineering lead, and a peer reviewer do not need the same level of detail. Respecting your reader means editing for what they care about and keeping a human voice, especially in Slack threads and status updates. Never share raw AI output that you would not gladly read yourself.

### Set a short by default team norm

Make brevity a team standard, not a personal quirk. Normalize polite pushback like "Can you add a 3-bullet summary at the top?" before diving into a long doc or PR. Over time, clear, concise communication becomes part of how you [stay relevant as a software engineer](/blog/2026/12/stay-relevant-as-a-software-engineer/).

## My experience managing walls of text

I've had my fair share of long walls of text. I had to read (ahem! skim) Confluence documents that were 40 or even 52 minutes long. I do see AI-generated PR descriptions that mention everything but bury the most important thing in the sixth paragraph.

I have written up a custom `/short-bullets` skill that summarises the last response from an LLM/AI agent or any text/URL I point it to into 3-5 bullet points. For long PRs, I use the [/show-me](https://github.com/humanlayer/skills) skill to show the PR changes visually, making it easy to highlight and understand the most important parts of the code change. If you want to help your PR’s reviewers, you can try their `/visual-pr` skill.

For day-to-day LLM/Agent conversations and code generation, you can use both Caveman and Ponytail skills [together](https://github.com/DietrichGebert/ponytail/issues/298). In addition to making the response short, it will also save tokens for you. The [Humanizer skill](https://github.com/blader/humanizer) is another one you can try out.

The main point is being aware that a Confluence doc with a 20-minute read time or a PR description that sounds like an essay doesn't make sense. 

> Be logical and practical; save time and don't add one more thing for your teammate to spend the valuable attention currency on.

Spend two more minutes to save five minutes each for every teammate who will read that document.

## Conclusion

AI made generating words almost free, but human attention is still finite and expensive. Longer PRDs, auto-generated PR walls, and robotic Slack messages do not make teams better aligned; they quietly push everyone back into skimming and extra meetings. That said, don’t discount automation and scheduled messages, but strike the right balance. Use your judgment and put yourself in the reader’s shoes.

Treat every document and message like a blueprint: detailed enough to build from, clean enough to read at a glance. Share the summary and results, use AI to compress instead of expand, and protect your teammates' focus. Clear thinking in fewer words is a real superpower in this AI era.
