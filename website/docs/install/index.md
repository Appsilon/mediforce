---
title: Install Mediforce
sidebar_label: Install
sidebar_position: 1
---

# Install Mediforce

A Mediforce deployment is five containers behind a reverse proxy: the app, a
container worker that runs workflow steps, Postgres, Redis, and Caddy for TLS.
You bring a domain, a machine with Docker, and the values in
[Configuration](#configuration).

This page is the reference. For the whole path from an empty box to a running
deployment, including the interactive bootstrap in `scripts/bootstrap-server.py`,
follow the [self-host walkthrough](https://mediforce.ai/setup/).

## Prerequisites

- A host with Docker and the Compose plugin, and ports 80 and 443 free.
- A DNS `A` record pointing your domain at that host. Caddy provisions the
  certificate on first start, which needs port 80 reachable from the internet.
- An OpenRouter API key if any workflow uses agent steps.

## Start it

```bash
git clone https://github.com/Appsilon/mediforce.git
cd mediforce
cp .env.example .env
```

Fill in `.env` (see below), then:

```bash
docker compose -f docker-compose.prod.yml up -d
```

Database migrations run as their own `migrate` service before the app starts, so
there is no manual migration step. Follow the logs until the app reports ready:

```bash
docker compose -f docker-compose.prod.yml logs -f platform-ui
```

## Configuration

### Required

The server **refuses to boot** without these — a deployment that started with a
throwaway session secret or no secrets key would silently put user data at risk,
so it fails loudly instead.

| Variable | What it is |
|---|---|
| `AUTH_SECRET` | Signs and encrypts sessions. `openssl rand -hex 32` |
| `SECRETS_ENCRYPTION_KEY` | Encrypts workflow secrets at rest, 32 bytes as 64 hex chars. `openssl rand -hex 32` |
| `PLATFORM_API_KEY` | Server-to-server API authentication, and what the CLI presents as `X-Api-Key` |
| `POSTGRES_PASSWORD` | Password for the bundled Postgres |
| `NEXT_PUBLIC_APP_URL` | The deployment's public origin, e.g. `https://mediforce.acme.com` |
| `DOMAIN` | The host Caddy serves and requests a certificate for. Should equal `NEXT_PUBLIC_APP_URL`'s host |

:::danger Keep `SECRETS_ENCRYPTION_KEY` safe
Losing it makes every stored workflow secret unrecoverable. Back it up
somewhere other than the machine running Mediforce.
:::

### Sign-in

At least one sign-in method must be enabled or nobody can get in, and the server
refuses to start rather than serve a deployment nobody can use.

| Variable | Default | Notes |
|---|---|---|
| `ENABLE_PASSWORD_AUTH` | **on** | Email and password. Leave unset to keep it. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | off | Adds "Sign in with Google" |
| `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | off | One IdP per deployment — Keycloak, Entra, Okta. `OIDC_DISPLAY_NAME` names the button |
| `OIDC_LINK_VERIFIED_EMAIL` | off | `true` lets an SSO sign-in take over the account already holding its email. Without it, someone invited before their first SSO sign-in cannot get in. Every SSO sign-in then needs the IdP's `email_verified` claim to be true |
| `ENABLE_MAGIC_LINK` | off | Passwordless email links. Needs a working mail transport |
| `ALLOWED_EMAIL_DOMAINS` | unset | Comma-separated allowlist gating **self-service** sign-in. Accounts you invited are exempt; dropping a domain still locks out everyone who signed themselves in at it |
| `AUTO_JOIN_WORKSPACES` | unset | `domain:handle` pairs — everyone at a domain joins that workspace as `member` |

:::warning Google without an allowlist lets anyone in
`ALLOWED_EMAIL_DOMAINS` is what stops any Google account on earth signing itself
in. If you enable Google, set it — for example `ALLOWED_EMAIL_DOMAINS=acme.com`.
:::

The allowlist governs **self-service** sign-in. Someone you deliberately added —
an invite, or a redeemed [join link](#inviting-a-room-at-once) — can sign in
whatever their email domain. That is what lets you invite an external
collaborator without listing their employer's domain, and it is why an invite to
an outside address now actually works.

It is still how you lock a domain out: remove it and everyone who signed
themselves in at it is refused on their next attempt. Only the accounts you
invited are exempt, and removing one of those means removing the account or its
workspace membership.

### Inviting a room at once

An invite needs an address you already have. For a workshop, a demo, or a pilot
cohort where you do not, mint a **join link** from **Workspace settings →
Members → Join links**, or from the CLI:

```bash
mediforce namespace create-join-link acme --expires-in-days 7 --max-uses 30
```

The link is printed once — only its hash is stored — and it is safe on a slide
or in a QR code, because redeeming it does **not** sign anybody in. Whoever
opens it enters their email and receives the same activation link an invite
sends, so everyone who ends up in the workspace has a mailbox they control.

Everyone joins as a plain **member**. A link cannot grant admin: it controls who
gets a session, not who you trust, so promoting someone stays a separate
decision (`mediforce namespace set-member-role acme <uid> admin`).

`mediforce namespace list-join-links acme` shows which links are still live and
how many people used each; `mediforce namespace revoke-join-link acme <id>`
closes one. Revoking removes nobody who already joined — that is
`mediforce namespace remove-member`.

### Putting a whole company in one workspace

By default a new sign-in gets only a personal workspace, and joining a shared
one takes an invite each time. `AUTO_JOIN_WORKSPACES` removes that step for a
domain you control:

```bash
AUTO_JOIN_WORKSPACES=acme.com:acme
```

Everyone signing in at `acme.com` becomes a `member` of the `acme` workspace on
their next page load — including people who signed in before you set it. Several
pairs are comma-separated, and a domain may feed more than one workspace.

This is a different decision from the allowlist above. `ALLOWED_EMAIL_DOMAINS`
decides who may sign in at all; `AUTO_JOIN_WORKSPACES` decides where they land
once they have. Deployments commonly name the same domain in both.

Three things worth knowing before you turn it on:

- **Everyone lands as `member`.** Promoting someone to `admin` is the workspace
  owner's call, and the promotion sticks — auto-join never touches an existing
  membership.
- **Removal is permanent.** Someone an admin removes, or who leaves, is not
  re-added on their next visit. An explicit invite brings them back.
- **Everyone gets everything.** Members see every workflow, run, and audit
  event in the workspace. Workspace secrets stay owner/admin-only. Auto-joining
  a large domain is a real widening of who can see the workspace's contents.

### Email

Optional, and Mediforce degrades rather than breaks without it. Two things change
when no transport is configured: inviting someone still creates their account and
membership, but the invite reports **"Email not sent — let them know to sign in"**
and you tell them out of band; and the **Send email** block in the workflow
editor appears greyed out, because the instance cannot offer what it cannot do.

Set `EMAIL_PROVIDER` to `smtp` or `mailgun`, then either the `SMTP_*` group
(`SMTP_HOST`, `SMTP_PORT` default `587`, `SMTP_SECURE` default `true`,
`SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL`) or the `MAILGUN_*` group
(`MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `MAILGUN_FROM_EMAIL`). To run with no mail
at all, set `MEDIFORCE_DISABLE_EMAIL=true`.

### Agents

`DOCKER_OPENROUTER_API_KEY` and `DOCKER_DEEPSEEK_API_KEY` are injected into the
containers that run agent steps — the `DOCKER_` prefix means "passed to step
containers", not "read by the app". Without credit on the account, agent steps
fail at run time; the readiness check warns you before you start a run.

## Verify

```bash
docker compose -f docker-compose.prod.yml ps
```

All services should be `running`, with `migrate` `exited (0)` — it does its job
once and stops. Then open your domain: with no workspace yet, Mediforce takes
you to workspace creation.

## Extra routes on the same domain

To serve something else behind the same Caddy, say a demo app at `/demo/`, drop
a `.caddy` file into `caddy.d/` in the checkout. Every `caddy.d/*.caddy` is
imported inside the main site block, before the catch-all that proxies to the
app, so use a `handle` or `handle_path` block:

```
handle_path /demo/* {
	reverse_proxy demo-app:8080
}
```

The upstream must be reachable from the Caddy container. A service name like
`demo-app` resolves only on a shared Docker network, so if the side app is its
own Compose project, attach it to Mediforce's network (`<project>_default`,
usually `mediforce_default`) as an external network.

These files are server-local: git ignores them, and a deploy's checkout leaves
them in place. After adding, changing, or removing one, reload Caddy:

```bash
docker compose -f docker-compose.prod.yml exec caddy caddy reload --config /etc/caddy/Caddyfile
```

## Upgrading

Images are tagged `latest` on GHCR, so an upgrade is a pull and a recreate.
Migrations run again on the way up.

```bash
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

Back up Postgres before upgrading a deployment that holds real work:

```bash
docker compose -f docker-compose.prod.yml exec postgres \
  pg_dump -U mediforce mediforce > mediforce-backup.sql
```
