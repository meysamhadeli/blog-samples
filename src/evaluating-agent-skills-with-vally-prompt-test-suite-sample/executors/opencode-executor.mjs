// Custom Vally executor that runs a real OpenCode session (`opencode run`)
// against DeepSeek Flash, then maps OpenCode's JSON event stream into a
// Vally trajectory. No mock: every trial is a live model call.
import { spawn } from "node:child_process";
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { computeMetrics } from "@microsoft/vally";

const DEFAULT_MODEL = "deepseek/deepseek-flash";

/** Quote a prompt for the Windows shell (spawn runs through cmd.exe). */
function quoteForShell(text) {
  const flat = text.replace(/\s+/g, " ").trim();
  return `"${flat.replace(/"/g, '\\"')}"`;
}

/** Copy each skill folder into the workspace where OpenCode discovers skills. */
async function installSkills(skills, workDir) {
  const skillsRoot = path.join(workDir, ".opencode", "skills");
  for (const skill of skills ?? []) {
    if (!skill.path) continue;
    const source = path.dirname(skill.path);
    const target = path.join(skillsRoot, skill.name);
    await rm(target, { recursive: true, force: true });
    await mkdir(skillsRoot, { recursive: true });
    await cp(source, target, { recursive: true });
  }
}

/** Kill a process and its children; `shell: true` spawns through cmd.exe on Windows. */
function killTree(pid) {
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  } else {
    process.kill(-pid, "SIGKILL");
  }
}

/** Run `opencode run --format json` and resolve with stdout, stderr, exit code. */
function runOpenCode({ command, cwd, env, timeout }) {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      env,
      shell: true,
      windowsHide: true,
      // Close stdin: opencode run waits on an open stdin pipe otherwise.
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeout);
    child.stdout.on("data", (chunk) => (stdout += chunk.toString("utf8")));
    child.stderr.on("data", (chunk) => (stderr += chunk.toString("utf8")));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code, timedOut });
    });
  });
}

/** Map OpenCode JSON lines into Vally trajectory events and the final text. */
function parseEvents(stdout) {
  const events = [];
  const texts = [];
  let turn = 0;

  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim().startsWith("{")) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    const part = msg.part ?? {};
    const at = new Date(msg.timestamp ?? Date.now());

    switch (msg.type) {
      case "step_start":
        events.push({ type: "turn_start", timestamp: at, turn, data: { turnId: String(turn) } });
        break;

      case "tool_use": {
        const state = part.state ?? {};
        const start = state.time?.start ? new Date(state.time.start) : at;
        const end = state.time?.end ? new Date(state.time.end) : at;
        events.push({
          type: "tool_call",
          timestamp: start,
          turn,
          data: {
            toolName: part.tool,
            toolCallId: part.callID ?? part.id,
            turnId: String(turn),
            arguments: state.input ?? {},
          },
        });
        const ok = state.status === "completed";
        events.push({
          type: "tool_result",
          timestamp: end,
          turn,
          data: {
            toolName: part.tool,
            toolCallId: part.callID ?? part.id,
            success: ok,
            result: ok ? state.output : undefined,
            error: ok ? undefined : { message: String(state.error ?? state.status) },
          },
        });
        break;
      }

      case "text":
        if (part.text) {
          texts.push(part.text);
          events.push({ type: "assistant_message", timestamp: at, turn, data: { content: part.text } });
        }
        break;

      case "step_finish":
        events.push({ type: "turn_end", timestamp: at, turn, data: { turnId: String(turn) } });
        turn += 1;
        break;

      case "error":
        events.push({
          type: "error",
          timestamp: at,
          turn,
          data: { message: msg.error?.data?.message ?? msg.error?.name ?? "opencode error" },
        });
        break;
    }
  }

  return { events, output: texts.join("\n").trim() };
}

export const opencodeExecutor = {
  name: "opencode",
  supportsEnvVars: true,

  validateConfig(config) {
    if (config === undefined || config === null) return;
    if (typeof config !== "object") {
      throw new Error("opencode executor config must be an object, e.g. { model: 'deepseek/deepseek-flash' }");
    }
    if (config.model !== undefined && typeof config.model !== "string") {
      throw new Error("opencode executor config.model must be a string");
    }
  },

  async execute(stimulus, options) {
    if (stimulus.turns?.length) {
      throw new Error("opencode executor example supports single-turn stimuli only");
    }

    const config = options.executorConfig ?? {};
    const model = config.model ?? DEFAULT_MODEL;
    const sessionID = options.sessionID ?? `opencode-${Date.now()}`;
    const startedAt = new Date();

    await installSkills(options.skills, options.workDir);

    // opencode run ignores the spawn cwd, so tell the agent the absolute trial
    // directory where every output file must go (graders read from workDir).
    const scopedPrompt = `Work only inside this absolute directory: ${options.workDir}. Create every file there, never in any other folder.\n\n${stimulus.prompt}`;
    const prompt = quoteForShell(scopedPrompt);
    // --standalone: a private server per run, so the session is bound to workDir
    // and the process exits when the turn ends (the shared background service
    // kept sessions in other directories).
    const command = `opencode run --standalone --model ${model} --auto --format json ${prompt}`;

    const result = await runOpenCode({
      command,
      cwd: options.workDir,
      env: { ...process.env, ...(options.env ?? {}) },
      timeout: options.timeout,
    });

    const { events, output } = parseEvents(result.stdout);

    if (!result.timedOut && result.code !== 0) {
      throw new Error(`opencode exited with code ${result.code}: ${result.stderr.trim() || "no stderr"}`);
    }
    if (result.timedOut) {
      events.push({ type: "error", timestamp: new Date(), data: { message: "opencode timed out" } });
    }

    const completedAt = new Date();
    const metrics = computeMetrics(events);
    metrics.wallTimeMs = completedAt.getTime() - startedAt.getTime();

    return {
      id: sessionID,
      stimulus,
      events,
      metrics,
      output,
      workDir: options.workDir,
      endReason: result.timedOut ? "agent_timeout" : "completed",
      metadata: {
        model,
        skillsLoaded: options.skills?.map((s) => s.name) ?? [],
        startedAt,
        completedAt,
        executor: this.name,
        sessionID,
      },
    };
  },

  async shutdown() {
    // Each trial runs a fresh `opencode run` process; nothing to clean up.
  },
};

export function registerExecutors(registry) {
  registry.register(opencodeExecutor);
}
