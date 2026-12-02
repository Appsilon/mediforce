"""Example webhook receiver: shows every event Mediforce sends and suggests what to do next.

It is the receiving end of docs/guides/headless-operation.md, written for the
example workflow docs/workflow-examples/13-external-integration.wd.json. It only
listens: it verifies each request, prints the event, and prints the calls you
could make in reply. It never calls Mediforce itself, so every decision in the
run is yours. Standard library only, so it runs anywhere Python 3.10+ does:

    MEDIFORCE_WEBHOOK_SECRET=whsec_... python3 receiver.py
"""

import hashlib
import hmac
import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

SIGNING_SECRET = os.environ["MEDIFORCE_WEBHOOK_SECRET"].encode()
PORT = int(os.environ.get("PORT", "8788"))
SIGNATURE_TOLERANCE_SECONDS = 300
WAITING_PAUSE_REASONS = ("waiting_for_human", "awaiting_agent_approval", "cowork_in_progress", "waiting_for_timer")
RETRYABLE_PAUSE_REASONS = ("step_failure", "routing_error", "agent_escalated", "agent_paused")
AUTH = '-H "X-Api-Key: $MEDIFORCE_API_KEY"'
JSON_BODY = '-H "Content-Type: application/json"'

seen_event_ids: set[str] = set()


def signature_is_valid(header: str, raw_body: bytes) -> bool:
    """Mediforce-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>"""
    parts = dict(item.split("=", 1) for item in header.split(",") if "=" in item)
    timestamp = parts.get("t", "")
    received = parts.get("v1", "")
    if timestamp.isdigit() is False:
        return False
    if abs(time.time() - int(timestamp)) > SIGNATURE_TOLERANCE_SECONDS:
        return False
    expected = hmac.new(SIGNING_SECRET, timestamp.encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), received.encode())


def complete_command(event: dict, payload: str) -> str:
    return f"curl -X POST \"{event['links']['complete']}\" {AUTH} {JSON_BODY} \\\n    -d '{payload}'"


def task_suggestions(event: dict) -> list[str]:
    base_url = "{0.scheme}://{0.netloc}".format(urlsplit(event["links"]["run"]))
    suggestions = [
        f"# What the step shows a reviewer, and completion.schema: the body 'complete' accepts\n"
        f"curl \"{event['links']['context']}\" {AUTH}"
    ]
    task_kind = event.get("taskKind")
    if task_kind == "upload":
        suggestions.append(
            f"# Upload a file, then complete with the attachment it returns\n"
            f"curl -X POST \"{base_url}/api/tasks/{event['taskId']}/attachments\" {AUTH} -F \"file=@<your file>\"\n"
            + complete_command(
                event,
                '{"kind":"upload","attachments":[{"name":"<name>","size":<sizeBytes>,"type":"<contentType>","storagePath":"<id>"}]}',
            )
        )
    elif task_kind == "agent_review":
        suggestions.append("# Accept the agent's output (agentOutput.result in the context)\n"
                           + complete_command(event, '{"kind":"verdict","verdict":"approve"}'))
        suggestions.append("# Or send it back to the agent\n"
                           + complete_command(event, '{"kind":"verdict","verdict":"revise","comment":"<why>"}'))
    elif task_kind == "verdict":
        suggestions.append("# Approve\n" + complete_command(event, '{"kind":"verdict","verdict":"approve"}'))
        suggestions.append("# Or reject\n"
                           + complete_command(event, '{"kind":"verdict","verdict":"reject","comment":"<why>"}'))
    else:
        suggestions.append(f"# Complete with a '{task_kind}' body shaped by completion.schema\n"
                           + complete_command(event, f'{{"kind":"{task_kind}", ...}}'))
    suggestions.append(f"# Or leave it to a person: {event['links']['taskPage']}")
    return suggestions


def run_suggestions(event: dict) -> list[str]:
    run_url = event["links"]["run"]
    processes_url = run_url.replace("/api/runs/", "/api/processes/")
    read_run = f"curl \"{run_url}\" {AUTH}"
    pause_reason = event.get("pauseReason")
    if event["type"] == "run.paused" and pause_reason in WAITING_PAUSE_REASONS:
        return [f"# Nothing to do: a task or the engine takes it from here ({pause_reason})"]
    if event["type"] == "run.paused" and pause_reason in RETRYABLE_PAUSE_REASONS:
        return [
            f"# A step failed ({pause_reason}): read 'error' and 'currentStepId'\n{read_run}",
            f"# Once the cause is fixed, retry the step\n"
            f"curl -X POST \"{processes_url}/steps/<currentStepId>/retry\" {AUTH} {JSON_BODY} -d '{{}}'",
            f"# Or cancel the run\n"
            f"curl -X POST \"{processes_url}/cancel\" {AUTH} {JSON_BODY} -d '{{\"reason\":\"<why>\"}}'",
        ]
    if event["type"] == "run.paused":
        return [f"# The run needs a person in Mediforce ({pause_reason}); read it with\n{read_run}"]
    return [f"# Read the outcome (status, finalOutput, error)\n{read_run}"]


def suggestions_for(event: dict) -> list[str]:
    if event["type"] == "ping":
        return ["# The subscription reaches this receiver."]
    if event["type"] == "task.created":
        return task_suggestions(event)
    if event["type"] == "task.completed":
        return ["# Nothing to do: the task is done."]
    return run_suggestions(event)


def show(event: dict) -> None:
    title = f"{event['type']}  {event.get('stepId', '')}".rstrip()
    print(f"\n=== {title}  ({event.get('occurredAt', '')}) " + "=" * 20)
    print(json.dumps(event, indent=2))
    print("--- you could run:")
    for suggestion in suggestions_for(event):
        print(suggestion)


class WebhookReceiver(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        raw_body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        if signature_is_valid(self.headers.get("Mediforce-Signature", ""), raw_body) is False:
            print("\n!!! rejected a request with a missing or wrong signature (401): check MEDIFORCE_WEBHOOK_SECRET")
            self.send_response(401)
            self.end_headers()
            return
        event = json.loads(raw_body)
        if event["id"] in seen_event_ids:
            print(f"\n(repeat of event {event['id']}, ignored)")
        else:
            seen_event_ids.add(event["id"])
            show(event)
        # Answer at once: a reply slower than 10 s counts as a failed delivery and is retried.
        self.send_response(204)
        self.end_headers()

    def log_message(self, message_format: str, *args: object) -> None:
        return


def main() -> None:
    print(f"Listening on http://localhost:{PORT}; events are printed here, every reply is up to you")
    ThreadingHTTPServer(("127.0.0.1", PORT), WebhookReceiver).serve_forever()


if __name__ == "__main__":
    main()
