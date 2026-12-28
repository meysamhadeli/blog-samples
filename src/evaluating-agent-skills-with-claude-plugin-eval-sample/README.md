# Claude Plugin Eval Sample: .NET Vertical Slice Architecture Skill

A `claude plugin eval` suite for the same .NET Vertical Slice Architecture skill used in the Vally sample. The skill is packaged as a Claude Code plugin. Each case runs a real Claude Code session with the plugin loaded and compares the score with a no-plugin baseline.

## Structure

```text
.claude-plugin/plugin.json                          Plugin manifest
skills/vertical-slice-architecture/SKILL.md         Skill under test
evals/create-product-slice/prompt.md                Case: add a CreateProduct command slice
evals/create-product-slice/graders/*.md             Path, content, layout, and trigger checks
evals/get-product-slice/prompt.md                   Case: add a GetProduct query slice
evals/get-product-slice/graders/*.md                Path, content, layout, and trigger checks
evals/ignores-unrelated-request/prompt.md           Negative case: skill must not fire
evals/ignores-unrelated-request/graders/*.md        Checks the skill was not invoked
```

## Requirements

- Claude Code v2.1.269 or later (`claude --version`)
- Git 2.31 or later
- Claude Code authentication (eval runs are real Claude calls on your account)

No shell tool is needed. The cases only need `Write` to create the slice files, granted with `--allow-tools Write`.

## Run

```bash
claude plugin eval . \
  --trust-plugin \
  --allow-tools Write \
  --no-publish
```

Each case runs three times with the plugin and three times without it, so the suite makes 3 cases × 3 runs × 2 arms = 18 agent runs. Add `-j 4` to run in parallel, or `--max-cost-usd 10` to cap the list-price cost estimate.

The run writes `aggregate-result.json` and `report.html` under `evals/results/<timestamp>/`. Add `evals/results/` to `.gitignore`.

## Notes

- Every run is a live Claude Code session in a temporary home, workspace, and config. Nothing is mocked.
- `skill-fired` uses `tool_used: Skill`. In the two-arm run it is a plugin-fired indicator and is not part of the score, so the baseline arm stays comparable.
- `ignores-unrelated-request` uses `arm: both` and `min: 0` / `max: 0` so the negative check counts in both arms.
- The tightest graders use `target: { source: file, path: ... }` to check file contents with a JavaScript regex.
- The first suite run found that the skill allowed `GetProductById` as a folder name. The skill now says to use the plain action and entity name, and the suite passes.
