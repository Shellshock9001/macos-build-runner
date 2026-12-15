import unittest
from unittest.mock import patch

import plan


class PlannerTests(unittest.TestCase):
    def test_recipe_changes_and_inserted_steps_invalidate(self):
        workflow = """jobs:
  build:
    runs-on: macos-15
    steps:
      - uses: actions/checkout@v4
      - name: Compile
        run: xcodebuild build
"""
        original = plan.recipe(workflow, "build", ["Compile"])
        self.assertNotEqual(original, plan.recipe(workflow.replace("macos-15", "macos-26"), "build", ["Compile"]))
        self.assertNotEqual(original, plan.recipe(workflow.replace("xcodebuild build", "xcodebuild archive"), "build", ["Compile"]))
        inserted = workflow.replace("      - name: Compile", "      - run: generate-code\n      - name: Compile")
        self.assertNotEqual(original, plan.recipe(inserted, "build", ["Compile"]))

    def test_reuse_only_matching_completed_artifacts(self):
        runs = {"workflow_runs": [{"id": 7, "path": ".github/workflows/build.yml", "head_sha": "old"}]}
        artifacts = {"artifacts": [{"name": "app", "expired": False, "size_in_bytes": 1}]}
        jobs = {"jobs": [{"conclusion": "success", "steps": [{"name": "Compile", "conclusion": "success"}]}]}
        def lookup(url):
            return artifacts if url.endswith("artifacts?per_page=100") else jobs if url.endswith("jobs?per_page=100") else runs
        args = ("owner/repo", "new", ".github/workflows/build.yml", "build", ["app"], ["Compile"], ["app"])
        with patch.object(plan, "fingerprint", return_value="same"), patch.object(plan, "api", side_effect=lookup):
            self.assertEqual(plan.find_build(*args)["run_id"], "7")
            self.assertEqual(plan.find_build(*args, force=True)["decision"], "compile")
            artifacts["artifacts"][0]["expired"] = True
            self.assertEqual(plan.find_build(*args)["decision"], "compile")
            artifacts["artifacts"][0]["expired"] = False
            jobs["jobs"][0]["steps"][0]["conclusion"] = "skipped"
            self.assertEqual(plan.find_build(*args)["decision"], "compile")
        with patch.object(plan, "fingerprint", side_effect=lambda ref, *_: ref), patch.object(plan, "api", side_effect=lookup):
            self.assertEqual(plan.find_build(*args)["decision"], "compile")


if __name__ == "__main__":
    unittest.main()
