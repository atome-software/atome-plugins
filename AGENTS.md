# Working with Atome from an agent

Atome (https://atome.sh) is a CRM and workspace: contacts, companies, email, calendar, meetings, files,
marketing, support and automations. This repository is its plugin marketplace: `plugins/atome` holds the
MCP connection and the product skills (`skills/atome-*`).

## Connect

- MCP server (Streamable HTTP): https://api.atome.sh/mcp. Sign in with Atome (OAuth 2.1, PKCE, dynamic client
  registration) or send `x-api-key: <workspace API key>`. On the consent screen the member picks what the agent
  may do, per area (data, emails, files, calendar, messages, building, access rules).
- REST API: https://api.atome.sh/openapi.json (OpenAPI), reference https://api.atome.sh/docs, entry file
  https://api.atome.sh/llms.txt.
- Developers: https://atome.sh/developers/, https://atome.sh/llms.txt

## Rules

- Never put an API key in a repo, a prompt or a log. A key is created by a workspace admin in Settings and carries
  that workspace's access.
- Email is a sensitive area, off unless the member grants it: `emails:read` reads, `emails:send` writes drafts and sends. `send_email` and `send_email_draft` send immediately and cannot be recalled: draft first, and send only when the person asks. A marketing send is refused without `confirm: true` and the `summary_hash` of the latest `estimate_audience`: run it, show the numbers, ask, then `schedule_marketing_send`.
- Stay within the workspace you were given.

## Changing this repository

Skills live in `plugins/atome/skills/<name>/SKILL.md`; bump `version` in both `plugin.json` files and in `.claude-plugin/marketplace.json` when a skill changes.
