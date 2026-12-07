import type { ShortcutClient } from "./client.js";

export function addDependency(
  client: ShortcutClient,
  spec: { subjectId: number; objectId: number; verb: "blocks" },
  allowCrossEpic?: boolean,
): Promise<{ link: { subjectId: number; objectId: number }; unchanged?: boolean; warnings: string[] }>;
