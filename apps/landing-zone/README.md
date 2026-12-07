# Landing Zone

Auto-ingest workflow for clinical-trial data deliveries from CRO SFTP servers.
Each run polls the CRO SFTP, validates new files against CDISC plus the study's
own rules, and routes them through a human accept/reject decision. The agent
does the heavy lifting; humans decide only where judgment is required.

- Onboarding a study (study repo, config, secrets, register) →
  [`docs/guides/landing-zone-onboarding.md`](../../docs/guides/landing-zone-onboarding.md).
- Roadmap and deferred items → [`FUTURE.md`](FUTURE.md); non-technical overview → [`PITCH.md`](PITCH.md).
- Demo drivers → [`demo-console/`](demo-console/README.md) (seed API on the SFTP host),
  [`demo-uploader/`](demo-uploader/README.md) (workflow that calls it).

## Pipeline

```
sftp-poll ─┬─ no-deliveries
           └─ validate-script → validate-custom → interpret-validation → human-review
                 human-review ─┬─ accept-delivery → accepted
                               └─ draft-rejection-note → send-rejection-email → propose-rules (human approve)
                                     → new-rules-branch (PR to study repo) → rejected-with-note
```

## Invariants

- **New-file detection is the `sftp-poll` listing carried into the next run**
  (`inputForNextRun` → `previousListing`; see
  [`previous-run.md`](../../docs/reference/previous-run.md)). The diff is
  `{filename, size, mtime}` only — an in-place replacement with identical size
  and mtime is not detected (`FUTURE.md`).
- **The study contract and validation rules live in the study repo**
  (`workspace.remote`), not here. This folder owns scripts, skills, image and
  workflow definitions only.
- **`validate-script` always exits 0** and reports `scriptStatus`; the agent
  step reads it. Do not make it fail the run.
- One image, `mediforce-landing-zone:latest`, built by
  `scripts/rebuild-docker-images.sh`, shared by every study.

## Local mock SFTP

From the repo root:

```bash
docker compose -f apps/landing-zone/docker-compose.sftp.yml up -d
python apps/landing-zone/scripts/seed_sftp.py --variant clean   # or --scenario; see --help
sftp -P 2222 cro@localhost                                       # password: cro
docker compose -f apps/landing-zone/docker-compose.sftp.yml down
```

The container binds `127.0.0.1:2222` and mounts `sample-data/sftp-staging/` as
`upload/`. `cro`/`cro` is a local-only credential — never expose the container.
`seed_sftp.py --variant` wipes `sftp-staging/` first, so each call models a
fresh delivery; `mess-late` backdates mtimes 14 days to breach the weekly
delivery cadence.
