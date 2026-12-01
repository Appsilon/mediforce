"""Example integration: a webhook receiver that acts on each step of a Mediforce run.

It is the "other application" of docs/guides/headless-operation.md, written for
the example workflow docs/workflow-examples/13-external-integration.wd.json.
Standard library only, so it runs anywhere Python 3.10+ does:

    MEDIFORCE_BASE_URL=https://mediforce.example.com \
    MEDIFORCE_API_KEY=mf_pat_... \
    MEDIFORCE_WEBHOOK_SECRET=whsec_... \
    EVIDENCE_FILE=./adverse-events.csv \
    python3 receiver.py

Replace the three step handlers with calls into your own system.
"""

import hashlib
import hmac
import json
import mimetypes
import os
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_URL = os.environ.get("MEDIFORCE_BASE_URL", "http://localhost:9003")
API_KEY = os.environ["MEDIFORCE_API_KEY"]
SIGNING_SECRET = os.environ["MEDIFORCE_WEBHOOK_SECRET"].encode()
EVIDENCE_FILE = Path(os.environ.get("EVIDENCE_FILE", "adverse-events.csv"))
PORT = int(os.environ.get("PORT", "8788"))
SIGNATURE_TOLERANCE_SECONDS = 300

seen_event_ids: set[str] = set()
seen_lock = threading.Lock()


# --- Signature -----------------------------------------------------------------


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


# --- Mediforce API (authenticated as the token's user) -----------------------


def call_api(method: str, url: str, body: bytes | None = None, content_type: str = "application/json") -> dict:
    request = urllib.request.Request(url, data=body, method=method)
    request.add_header("X-Api-Key", API_KEY)
    if body is not None:
        request.add_header("Content-Type", content_type)
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def read_context(event: dict) -> dict:
    return call_api("GET", event["links"]["context"])


def complete(event: dict, payload: dict) -> dict:
    return call_api("POST", event["links"]["complete"], json.dumps(payload).encode())


def upload_attachment(task_id: str, path: Path) -> dict:
    """POST the file as multipart/form-data, field `file`; returns the entry `complete` expects."""
    boundary = uuid.uuid4().hex
    content_type = mimetypes.guess_type(path.name)[0]
    if content_type is None:
        content_type = "application/octet-stream"
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{path.name}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n"
    ).encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    attachment = call_api(
        "POST", f"{BASE_URL}/api/tasks/{task_id}/attachments", body, f"multipart/form-data; boundary={boundary}"
    )["attachment"]
    return {
        "name": attachment["name"],
        "size": attachment["sizeBytes"],
        "type": attachment["contentType"],
        "storagePath": attachment["id"],
    }


# --- One handler per workflow step -------------------------------------------


def upload_evidence(event: dict, context: dict) -> None:
    """Upload step: send the files your system holds for this study."""
    study_id = context["run"]["triggerPayload"]["studyId"]
    print(f"[upload-evidence] sending {EVIDENCE_FILE.name} for {study_id}")
    attachment = upload_attachment(event["taskId"], EVIDENCE_FILE)
    complete(event, {"kind": "upload", "attachments": [attachment]})


def draft_assessment(event: dict, context: dict) -> None:
    """L3 agent step: review what the agent produced, approve it or send it back."""
    result = context["agentOutput"]["result"]
    print(f"[draft-assessment] agent wrote: {result['assessment']}")
    if result["fileCount"] >= 1:
        complete(event, {"kind": "verdict", "verdict": "approve"})
    else:
        complete(event, {"kind": "verdict", "verdict": "revise", "comment": "No files were indexed."})


def final_decision(event: dict, context: dict) -> None:
    """Human review step: record the decision your system made."""
    print(f"[final-decision] approving run {event['runId']}")
    complete(event, {"kind": "verdict", "verdict": "approve"})


STEP_HANDLERS = {
    "upload-evidence": upload_evidence,
    "draft-assessment": draft_assessment,
    "final-decision": final_decision,
}


# --- Event routing -------------------------------------------------------------


def handle_event(event: dict) -> None:
    if event["type"] == "task.created":
        handler = STEP_HANDLERS.get(event["stepId"])
        if handler is None:
            print(f"[{event['stepId']}] not handled here; a person acts on {event['links']['taskPage']}")
            return
        handler(event, read_context(event))
    elif event["type"] == "run.paused" and event.get("pauseReason") in ("agent_escalated", "step_failure"):
        print(f"[run.paused] run {event['runId']} needs attention: {event['pauseReason']}")
    elif event["type"] in ("run.completed", "run.failed", "run.cancelled"):
        print(f"[{event['type']}] run {event['runId']}")


def process(event: dict) -> None:
    try:
        handle_event(event)
    except urllib.error.HTTPError as error:
        print(f"[{event['type']}] {error.code} {error.read().decode()}")


class WebhookReceiver(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        raw_body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        if signature_is_valid(self.headers.get("Mediforce-Signature", ""), raw_body) is False:
            self.send_response(401)
            self.end_headers()
            return
        # Answer at once: a reply slower than 10 s counts as a failed delivery and is retried.
        self.send_response(204)
        self.end_headers()
        event = json.loads(raw_body)
        with seen_lock:
            if event["id"] in seen_event_ids:  # delivery is at-least-once
                return
            seen_event_ids.add(event["id"])
        threading.Thread(target=process, args=(event,), daemon=True).start()

    def log_message(self, message_format: str, *args: object) -> None:
        return


def main() -> None:
    print(f"Listening on http://localhost:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), WebhookReceiver).serve_forever()


if __name__ == "__main__":
    main()
