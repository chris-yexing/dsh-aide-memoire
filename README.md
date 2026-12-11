# dsh-aide-memoire

**Personal life-assistant memory for DeepSeek Harness.**

A lightweight, local-first long-term memory plugin built for *life assistance*, not for code repositories. It remembers who you are, your preferences, and your experiences — then keeps one shared memory set across every device running DSH through a private Git repository.

## Why another memory plugin?

Most DSH memory plugins optimise for coding agents: project state, debugging history, reusable code workflows. This one optimises for the things a life assistant actually needs:

- your profile, habits and preferences
- health facts (allergies, medication, medical history)
- bills, subscriptions and payment cycles
- possessions and their details (e.g. "two routers at home and their config")
- dates, plans and promises
- everyday events that should fade away after a while

## Features

- **Proactive capture** — the model records anything that may be useful later, judging by lasting usefulness rather than a fixed category list. You can also say "remember X" to be explicit. Duplicates merge into the existing memory instead of piling up.
- **Hybrid recall** — memories with importance ≥ 2 are injected into every session; details are retrieved on demand with `memory_recall`.
- **Free tags** — no fixed categories. Tag a memory with anything (健康, 财务, 偏好…); scope (local/synced) is the only top-level split.
- **Lifetime & curation** — memories are permanent by default; set `expires` only when needed. `memory_collect` produces a cleanup list of expired and duplicate items for you to approve.
- **Panel editing** — the sidebar panel is organised by the two scopes (云端/本机) with a tag cloud: revise any memory inline (content/tags/常驻), archive, restore, delete, and sync. Adding is a collapsed low-frequency action. Writes go through a loopback route reusing the agent tools' store methods.
- **Multi-device Git sync** — one JSON file per scope (aligned with DSH's recommended reference memory). `git pull` on session start, commit + push after writes; conflicts use last-writer-wins (local is the last writer). The store never grows with revisions or deletes.
- **Local-only layer** — `scope: local` memories never enter the Git repo. Keep work-computer constraints and other device-specific facts on that device.
- **Reminders** — handled by DSH's official `schedule_create` tool, not by this plugin. Just ask the assistant to "remind me on <date> to <task>"; the memory plugin only remembers the fact, and never creates or modifies scheduled tasks itself.

## Tools

| Tool | Purpose |
|---|---|
| `memory_remember` | Store a durable fact with free-form tags; set importance ≥ 2 to auto-inject (auto dedups) |
| `memory_recall` | Search remembered facts |
| `memory_forget` | Delete a fact (confirm first) |
| `memory_archive` | Archive a fact (reversible; hidden but kept in the file for restore) |
| `memory_restore` | Restore an archived fact |
| `memory_collect` | Health check / cleanup list |
| `memory_sync` | Manual pull + push |

## Install (development)

Copy or link this directory into your profile's `node_modules`, add it to the profile bundle list, then restart DSH. It targets DSH `0.2.2-rc.5`. Tool registration reuses the host-provided `@deepseek-ai/dsh-tools` as a peer dependency (no duplicate install).

## Configuration

In `cordis.patch.yml`:

```yaml
- insert:
    - id: dsh-aide-memoire
      name: 'dsh-aide-memoire'
      config:
        homeDir: ''          # default: <DSH_HOME>/assist-memory
        repoDir: ''          # default: <homeDir>/repo
        autoSync: true
        injectCore: true
        injectionBudget: 500
```

Create a private Git repository at `repoDir` and set its `origin` to your private remote. `scope: local` files live outside `repoDir` and are never pushed.

## Layout

```
~/.dsh/assist-memory/
├── repo/memories/memories.json   # all synced memories (in Git)
├── local/memories.json           # all local-only memories (never synced)
├── state.json
```

Each scope is a single JSON file holding an array of memories. Mutations read-modify-write that one file atomically. Revising edits in place (same id); deleting removes the item entirely (no tombstone); archiving keeps it with `status: archived` so it can be restored. The store therefore does not grow with revisions or deletes. On sync, last writer (local) wins on conflict.

## Privacy

Phase one stores memories as plain Markdown/JSON inside a **private** Git repo. An encryption layer is designed as a pluggable storage backend but is **not yet implemented**. Do not put secrets in memories; `scope: local` is the current way to keep device-specific sensitive notes offline.

## Roadmap

- Encryption backend (zero-knowledge E2EE) behind the storage interface
- WebDAV / AList / self-hosted cloud sync backends alongside Git
- Full graphical memory editor once a stable Client→Host call path is confirmed
- Automatic scheduled curation with a reviewable change report

## Test

```bash
node test/smoke.mjs
```

## Author

**runman** — jwneedsugar@gmail.com

## License

MIT — see [LICENSE](LICENSE).
