import os
import sqlite3
import tempfile
import unittest

from job_auto_apply.release_checks import create_backup, dry_run_plan


class PhaseSixTests(unittest.TestCase):
    def test_dry_run_is_non_destructive(self):
        with tempfile.TemporaryDirectory() as directory:
            source = os.path.join(directory, "source.sqlite3")
            destination = os.path.join(directory, "backup.json")
            plan = dry_run_plan(source, destination)
            self.assertEqual(plan["mode"], "dry_run")
            self.assertFalse(os.path.exists(destination))

    def test_backup_preserves_allowed_rows_and_refuses_overwrite(self):
        with tempfile.TemporaryDirectory() as directory:
            source = os.path.join(directory, "source.sqlite3")
            destination = os.path.join(directory, "backup.json")
            with sqlite3.connect(source) as db:
                db.execute("CREATE TABLE jobs(id INTEGER PRIMARY KEY, job_url TEXT)")
                db.execute("CREATE TABLE customer_credentials(id INTEGER PRIMARY KEY, password TEXT)")
                db.execute("INSERT INTO jobs VALUES(99, 'https://example.test/99')")
                db.execute("INSERT INTO customer_credentials VALUES(1, 'secret')")
            result = create_backup(source, destination)
            self.assertEqual(result["table_counts"], {"jobs": 1})
            with self.assertRaises(FileExistsError):
                create_backup(source, destination)


if __name__ == "__main__":
    unittest.main()
