import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from job_auto_apply.audit import AuditEvent, AuditLog
from job_auto_apply.capabilities import CapabilityRegistry, LegacyCapabilityAdapter
from job_auto_apply.persistence_migration import snapshot_sqlite, write_snapshot
from job_auto_apply.secret_inventory import scan_files


class PhaseThreeTests(unittest.TestCase):
    def test_inventory_returns_names_not_values(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.js"
            path.write_text("process.env.OPENROUTER_API_KEY; const value = 'do-not-copy';", encoding="utf-8")
            result = scan_files([path])
            self.assertEqual(result[0]["name"], "OPENROUTER_API_KEY")
            self.assertTrue(result[0]["secret"])
            self.assertNotIn("do-not-copy", json.dumps(result))

    def test_snapshot_preserves_ids_and_excludes_credentials(self):
        with tempfile.TemporaryDirectory() as directory:
            source = os.path.join(directory, "source.sqlite3")
            with sqlite3.connect(source) as db:
                db.execute("CREATE TABLE jobs(id INTEGER PRIMARY KEY, job_url TEXT)")
                db.execute("CREATE TABLE credentials(id INTEGER PRIMARY KEY, password TEXT)")
                db.execute("INSERT INTO jobs VALUES(42, 'https://example.test/job')")
                db.execute("INSERT INTO credentials VALUES(7, 'secret')")
            snapshot = snapshot_sqlite(source, tables=("jobs", "credentials"))
            self.assertEqual(snapshot["tables"]["jobs"][0]["id"], 42)
            self.assertEqual(snapshot["tables"]["credentials"][0]["password"], "[REDACTED]")
            target = os.path.join(directory, "snapshot.json")
            write_snapshot(snapshot, target)
            with self.assertRaises(FileExistsError):
                write_snapshot(snapshot, target)

    def test_audit_is_append_only_and_redacted(self):
        with tempfile.TemporaryDirectory() as directory:
            log = AuditLog(os.path.join(directory, "audit.jsonl"))
            log.append(AuditEvent("tool.completed", "adk", "ok", data={"api_key": "sk-hidden", "job_id": 42}))
            event = log.read()[0]
            self.assertEqual(event["data"]["api_key"], "[REDACTED]")
            self.assertEqual(event["data"]["job_id"], 42)

    def test_capability_registry_and_adapter(self):
        registry = CapabilityRegistry()
        self.assertEqual(registry.get("browser.submit").requires_approval, True)
        adapter = LegacyCapabilityAdapter(registry.get("browser.observe"), lambda url: {"url": url, "observed": True})
        self.assertTrue(adapter.invoke("https://example.test")["observed"])


if __name__ == "__main__":
    unittest.main()
