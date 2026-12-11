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

## Install

### Desktop: Plugins → Add plugin (recommended)

1. Open the **Plugins** page → top-right **Add plugin**.
2. In **\"Package or URL\"** paste this repository URL:
   ```
   https://github.com/chris-yexing/dsh-aide-memoire
   ```
3. Confirm the name/version DSH resolves, click **Install**, then **Enable now** (or restart when prompted).
4. Restart DeepSeek Harness so the sidebar panel and tools are registered.

The same input also accepts `github:chris-yexing/dsh-aide-memoire` and an absolute path to a local checkout for development. This is a plain-JavaScript bundle with **no build step**: git installs fetch sources directly and need no `allowBuilds` approval.

Command line equivalent:

```sh
dsh plugin --profile desktop add github:chris-yexing/dsh-aide-memoire
```

Requires DSH `>=0.2.2-rc.5` and Node `>=20`. Tool registration uses `defineTool` from a bundled, behaviour-identical copy of `@deepseek-ai/dsh-tools` (`vendor/dsh-tools/`) — DSH profile installs do not auto-install peer dependencies and the host provides no resolution hooks for them, so a host-provided peer would break the install on most machines.

### Local development

Copy or link this directory into your profile's `node_modules`, add it to the profile bundle list, then restart DSH.

## Configuration

In `cordis.patch.yml`:

```yaml
- insert:
    - id: dsh-aide-memoire
      name: 'dsh-aide-memoire'
      config:
        # Point this at YOUR OWN private repo. Empty = local-only, nothing is pushed.
        repoUrl: ''          # e.g. git@github.com:<you>/my-memory-data.git
        homeDir: ''          # default: <DSH_HOME>/assist-memory
        repoDir: ''          # default: <homeDir>/repo
        autoSync: true
        injectCore: true
        injectionBudget: 500
```

**In the GUI**: open the "Memory Keeper" sidebar panel → the "Memory repo" card at the top → "Configure", fill in the repo URL and click "Save & reload". Saving writes the active profile's config and reloads the plugin; no YAML editing needed.

No repository URL belonging to the author ships with this package: every install points at its own repo.

- `repoUrl` set, nothing at `repoDir` yet → the plugin clones it on first start (an empty repo is fine: the first push sets the upstream branch).
- `repoUrl` set, `repoDir` already a clone → it is reused as-is; its own `origin` decides where it syncs.
- `repoUrl` empty and no repo at `repoDir` → **local-only**: memories are stored, injected and editable, `memory_sync` reports that sync is unavailable, nothing is pushed anywhere.
- `repoUrl` unreachable → the agent still starts; `status()` and `memory_sync` carry the git error instead of failing silently.

`scope: local` files live outside `repoDir` and are never pushed.

## Layout

```
~/.dsh/assist-memory/
├── repo/memories/memories.json   # active synced memories (in Git)
├── repo/memories/archive.json    # archived synced memories (in Git, cold layer)
├── local/memories.json           # active local-only memories (never synced)
├── local/archive.json            # archived local-only memories (cold layer)
├── state.json
```

Each layer is a single JSON file holding an array of memories. Mutations read-modify-write that one file atomically. Revising edits in place (same id); deleting removes the item entirely (no tombstone). Archiving **moves** the item from `memories.json` into `archive.json` — the hot file stays small, injection and default recall only ever touch it; `restore` moves it back. `recall` searches the archive layer as a fallback (hits rank after active ones and are flagged `cold`), so an archived memory is deprioritised, never lost. Installations from ≤0.1.2 are migrated automatically on first start. On sync, last writer (local) wins on conflict.

The data repo's Git history is compacted automatically once it grows past `compactAt` commits (default 300): the store is state, not revisions, so history is squashed into a single commit and force pushed. Set `compactAt: 0` to disable.

## Privacy

Phase one stores memories as plain Markdown/JSON inside a **private** Git repo. An encryption layer is designed as a pluggable storage backend but is **not yet implemented**. Do not put secrets in memories; `scope: local` is the current way to keep device-specific sensitive notes offline.

## Roadmap

- Encryption backend (zero-knowledge E2EE) behind the storage interface
- WebDAV / AList / self-hosted cloud sync backends alongside Git
- Full graphical memory editor once a stable Client→Host call path is confirmed
- Automatic scheduled curation with a reviewable change report

## Test

```bash
# store logic (34 checks)
node test/smoke.mjs

# plugin load + tool registration against the peer mock (6 checks)
node --import ./test/register.mjs ./test/plugin-load.mjs

# panel write route (7 checks)
node --import ./test/register.mjs ./test/write-route.mjs

# repo configuration: clone / empty remote / local-only / unreachable (20 checks, needs git)
node test/repo-config.mjs

# push path + failure reporting (26 checks across two files, needs git)
node test/sync-push.mjs
node --import ./test/register.mjs ./test/sync-routes.mjs
```

## Author

**runman** — jwneedsugar@gmail.com

## License

MIT — see [LICENSE](LICENSE).
