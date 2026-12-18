import { addDependency } from "./lib/shortcut/dependencies.js";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  ShortcutClient,
  unwrapEntities,
  unwrapEntity,
} from "./lib/shortcut/client.js";
import {
  classifyStories,
  isReady,
  storyEpicId,
  stateIndex,
  storyState,
  summarizeStory,
} from "./lib/shortcut/domain.js";
import type { GraphEdge, GraphNode, NodeStatus } from "./graph.js";
import {
  CONFIG_FILENAME,
  resolveConfiguredProject,
} from "./shortcut-service.js";

const nodeStatusSchema = z.enum(["ready", "active", "blocked", "done", "other"]);

const graphNodeSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  url: z.string().nullable(),
  stateName: z.string(),
  stateType: z.string(),
  status: nodeStatusSchema,
  isActive: z.boolean(),
  blocked: z.boolean(),
  owners: z.array(z.string()),
  position: z.number().nullable(),
  externalBlockedBy: z.array(z.number().int()),
  updatedAt: z.string().nullable(),
});

const graphEdgeSchema = z.object({
  source: z.number().int(),
  target: z.number().int(),
});

const graphResponseSchema = z.object({
  project: z.object({ id: z.string(), name: z.string() }),
  configPath: z.string(),
  epic: z.object({
    id: z.number().int(),
    name: z.string(),
    url: z.string().nullable(),
  }),
  counts: z.object({
    ready: z.number().int(),
    active: z.number().int(),
    blocked: z.number().int(),
    done: z.number().int(),
    other: z.number().int(),
  }),
  nodes: z.array(graphNodeSchema),
  edges: z.array(graphEdgeSchema),
  warnings: z.array(z.string()),
  configuredEpicId: z.number().int().nullable(),
  generatedAt: z.string(),
});

export type GraphResponse = z.infer<typeof graphResponseSchema>;

const storyDetailSchema = z
  .object({
    id: z.number().int().positive(),
    title: z.string(),
    url: z.string().nullable(),
    description: z.string(),
    stateName: z.string(),
    stateType: z.string(),
    storyType: z.string().nullable(),
    blocked: z.boolean(),
    owners: z.array(z.string()),
    updatedAt: z.string().nullable(),
    comments: z.array(
      z
        .object({
          id: z.number().int(),
          author: z.string().nullable(),
          text: z.string(),
          createdAt: z.string().nullable(),
        })
        .strict(),
    ),
  })
  .strict();

export type StoryDetail = z.infer<typeof storyDetailSchema>;

const ownedEpicSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string(),
    started: z.boolean(),
    url: z.string().nullable(),
  })
  .strict();

const ownedEpicsResponseSchema = z
  .object({
    epics: z.array(ownedEpicSchema),
  })
  .strict();

export type OwnedEpic = z.infer<typeof ownedEpicSchema>;

const executionSelectionSchema = z
  .object({
    providerId: z.string().min(1),
    model: z.string().min(1),
    reasoningLevel: z.string().min(1),
    serviceTier: z.string().min(1).optional(),
  })
  .strict();

export type ExecutionSelection = z.infer<typeof executionSelectionSchema>;

export const rpcContract = defineRpcContract({
  listOwnedEpics: {
    input: z.object({ projectId: z.string().nullable() }).strict(),
    output: ownedEpicsResponseSchema,
  },
  loadGraph: {
    input: z
      .object({
        projectId: z.string().nullable(),
        epicId: z.number().int().positive().nullable().optional(),
      })
      .strict(),
    output: graphResponseSchema,
  },
  loadStory: {
    input: z
      .object({
        storyId: z.number().int().positive(),
        projectId: z.string().nullable(),
      })
      .strict(),
    output: storyDetailSchema,
  },
  executionDefaults: {
    input: z.object({ projectId: z.string().nullable() }).strict(),
    output: executionSelectionSchema.nullable(),
  },
  startWork: {
    input: z
      .object({
        storyId: z.number().int().positive(),
        projectId: z.string().nullable(),
        epicId: z.number().int().positive().nullable().optional(),
        execution: executionSelectionSchema.nullable().optional(),
      })
      .strict(),
    output: z
      .object({
        threadId: z.string().min(1),
        storyId: z.number().int().positive(),
        title: z.string(),
      })
      .strict(),
  },
});

function commentAuthorName(author: unknown) {
  if (typeof author === "string" && author.trim()) return author;
  if (!author || typeof author !== "object") return null;
  const candidate = author as Record<string, unknown>;
  for (const key of ["name", "mention_name", "username", "email"]) {
    if (typeof candidate[key] === "string" && candidate[key].trim()) {
      return candidate[key];
    }
  }
  return null;
}

function spawnExecutionArgs(execution: ExecutionSelection) {
  // bb drops a requested provider or model that carries no provenance and
  // re-derives it from the project defaults, so every field needs a source.
  return {
    providerId: execution.providerId,
    model: execution.model,
    reasoningLevel: execution.reasoningLevel,
    ...(execution.serviceTier ? { serviceTier: execution.serviceTier } : {}),
    executionInputSources: {
      providerId: "explicit",
      model: "explicit",
      reasoningLevel: "explicit",
      ...(execution.serviceTier ? { serviceTier: "explicit" as const } : {}),
    },
  } as const;
}

function statusByStoryId(
  stories: Parameters<typeof classifyStories>[0],
  states: Parameters<typeof classifyStories>[1],
) {
  const groups = classifyStories(stories, states);
  const statuses = new Map<number, NodeStatus>();
  for (const status of ["ready", "active", "blocked", "done", "other"] as const) {
    for (const story of groups[status]) statuses.set(Number(story.id), status);
  }
  return { groups, statuses };
}

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    apiToken: {
      type: "string",
      label: "Shortcut API token",
      description: "A Shortcut v4 read/write token. Stored as a bb secret and never sent to agents, the frontend, shell, or environment.",
      secret: true,
    },
    project: {
      type: "project",
      label: "Default bb project",
      description:
        "Optional. Used when the panel or dependency tool has no project context, or when several projects have Shortcut config.",
    },
    enableAgentMutations: {
      type: "boolean",
      label: "Allow agents to link dependencies",
      description:
        "Let agents record blocking relationships between Stories when planning work.",
      default: false,
    },
    openStoriesInPlugin: {
      type: "boolean",
      label: "Open Stories in Ship Story",
      description:
        "When on, clicking a Story card opens its details in the current view. When off, cards open the Shortcut website. The card menu always includes Open in Shortcut.",
      default: true,
    },
  });

  const initial = await settings.get();
  if (!initial.apiToken && !process.env.SHORTCUT_API_TOKEN) {
    bb.status.needsConfiguration(
      "Set the Shortcut API token in Extensions → Plugins → Ship Story.",
    );
  }

  async function connection(projectId: string | null, signal?: AbortSignal) {
    const current = await settings.get();
    const token = current.apiToken ?? process.env.SHORTCUT_API_TOKEN;
    if (!token) throw new Error("Set the Shortcut API token in Extensions → Plugins → Ship Story.");
    const configured = await resolveConfiguredProject(bb, projectId, current.project);
    const client = new ShortcutClient({
      token,
      workspace: configured.config.workspace,
      baseUrl: process.env.SHORTCUT_API_URL,
      signal,
    });
    return { configured, client };
  }

  let allowDependencies = initial.enableAgentMutations;
  settings.onChange((next) => { allowDependencies = next.enableAgentMutations; });
  bb.agents.configure(() => ({ tools: allowDependencies ? ["ship_story_add_dependency"] : [], skills: [] }));
  bb.agents.registerTool({
    name: "ship_story_add_dependency",
    description: "Record that one Shortcut Story must finish before another can start.",
    instructions: "When planning or splitting work into Shortcut Stories, link genuine prerequisites. Use the prerequisite as blockerId and the dependent Story as blockedId. Leave independent Stories unlinked.",
    parameters: z.object({
      blockerId: z.number().int().positive(),
      blockedId: z.number().int().positive(),
      allowCrossEpic: z.boolean().optional(),
    }).strict(),
    presentation: { label: { pending: "Adding Story dependency", completed: "Added Story dependency" } },
    async execute({ blockerId, blockedId, allowCrossEpic }, context) {
      if (!(await settings.get()).enableAgentMutations) throw new Error("Dependency linking is disabled.");
      const { client } = await connection(context.projectId, context.signal);
      const result = await addDependency(client, { subjectId: blockerId, objectId: blockedId, verb: "blocks" }, allowCrossEpic);
      return JSON.stringify({ link: result.link, unchanged: result.unchanged ?? false, warnings: result.warnings });
    },
  });

  bb.rpc.register(rpcContract, {
    async listOwnedEpics({ projectId }) {
      const { client } = await connection(projectId);
      const [identityPayload, epicsPayload] = await Promise.all([
        client.request("GET", "/api/v3/member"),
        client.request("GET", "/api/v3/epics", {
          query: { includes_description: false },
        }),
      ]);
      const identity = unwrapEntity(identityPayload) as { id?: unknown };
      const epics = unwrapEntities(epicsPayload) as Array<{
        id: number | string;
        name?: string;
        app_url?: string;
        archived?: boolean;
        started?: boolean;
        completed?: boolean;
        owner_ids?: Array<number | string>;
        owners?: { entities?: Array<{ id: number | string }> };
      }>;
      const memberId = String(identity?.id ?? "");
      if (!memberId) {
        throw new Error("Shortcut did not identify the current member.");
      }

      const owned = epics
        .filter((epic) => {
          const ownerIds = epic.owner_ids ?? [];
          const owners = epic.owners?.entities ?? [];
          return (
            !epic.archived &&
            !epic.completed &&
            (ownerIds.some((ownerId) => String(ownerId) === memberId) ||
              owners.some((owner) => String(owner.id) === memberId))
          );
        })
        .map((epic) => ({
          id: Number(epic.id),
          name: epic.name ?? `Epic ${epic.id}`,
          started: epic.started === true,
          url: epic.app_url ?? null,
        }))
        .filter((epic) => Number.isSafeInteger(epic.id) && epic.id > 0)
        .sort((left, right) =>
          left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
        );

      return { epics: owned };
    },
    async loadGraph({ projectId, epicId }) {
      const { configured, client } = await connection(projectId);
      const selectedEpicId = epicId ?? configured.config.epic_id;
      if (!selectedEpicId) {
        throw new Error(
          "No Epic is selected. Enter an Epic ID in the panel or add epic_id to .shortcut-agent.json.",
        );
      }
      const [epic, stories, workflowStates] = await Promise.all([
        client.getEpic(selectedEpicId),
        client.listEpicStories(selectedEpicId),
        client.listWorkflowStates(),
      ]);

      await Promise.all(
        stories.map(async (story) => {
          const nested = story.story_links;
          if (
            nested &&
            !Array.isArray(nested) &&
            nested.list_url &&
            Number(nested.total_items) > (nested.entities?.length ?? 0)
          ) {
            story.story_links = { entities: await client.storyLinks(story) };
          }
        }),
      );

      const index = stateIndex(workflowStates);
      const { groups, statuses } = statusByStoryId(stories, index);
      const storyIds = new Set(stories.map((story) => Number(story.id)));
      const nodes: GraphNode[] = stories.map((story) => {
        const summary = summarizeStory(story, index);
        const state = storyState(story, index);
        const numericPosition = Number(summary.position);
        return {
          id: Number(summary.id),
          title: summary.title ?? `Story ${summary.id}`,
          url: summary.app_url ?? null,
          stateName: summary.state.name ?? summary.state.type ?? "Unknown",
          stateType: summary.state.type ?? "unknown",
          status: statuses.get(Number(summary.id)) ?? "other",
          isActive: state.type === "started",
          blocked: summary.blocked,
          owners: summary.owners.map((owner) => owner.name ?? String(owner.id)),
          position: Number.isFinite(numericPosition) ? numericPosition : null,
          externalBlockedBy: summary.blocked_by.filter((id) => !storyIds.has(id)),
          updatedAt: summary.updated_at ?? null,
        };
      });

      const edgeKeys = new Set<string>();
      const edges: GraphEdge[] = [];
      for (const node of nodes) {
        const summary = summarizeStory(
          stories.find((story) => Number(story.id) === node.id)!,
          index,
        );
        for (const target of summary.blocks) {
          if (!storyIds.has(target)) continue;
          const key = `${node.id}:${target}`;
          if (edgeKeys.has(key)) continue;
          edgeKeys.add(key);
          edges.push({ source: node.id, target });
        }
      }

      const warnings: string[] = [];
      if (configured.configPath !== CONFIG_FILENAME) {
        warnings.push(`Using nested config ${configured.configPath}.`);
      }
      const externalCount = nodes.reduce(
        (total, node) => total + node.externalBlockedBy.length,
        0,
      );
      if (externalCount > 0) {
        warnings.push(
          `${externalCount} blocking ${externalCount === 1 ? "edge points" : "edges point"} outside this Epic.`,
        );
      }

      return {
        project: configured.project,
        configPath: configured.configPath,
        epic: {
          id: Number(epic.id),
          name: epic.name ?? `Epic ${epic.id}`,
          url: epic.app_url ?? null,
        },
        counts: {
          ready: groups.ready.length,
          active: groups.active.length,
          blocked: groups.blocked.length,
          done: groups.done.length,
          other: groups.other.length,
        },
        nodes,
        edges,
        warnings,
        configuredEpicId: configured.config.epic_id ?? null,
        generatedAt: new Date().toISOString(),
      };
    },

    async loadStory({ storyId, projectId }) {
      const { client } = await connection(projectId);
      const [raw, states, comments] = await Promise.all([
        client.getStory(storyId), client.listWorkflowStates(), client.listStoryComments(storyId),
      ]);
      const story = summarizeStory(raw, stateIndex(states));
      return {
        id: story.id,
        title: story.title ?? `Story ${story.id}`,
        url: story.app_url ?? null,
        description: raw.description ?? "",
        stateName: story.state?.name ?? story.state?.type ?? "Unknown",
        stateType: story.state?.type ?? "unknown",
        storyType: raw.story_type ?? null,
        blocked: story.blocked ?? false,
        owners: (story.owners ?? []).map((owner) => owner.name ?? String(owner.id)),
        updatedAt: story.updated_at ?? null,
        comments: comments.slice(-10).map((comment) => ({
          id: comment.id,
          author: commentAuthorName(comment.author),
          text: comment.text ?? "",
          createdAt: comment.created_at ?? null,
        })),
      };
    },

    async executionDefaults({ projectId }) {
      const current = await settings.get();
      const configured = await resolveConfiguredProject(bb, projectId, current.project);
      const defaults = await bb.sdk.projects.defaultExecutionOptions({
        projectId: configured.project.id,
      });
      if (!defaults) return null;
      const parsed = executionSelectionSchema.safeParse({
        providerId: defaults.providerId,
        model: defaults.model,
        reasoningLevel: defaults.reasoningLevel,
        serviceTier: defaults.serviceTier,
      });
      return parsed.success ? parsed.data : null;
    },

    async startWork({ storyId, projectId, epicId, execution }) {
      const { configured, client } = await connection(projectId);
      const [story, states] = await Promise.all([client.getStory(storyId), client.listWorkflowStates()]);
      const selectedEpic = epicId ?? configured.config.epic_id;
      if (selectedEpic && storyEpicId(story) !== selectedEpic) {
        throw new Error(`Story ${storyId} is outside the selected Epic.`);
      }
      if (!isReady(story, stateIndex(states))) throw new Error(`Story ${storyId} is no longer ready to start.`);
      const title = story.name ?? `Story ${storyId}`;

      const command = "/ship-story";
      const thread = await bb.sdk.threads.spawn({
        projectId: configured.project.id,
        environment: { type: "project-default" },
        title: `sc-${storyId}: ${title}`,
        ...(execution ? spawnExecutionArgs(execution) : {}),
        input: [{
          type: "text",
          text: `${command} ${storyId} --watch`,
          mentions: [{
            start: 0,
            end: command.length,
            resource: {
              kind: "command", trigger: "/", name: "ship-story", label: command,
              origin: "user", source: "skill", argumentHint: null,
            },
          }],
        }],
      });

      return { threadId: thread.id, storyId, title };
    },
  });
}
