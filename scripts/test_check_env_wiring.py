"""Unit tests for check_env_wiring.py. Run: python3 -m unittest discover -s scripts -p 'test_check_env_wiring.py'"""

import contextlib
import io
import tempfile
import unittest
from pathlib import Path

import check_env_wiring as wiring

COMPOSE = """\
services:
  platform-ui:
    build:
      context: .
      # Build args are for NEXT_PUBLIC_* only
      args:
        - NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
        - NEXT_PUBLIC_GIT_SHA
    environment:
      - REDIS_URL=redis://redis:6379
      # a comment between entries
      - NEXT_PUBLIC_GIT_SHA
      - APP_BASE_URL=${APP_BASE_URL:-${NEXT_PUBLIC_APP_URL:-}}
    volumes:
      - /tmp:/tmp
      - NOT_AN_ENV=volume
  container-worker:
    environment:
      - WORKER_HTTP_PORT=3001
  postgres:
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-mediforce}

volumes:
  redis-data:
"""


class FindEnvReadsTest(unittest.TestCase):
    def test_process_env_dot_read(self) -> None:
        self.assertEqual(wiring.find_env_reads("const key = process.env.PLATFORM_API_KEY;"), {"PLATFORM_API_KEY"})

    def test_process_env_bracket_read(self) -> None:
        self.assertEqual(wiring.find_env_reads("process.env['REDIS_URL'] ?? process.env[\"PORT\"]"), {"REDIS_URL", "PORT"})

    def test_injected_env_object(self) -> None:
        source = "function f(env: NodeJS.ProcessEnv) { return env.SMTP_HOST ?? env['SMTP_PORT']; }"
        self.assertEqual(wiring.find_env_reads(source), {"SMTP_HOST", "SMTP_PORT"})

    def test_require_env_call(self) -> None:
        self.assertEqual(wiring.find_env_reads("url: requireEnv('DATABASE_URL'),"), {"DATABASE_URL"})

    def test_destructured_env_object(self) -> None:
        source = "const { LANGFUSE_BASE_URL: baseUrl, LANGFUSE_PUBLIC_KEY } = env;"
        self.assertEqual(wiring.find_env_reads(source), {"LANGFUSE_BASE_URL", "LANGFUSE_PUBLIC_KEY"})

    def test_ignores_dynamic_and_lowercase_reads(self) -> None:
        source = "process.env[key]; process.env[`DOCKER_${key}`]; env.lowercase; myenv.NOT_ENV"
        self.assertEqual(wiring.find_env_reads(source), set())


class IsScannedTest(unittest.TestCase):
    def test_scans_package_source(self) -> None:
        self.assertTrue(wiring.is_scanned("packages/platform-api/src/services/score-export.ts"))

    def test_skips_tests_fixtures_and_tooling(self) -> None:
        for path in (
            "packages/platform-ui/src/lib/__tests__/api-auth.test.ts",
            "packages/agent-runtime/src/foo.spec.ts",
            "packages/platform-ui/e2e/api/thing.ts",
            "packages/agent-runtime/fixtures/x.ts",
            "packages/platform-ui/playwright.config.ts",
            "packages/platform-ui/scripts/seed.ts",
            "packages/platform-ui/README.md",
        ):
            with self.subTest(path=path):
                self.assertFalse(wiring.is_scanned(path))


class ParseComposeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.services = wiring.parse_compose(COMPOSE)

    def test_list_form_with_value_bare_name_and_nested_default(self) -> None:
        self.assertEqual(
            self.services["platform-ui"].environment,
            {"REDIS_URL", "NEXT_PUBLIC_GIT_SHA", "APP_BASE_URL"},
        )

    def test_build_args(self) -> None:
        self.assertEqual(self.services["platform-ui"].build_args, {"NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_GIT_SHA"})

    def test_separate_services_and_map_form(self) -> None:
        self.assertEqual(self.services["container-worker"].environment, {"WORKER_HTTP_PORT"})
        self.assertEqual(self.services["postgres"].environment, {"POSTGRES_USER"})
        self.assertNotIn("redis-data", self.services)


class CheckTest(unittest.TestCase):
    def setUp(self) -> None:
        self.compose = wiring.parse_compose(COMPOSE)

    def run_check(self, reads: dict[str, dict[str, list[str]]], registry_toml: str) -> list[str]:
        registry, errors = wiring.parse_registry(registry_toml)
        self.assertEqual(errors, [])
        return wiring.check(reads, registry, self.compose, {"NEXT_PUBLIC_GIT_SHA"})

    def test_passes_when_every_read_is_labelled_and_wired(self) -> None:
        reads = {
            "REDIS_URL": {"platform-api": ["a.ts"]},
            "WORKER_HTTP_PORT": {"container-worker": ["b.ts"]},
            "NEXT_PUBLIC_GIT_SHA": {"platform-ui": ["c.tsx"]},
            "NODE_ENV": {"platform-ui": ["d.ts"]},
        }
        registry = """
REDIS_URL = { label = "deploy" }
WORKER_HTTP_PORT = { label = "deploy" }
NEXT_PUBLIC_GIT_SHA = { label = "public" }
NODE_ENV = { label = "ambient", why = "set by Node" }
"""
        self.assertEqual(self.run_check(reads, registry), [])

    def test_unlabelled_var_fails(self) -> None:
        errors = self.run_check({"NEW_FLAG": {"platform-ui": ["x.ts"]}}, "")
        self.assertEqual(len(errors), 1)
        self.assertIn("NEW_FLAG", errors[0])
        self.assertIn("no label", errors[0])

    def test_deploy_var_missing_from_compose_fails(self) -> None:
        errors = self.run_check({"NEW_FLAG": {"platform-api": ["x.ts"]}}, 'NEW_FLAG = { label = "deploy" }')
        self.assertEqual(len(errors), 1)
        self.assertIn("NEW_FLAG", errors[0])
        self.assertIn("`platform-ui`", errors[0])

    def test_deploy_var_must_reach_every_service_that_reads_it(self) -> None:
        errors = self.run_check(
            {"REDIS_URL": {"platform-api": ["a.ts"], "container-worker": ["b.ts"]}},
            'REDIS_URL = { label = "deploy" }',
        )
        self.assertEqual(len(errors), 1)
        self.assertIn("`container-worker`", errors[0])

    def test_services_override(self) -> None:
        errors = self.run_check(
            {"WORKER_HTTP_PORT": {"agent-runtime": ["a.ts"]}},
            'WORKER_HTTP_PORT = { label = "deploy", services = ["container-worker"] }',
        )
        self.assertEqual(errors, [])

    def test_public_var_needs_dockerfile_arg_and_build_arg(self) -> None:
        errors = self.run_check({"APP_BASE_URL": {"platform-ui": ["a.ts"]}}, 'APP_BASE_URL = { label = "public" }')
        self.assertEqual(len(errors), 2)
        self.assertTrue(any("ARG APP_BASE_URL" in error for error in errors))
        self.assertTrue(any("build.args" in error for error in errors))

    def test_stale_entry_fails(self) -> None:
        errors = self.run_check({}, 'GONE = { label = "fixed" }')
        self.assertEqual(len(errors), 1)
        self.assertIn("GONE", errors[0])
        self.assertIn("no code", errors[0])

    def test_unknown_label_is_rejected(self) -> None:
        _, errors = wiring.parse_registry('X = { label = "maybe" }')
        self.assertEqual(len(errors), 1)
        self.assertIn("X", errors[0])

    def test_services_must_be_a_list_of_strings(self) -> None:
        for bad in ('"container-worker"', '["platform-ui", 3]'):
            registry, errors = wiring.parse_registry(f'X = {{ label = "deploy", services = {bad} }}')
            self.assertEqual(len(errors), 1, bad)
            self.assertIn("X", errors[0])
            self.assertIn("services", errors[0])
            self.assertNotIn("X", registry)


class MainTest(unittest.TestCase):
    def test_scans_a_repo_tree(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "packages/platform-ui/src").mkdir(parents=True)
            (root / "packages/platform-ui/node_modules/dep").mkdir(parents=True)
            (root / "packages/platform-ui/src/a.ts").write_text("process.env.REDIS_URL; process.env.NODE_ENV")
            (root / "packages/platform-ui/node_modules/dep/index.js").write_text("process.env.IGNORED")
            (root / "packages/platform-ui/Dockerfile").write_text("ARG NEXT_PUBLIC_GIT_SHA=x\n")
            (root / "docker-compose.prod.yml").write_text(COMPOSE)
            (root / "env-vars.toml").write_text('REDIS_URL = { label = "deploy" }\nNODE_ENV = { label = "ambient" }\n')
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(wiring.main(root), 0)
            (root / "env-vars.toml").write_text('REDIS_URL = { label = "deploy" }\n')
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                self.assertEqual(wiring.main(root), 1)
            self.assertIn("NODE_ENV", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
