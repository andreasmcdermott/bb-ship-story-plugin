/** @vitest-environment jsdom */
import { fireEvent, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  loadPluginApp,
  renderSlot,
} from "@get-bb/plugin-sdk/testing/app";
import { layoutGraph } from "./graph.js";
import type { GraphResponse, rpcContract } from "./server.js";

const longStoryTitle =
  "Fix double-escaping in the Emoji-based activity feed rendering for Story updates";

const graph: GraphResponse = {
  project: { id: "proj_1", name: "Agent project" },
  configPath: ".shortcut-agent.json",
  epic: {
    id: 42,
    name: "Ship agent workflow",
    url: "https://app.shortcut.com/acme/epic/42",
  },
  counts: { ready: 1, active: 1, blocked: 0, done: 1, other: 0 },
  nodes: [
    {
      id: 1,
      title: "Foundation",
      url: "https://app.shortcut.com/acme/story/1",
      stateName: "In Progress",
      stateType: "started",
      status: "active",
      isActive: true,
      blocked: false,
      owners: ["Agent owner"],
      position: 1,
      externalBlockedBy: [],
      updatedAt: null,
    },
    {
      id: 2,
      title: longStoryTitle,
      url: "https://app.shortcut.com/acme/story/2",
      stateName: "Ready",
      stateType: "unstarted",
      status: "ready",
      isActive: false,
      blocked: false,
      owners: [],
      position: 2,
      externalBlockedBy: [],
      updatedAt: null,
    },
    {
      id: 3,
      title: "Completed foundation",
      url: "https://app.shortcut.com/acme/story/3",
      stateName: "Done",
      stateType: "done",
      status: "done",
      isActive: false,
      blocked: false,
      owners: ["Agent owner"],
      position: 3,
      externalBlockedBy: [],
      updatedAt: null,
    },
  ],
  edges: [{ source: 1, target: 2 }],
  warnings: [],
  configuredEpicId: 42,
  generatedAt: "2026-08-19T17:00:00.000Z",
};

const storyDetail = {
  id: 2,
  title: longStoryTitle,
  url: "https://app.shortcut.com/acme/story/2",
  description: "Keep the Story details inside bb.",
  stateName: "Ready",
  stateType: "unstarted",
  storyType: "feature",
  blocked: false,
  owners: [],
  updatedAt: "2026-08-19T17:00:00.000Z",
  comments: [
    {
      id: 20,
      author: "Agent owner",
      text: "This is ready to pick up.",
      createdAt: "2026-08-19T16:00:00.000Z",
    },
  ],
};

const executionDefaults = {
  providerId: "claude-code",
  model: "claude-opus-5",
  reasoningLevel: "high",
  serviceTier: "default",
} as const;

function installLocalStorage() {
  const values = new Map<string, string>();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key: string) => values.get(key) ?? null,
      key: (index: number) => [...values.keys()][index] ?? null,
      removeItem: (key: string) => values.delete(key),
      setItem: (key: string, value: string) => values.set(key, String(value)),
    } satisfies Storage,
  });
}

describe("Ship Story nav panel", () => {
  beforeEach(installLocalStorage);

  it("renders graph state and refreshes through RPC", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    expect(app.navPanels).toHaveLength(1);
    expect(app.navPanels[0]).toMatchObject({
      id: "epic-graph",
      title: "Ship Story",
      path: "epic",
    });

    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => ({
            epics: [
              { id: 42, name: "Ship agent workflow", started: false, url: graph.epic.url },
              {
                id: 84,
                name: "Second agent workflow",
                started: true,
                url: "https://app.shortcut.com/acme/epic/84",
              },
            ],
          }),
          loadGraph: () => graph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    await slot.findByText("Ship agent workflow");
    expect(slot.getByText("Foundation")).toBeTruthy();
    const title = slot.getByText(longStoryTitle);
    expect(title.classList.contains("line-clamp-2")).toBe(false);
    expect(title.classList.contains("break-words")).toBe(true);
    expect(slot.queryByText("Completed foundation")).toBeNull();
    fireEvent.click(slot.getByRole("button", { name: "Show completed (1)" }));
    expect(slot.getByText("Completed foundation")).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: "Hide completed" }));
    expect(slot.queryByText("Completed foundation")).toBeNull();
    const graphSvg = slot.getByRole("img", {
      name: "Dependency graph for Ship agent workflow",
    });
    expect(graphSvg.getAttribute("width")).toBe("720");
    expect(slot.getByText("100%")).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: "Zoom out" }));
    expect(graphSvg.getAttribute("width")).toBe("540");
    expect(slot.getByText("75%")).toBeTruthy();

    const scroller = graphSvg.parentElement!;
    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 360 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 180 });
    fireEvent.click(slot.getByRole("button", { name: "Fit" }));
    expect(slot.getByText("43%")).toBeTruthy();

    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "loadGraph",
      input: { projectId: "proj_1", epicId: null },
    });
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "listOwnedEpics",
      input: { projectId: "proj_1" },
    });

    const epicInput = slot.getByRole("spinbutton", { name: "Epic ID" });
    expect((epicInput as HTMLInputElement).value).toBe("42");

    const ownedEpicSelect = slot.getByRole("combobox", { name: "Owned Epic" });
    const groups = ownedEpicSelect.querySelectorAll("optgroup");
    expect(Array.from(groups, (group) => group.label)).toEqual(["Started", "Unstarted"]);
    expect(groups[0]?.textContent).toBe("Second agent workflow (epic-84)");
    expect(groups[1]?.textContent).toBe("Ship agent workflow (epic-42)");
    fireEvent.change(ownedEpicSelect, { target: { value: "84" } });
    expect(slot.inspection.navigateCalls).toContainEqual({
      method: "toPluginPanel",
      path: "epic",
      options: { subPath: "84" },
    });
    expect((epicInput as HTMLInputElement).value).toBe("84");

    fireEvent.change(epicInput, { target: { value: "99" } });
    fireEvent.click(slot.getByRole("button", { name: "Load" }));
    expect(slot.inspection.navigateCalls).toContainEqual({
      method: "toPluginPanel",
      path: "epic",
      options: { subPath: "99" },
    });
    expect(window.localStorage.getItem("shortcut-agent:last-epic:proj_1")).toBe("99");

    fireEvent.click(slot.getByRole("button", { name: "Refresh Epic graph" }));
    await waitFor(() =>
      expect(
        slot.inspection.rpcCalls.filter((call) => call.method === "loadGraph"),
      ).toHaveLength(2),
    );

    slot.lifecycle.unmount();
  });

  it("opens Story details in a modal when the setting is enabled", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        settings: { openStoriesInPlugin: true },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => graph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    await slot.findByText("Ship agent workflow");
    fireEvent.click(
      slot.getByRole("button", {
        name: `View sc-2: ${longStoryTitle} in Ship Story`,
      }),
    );

    await slot.findByText("Keep the Story details inside bb.");
    expect(slot.getByRole("dialog")).toBeTruthy();
    const scrollRegion = slot.getByTestId("story-details-scroll-region");
    expect(scrollRegion.classList.contains("min-h-0")).toBe(true);
    expect(scrollRegion.classList.contains("flex-1")).toBe(true);
    expect(scrollRegion.classList.contains("overflow-y-auto")).toBe(true);
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "loadStory",
      input: { storyId: 2, projectId: "proj_1" },
    });
    const shortcutLink = slot.getByRole("link", { name: "Open in Shortcut" });
    expect(shortcutLink.getAttribute("href")).toBe(
      "https://app.shortcut.com/acme/story/2",
    );

    slot.lifecycle.unmount();
  });

  it("keeps card clicks pointed at Shortcut when the setting is disabled", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        settings: { openStoriesInPlugin: false },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => graph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    await slot.findByText("Ship agent workflow");
    const shortcutLink = slot.getByRole("link", {
      name: `Open sc-2: ${longStoryTitle} in Shortcut`,
    });
    expect(shortcutLink.getAttribute("href")).toBe(
      "https://app.shortcut.com/acme/story/2",
    );
    expect(shortcutLink.getAttribute("target")).toBe("_blank");
    expect(slot.queryByRole("dialog")).toBeNull();

    slot.lifecycle.unmount();
  });

  it("starts a ready Story from the card menu and opens the new thread", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => graph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    await slot.findByText("Ship agent workflow");
    fireEvent.pointerDown(
      slot.getByRole("button", { name: "Actions for sc-2" }),
      { button: 0, pointerType: "mouse" },
    );

    const startItem = await slot.findByRole("menuitem", { name: "Start work in bb" });
    fireEvent.click(startItem);

    await slot.findByTestId("bb-provider-model-picker");
    fireEvent.click(await slot.findByRole("button", { name: "Start work" }));

    await waitFor(() =>
      expect(slot.inspection.rpcCalls).toContainEqual({
        method: "startWork",
        input: {
          storyId: 2,
          projectId: "proj_1",
          epicId: 42,
          execution: executionDefaults,
        },
      }),
    );
    expect(slot.inspection.navigateCalls).toContainEqual({
      method: "toThread",
      threadId: "thread_1",
    });

    slot.lifecycle.unmount();
  });

  it("starts work on the model picked in the dialog and remembers it", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => graph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    await slot.findByText("Ship agent workflow");
    fireEvent.pointerDown(
      slot.getByRole("button", { name: "Actions for sc-2" }),
      { button: 0, pointerType: "mouse" },
    );
    fireEvent.click(await slot.findByRole("menuitem", { name: "Start work in bb" }));

    await slot.findByTestId("bb-provider-model-picker");
    fireEvent.change(slot.getByLabelText("Model"), {
      target: { value: "claude-haiku-4-5-20251001" },
    });
    fireEvent.click(slot.getByRole("button", { name: "Apply execution selection" }));
    fireEvent.click(slot.getByRole("button", { name: "Start work" }));

    const picked = { ...executionDefaults, model: "claude-haiku-4-5-20251001" };
    await waitFor(() =>
      expect(slot.inspection.rpcCalls).toContainEqual({
        method: "startWork",
        input: { storyId: 2, projectId: "proj_1", epicId: 42, execution: picked },
      }),
    );
    expect(
      JSON.parse(window.localStorage.getItem("shortcut-agent:last-execution:proj_1") ?? "null"),
    ).toEqual(picked);

    slot.lifecycle.unmount();
  });

  it("seeds the dialog from the remembered selection without asking for defaults", async () => {
    const remembered = {
      providerId: "codex",
      model: "gpt-5",
      reasoningLevel: "medium",
      serviceTier: "fast",
    } as const;
    window.localStorage.setItem(
      "shortcut-agent:last-execution:proj_1",
      JSON.stringify(remembered),
    );
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => graph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    await slot.findByText("Ship agent workflow");
    fireEvent.pointerDown(
      slot.getByRole("button", { name: "Actions for sc-2" }),
      { button: 0, pointerType: "mouse" },
    );
    fireEvent.click(await slot.findByRole("menuitem", { name: "Start work in bb" }));

    await slot.findByTestId("bb-provider-model-picker");
    expect((slot.getByLabelText("Model") as HTMLInputElement).value).toBe("gpt-5");
    expect(
      slot.inspection.rpcCalls.some((call) => call.method === "executionDefaults"),
    ).toBe(false);

    fireEvent.click(slot.getByRole("button", { name: "Start work" }));
    await waitFor(() =>
      expect(slot.inspection.rpcCalls).toContainEqual({
        method: "startWork",
        input: { storyId: 2, projectId: "proj_1", epicId: 42, execution: remembered },
      }),
    );

    slot.lifecycle.unmount();
  });

  it("does not offer to start Stories that are not ready", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => graph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    await slot.findByText("Ship agent workflow");
    fireEvent.pointerDown(
      slot.getByRole("button", { name: "Actions for sc-1" }),
      { button: 0, pointerType: "mouse" },
    );

    const startItem = await slot.findByRole("menuitem", { name: "Start work in bb" });
    expect(startItem.getAttribute("data-disabled")).not.toBeNull();
    fireEvent.click(startItem);
    expect(
      slot.inspection.rpcCalls.some((call) => call.method === "startWork"),
    ).toBe(false);

    slot.lifecycle.unmount();
  });

  it("restores the last opened Epic for the current bb project", async () => {
    window.localStorage.setItem("shortcut-agent:last-epic:proj_1", "84");
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => graph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    await slot.findByText("Ship agent workflow");
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "loadGraph",
      input: { projectId: "proj_1", epicId: 84 },
    });

    slot.lifecycle.unmount();
  });

  it("keeps manual Epic selection available when owned Epics fail to load", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => {
            throw new Error("Shortcut unavailable");
          },
          loadGraph: () => graph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    await slot.findByText("Could not load owned Epics. Enter an Epic ID manually.");
    expect(slot.getByRole("spinbutton", { name: "Epic ID" })).toBeTruthy();
    expect(slot.getByRole("button", { name: "Load" })).toBeTruthy();

    slot.lifecycle.unmount();
  });

  it("reuses a fresh owned Epic cache without blocking or calling Shortcut again", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const ownedEpics = [
      { id: 42, name: "Ship agent workflow", started: false, url: graph.epic.url },
      {
        id: 84,
        name: "Second agent workflow",
        started: true,
        url: "https://app.shortcut.com/acme/epic/84",
      },
    ];
    let ownedEpicRequests = 0;
    const rpc = {
      listOwnedEpics: () => {
        ownedEpicRequests += 1;
        return { epics: ownedEpics };
      },
      loadGraph: () => graph,
      loadStory: () => storyDetail,
      executionDefaults: () => executionDefaults,
      startWork: () => ({
        threadId: "thread_1",
        storyId: 2,
        title: longStoryTitle,
      }),
    };

    const firstSlot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      { context: { projectId: "proj_1" }, rpc },
    );
    await firstSlot.findByRole("option", {
      name: "Second agent workflow (epic-84)",
    });
    expect(ownedEpicRequests).toBe(1);
    firstSlot.lifecycle.unmount();

    const secondSlot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      { context: { projectId: "proj_1" }, rpc },
    );
    const picker = await secondSlot.findByRole("combobox", { name: "Owned Epic" });
    expect((picker as HTMLSelectElement).disabled).toBe(false);
    expect(
      secondSlot.getByRole("option", { name: "Second agent workflow (epic-84)" }),
    ).toBeTruthy();
    await waitFor(() => expect(ownedEpicRequests).toBe(1));

    secondSlot.lifecycle.unmount();
  });

  it("keeps Epic selection available and focused through a cold graph load", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    let finishLoading!: (value: GraphResponse) => void;
    const pendingGraph = new Promise<GraphResponse>((resolve) => {
      finishLoading = resolve;
    });
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => pendingGraph,
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({
            threadId: "thread_1",
            storyId: 2,
            title: longStoryTitle,
          }),
        },
      },
    );

    const epicInput = slot.getByRole("spinbutton", { name: "Epic ID" });
    epicInput.focus();
    expect((slot.getByRole("button", { name: "Load" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(slot.getByText("Loading Epic graph…")).toBeTruthy();
    expect(slot.queryByText("Loading Ship Story…")).toBeNull();

    expect((slot.getByRole("button", { name: "Zoom in" }) as HTMLButtonElement).disabled).toBe(true);

    finishLoading(graph);
    await slot.findByText("Ship agent workflow");
    expect(slot.getByRole("spinbutton", { name: "Epic ID" })).toBe(epicInput);
    expect(document.activeElement).toBe(epicInput);
    expect((slot.getByRole("button", { name: "Zoom in" }) as HTMLButtonElement).disabled).toBe(false);
    slot.lifecycle.unmount();
  });

  it("renders a cached graph while refreshing it in the background", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    let graphRequests = 0;
    let holdGraphRefresh = false;
    const rpc = {
      listOwnedEpics: () => ({ epics: [] }),
      loadGraph: () => {
        graphRequests += 1;
        return holdGraphRefresh ? new Promise<GraphResponse>(() => {}) : graph;
      },
      loadStory: () => storyDetail,
      executionDefaults: () => executionDefaults,
      startWork: () => ({
        threadId: "thread_1",
        storyId: 2,
        title: longStoryTitle,
      }),
    };

    const firstSlot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      { context: { projectId: "proj_1" }, rpc },
    );
    await firstSlot.findByText("Foundation");
    expect(graphRequests).toBe(1);
    firstSlot.lifecycle.unmount();

    holdGraphRefresh = true;
    const secondSlot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      { context: { projectId: "proj_1" }, rpc },
    );
    expect(secondSlot.getByText("Foundation")).toBeTruthy();
    expect(secondSlot.queryByText("Loading Ship Story…")).toBeNull();
    await waitFor(() => expect(graphRequests).toBe(2));

    secondSlot.lifecycle.unmount();
  });

  it("shows a minimap of Story status and the viewport when the graph overflows", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const blockedNodes: GraphResponse["nodes"] = [
      {
        ...graph.nodes[1]!,
        id: 4,
        title: "Blocked follow-up",
        stateName: "Ready",
        status: "blocked",
        blocked: true,
        position: 4,
      },
      {
        ...graph.nodes[0]!,
        id: 5,
        title: "Active but blocked",
        blocked: true,
        position: 5,
      },
    ];
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => ({
            ...graph,
            nodes: [...graph.nodes, ...blockedNodes],
            edges: [...graph.edges, { source: 1, target: 4 }],
          }),
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({ threadId: "thread_1", storyId: 2, title: longStoryTitle }),
        },
      },
    );

    await slot.findByText("Foundation");
    const graphSvg = slot.getByRole("img", { name: "Dependency graph for Ship agent workflow" });
    const scroller = graphSvg.parentElement!;
    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 2000 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 2000 });
    fireEvent.scroll(scroller);
    expect(slot.queryByRole("img", { name: "Graph minimap" })).toBeNull();
    expect(slot.queryByRole("button", { name: "Show minimap" })).toBeNull();

    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 360 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 180 });
    Object.defineProperty(scroller, "scrollLeft", { configurable: true, value: 100 });
    Object.defineProperty(scroller, "scrollTop", { configurable: true, value: 40 });
    fireEvent.scroll(scroller);

    const minimap = slot.getByRole("img", { name: "Graph minimap" });
    const dotClasses = new Map(
      Array.from(minimap.querySelectorAll("circle"), (dot) => [
        dot.getAttribute("data-story-id"),
        dot.getAttribute("class") ?? "",
      ]),
    );
    expect(dotClasses.size).toBe(4);
    expect(dotClasses.get("1")).toContain("fill-primary");
    expect(dotClasses.get("2")).toContain("fill-success");
    expect(dotClasses.get("4")).toContain("fill-destructive");
    expect(dotClasses.get("5")).toContain("fill-primary");
    expect(dotClasses.get("5")).toContain("stroke-destructive");
    expect(minimap.querySelectorAll("line")).toHaveLength(2);

    const layout = layoutGraph(
      [graph.nodes[0]!, graph.nodes[1]!, ...blockedNodes],
      [...graph.edges, { source: 1, target: 4 }],
    );
    const minimapWidth = Number(minimap.getAttribute("width"));
    const minimapHeight = Number(minimap.getAttribute("height"));
    const viewport = minimap.querySelector("rect")!;
    expect(Number(viewport.getAttribute("x")) / minimapWidth).toBeCloseTo(100 / layout.width, 2);
    expect(Number(viewport.getAttribute("y")) / minimapHeight).toBeCloseTo(40 / layout.height, 2);
    expect(Number(viewport.getAttribute("width")) / minimapWidth).toBeCloseTo(360 / layout.width, 2);
    expect(Number(viewport.getAttribute("height")) / minimapHeight).toBeCloseTo(180 / layout.height, 2);

    fireEvent.click(slot.getByRole("button", { name: "Show completed (1)" }));
    expect(slot.getByRole("img", { name: "Graph minimap" }).querySelectorAll("circle")).toHaveLength(5);

    fireEvent.click(slot.getByRole("button", { name: "Hide minimap" }));
    expect(slot.queryByRole("img", { name: "Graph minimap" })).toBeNull();
    expect(window.localStorage.getItem("shortcut-agent:minimap-hidden")).toBe("true");
    fireEvent.click(slot.getByRole("button", { name: "Show minimap" }));
    expect(slot.getByRole("img", { name: "Graph minimap" })).toBeTruthy();
    expect(window.localStorage.getItem("shortcut-agent:minimap-hidden")).toBeNull();

    slot.lifecycle.unmount();
  });

  it("keeps minimap dots separate and columns readable for a tall Epic", async () => {
    const app = await loadPluginApp(() => import("./app.js"));
    type PanelProps = ComponentProps<(typeof app.navPanels)[number]["component"]>;
    const nodes: GraphResponse["nodes"] = Array.from({ length: 60 }, (_, index) => ({
      ...graph.nodes[1]!,
      id: 100 + index,
      title: `Story ${index}`,
      position: index,
    }));
    const slot = renderSlot<PanelProps, typeof rpcContract>(
      app.navPanels[0]!,
      { subPath: "" },
      {
        context: { projectId: "proj_1" },
        rpc: {
          listOwnedEpics: () => ({ epics: [] }),
          loadGraph: () => ({
            ...graph,
            counts: { ready: 60, active: 0, blocked: 0, done: 0, other: 0 },
            nodes,
            edges: [],
          }),
          loadStory: () => storyDetail,
          executionDefaults: () => executionDefaults,
          startWork: () => ({ threadId: "thread_1", storyId: 100, title: "Story 0" }),
        },
      },
    );

    await slot.findByText("Story 0");
    const graphSvg = slot.getByRole("img", { name: "Dependency graph for Ship agent workflow" });
    const scroller = graphSvg.parentElement!;
    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 1200 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 800 });
    fireEvent.scroll(scroller);

    const minimap = slot.getByRole("img", { name: "Graph minimap" });
    expect(slot.getByText("60 Stories")).toBeTruthy();
    expect(Number(minimap.getAttribute("width"))).toBeGreaterThanOrEqual(120);
    expect(Number(minimap.getAttribute("height"))).toBeLessThanOrEqual(320);
    const dots = Array.from(minimap.querySelectorAll("circle"));
    const radius = Number(dots[0]!.getAttribute("r"));
    const pitch = Number(dots[1]!.getAttribute("cy")) - Number(dots[0]!.getAttribute("cy"));
    expect(radius * 2).toBeLessThan(pitch);

    slot.lifecycle.unmount();
  });
});
