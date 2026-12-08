# Vally Eval Sample: .NET Vertical Slice Architecture Skill

A Vally eval suite for a Copilot agent skill. The skill holds .NET Vertical Slice Architecture rules. The eval runs a real agent (OpenCode with DeepSeek Flash, through a custom executor) and checks the slice files it writes.

## Structure

```text
skills/vertical-slice-architecture/SKILL.md          Skill under test
evals/vertical-slice-architecture/eval.yaml          Stimuli and graders
executors/opencode-executor.mjs                      Custom executor: runs `opencode run`
.vally.yaml                                          Registers the custom executor
package.json                                         Pinned Vally version and scripts
```

## Requirements

- Node.js 22.15.0 or later
- OpenCode CLI on PATH (`opencode`)
- A DeepSeek API key in the environment variable `DEEPSEEK_API_KEY` (never commit the value)

## Run

```bash
npm install
npm run lint   # validates the eval spec, no model call
npm run eval   # runs the suite with real OpenCode + DeepSeek Flash calls
```

`npm run eval` uses `--require-pass`, so the command fails when any stimulus fails. It writes a JUnit report and the trial workspaces to `artifacts/vertical-slice-architecture`. Each trial's `workspace.patch` shows the files the agent created.

## Notes

- Every trial is a live model call. Nothing is mocked.
- The executor tells the agent the absolute trial directory in the prompt, because `opencode run` ignores the spawn working directory.
- The skill path in `agent_environment.skills` is relative to the eval file.
