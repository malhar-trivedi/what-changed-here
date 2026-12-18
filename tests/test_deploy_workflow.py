"""The GitHub Pages workflow (.github/workflows/deploy.yml), checked as text.

No YAML package is installed, so these tests read the lines of the file: each key line the plan names
must be there, at the right indentation under the right parent. The workflow only installs, builds
and publishes web/; it must not run the pipeline, need data/ or run from a pull request.
"""
import re
from pathlib import Path

import pytest

WORKFLOW = Path(__file__).resolve().parent.parent / ".github" / "workflows" / "deploy.yml"


def workflow_text():
    assert WORKFLOW.is_file(), f"{WORKFLOW} does not exist"
    return WORKFLOW.read_text(encoding="utf-8")


def lines():
    return workflow_text().splitlines()


def code():
    """The text without its comment lines: what the workflow does, not what its header says."""
    return "\n".join(line for line in lines() if not line.lstrip().startswith("#"))


def indent(line):
    return len(line) - len(line.lstrip(" "))


def children(header, within=None):
    """The stripped lines nested under the exact line `header` (a whole line, with its indentation).

    `within` is the list of lines to search (default: the whole file). The children are the lines
    after the header that are indented deeper than it, up to the first line that is not.
    """
    haystack = lines() if within is None else within
    assert header in haystack, f"{header!r} is not a line of {WORKFLOW.name}"
    start = haystack.index(header)
    found = []
    for line in haystack[start + 1:]:
        if line.strip() and indent(line) <= indent(header):
            break
        found.append(line)
    return found


def stripped(block):
    return [line.strip() for line in block if line.strip() and not line.strip().startswith("#")]


# ---- the file ---------------------------------------------------------------------------------

def test_the_workflow_file_exists_and_is_named_deploy_to_github_pages():
    assert "name: Deploy to GitHub Pages" in lines()


def test_every_line_is_indented_with_spaces_and_none_ends_in_whitespace():
    for number, line in enumerate(lines(), start=1):
        assert "\t" not in line, f"line {number} has a tab"
        assert line == line.rstrip(), f"line {number} ends in whitespace"


# ---- triggers ---------------------------------------------------------------------------------

def test_it_runs_on_a_push_to_main_and_on_a_manual_dispatch_only():
    on = stripped(children("on:"))
    assert "push:" in on and "workflow_dispatch:" in on
    triggers = [line.strip() for line in children("on:") if indent(line) == 2]
    assert triggers == ["push:", "workflow_dispatch:"]
    branches = stripped(children("  push:"))
    assert branches in (["branches: [main]"], ["branches:", "- main"])


def test_it_does_not_run_on_a_pull_request():
    text = code()
    assert "pull_request" not in text          # also catches pull_request_target
    assert "github.event_name" not in text


# ---- permissions and concurrency --------------------------------------------------------------

def test_the_top_level_permissions_are_exactly_the_three_pages_needs():
    assert "permissions:" in lines()           # at column 0, so top level
    assert stripped(children("permissions:")) == [
        "contents: read", "pages: write", "id-token: write"]


def test_no_job_asks_for_more_permissions():
    assert not [line for line in lines() if line.strip() == "permissions:" and indent(line) > 0]


def test_the_pages_concurrency_group_never_cancels_a_running_deploy():
    assert stripped(children("concurrency:")) == ["group: pages", "cancel-in-progress: false"]


# ---- the build job ----------------------------------------------------------------------------

def build_steps():
    return stripped(children("  build:"))


def test_the_jobs_are_build_and_deploy():
    jobs = [line.strip() for line in children("jobs:") if indent(line) == 2]
    assert jobs == ["build:", "deploy:"]


def test_the_build_job_runs_on_ubuntu_latest():
    assert "runs-on: ubuntu-latest" in build_steps()


@pytest.mark.parametrize("uses", [
    "actions/checkout@v4",
    "actions/setup-node@v4",
    "actions/configure-pages@v5",
    "actions/upload-pages-artifact@v3",
    "actions/deploy-pages@v4",
])
def test_each_action_is_used_at_the_planned_major_tag(uses):
    assert f"uses: {uses}" in [re.sub(r"^- ", "", line.strip()) for line in lines()]


def test_no_other_action_is_used_and_every_one_is_pinned_to_a_major_tag():
    used = [re.sub(r"^-?\s*uses:\s*", "", line.strip()) for line in lines()
            if re.match(r"^\s*(- )?uses:", line)]
    assert len(used) == 5
    assert all(re.fullmatch(r"actions/[a-z-]+@v\d+", action) for action in used), used


def test_setup_node_uses_node_24_and_caches_npm_on_the_web_lockfile():
    node = stripped(children("      - uses: actions/setup-node@v4"))
    assert node[0] == "with:"
    assert set(node[1:]) == {
        "node-version: 24", "cache: npm", "cache-dependency-path: web/package-lock.json"}


def test_it_installs_with_npm_ci_and_builds_with_npm_run_build_inside_web():
    install = stripped(children("      - run: npm ci"))
    assert install == ["working-directory: web"]
    build = stripped(children("      - run: npm run build"))
    assert "working-directory: web" in build


def test_the_build_gets_the_repository_name_as_its_base_path():
    build = stripped(children("      - run: npm run build"))
    assert "env:" in build
    assert "VITE_BASE: /${{ github.event.repository.name }}/" in build


def test_the_artifact_is_web_dist():
    upload = stripped(children("      - uses: actions/upload-pages-artifact@v3"))
    assert upload == ["with:", "path: web/dist"]


def test_the_build_steps_come_in_the_order_checkout_node_install_build_configure_upload():
    uses_and_runs = [line.strip() for line in children("  build:")
                     if line.strip().startswith("- ")]
    assert uses_and_runs == [
        "- uses: actions/checkout@v4",
        "- uses: actions/setup-node@v4",
        "- run: npm ci",
        "- run: npm run build",
        "- uses: actions/configure-pages@v5",
        "- uses: actions/upload-pages-artifact@v3",
    ]


# ---- the deploy job ---------------------------------------------------------------------------

def test_the_deploy_job_needs_the_build_job():
    assert "needs: build" in stripped(children("  deploy:"))


def test_the_deploy_job_uses_the_github_pages_environment_with_the_page_url():
    environment = stripped(children("    environment:"))
    assert environment == [
        "name: github-pages", "url: ${{ steps.deployment.outputs.page_url }}"]


def test_the_deploy_job_deploys_with_a_step_whose_id_is_deployment():
    steps = stripped(children("    steps:", within=children("  deploy:")))
    assert steps == ["- id: deployment", "uses: actions/deploy-pages@v4"]


# ---- what the workflow must not do ------------------------------------------------------------

def test_it_runs_no_pipeline_and_needs_no_data_directory():
    text = code()
    assert not re.search(r"(^|[\s\"'./])data/", text)
    assert not re.search(r"\bmake\b", text)
    for pipeline in ("python", "pip ", "duckdb", "tippecanoe", "scripts/", "requirements"):
        assert pipeline not in text, pipeline
