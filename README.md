# Tokens On Trial

**Cut the bloat from your AI coding projects.**

> **Status: early planning.** There is nothing to install yet. This page describes what I'm building.

## The problem

AI coding agents use up your plan faster than you expect, and it's hard to see why. I hit this on my own project: I hadn't cleaned it up in a long time, and my agent kept using up tokens on bloat I couldn't see.

Seeing the waste is only half the job. You still have to work out what to cut, and then cut it.

## What Tokens On Trial will do

1. **Show the evidence.** A color-coded graph of where your usage goes: Markdown files, tickets, tool definitions, screenshots, retries and more.
2. **Name the offenders.** The specific files, tools and habits that cost you the most.
3. **Fix it.** Suggested changes, shown as a diff. Nothing changes until you approve it.

## Roadmap

Everything here is planned, and the order may change.

**The evidence**

- [ ] Read Claude Code session logs
- [ ] Usage graph by category
- [ ] Weighted usage that accounts for model price and cached tokens, not just raw token counts
- [ ] Screenshot and video costs as their own category

**The offenders**

- [ ] Tool servers (MCP) that load but never get used
- [ ] The same file read again and again in one session
- [ ] Parallel agents that fail and restart without telling you
- [ ] Big models doing small jobs

**The sentence**

- [ ] Auto-repair, starting with switching off unused MCP servers
- [ ] A shareable verdict card with your bloat score, with private file and project names left out by default

**Later**

- [ ] Support for other AI coding tools

## Your code stays yours

The plan is for the analysis to run on your own computer, reading logs that are already there. Your code and logs won't be uploaded.

## Ideas and feedback

Has an AI agent burned through your usage in a way that isn't listed here? [Open an issue](https://github.com/TheBigOso/TokensOnTrial/issues) and tell me what happened.

## Related projects

- [claude-devtools](https://github.com/matt1398/claude-devtools) is a visual inspector for Claude Code sessions. It's worth a look if you want to see your token use today.

---

Built by [TheBigOso](https://github.com/TheBigOso). This is an independent project and is not affiliated with or endorsed by Anthropic.
