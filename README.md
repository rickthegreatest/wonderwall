# jinx

**Brainstorm together. All at once.**

One live wall for your team and any AI. You see every letter while it is typed.

![Three people and an AI on one wall](docs/wall.gif)

```sh
npx github:rickthegreatest/jinx
```

That is all. It opens in your browser, everybody on your network joins by scanning a code, and Claude Code or opencode sits at the table if you have it. No account. Needs [Node](https://nodejs.org) 22.13 or newer. `npx github:rickthegreatest/jinx --demo` starts with a made-up team.

## What happens at the table

- **Everybody writes at the same time.** Letters, pointers and dragged cards are live, on phones too.
- **Two people, same idea? Jinx.** It becomes one card with both of you on it.
- **The AI writes along.** Ask for more ideas, turn it around, find what is missing, group the wall, or let it build on one card. When the table goes quiet, it says one thing by itself. One switch turns that off, one button stops it.
- **Ideas light up** when people back them. White means everybody.
- **People choose, never the AI.** It then writes what you are going to do, and marks where two of you could still mean something different. Tap it, say what you mean, and "I'm in".
- **Hand it over.** Give your coding agent one line, or open a filled-in issue.
- **The clock runs from the question to live.** So you know your real lead time, including the part before anybody opened an editor.

![The plan, with what is still open](docs/plan.png)

## Bring your own AI

Without settings, Jinx uses Claude Code and opencode if they are installed. Name others in `jinx.json`, as many as you like:

```json
{ "agents": ["claude", "gemini", { "use": "http://localhost:11434/v1", "model": "qwen3", "name": "Ollama" }] }
```

| `use` | what | can it touch the computer? | tested with |
|---|---|---|---|
| `claude` | Claude Code | no, all tools off | the real thing |
| `opencode` | opencode | no, all tools denied | the real program, with a pretend model |
| `anthropic` | Claude through its API | no | the official SDK against a pretend server |
| `openai`, or any `https://…/v1` | OpenAI, Azure, Mistral, OpenRouter, LiteLLM, vLLM, Ollama, LM Studio, your own gateway | no | a pretend server |
| `codex` `gemini` `copilot` `cursor` `goose` `kiro` `qwen` `kimi` `vibe` `droid` `auggie` | through the [Agent Client Protocol](https://agentclientprotocol.com) | only for tables you trust | a pretend agent, not each of these |
| `acp` with `"run": ["command", "--flag"]` | any other agent that speaks it | only for tables you trust | a pretend agent |
| `command` with `"run": [...]` | any program that reads a question and prints an answer | up to you | yes |

`jinx check` tries your settings and every agent. Did one not work? [Tell us](https://github.com/rickthegreatest/jinx/issues).

Every agent also takes `name`, `model`, and where it makes sense `key`, `url`, `headers` or `env`.
`anthropic` needs one package next to Jinx: `npx -p @anthropic-ai/sdk -p github:rickthegreatest/jinx jinx`. The Docker image has it. It uses Claude Opus 5.6 unless you name another model. Anthropic keeps requests to that model for 30 days. If a safety check declines a request, another Claude model may answer it.

**Good to know:** a signed-in Claude Code knows its owner's email address. Jinx keeps lines with that address off the wall, but for a company a model behind an API is the better choice: it knows nothing about you.

## For companies

Everything here is off until you switch it on. There is no paid version.

### Signing in

```json
{
  "url": "https://jinx.example.com",
  "login": { "with": "https://acme.okta.com", "client": "0oa…", "secret": "$OKTA_SECRET" },
  "admins": ["you@example.com"]
}
```

Let the service send people back to `https://jinx.example.com/login/back`.

| service | `with` | |
|---|---|---|
| Okta, Auth0, Keycloak, OneLogin, Ping | its address | anything that speaks OpenID Connect |
| Microsoft Entra | `https://login.microsoftonline.com/<tenant>/v2.0` | add `"trustEmail": true` to use email addresses in `allow` and `admins` |
| Google | `https://accounts.google.com` | with `"allow": ["example.com"]` |
| GitHub, GitHub Enterprise | `github`, `github:https://github.example.com` | with `"allow": ["your-org"]` or `["your-org/team"]` |
| GitLab, also your own | `gitlab`, `gitlab:https://gitlab.example.com` | with `"allow": ["your-group"]` |
| accounts of your own | `accounts` | by invitation. The first start prints a link for the first admin |

`login` can be a list. `allow` takes email domains, addresses, organisations, teams and groups. There is no SAML: the services that offer it offer OpenID Connect too.

`"scim": "$SCIM_TOKEN"` lets your directory add people and switch them off, at `https://jinx.example.com/scim/v2`. Switched off means off: their screen closes at once.

At `/admin`: people, roles, invitations, and a log of who did what that you can download.

*Tested against pretend services, with the real addresses of Okta, Entra, Google, GitLab and GitHub checked. Not yet with a real company account.*

### GitHub, GitLab and the rest

```json
{ "forge": ["https://github.example.com/shop/web", "https://gitlab.example.com/shop/app"], "forgeSecret": "$HOOK_SECRET" }
```

A chosen plan gets a button that opens a filled-in issue. No key needed, it uses the browser you are signed in with. Works for GitHub, GitHub Enterprise, GitLab, Azure DevOps, and Gitea or Forgejo with `{ "url": "…", "kind": "gitea" }`.

Point a webhook for issues and pull or merge requests at `/hook`, with the same secret, and the clock runs itself: opening a pull request that mentions the plan starts it, merging stops it.

### Running it

| | |
|---|---|
| Docker | `docker run -p 3500:3500 -v jinx:/data ghcr.io/rickthegreatest/jinx` |
| Docker with https | [deploy/compose.yaml](deploy/compose.yaml) |
| Kubernetes | [deploy/kubernetes.yaml](deploy/kubernetes.yaml) |
| a Linux server | [deploy/jinx.service](deploy/jinx.service) |

Everything lives in one SQLite file. `jinx backup copy.db` copies it while Jinx runs. `/health` says whether it is well, `/metrics` speaks Prometheus. Run one copy: everybody at a wall has to meet in the same place. Behind a proxy, let WebSockets through and set `"proxy": true`.

## Settings

In `jinx.json` in the folder where you start Jinx (or wherever `JINX_CONFIG` says), or in the environment: `aiPerHour` is `JINX_AI_PER_HOUR`. A value like `"$NAME"` is read from the environment, so secrets stay out of the file.

| | | normally |
|---|---|---|
| `port` `host` `url` `proxy` | where it listens, its public address, and whether a proxy is in front | `3500`, everywhere |
| `data` | the folder for the database | `~/.jinx` |
| `name` `logo` `theme` `colors` | your name, your image, `dark` `light` or `auto`, and colours: `bg up line text soft accent ink`, `0` to `7` for people | jinx, dark |
| `language` `words` | `en` or `nl`, and any text of your own: `{ "Type an idea": "Shout" }` | `en` |
| `about` | what the AI should know about your team | |
| `agents` | who sits at the table, or `false` | what is installed |
| `asks` | your own AI buttons: `[{ "label": "cheaper", "say": "Give 3 ideas that cost nothing" }]` | |
| `nudges` | your own questions for when it goes quiet | |
| `joinIn` `aiPerHour` | does the AI say things by itself, and how often may a table ask it | `true`, `200` |
| `login` `admins` `guests` `sessionHours` `scim` | who gets in. `guests` lets people with a link in without signing in | everybody with the link, `12` hours |
| `forge` `forgeSecret` | your repositories, and the webhook secret | |
| `tell` | addresses that take `{ "text": "…" }`, such as Slack: a word when something is chosen or live | |
| `keepDays` | throw brainstorms away when nobody touched them for so long | keep |
| `metrics` `log` | the key for `/metrics`, and `json` for machines | |

## How it is made

Plain JavaScript on what Node has built in, with no packages to install. One WebSocket per person. Letters and pointers are passed on and never stored, ideas are.

```sh
git clone https://github.com/rickthegreatest/jinx && cd jinx
npm install && npm test
```

New language? Copy [words/nl.json](words/nl.json). Security: [SECURITY.md](SECURITY.md).

MIT. The font is [Martian Mono](https://github.com/evilmartians/mono), under the [Open Font License](public/martian-mono-OFL.txt).
