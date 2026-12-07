import { Buffer } from "node:buffer";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
export const CONFIG_FILENAME = ".shortcut-agent.json";

const projectConfigSchema = z
  .object({
    workspace: z.string().min(1),
    epic_id: z.coerce.number().int().positive().optional(),
  })
  .passthrough();

export type ProjectConfig = z.infer<typeof projectConfigSchema>;

export interface ConfiguredProject {
  project: { id: string; name: string };
  config: ProjectConfig;
  configPath: string;
}

function decodeFile(content: string, encoding: "utf8" | "base64") {
  return encoding === "base64" ? Buffer.from(content, "base64").toString("utf8") : content;
}

function parseProjectConfig(textValue: string, projectName: string, configPath: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(textValue);
  } catch (error) {
    throw new Error(
      `${projectName}/${configPath} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const result = projectConfigSchema.safeParse(parsed);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`)
      .join("; ");
    throw new Error(`${projectName}/${configPath} is not a usable Shortcut config: ${detail}`);
  }
  return result.data;
}

export async function readProjectConfig(
  bb: BbPluginApi,
  project: { id: string; name: string },
): Promise<ConfiguredProject | null> {
  const read = async (configPath: string) => {
    const file = await bb.sdk.projects.fileContent({
      projectId: project.id,
      path: configPath,
    });
    return parseProjectConfig(
      decodeFile(file.content, file.contentEncoding),
      project.name,
      configPath,
    );
  };

  try {
    return {
      project,
      config: await read(CONFIG_FILENAME),
      configPath: CONFIG_FILENAME,
    };
  } catch {
    // A bb project normally points at the repository root. Fall back to a
    // bounded recursive lookup so a monorepo can still contain one CLI scope.
  }

  let matches: string[] = [];
  try {
    const result = await bb.sdk.projects.paths({
      projectId: project.id,
      query: CONFIG_FILENAME,
      limit: "50",
      includeFiles: "true",
      includeDirectories: "false",
    });
    matches = result.paths
      .filter(
        (entry) =>
          entry.kind === "file" &&
          (entry.name === CONFIG_FILENAME || entry.path.endsWith(`/${CONFIG_FILENAME}`)),
      )
      .map((entry) => entry.path);
  } catch {
    return null;
  }

  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw new Error(
      `${project.name} contains multiple ${CONFIG_FILENAME} files. Point bb at the intended repository root.`,
    );
  }
  return { project, config: await read(matches[0]!), configPath: matches[0]! };
}

export async function resolveConfiguredProject(
  bb: BbPluginApi,
  requestedProjectId: string | null | undefined,
  defaultProjectId: string | undefined,
): Promise<ConfiguredProject> {
  const selectedId = requestedProjectId ?? defaultProjectId;
  if (selectedId) {
    const project = await bb.sdk.projects.get({ projectId: selectedId });
    const configured = await readProjectConfig(bb, project);
    if (!configured) {
      throw new Error(
        `${project.name} does not contain ${CONFIG_FILENAME}. Add a config file with the Shortcut workspace slug.`,
      );
    }
    return configured;
  }

  const projects = await bb.sdk.projects.list();
  const configured = (
    await Promise.all(
      projects.map(async (project) => {
        try {
          return await readProjectConfig(bb, project);
        } catch (error) {
          bb.log.warn(
            `could not inspect ${project.name}: ${error instanceof Error ? error.message : String(error)}`,
          );
          return null;
        }
      }),
    )
  ).filter((item): item is ConfiguredProject => item !== null);

  if (configured.length === 1) return configured[0]!;
  if (configured.length === 0) {
    throw new Error(
      `No bb project contains ${CONFIG_FILENAME}. Add a config file with the Shortcut workspace slug to the project.`,
    );
  }
  throw new Error(
    `Multiple bb projects contain ${CONFIG_FILENAME}. Select the default project in Extensions → Plugins → Ship Story.`,
  );
}
