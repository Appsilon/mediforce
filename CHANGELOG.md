# Changelog

All notable changes to Mediforce are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.5.1] - 2026-12-10

### Added

- **Workflow Monitoring:** A new Monitoring tab on a workflow shows, for each step a person reviews, how many runs reached a decision, the first time acceptance rate, mean duration and a weekly or monthly trend. A diagram marks each reviewed step with its acceptance rate, the runs behind the numbers are listed underneath, and a read only Monitoring Assistant answers questions about the selected step ([#1755](https://github.com/Appsilon/mediforce/pull/1755)).
- **Reasoning Effort:** Settings → Models has a Reasoning effort setting (Default, Low, Medium or High) next to Output budget, for the workspace and as a personal override. The platform assistants and Cowork chat use it. Default changes nothing. Set it from the CLI with `mediforce namespace update --reasoning-effort` or `mediforce namespace set-my-model-settings --reasoning-effort` ([#1877](https://github.com/Appsilon/mediforce/pull/1877)).
- **Audit Trail in the CLI:** `mediforce audit list --namespace <handle>` prints a workspace's audit trail, newest first, page by page with `--limit` and `--cursor`, or as JSON with `--json`. With the platform API key it also reads the retained trail of a deleted workspace ([#1861](https://github.com/Appsilon/mediforce/pull/1861)).

### Changed

- **Disk Alert:** With host monitoring on, the "Filesystem predicted full within 7 days" alert now looks at the last 24 hours and only fires for disks over 70% full, so a single image pull no longer sets it off. Apply it with `uv run ops/grafana/apply-alert-rules.py` ([#1865](https://github.com/Appsilon/mediforce/pull/1865)).

### Fixed

- A failed Workflow Assistant reply stays in the conversation with the error and a Retry button, instead of a toast that disappeared before you came back. When the reply ran out of room, the message links to the Output budget setting, and Retry uses the new value ([#1876](https://github.com/Appsilon/mediforce/pull/1876)).
- The sidebar shows the current release version right after a deploy instead of the previous one. If a server's `.env` sets `NEXT_PUBLIC_GIT_SHA` by hand, rename it to `MEDIFORCE_GIT_SHA` ([#1860](https://github.com/Appsilon/mediforce/pull/1860)).
- When a reviewer requests changes, the agent is no longer told about form fields the reviewer left blank, and a request with no comment and only blank fields sends no feedback at all ([#1862](https://github.com/Appsilon/mediforce/pull/1862)).

## [1.5.0] - 2026-12-09

### Added

- **Personal Access Tokens:** Create a token in workspace settings so a script or another application can act as you, with your roles and nothing more. A token can be limited to one workspace, shows its last use, and can be revoked at any time. Use it as `MEDIFORCE_API_KEY` for the CLI and MCP, list and revoke tokens with `mediforce token list|revoke`, and find everything done with a token marked as such in the audit trail ([#1737](https://github.com/Appsilon/mediforce/pull/1737), [#1759](https://github.com/Appsilon/mediforce/pull/1759)).
- **Outbound Webhooks:** Workspace owners and admins can subscribe a URL to task and run events (task created or completed, run paused, completed, failed or cancelled), so an outside system hears about them instead of polling. Each event is signed, failed deliveries are retried for up to 24 hours, and subscriptions can be paused, tested and inspected from the new Webhooks section in workspace settings or with `mediforce webhook-subscription` ([#1745](https://github.com/Appsilon/mediforce/pull/1745)).
- **Task Context:** One read returns everything a reviewer sees on a task (the run, the previous step's output, the agent's result and reasoning, the files) plus the exact shape a valid completion must have. Get it with `mediforce task context <id>` or the MCP `get_task_context` tool ([#1738](https://github.com/Appsilon/mediforce/pull/1738)).
- **Headless Operation:** A new guide, `docs/guides/headless-operation.md`, with an example receiver and example workflow, shows how another application drives a workflow end to end over HTTP. `mediforce task complete <id> --file a.pdf` completes an upload step from the command line, and `mediforce run retry <runId> --step <stepId>` retries a failed step ([#1740](https://github.com/Appsilon/mediforce/pull/1740), [#1746](https://github.com/Appsilon/mediforce/pull/1746)).
- **Workspace Sharing:** Share a private Skill or Agent with one specific workspace from its page, or with `mediforce skill share` and `mediforce agent share`, and revoke it again with unshare, without making it public ([#1743](https://github.com/Appsilon/mediforce/pull/1743)).

### Changed

- **Breaking:** **Deployment Admins:** Deleting Docker images, the Infrastructure page and the Email status page are now limited to deployment admins, instead of the owner of any workspace. After upgrading no one is a deployment admin, so run `mediforce system deployment-admin grant <email>` with the platform API key to grant the first one. A refused user is told who the admins are, and `mediforce system status` warns when there are none ([#1815](https://github.com/Appsilon/mediforce/pull/1815)).
- **Orchestrator Run Cost:** A run's cost in the run header, the runs table, the workflow cards and `mediforce run get` now includes every child run it started, for past runs too, and a step that starts a child workflow shows that child's cost in Execution History ([#1711](https://github.com/Appsilon/mediforce/pull/1711)).
- **Workspace Deletion:** Deleting a workspace keeps its audit trail, runs and logs instead of erasing them. Its unfinished runs end as failed, its tasks, triggers and webhooks stop, and its name can't be taken again ([#1809](https://github.com/Appsilon/mediforce/pull/1809)).
- **Resizable Assistants:** The Evaluation assistant fills the page height as you scroll, and the assistants on the Agents page and in the workflow editor can be dragged wider or narrower too. Each remembers its width. On the Agents page, dragging replaces the Widen/Narrow button ([#1819](https://github.com/Appsilon/mediforce/pull/1819)).

### Fixed

- Copying or transferring a workflow to another workspace shows why it was refused, such as a private skill or agent the target can't reach, instead of crashing the page ([#1707](https://github.com/Appsilon/mediforce/pull/1707)).
- A step's child workflow card in the run diagram shows and links to the run that step started, not a run started by another step of the same workflow ([#1712](https://github.com/Appsilon/mediforce/pull/1712)).
- A step assigned to someone outside the workspace no longer gets stuck with a person who can't see it. The task stays open to the step's role instead ([#1818](https://github.com/Appsilon/mediforce/pull/1818)).
- The step page shows the "Submitted" card after the last task of a run is completed, instead of sometimes staying on pending ([#1740](https://github.com/Appsilon/mediforce/pull/1740)).
- L3 reviews show the "Escalated" badge when the agent escalated ([#1738](https://github.com/Appsilon/mediforce/pull/1738)).

### Security

- Starting a run through a webhook trigger now requires membership of that workspace and the workflow's run role, and the run records who started it ([#1741](https://github.com/Appsilon/mediforce/pull/1741)).
- Uploading or deleting task attachments and finalizing a cowork session now require the step's role, the same as completing the task, and an upload step only accepts files uploaded to that task ([#1740](https://github.com/Appsilon/mediforce/pull/1740)).
- Password sign-in is rate-limited per address and per email, and the login page says "Too many attempts. Try again later." when the limit is hit ([#1810](https://github.com/Appsilon/mediforce/pull/1810)).
- The forced password change applies on every page, including after a magic-link sign-in. Users who sign in with Google or SSO are no longer asked to set a password ([#1820](https://github.com/Appsilon/mediforce/pull/1820)).
- An API key approving an Evaluator or reviewing a judge verdict can only name a workspace member who may edit the workflow as the approver or reviewer ([#1814](https://github.com/Appsilon/mediforce/pull/1814)).
- Any signed-in user could overwrite model rankings in the model registry. That endpoint is removed; model sync still refreshes rankings ([#1811](https://github.com/Appsilon/mediforce/pull/1811)).

## [1.4.6] - 2026-11-30

### Added

- **Image Pruning:** Self-hosted servers delete old workflow images that nothing needs any more once a day, so they stop filling the disk. Only images Mediforce built itself and can rebuild at step start are removed, and only when they are older than 14 days and no workflow version, agent, active run or recently failed run still uses them. Uploaded, pulled and published images are never touched. `mediforce system prune-images` runs it on demand, with `--dry-run` to see what would go. Set `ENABLE_IMAGE_PRUNE=false` in the server's `.env` to turn it off ([#1726](https://github.com/Appsilon/mediforce/pull/1726)).

### Removed

- The Redis host probe is gone, since the Grafana Cloud alerts from host monitoring cover everything it checked. `MEDIFORCE_ALERT_WEBHOOK` is no longer read, and the next deploy removes the probe's crontab line by itself. To keep getting Redis and disk warnings, turn on host monitoring as described in `docs/guides/monitoring.md` ([#1724](https://github.com/Appsilon/mediforce/pull/1724)).

### Fixed

- Self-hosted servers no longer fill their disk with the working copies of finished runs. A completed run's copy is removed straight away and a failed run's after 24 hours without changes. Output Files stay downloadable, and a failed run can still be retried or resumed ([#1725](https://github.com/Appsilon/mediforce/pull/1725)).
- With host monitoring on, the Grafana host dashboard lists each server under its hostname instead of a new container ID after every deploy, so you can pick any server again ([#1723](https://github.com/Appsilon/mediforce/pull/1723)).

## [1.4.5] - 2026-11-27

### Fixed

- Self-hosted servers behind Cloudflare run cron triggers and sweep stuck runs again, and their healthchecks.io check stops reporting the server as down. Since 1.4.4 Cloudflare had been refusing every heartbeat. A failed heartbeat in `heartbeat.log` now shows the status code it got back ([#1720](https://github.com/Appsilon/mediforce/pull/1720)).
- With host monitoring on, a server whose Redis has no password no longer raises a false Redis down alert ([#1720](https://github.com/Appsilon/mediforce/pull/1720)).

## [1.4.4] - 2026-11-27

### Added

- **Host Monitoring:** Self-hosted servers can send host, container, Postgres and Redis metrics to Grafana Cloud, with ready-made alert rules for things like a filling disk, out-of-memory kills, a database that is down or a server that stops reporting. Only metrics leave the server, never logs, and the volume stays within Grafana Cloud's free tier. It is off until you add `monitoring` to `COMPOSE_PROFILES` and set `GRAFANA_CLOUD_PROM_URL`, `GRAFANA_CLOUD_PROM_USER` and `GRAFANA_CLOUD_TOKEN` in the server's `.env`. Setting `HEARTBEAT_PING_URL` also pings a healthchecks.io check while the app is healthy, with or without monitoring. Setup and what to check for each alert are in `docs/guides/monitoring.md` ([#1715](https://github.com/Appsilon/mediforce/pull/1715), [#1717](https://github.com/Appsilon/mediforce/pull/1717)).

### Changed

- **AI Assistant Open By Default:** The workflow editor opens with the AI Assistant showing, and its toggle sits in the top toolbar next to Workflow source code instead of on a rail at the right edge ([#1690](https://github.com/Appsilon/mediforce/pull/1690)).
- **Edit Workflow From Any Tab:** A workflow's page has an Edit Workflow button in its header on every tab, including Runs, so you no longer have to switch to Definitions to edit it ([#1691](https://github.com/Appsilon/mediforce/pull/1691)).

## [1.4.3] - 2026-11-26

### Added

- **Search And Sort Workflows:** The workflows dashboard has a search box and a Sort by menu (Date Created, Run Date or Alphabetical, each ascending or descending). Manual order stays the default, and drag handles hide while another sort is picked ([#1692](https://github.com/Appsilon/mediforce/pull/1692)).

### Changed

- **Breaking:** Self-hosted servers now keep the Postgres database in `/var/lib/mediforce/postgres-data` on the host instead of a Docker volume, so `docker compose down -v` can no longer delete it. A server set up before this release has its data in the old volume, and deploying this release stops before touching the running containers until you move it. Follow `docs/guides/postgres-bind-mount-migration.md` once per server, then deploy again. Don't roll back below this version afterwards ([#1693](https://github.com/Appsilon/mediforce/pull/1693)).
- **Name Your Workflow On Save:** Save, Save & Dry Run and Save & Start Run stay clickable when the workflow has no name or description, and open a prompt to fill them in instead of doing nothing ([#1689](https://github.com/Appsilon/mediforce/pull/1689)).

### Fixed

- Workflow cards on the dashboard show the name the workflow was saved with, instead of a name made up from its ID ([#1692](https://github.com/Appsilon/mediforce/pull/1692)).
- The placeholder text in the workflow name and description fields is easier to read, especially in dark mode ([#1689](https://github.com/Appsilon/mediforce/pull/1689)).

## [1.4.2] - 2026-11-25

### Added

- **Nightly Backups:** Self-hosted servers can back up the database, workflow repositories, attachments, `.env` and `caddy.d` every night to an encrypted, off-site store such as a Hetzner Storage Box, keeping 7 daily, 4 weekly and 6 monthly copies. It is off until you set `COMPOSE_PROFILES=backup`, `BORG_REPO`, `BORG_PASSPHRASE` and `BACKUP_PING_URL` in the server's `.env`; `BACKUP_CRON` changes the time, 02:00 UTC by default. Setup and restore steps are in `docs/guides/backup-and-restore.md` ([#1705](https://github.com/Appsilon/mediforce/pull/1705)).

### Fixed

- Self-hosted servers no longer fill their disk with old release images. Each deploy keeps the two newest versions and the one running, so rolling back one version starts at once and older versions are downloaded first ([#1706](https://github.com/Appsilon/mediforce/pull/1706)).
- Container logs on self-hosted servers are now compressed and rotated instead of growing forever, and the Docker build cache is capped at 10 GB. Existing servers get this by running `python3 scripts/bootstrap-server.py --host <host> --only-step docker_gc` in a quiet window, since it restarts Docker, and then deploying ([#1709](https://github.com/Appsilon/mediforce/pull/1709)).

## [1.4.1] - 2026-11-24

### Changed

- **Unassigned Human Tasks:** Starting a run by hand no longer claims its human tasks for you. A human step without an assignee waits in the Actions tab of every member its roles allow, and the first to claim it takes it ([#1701](https://github.com/Appsilon/mediforce/pull/1701)).

### Fixed

- Human tasks in runs started by a parent workflow, a cron trigger or a webhook are no longer stuck as claimed by a user that doesn't exist, so someone can pick them up ([#1701](https://github.com/Appsilon/mediforce/pull/1701)).
- Self-hosted servers now install their scheduled jobs on every deploy, so cron triggers fire, stuck runs are swept, and the Redis disk probe runs. The heartbeat needs `PLATFORM_API_KEY` and `DOMAIN` in the server's `.env` and is skipped with a warning without them. `scripts/setup-cron.py` is gone; run `scripts/cron-jobs.py install` on the host to install the jobs without deploying ([#1687](https://github.com/Appsilon/mediforce/pull/1687)).

## [1.4.0] - 2026-11-23

### Added

- **Agent Assistant:** The Agents page has an assistant that searches your workspace's Agents, Skills and MCP servers before suggesting anything. It can point you to an existing Agent with its validation status and the steps that use it, add a Skill to a close fit or change an existing Agent's prompt or model, draft a new Agent that reuses existing Skills, compare candidates requirement by requirement, or bind the Agent into a workflow step. Nothing changes until you accept a proposal, and an MCP server it adds waits for a workspace admin's approval before it gets any access. `mediforce agent assistant-ask` asks the same assistant from the CLI ([#1665](https://github.com/Appsilon/mediforce/pull/1665), [#1674](https://github.com/Appsilon/mediforce/pull/1674)).
- **Agent Version Pinning:** Picking an Agent in the step editor pins the step to that Agent's current version, so later edits to the Agent never change what a saved step runs. An Agent version picker next to it lets you move the pin or choose Track current to follow the Agent live. A running workflow shows which Agent version each step ran, flagged when the Agent has moved on, and retrying a failed step keeps the version it ran with. Steps saved before this release keep following their Agent live until someone picks the Agent again ([#1674](https://github.com/Appsilon/mediforce/pull/1674)).
- **Pin Existing Steps In Bulk:** Operators can pin every step saved before this release to its Agent's current version with `scripts/migrations/backfill_step_agent_versions.py`, run once per environment with `--dry-run` first. It saves a new workflow version for each workflow it changes and lists the steps it could not pin and why ([#1681](https://github.com/Appsilon/mediforce/pull/1681)).
- **Agent Versions Tab:** An Agent's Versions tab compares any two versions side by side (prompt, model, Skills) and lists under Used by each workflow that runs the Agent, linked to that workflow version and flagged when it is behind ([#1674](https://github.com/Appsilon/mediforce/pull/1674), [#1682](https://github.com/Appsilon/mediforce/pull/1682)).
- **Optimization:** A step's or an Agent's Evaluation tab has an Optimization tab for Comparisons. Try up to four Variants against the current setup, each with a different model or prompt, see the cost before you start, and read a report with each Evaluator's call, quality against cost, and the trials for every case side by side ([#1669](https://github.com/Appsilon/mediforce/pull/1669)).
- **Apply A Winning Variant:** `mediforce eval apply-variant` saves a Comparison's Variant as a new version of the step or Agent, and that version counts as validated right away. It refuses if the step or Agent changed since the Comparison was prepared. The Apply button in the report is not yet active ([#1670](https://github.com/Appsilon/mediforce/pull/1670)).
- **Workspace Model Settings:** A new Models section in Workspace settings sets the workspace's default model and output budget (Low, Default, High or Max), and each member can override both for the calls they start. The default model is used by the assistants, chat and voice, and is preselected for new Agents, steps and judges. Saved definitions keep their model, and with nothing set everything works as before. `mediforce namespace set-my-model-settings` sets your own override from the CLI ([#1666](https://github.com/Appsilon/mediforce/pull/1666)).
- **Bigger Script Containers:** A script step can ask for more memory and CPUs with `resources` in its config. It only gets them up to `SCRIPT_MAX_MEMORY` and `SCRIPT_MAX_CPUS` set in the server's `.env`, which default to 8g and 2, the limits every script step ran with before. A request above the caps is lowered and noted in the step's activity ([#1671](https://github.com/Appsilon/mediforce/pull/1671)).

## [1.3.3] - 2026-11-03

### Added

- **Extra Routes On The Same Domain:** Self-hosted servers can serve a side app behind Mediforce's Caddy by dropping a route file into `caddy.d/`. Releases leave these files alone, so routes no longer need re-adding after every upgrade ([#1648](https://github.com/Appsilon/mediforce/pull/1648)).
- **All Agent Statuses From The CLI:** `mediforce eval qualification` with no `--agent`, `--workflow` or `--step` lists the validation status of every evaluable Agent in the workspace ([#1640](https://github.com/Appsilon/mediforce/pull/1640)).

### Changed

- **Calmer Evaluation Tab:** A status strip at the top shows the step's validation, its Acceptance Criteria with an Edit button, and the Dataset the next run uses. Eval Runs, Eval Cases and Evaluators are tabs shown one at a time, the assistant can be hidden, and a banner points to Code Evaluators whose source still needs approval. This applies to workflow steps and Agents alike ([#1638](https://github.com/Appsilon/mediforce/pull/1638)).

### Fixed

- The AI Assistant can now add a Databricks step when asked, instead of falling back to a plain script step that gets rejected. It also no longer shows two near-duplicate answers to the same question ([#1626](https://github.com/Appsilon/mediforce/pull/1626)).
- Databricks steps show as Databricks with their icon in the step editor, the execution history and the next-step card on a running run, instead of as Script. Databricks is also offered on the Full tab of Add Block ([#1626](https://github.com/Appsilon/mediforce/pull/1626)).
- Deleting an image that an Agent still names as its image is now refused, instead of succeeding and breaking that Agent's next eval run ([#1629](https://github.com/Appsilon/mediforce/pull/1629)).
- The workflow editor's agent picker loads validation badges faster in workspaces with many Agents ([#1640](https://github.com/Appsilon/mediforce/pull/1640)).

## [1.3.2] - 2026-10-26

### Added

- **Run A Workflow As A Step:** A new Run Workflow action starts one child workflow, waits for it to finish or time out, and hands its result to the next step. Find it in Add Block as "Run a workflow and use its result" ([#1605](https://github.com/Appsilon/mediforce/pull/1605)).
- **Wait For Spawned Children:** A wait step can check `children.allCompleted`, `totalCount`, `completedCount` and `failedCount`, so a workflow can carry on once the runs it spawned are done. Children spawned before this release are not counted ([#1578](https://github.com/Appsilon/mediforce/pull/1578)).
- **Child Workflows On The Canvas:** A step that starts a single child workflow has a Show child workflow button that draws the child's steps right under it. On a run's Diagram tab it shows the child runs that step started, with each step's status and a link to the child run. `mediforce run list --parent <id>` lists a run's children ([#1606](https://github.com/Appsilon/mediforce/pull/1606)).
- **Run Replay:** The Diagram tab on a run replays the path the run took as a ball moving along the diagram, loops included, with play, pause, speed and a choice between real-time proportions and an even beat per step. Edges taken more than once show a count, and edges never taken are dimmed ([#1602](https://github.com/Appsilon/mediforce/pull/1602), [#1607](https://github.com/Appsilon/mediforce/pull/1607)).
- **Audit Table:** The Audit panel on a run can switch to a table of what happened, where, when and by whom, across the run and the runs it spawned. Search it, widen it to the full page, or download it as CSV ([#1608](https://github.com/Appsilon/mediforce/pull/1608)).
- **Databricks SQL Steps:** A Databricks step can now run a SQL statement on a Databricks SQL Warehouse and return the rows, alongside running a Databricks job. Add Block has a single Databricks block with the Databricks icon, and the step editor lets you pick Job or SQL ([#1619](https://github.com/Appsilon/mediforce/pull/1619), [#1623](https://github.com/Appsilon/mediforce/pull/1623)).
- **Agent Default Image:** An Agent can name the image it runs in, on the Agent page or with `mediforce agent set-image`. Its eval runs use that image, and steps that run the Agent get it unless they pick their own. A step that runs a validated Agent in a different image no longer shows as verified through that Agent ([#1593](https://github.com/Appsilon/mediforce/pull/1593)).
- **Prefilled Human Forms:** A human step's field defaults can use `${steps.*}` and other run values, so a person opens the form on, for example, the e-mail an earlier step drafted ([#1585](https://github.com/Appsilon/mediforce/pull/1585)).
- **Run Values In Step Params:** An agent or script step's `stepParams` can use `${triggerPayload.*}`, `${steps.*}` and other run values. A reference that doesn't resolve fails the step and names what was missing ([#1600](https://github.com/Appsilon/mediforce/pull/1600)).
- **Pending Actions Count:** Human actions in the sidebar shows how many tasks are waiting on you in the current workspace ([#1587](https://github.com/Appsilon/mediforce/pull/1587)).
- **Arrange Workflow Cards:** Drag workflow cards by their grip to put them in your own order on the workspace page. The order is kept in your browser ([#1609](https://github.com/Appsilon/mediforce/pull/1609)).
- **Validation Status Everywhere:** A workflow's validation badge also appears in its page header and on its card on the workspace page. A step that inherits its Agent's validation links straight to that Agent's evaluation ([#1618](https://github.com/Appsilon/mediforce/pull/1618)).

### Changed

- **Run Page Layout:** Log, Audit, Diagram and Report sit in a row under the run details instead of a side rail. Every executed step can be expanded, and shows its result in an Output section separate from the technical details ([#1567](https://github.com/Appsilon/mediforce/pull/1567)).
- **Workflow Card Order:** Workflows with active runs no longer jump to the top of the workspace page, so cards stay where you put them ([#1609](https://github.com/Appsilon/mediforce/pull/1609)).
- **Breaking:** **Faster Workflow List:** Responses are compressed and the workflow list sends much less data, so pages load faster on slow connections. Update the CLI to this release, since older builds fail `mediforce workflow list` against the new server, and reload browser tabs left open across the upgrade. `mediforce workflow list --json` now shows only summary fields for recent runs; use `mediforce run get <id>` for the full run ([#1613](https://github.com/Appsilon/mediforce/pull/1613)).

### Fixed

- Step logs on the run page no longer go missing after a restart or redeploy, and live logs keep updating while a step runs ([#1589](https://github.com/Appsilon/mediforce/pull/1589)).
- Changing a script step's plugin no longer keeps the old plugin's settings and blocks saving ([#1619](https://github.com/Appsilon/mediforce/pull/1619)).
- Long version titles on a workflow's Definitions tab no longer overlap the badge, step count and date ([#1588](https://github.com/Appsilon/mediforce/pull/1588)).
- Add Block categories with many blocks scroll instead of cutting off the last ones ([#1623](https://github.com/Appsilon/mediforce/pull/1623)).

## [1.3.1] - 2026-10-19

### Added

- **Evaluate An Agent On Its Own:** The Agent page has its own Evaluation tab, so you can build a test suite for an Agent and run it without a workflow. Each Eval Run records exactly which version of the Agent it tested, and a step that runs a validated Agent unchanged shares its verdict. `mediforce agent versions` lists an Agent's versions ([#1540](https://github.com/Appsilon/mediforce/pull/1540)).
- **Sign Off Every Eval Run:** A finished Eval Run waits for a person to confirm its verdict, or overwrite it with a written justification. Only a run signed off as passed counts as Qualified ([#1529](https://github.com/Appsilon/mediforce/pull/1529)).
- **Production Check Outages:** When a check that runs in production can't run, the Summary tab shows a red alert. On the Problems tab you choose whether such an outage is ignored or counted as a failure ([#1539](https://github.com/Appsilon/mediforce/pull/1539)).
- **Evaluation Guide And Demo:** The Guide button on the Evaluation tab walks you through evaluating a step, and a five-minute Demo shows the whole job end to end ([#1534](https://github.com/Appsilon/mediforce/pull/1534)).
- **Catalog Skills On Steps:** Add Skills from the workspace catalog to a single step in the workflow editor ([#1506](https://github.com/Appsilon/mediforce/pull/1506)).
- **Step Timeout:** Set how long an agent step may run before it is stopped, in the step editor ([#1506](https://github.com/Appsilon/mediforce/pull/1506)).
- **Who Reviews An Agent Step:** A Human Review agent step can name who reviews its output and which roles may do it, the same as a human step ([#1513](https://github.com/Appsilon/mediforce/pull/1513)).
- **Skill Usage:** The Skills page shows how many workflows use each Skill ([#1531](https://github.com/Appsilon/mediforce/pull/1531)).
- **Default Version From The CLI:** `mediforce workflow set-default-version` picks which version of a workflow runs by default ([#1531](https://github.com/Appsilon/mediforce/pull/1531)).

### Changed

- **Larger Skills:** A Skill can now be up to 1 MB, enough for reference data such as rule tables ([#1515](https://github.com/Appsilon/mediforce/pull/1515)).
- **One Output Schema Check Per Step:** Adding an output schema check only asks for the JSON Schema, and a step has at most one ([#1529](https://github.com/Appsilon/mediforce/pull/1529)).
- **Save Cases Before A Run:** Start in Eval Runs stays disabled until your test cases are saved ([#1532](https://github.com/Appsilon/mediforce/pull/1532)).
- **Shorter Evaluation Assistant Answers:** The Evaluation Assistant answers in a few sentences in the tab's own terms, gives results as counts, and ends with one next step ([#1533](https://github.com/Appsilon/mediforce/pull/1533)).
- **Assistant Shows What It Can Do:** An empty Assistant lists what it can help with ([#1501](https://github.com/Appsilon/mediforce/pull/1501)).
- **Agent Steps See The Step That Ran Before:** In a revise loop or a merge, an agent step now gets the output of the step that actually ran just before it, such as the review that sent it back. Every file an agent leaves in its output folder is published as an Output File ([#1540](https://github.com/Appsilon/mediforce/pull/1540)).
- **Schema Mismatches Are Repaired:** When an agent's result doesn't match the step's output schema, Mediforce reshapes it once instead of rerunning the agent. A step that still escalates says why ([#1540](https://github.com/Appsilon/mediforce/pull/1540)).
- **Workflow Tabs In The URL:** Switching tabs on a workflow page updates the URL, so reload, back and shared links open the same tab ([#1534](https://github.com/Appsilon/mediforce/pull/1534)).
- **Release Version In The Footer:** On production the sidebar footer shows the release version, with the commit on hover ([#1510](https://github.com/Appsilon/mediforce/pull/1510)).

### Removed

- **Breaking:** Skills now come from the workspace catalog only. Skills kept in a folder next to a workflow, and a workflow's external skills repository, are retired. Bring them in with *Import from git* on the Skills page or `mediforce skill import`. After upgrading, the Workflows page flags each workflow that still names a retired skill, with links to import the skills, edit the step, or view the original definition. To move many at once, run `scripts/migrations/migrate_file_skills_to_catalog.py` ([#1515](https://github.com/Appsilon/mediforce/pull/1515), [#1531](https://github.com/Appsilon/mediforce/pull/1531)).

### Fixed

- The Assistant's error messages say what went wrong and what to try, for a missing OpenRouter key, model API failures, network drops and cut-off answers ([#1501](https://github.com/Appsilon/mediforce/pull/1501)).
- Saving a step that still names a retired skill shows a clear error ([#1515](https://github.com/Appsilon/mediforce/pull/1515)).

## [1.3.0] - 2026-10-12

### Added

- **Step Evaluation:** Check that an agent step can be trusted before you rely on it. The Evaluation tab lets you write rules for a step's output, build test cases, run the step against them many times and read the report, with an Evaluation Assistant to help at each stage ([#1403](https://github.com/Appsilon/mediforce/pull/1403), [#1406](https://github.com/Appsilon/mediforce/pull/1406), [#1407](https://github.com/Appsilon/mediforce/pull/1407), [#1408](https://github.com/Appsilon/mediforce/pull/1408), [#1415](https://github.com/Appsilon/mediforce/pull/1415), [#1442](https://github.com/Appsilon/mediforce/pull/1442), [#1450](https://github.com/Appsilon/mediforce/pull/1450), [#1452](https://github.com/Appsilon/mediforce/pull/1452)).
- **Acceptance Criteria And Sign-Off:** Set the pass rate a step must reach. A person can then approve the step's configuration from a finished test run that meets it ([#1416](https://github.com/Appsilon/mediforce/pull/1416), [#1479](https://github.com/Appsilon/mediforce/pull/1479)).
- **Watch Steps In Production:** Switch on "Also run in production" for a rule and it scores the step's live runs too, with an alert when the scores drop ([#1417](https://github.com/Appsilon/mediforce/pull/1417), [#1424](https://github.com/Appsilon/mediforce/pull/1424)).
- **Replay MCP Tools In Tests:** Test runs can replay recorded MCP tool calls instead of calling the real server, or block a server entirely ([#1428](https://github.com/Appsilon/mediforce/pull/1428)).
- **Result Shape Checks:** An agent step can declare the shape its result must have. Mediforce checks it and gives the agent one retry, with the problem explained ([#1403](https://github.com/Appsilon/mediforce/pull/1403)).
- **MCP Page:** The Tools page is now the MCP page. A workspace's catalog holds both local and HTTP servers, and editing a server shows every agent that uses it ([#1483](https://github.com/Appsilon/mediforce/pull/1483)).
- **Pick MCP Tools On An Agent:** Attach an MCP server to an agent and choose which of its tools the agent may use, from the list the server reports. Agent cards list their servers ([#1453](https://github.com/Appsilon/mediforce/pull/1453), [#1457](https://github.com/Appsilon/mediforce/pull/1457)).
- **Missing Command Warnings:** The step editor warns when an MCP server needs a command the step's image doesn't have, and a run names any MCP server that failed to start ([#1454](https://github.com/Appsilon/mediforce/pull/1454), [#1456](https://github.com/Appsilon/mediforce/pull/1456)).
- **OpenCode Agents Catch Up:** OpenCode steps now get MCP servers, tool limits and skills, the same as Claude Code steps ([#1478](https://github.com/Appsilon/mediforce/pull/1478)).

### Changed

- **Agent Logs Are Kept:** An agent's log is stored with the run, so it survives a server restart. By default it shows which tools the agent used, not their inputs and outputs; set `MEDIFORCE_OTEL_CAPTURE_CONTENT=true` to include them. Logs from earlier runs aren't shown ([#1403](https://github.com/Appsilon/mediforce/pull/1403)).
- **Models Tab:** Models has its own place in the sidebar ([#1455](https://github.com/Appsilon/mediforce/pull/1455)).
- **Newest Sonnet By Default:** When no model is named, Mediforce uses the newest Claude Sonnet, and a new agent starts with it selected ([#1475](https://github.com/Appsilon/mediforce/pull/1475)).
- **Patient With Slow MCP Servers:** An agent waits up to two minutes for an MCP server that installs on first run, instead of starting without its tools ([#1476](https://github.com/Appsilon/mediforce/pull/1476)).
- **Agent HTTP Servers Move To The Catalog:** On upgrade, an HTTP MCP server set directly on an agent becomes an entry in its workspace's catalog. An agent that belongs to no workspace loses it, and the upgrade log names each one ([#1483](https://github.com/Appsilon/mediforce/pull/1483)).

### Fixed

- Agents running in containers can find the files you upload, because they're given the path inside the container instead of the server's ([#1470](https://github.com/Appsilon/mediforce/pull/1470)).
- OpenCode agent steps can find their input file ([#1468](https://github.com/Appsilon/mediforce/pull/1468)).
- The Agents page lists only the agents of the workspace you're in ([#1480](https://github.com/Appsilon/mediforce/pull/1480)).
- Batch-only models no longer appear in the model list ([#1474](https://github.com/Appsilon/mediforce/pull/1474)).

### Security

- Any workspace member can now add, edit and remove MCP servers, including the commands agents run. Every change is recorded in the audit trail ([#1483](https://github.com/Appsilon/mediforce/pull/1483)).
- Patched known vulnerabilities in Next.js and other dependencies ([#1451](https://github.com/Appsilon/mediforce/pull/1451), [#1467](https://github.com/Appsilon/mediforce/pull/1467)).

## [1.2.0] - 2026-09-28

### Added

- **Join Links:** Invite a whole room with one link, or show it as a QR code on a slide. Whoever opens it confirms their email and joins the workspace as a member. The link on its own never signs anyone in ([#1329](https://github.com/Appsilon/mediforce/pull/1329), [#1354](https://github.com/Appsilon/mediforce/pull/1354)).
- **Standing Instructions:** Tell the AI Assistant how you like workflows built in a workspace, and it follows those conventions on every turn ([#1362](https://github.com/Appsilon/mediforce/pull/1362)).
- **Workflows Carry Their Own Files:** Scripts, Dockerfiles and skills live inside the workflow, alongside its input contract and notification settings, so a workflow no longer needs a checkout on the server ([#1336](https://github.com/Appsilon/mediforce/pull/1336), [#1337](https://github.com/Appsilon/mediforce/pull/1337)).
- **An Assistant That Plans First:** The AI Assistant states its plan before it builds, pushes back on designs that don't need an agent, and can set up the agents and tools a workflow needs on your behalf ([#1338](https://github.com/Appsilon/mediforce/pull/1338), [#1339](https://github.com/Appsilon/mediforce/pull/1339), [#1340](https://github.com/Appsilon/mediforce/pull/1340)).
- **Guide:** A step-by-step walkthrough of whatever page you're on, from the Guide button in the top bar ([#1387](https://github.com/Appsilon/mediforce/pull/1387)).
- **Demo:** Three narrated scenarios, building a workflow, running it and deciding on it, played over the real app ([#1402](https://github.com/Appsilon/mediforce/pull/1402)).
- **Registry Images:** Pull an image from Docker Hub or GitHub's registry straight from **Workspace → Images**. New workspaces start with the five default step images already catalogued ([#1372](https://github.com/Appsilon/mediforce/pull/1372), [#1379](https://github.com/Appsilon/mediforce/pull/1379)).

### Changed

- **Live Logs:** Step logs stream as they happen instead of arriving when the step ends, and the audit trail marks which entries deserve your attention ([#1383](https://github.com/Appsilon/mediforce/pull/1383)).
- **Ticket Button:** The Search badge in the header is now a Ticket button that opens straight on a new ticket ([#1331](https://github.com/Appsilon/mediforce/pull/1331)).
- **Faster Image Cards:** Image capabilities are checked in the background instead of when you expand a card ([#1391](https://github.com/Appsilon/mediforce/pull/1391)).

### Fixed

- An image a live workflow depends on can no longer be deleted out from under it ([#1378](https://github.com/Appsilon/mediforce/pull/1378)).
- Agent steps no longer stall when the queue is under load ([#1371](https://github.com/Appsilon/mediforce/pull/1371), [#1385](https://github.com/Appsilon/mediforce/pull/1385)).
- A public repository given as an SSH address now works without a deploy key ([#1388](https://github.com/Appsilon/mediforce/pull/1388)).
- Coloured borders across the app no longer render grey ([#1382](https://github.com/Appsilon/mediforce/pull/1382)).
- The workflow editor no longer drops fields it didn't touch when you save, and pasting a workflow into the source editor works again ([#1325](https://github.com/Appsilon/mediforce/pull/1325), [#1335](https://github.com/Appsilon/mediforce/pull/1335)).

## [1.1.0] - 2026-09-04

### Added

- **Roles That Enforce:** The roles on a human step now decide who can claim and complete it. Before this release they were shown in the editor but checked by nothing ([#1275](https://github.com/Appsilon/mediforce/pull/1275)).
- **Access Tab:** Each workflow has its own run and edit roles, and the tab shows who actually holds each one, so a role nobody holds is flagged instead of discovered as a wall ([#1279](https://github.com/Appsilon/mediforce/pull/1279)).
- **Roles In Settings:** Grant roles from **Workspace settings → Members**, workspace-wide or for a single workflow, without the CLI ([#1274](https://github.com/Appsilon/mediforce/pull/1274)).
- **Built-In Roles:** Every deployment ships with `editor`, `executor`, `reviewer` and `workflow-manager`. A new workflow starts with sensible defaults, and a workspace can never lock itself out of its own workflow ([#1290](https://github.com/Appsilon/mediforce/pull/1290)).
- **Auto-Join By Domain:** Set `AUTO_JOIN_WORKSPACES` and everyone at your company's email domain joins a shared workspace without an invite ([#1288](https://github.com/Appsilon/mediforce/pull/1288)).
- **Pick Agents And Models:** Choose agents and models from a list instead of typing their IDs ([#1310](https://github.com/Appsilon/mediforce/pull/1310)).

### Changed

- **Role Picker:** Roles on a step are picked from a list instead of typed, and naming a role nobody holds warns you before you save ([#1277](https://github.com/Appsilon/mediforce/pull/1277)).
- **Your Work, Found:** Human actions can be filtered to one workspace, several, or all of them ([#1278](https://github.com/Appsilon/mediforce/pull/1278)).
- **Every Path On The Canvas:** Every branch of a decision shows at once, and inserting a step on an edge no longer piles the rest of the path on top of it ([#1316](https://github.com/Appsilon/mediforce/pull/1316)).
- **Version On The Card:** Workflow cards show which version **Start Run** will start ([#1307](https://github.com/Appsilon/mediforce/pull/1307)).
- **Secrets Tab:** Lists the keys a workflow is missing instead of showing an empty form ([#1321](https://github.com/Appsilon/mediforce/pull/1321)).
- **Upgrading:** Role defaults apply to workflows registered after you upgrade. Existing workflows stay open to every workspace member until someone restricts them ([#1290](https://github.com/Appsilon/mediforce/pull/1290)).

## [1.0.0] - 2026-08-26

### Added

- **Control Modes Per Step:** Decide how much each step leaves to AI: No agent, Assist, Cowork, Human review or Autonomous agent ([#783](https://github.com/Appsilon/mediforce/pull/783)).
- **AI-Assisted Workflow Building:** Describe a process in plain language and the workflow assistant builds or changes the steps, with every change reviewed before it's saved ([#921](https://github.com/Appsilon/mediforce/pull/921)).
- **Canvas Editor:** Build a workflow on a full-width canvas. Add, insert, reorder and delete steps on the diagram itself, with undo and redo ([#825](https://github.com/Appsilon/mediforce/pull/825), [#918](https://github.com/Appsilon/mediforce/pull/918)).
- **Ready-Made Blocks:** Start from blocks that already work, such as Send email, Call an API, Route by condition and Wait ([#1231](https://github.com/Appsilon/mediforce/pull/1231), [#542](https://github.com/Appsilon/mediforce/pull/542)).
- **Review Steps With Real Choices:** A human step offers its own verdicts, such as approve, request changes or escalate, and each one sends the workflow somewhere different ([#396](https://github.com/Appsilon/mediforce/pull/396)).
- **Richer Human Tasks:** A human step can collect edits in a table, take parameters alongside its verdict, or go straight to a named person ([#514](https://github.com/Appsilon/mediforce/pull/514), [#658](https://github.com/Appsilon/mediforce/pull/658), [#554](https://github.com/Appsilon/mediforce/pull/554)).
- **Models And Costs Per Step:** Bring your own API key, pick the model for each step, and see what every run and every step cost ([#348](https://github.com/Appsilon/mediforce/pull/348)).
- **Credit Per Workspace:** Each workspace sees its own OpenRouter balance, in the app or with `mediforce system credits` ([#349](https://github.com/Appsilon/mediforce/pull/349)).
- **Checks Before You Run:** Before a run starts, Mediforce flags missing images and secrets, unknown models with a suggested fix, and low credit, and says how to resolve each one ([#709](https://github.com/Appsilon/mediforce/pull/709), [#734](https://github.com/Appsilon/mediforce/pull/734)).
- **Audit Trails:** Inputs, outputs, models, workflow versions, roles and approvals are captured for every run without extra work.
- **Locked Versions:** An activated workflow version can't change, so every run traces back to the exact definition that produced it. Dry runs test approval gates and logic before any study data is involved ([#678](https://github.com/Appsilon/mediforce/pull/678)).
- **Output Files:** Everything a step produces stays with the run. Preview reports and Markdown in the browser, go fullscreen for large ones, or download them all at once ([#672](https://github.com/Appsilon/mediforce/pull/672), [#863](https://github.com/Appsilon/mediforce/pull/863), [#1006](https://github.com/Appsilon/mediforce/pull/1006), [#826](https://github.com/Appsilon/mediforce/pull/826), [#476](https://github.com/Appsilon/mediforce/pull/476)).
- **Your Task Table:** Pending work shows as one table with bulk cancel, and whoever is assigned a task can be notified ([#699](https://github.com/Appsilon/mediforce/pull/699), [#827](https://github.com/Appsilon/mediforce/pull/827)).
- **Monitoring:** One page for workflows, agents, users and tasks across the workspace ([#1118](https://github.com/Appsilon/mediforce/pull/1118)).
- **Roles, Secrets And Isolation:** Control who can use a workflow, limit credentials to the workflows that need them, and run agents in isolated containers ([#346](https://github.com/Appsilon/mediforce/pull/346), [#71](https://github.com/Appsilon/mediforce/pull/71)).
- **Triggers And Integrations:** Start workflows by hand, on a schedule or from a webhook, connect MCP tools with permissions per step, and run it all from the CLI or CI ([#1009](https://github.com/Appsilon/mediforce/pull/1009), [#236](https://github.com/Appsilon/mediforce/pull/236)).
- **Portable Triggers:** Export a workflow's triggers from one instance and import them into another ([#1076](https://github.com/Appsilon/mediforce/pull/1076)).
- **Databricks Jobs:** A step can start an existing Databricks job and route on what it returns ([#681](https://github.com/Appsilon/mediforce/pull/681)).
- **Import Workflows:** Start an empty workspace from example workflows, or import from a Git repository with the commit it came from recorded ([#1202](https://github.com/Appsilon/mediforce/pull/1202), [#689](https://github.com/Appsilon/mediforce/pull/689)).
- **Share And Move Workflows:** Share a workflow publicly by link, or move it to another workspace ([#346](https://github.com/Appsilon/mediforce/pull/346), [#359](https://github.com/Appsilon/mediforce/pull/359), [#370](https://github.com/Appsilon/mediforce/pull/370)).
- **Sign-In Your Way:** Google, email and password, or magic links. Invited people get a one-time activation link by email ([#1019](https://github.com/Appsilon/mediforce/pull/1019)).
- **Workspace Branding:** Organizations set their own logo and colours ([#941](https://github.com/Appsilon/mediforce/pull/941)).
- **Your Own Mail Server:** Send email through your own SMTP server instead of Mailgun ([#753](https://github.com/Appsilon/mediforce/pull/753)).
- **Run It Yourself:** Everything runs on Docker Compose with Postgres, with no Firebase project or hosted account to set up ([Docs](https://mediforce.ai/docs/install/)).
