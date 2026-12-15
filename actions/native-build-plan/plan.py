"""Resolve a retained build using declared, complete native inputs and build recipe.

The caller owns the input declaration. Never put a bundled resource outside it.
This is a conservative same-repository reuse decision, not a content deployment tool.
"""
import hashlib
import json
import os
import subprocess
from pathlib import PurePosixPath

import yaml


def command(*args):
    return subprocess.check_output(args, text=True, encoding="utf-8").strip()


def api(endpoint):
    return json.loads(command("gh", "api", endpoint))


def paths(values):
    if not isinstance(values, list) or not values or len(set(values)) != len(values):
        raise ValueError("Declare a nonempty unique list of native input paths")
    for value in values:
        if not isinstance(value, str) or not value or PurePosixPath(value).is_absolute() or ".." in PurePosixPath(value).parts or value.startswith("-") or "\\" in value:
            raise ValueError("Invalid native input path")
    return sorted(values)


def recipe(document, job_id, names):
    workflow = yaml.safe_load(document)
    job = workflow["jobs"][job_id]
    indexes = []
    for name in names:
        matches = [i for i, s in enumerate(job["steps"]) if s.get("name") == name or s.get("uses") == name]
        if len(matches) != 1:
            raise ValueError(f"Build step not uniquely resolved: {name}")
        indexes.append(matches[0])
    if not indexes or indexes != sorted(set(indexes)):
        raise ValueError("Declare build steps in their execution order")
    # Include every preceding step, not just the named compiler commands. A
    # newly inserted code-generation or setup step invalidates reuse too.
    selected = [{k: v for k, v in step.items() if k not in {"if", "name", "id"}} for step in job["steps"][:indexes[-1] + 1]]
    return {"runner": job["runs-on"], "workflow_env": workflow.get("env"), "job_env": job.get("env"), "workflow_defaults": workflow.get("defaults"), "job_defaults": job.get("defaults"), "container": job.get("container"), "steps": selected}


def fingerprint(ref, workflow, job_id, roots, steps):
    tree = [(root, command("git", "rev-parse", f"{ref}:{root}")) for root in paths(roots)]
    build_recipe = recipe(command("git", "show", f"{ref}:{workflow}"), job_id, steps)
    return hashlib.sha256(json.dumps([tree, build_recipe], sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def find_build(repo, ref, workflow, job_id, roots, steps, artifacts, force=False):
    if not artifacts or len(set(artifacts)) != len(artifacts):
        raise ValueError("Declare unique required artifact names")
    current = fingerprint(ref, workflow, job_id, roots, steps)
    result = {"decision": "compile", "run_id": "", "fingerprint": current}
    if force:
        return dict(result, reason="Explicit fresh build")
    filename = PurePosixPath(workflow).name
    runs = api(f"repos/{repo}/actions/workflows/{filename}/runs?status=success&per_page=100")["workflow_runs"]
    for run in runs:
        if run.get("path", "").split("@")[0] != workflow:
            continue
        try:
            if fingerprint(run["head_sha"], workflow, job_id, roots, steps) != current:
                continue
        except (subprocess.CalledProcessError, KeyError, ValueError):
            continue
        retained = api(f"repos/{repo}/actions/runs/{run['id']}/artifacts?per_page=100")["artifacts"]
        present = {a["name"] for a in retained if not a["expired"] and a["size_in_bytes"] > 0}
        if set(artifacts) <= present:
            jobs = api(f"repos/{repo}/actions/runs/{run['id']}/jobs?per_page=100")["jobs"]
            # Require actual successful execution, not merely a successful
            # overall workflow or a simulator replay with skipped compilation.
            if any(j["conclusion"] == "success" and set(steps) <= {s["name"] for s in j["steps"] if s["conclusion"] == "success"} for j in jobs):
                return dict(result, decision="reuse", run_id=str(run["id"]), reason="Matching native input tree and build recipe; required artifacts retained")
    return dict(result, reason="No retained matching native build")


if __name__ == "__main__":
    env = os.environ
    result = find_build(env["GITHUB_REPOSITORY"], env.get("GITHUB_SHA", "HEAD"), env["NATIVE_WORKFLOW"], env["NATIVE_JOB"], json.loads(env["NATIVE_ROOTS"]), json.loads(env["NATIVE_STEPS"]), json.loads(env["NATIVE_ARTIFACTS"]), env.get("NATIVE_FORCE") == "true")
    print(json.dumps(result, indent=2))
    if env.get("GITHUB_OUTPUT"):
        with open(env["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            for key in ("decision", "run_id", "fingerprint"):
                output.write(f"{key}={result[key]}\n")
