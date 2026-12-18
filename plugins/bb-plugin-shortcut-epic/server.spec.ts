import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakePluginHost, makePluginAgentConfigurationContext } from "@get-bb/plugin-sdk/testing";
import plugin, { type GraphResponse } from "./server.js";

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Ship Story plugin backend", () => {
  it("loads project config and returns a validated dependency graph", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/epics/84")) {
        return json({
          entity: {
            id: 84,
            started: true,
            completed: true,
            owner_ids: [],
            name: "Second agent workflow",
            app_url: "https://app.shortcut.com/acme/epic/84",
          },
        });
      }
      if (url.pathname.endsWith("/epics/84/stories")) {
        return json({ entities: [] });
      }
      if (url.pathname.endsWith("/epics/42")) {
        return json({
          entity: {
            id: 42,
            started: false,
            completed: false,
            name: "Ship agent workflow",
            app_url: "https://app.shortcut.com/acme/epic/42",
          },
        });
      }
      if (url.pathname.endsWith("/epics/42/stories")) {
        const link = {
          id: 500,
          verb: "blocks",
          subject: { id: 1 },
          object: { id: 2 },
        };
        return json({
          entities: [
            {
              id: 1,
              name: "Foundation",
              app_url: "https://app.shortcut.com/acme/story/1",
              workflow_state: { id: 10 },
              owners: { entities: [{ id: "member-1", name: "Agent owner" }] },
              story_links: { entities: [link] },
              position: 1,
              blocked: false,
              archived: false,
            },
            {
              id: 2,
              name: "Dependent",
              app_url: "https://app.shortcut.com/acme/story/2",
              workflow_state: { id: 11 },
              owners: { entities: [] },
              story_links: { entities: [link] },
              position: 2,
              blocked: true,
              archived: false,
            },
          ],
        });
      }
      if (url.pathname.endsWith("/workflow-states")) {
        return json({
          entities: [
            { id: 10, name: "In Progress", type: "started" },
            { id: 11, name: "Ready", type: "unstarted" },
          ],
        });
      }
      throw new Error(`Unexpected Shortcut request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const project = {
      id: "proj_1",
      kind: "standard" as const,
      name: "Agent project",
      gitRemoteUrl: null,
      createdAt: 1,
      updatedAt: 1,
      sources: [],
    };
    const { bb, harness } = createFakePluginHost({
      pluginId: "shortcut-epic",
      settings: { apiToken: "secret" },
      sdk: {
        projects: {
          get: async () => project,
          fileContent: async () => ({
            content: JSON.stringify({ workspace: "acme", epic_id: 42 }),
            contentEncoding: "utf8" as const,
            mimeType: "application/json",
            sizeBytes: 38,
          }),
        },
      },
    });
    await plugin(bb);

    const result = (await harness.behavior.callRpc("loadGraph", {
      projectId: "proj_1",
    })) as GraphResponse;

    expect(result.project).toEqual({ id: "proj_1", name: "Agent project" });
    expect(result.epic).toMatchObject({ id: 42, name: "Ship agent workflow" });
    expect(result.edges).toEqual([{ source: 1, target: 2 }]);
    expect(result.nodes).toEqual([
      expect.objectContaining({ id: 1, status: "active", isActive: true }),
      expect.objectContaining({ id: 2, status: "blocked", blocked: true }),
    ]);
    expect(result.counts).toMatchObject({ active: 1, blocked: 1 });
    expect(result.configuredEpicId).toBe(42);

    const override = (await harness.behavior.callRpc("loadGraph", {
      projectId: "proj_1",
      epicId: 84,
    })) as GraphResponse;
    expect(override.epic).toMatchObject({ id: 84, name: "Second agent workflow" });
    expect(override.configuredEpicId).toBe(42);
    expect(fetchMock).toHaveBeenCalledTimes(6);

    await harness.lifecycle.dispose();
  });

  it("lists started and unstarted owned Epics while excluding completed and archived Epics", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/member")) {
        return json({ id: "member-1" });
      }
      if (url.pathname.endsWith("/epics")) {
        return json({
          entities: [
            {
              id: 9,
              name: "Zebra launch",
              app_url: "https://app.shortcut.com/acme/epic/9",
              archived: false,
              started: true,
              completed: false,
              owner_ids: ["member-1"],
            },
            {
              id: 7,
              name: "Alpha launch",
              app_url: "https://app.shortcut.com/acme/epic/7",
              archived: false,
              started: true,
              completed: false,
              owner_ids: ["member-1"],
            },
            {
              id: 6,
              name: "Future launch",
              archived: false,
              started: false,
              completed: false,
              owner_ids: ["member-1"],
            },
            {
              id: 5,
              name: "Finished launch",
              archived: false,
              started: true,
              completed: true,
              owner_ids: ["member-1"],
            },
            {
              id: 4,
              name: "Archived launch",
              archived: true,
              started: true,
              completed: false,
              owner_ids: ["member-1"],
            },
            {
              id: 3,
              name: "Someone else's launch",
              archived: false,
              started: true,
              completed: false,
              owner_ids: ["member-2"],
            },
          ],
        });
      }
      throw new Error(`Unexpected Shortcut request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const project = {
      id: "proj_1",
      kind: "standard" as const,
      name: "Agent project",
      gitRemoteUrl: null,
      createdAt: 1,
      updatedAt: 1,
      sources: [],
    };
    const { bb, harness } = createFakePluginHost({
      pluginId: "shortcut-epic",
      settings: { apiToken: "secret" },
      sdk: {
        projects: {
          get: async () => project,
          fileContent: async () => ({
            content: JSON.stringify({ workspace: "acme", epic_id: 42 }),
            contentEncoding: "utf8" as const,
            mimeType: "application/json",
            sizeBytes: 38,
          }),
        },
      },
    });
    await plugin(bb);

    await expect(
      harness.behavior.callRpc("listOwnedEpics", { projectId: "proj_1" }),
    ).resolves.toEqual({
      epics: [
        {
          id: 7,
          name: "Alpha launch",
          started: true,
          url: "https://app.shortcut.com/acme/epic/7",
        },
        {
          id: 6,
          name: "Future launch",
          started: false,
          url: null,
        },
        {
          id: 9,
          name: "Zebra launch",
          started: true,
          url: "https://app.shortcut.com/acme/epic/9",
        },
      ],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await harness.lifecycle.dispose();
  });

  it("reports missing token as a configuration state", async () => {
    vi.stubEnv("SHORTCUT_API_TOKEN", undefined);
    const { bb, harness } = createFakePluginHost({
      pluginId: "shortcut-epic",
    });
    await plugin(bb);
    expect(harness.needsConfigurationMessages).toEqual([
      "Set the Shortcut API token in Extensions → Plugins → Ship Story.",
    ]);
    await harness.lifecycle.dispose();
  });

  it("exposes only dependency linking when enabled and writes a blocks link", async () => {
    const { bb, harness } = createFakePluginHost({
      pluginId: "shortcut-epic",
      settings: { apiToken: "secret" },
      sdk: { projects: {
        get: async () => ({ id: "proj_1", name: "Test", kind: "standard", gitRemoteUrl: null, createdAt: 1, updatedAt: 1, sources: [] }),
        fileContent: async () => ({ content: '{"workspace":"acme"}', contentEncoding: "utf8", mimeType: "application/json", sizeBytes: 20 }),
      } },
    });
    await plugin(bb);
    const context = makePluginAgentConfigurationContext();
    expect((await harness.behavior.resolveAgentConfiguration(context)).tools).toEqual([]);
    await harness.behavior.setSettings({ enableAgentMutations: true });
    expect((await harness.behavior.resolveAgentConfiguration(context)).tools.map(tool => tool.name))
      .toEqual(["ship_story_add_dependency"]);
    const writes: unknown[] = [];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      const path = new URL(input).pathname;
      if (init.method === "POST" && path.endsWith("/story-links")) {
        const body = JSON.parse(String(init.body));
        writes.push(body);
        return json({ entity: { id: 99, ...body } });
      }
      if (init.method === "GET" && path.endsWith("/epics/42/stories")) return json({ entities: [] });
      if (init.method === "GET" && /\/stories\/[12]$/.test(path)) {
        return json({ entity: { id: Number(path.slice(-1)), epic: { id: 42 }, story_links: [] } });
      }
      throw new Error(`Unexpected request: ${init.method} ${path}`);
    });
    await harness.behavior.callAgentTool("ship_story_add_dependency",
      { blockerId: 1, blockedId: 2 }, { projectId: "proj_1", threadId: "thread-1" });
    expect(writes).toEqual([{ subject_story_id: 1, object_story_id: 2, verb: "blocks" }]);
    await harness.lifecycle.dispose();
  });

  it("launches ship-story with watch and read-only Shortcut access", async () => {
    let blocked = false;
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/stories/7") && init?.method === "GET") {
        return json({
          entity: {
            id: 7,
            name: "Ship me",
            description: "Implement the parser.",
            app_url: "https://app.shortcut.com/acme/story/7",
            epic: { id: 42 },
            workflow_state: { id: 11 },
            owners: { entities: [] },
            story_links: { entities: [] },
            blocked,
            archived: false,
          },
        });
      }
      if (url.pathname.endsWith("/stories/7/comments") && init?.method === "GET") {
        return json({ entities: [] });
      }
      if (url.pathname.endsWith("/workflow-states")) {
        return json({
          entities: [
            { id: 11, name: "Ready", type: "unstarted" },
            { id: 10, name: "In Progress", type: "started" },
            { id: 12, name: "Done", type: "done" },
          ],
        });
      }
      throw new Error(`Unexpected Shortcut request: ${init?.method} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const project = {
      id: "proj_1",
      kind: "standard" as const,
      name: "Agent project",
      gitRemoteUrl: null,
      createdAt: 1,
      updatedAt: 1,
      sources: [],
    };
    const spawned: {
      projectId: string;
      title?: string;
      input?: unknown;
      environment?: { type: string };
      providerId?: string;
      model?: string;
      executionInputSources?: Record<string, string>;
    }[] = [];
    const { bb, harness } = createFakePluginHost({
      pluginId: "shortcut-epic",
      settings: { apiToken: "secret-token" },
      sdk: {
        projects: {
          get: async () => project,
          fileContent: async () => ({
            content: JSON.stringify({
              workspace: "acme",
              epic_id: 42,
              states: { ready: 11, started: 10, done: 12 },
            }),
            contentEncoding: "utf8" as const,
            mimeType: "application/json",
            sizeBytes: 100,
          }),
        },
        threads: {
          spawn: async (args) => {
            spawned.push(args as (typeof spawned)[number]);
            return { id: "thread_new" };
          },
        },
      },
    });
    await plugin(bb);

    const started = await harness.behavior.callRpc("startWork", {
      storyId: 7,
      projectId: "proj_1",
      epicId: 42,
      execution: {
        providerId: "claude-code",
        model: "claude-opus-5",
        reasoningLevel: "high",
        serviceTier: "fast",
      },
    });
    expect(started).toMatchObject({ threadId: "thread_new", storyId: 7, title: "Ship me" });
    expect(spawned).toHaveLength(1);
    expect(spawned[0]).toMatchObject({
      projectId: "proj_1",
      environment: { type: "project-default" },
      title: "sc-7: Ship me",
      providerId: "claude-code",
      model: "claude-opus-5",
      reasoningLevel: "high",
      serviceTier: "fast",
      executionInputSources: {
        providerId: "explicit",
        model: "explicit",
        reasoningLevel: "explicit",
        serviceTier: "explicit",
      },
    });
    expect(spawned[0]!.input).toEqual([{
      type: "text", text: "/ship-story 7 --watch",
      mentions: [{
        start: 0, end: "/ship-story".length,
        resource: {
          kind: "command", name: "ship-story", label: "/ship-story", trigger: "/",
          source: "skill", origin: "user", argumentHint: null,
        },
      }],
    }]);
    expect(
      fetchMock.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET"),
    ).toBe(true);

    blocked = true;
    await expect(harness.behavior.callRpc("startWork", {
      storyId: 7, projectId: "proj_1", epicId: 42,
    })).rejects.toThrow(/no longer ready/);
    expect(spawned).toHaveLength(1);
    await harness.lifecycle.dispose();
  });

  it("seeds the execution picker from the bb project defaults", async () => {
    const project = {
      id: "proj_1",
      kind: "standard" as const,
      name: "Agent project",
      gitRemoteUrl: null,
      createdAt: 1,
      updatedAt: 1,
      sources: [],
    };
    const { bb, harness } = createFakePluginHost({
      pluginId: "shortcut-epic",
      settings: { apiToken: "secret-token" },
      sdk: {
        projects: {
          get: async () => project,
          fileContent: async () => ({
            content: JSON.stringify({ workspace: "acme", epic_id: 42 }),
            contentEncoding: "utf8" as const,
            mimeType: "application/json",
            sizeBytes: 100,
          }),
          defaultExecutionOptions: async () => ({
            providerId: "claude-code",
            model: "claude-opus-5",
            reasoningLevel: "high" as const,
            serviceTier: "default" as const,
            permissionMode: "auto" as const,
          }),
        },
      },
    });
    await plugin(bb);

    await expect(
      harness.behavior.callRpc("executionDefaults", { projectId: "proj_1" }),
    ).resolves.toEqual({
      providerId: "claude-code",
      model: "claude-opus-5",
      reasoningLevel: "high",
      serviceTier: "default",
    });

    await harness.lifecycle.dispose();
  });
});
