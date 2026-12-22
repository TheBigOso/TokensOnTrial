# Tokens On Trial desktop app

Shows how much of your Claude Code usage goes on content that loads before any work starts, and trims what you don't need. It runs on Windows, Mac and Linux, works offline, and sends nothing anywhere.

## What it does

- Reads the session logs in `~/.claude/projects` (or `CLAUDE_CONFIG_DIR`).
- Suggests skills you have never used and instructions that appear twice. You can also cut any section of your `CLAUDE.md` files yourself.
- Shows the exact edit before it changes a file, keeps a copy of the original in `~/.tokens-on-trial/history`, and undoes a change with one button.

Hiding a skill sets it to `user-invocable-only` in Claude Code's [`skillOverrides`](https://code.claude.com/docs/en/skills). Claude stops seeing it, and you can still type its name to run it.

## Work on it

    npm ci
    npm start          # run the app
    npm test           # test the core
    npm run check:app  # drive the real app against a throwaway project
    npm run build:win  # or build:mac, build:linux

`src/core` has no dependencies and knows nothing about the window, so a Claude Code plugin can use it too. Support for another tool is a new file in `src/core/adapters`.
