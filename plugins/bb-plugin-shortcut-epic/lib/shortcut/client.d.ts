export interface ShortcutWorkflowState {
  id: number | string;
  name?: string;
  type?: string;
  workflow?: { id: number | string; name?: string };
}

export interface ShortcutStoryLink {
  id: number | string;
  verb?: string;
  subject?: { id: number | string };
  object?: { id: number | string };
  subject_story_id?: number | string;
  object_story_id?: number | string;
  subject_id?: number | string;
  object_id?: number | string;
}

export interface ShortcutStory {
  id: number | string;
  name?: string;
  app_url?: string;
  description?: string;
  position?: number | string;
  updated_at?: string;
  blocked?: boolean;
  story_type?: string;
  archived?: boolean;
  story_links?:
    | ShortcutStoryLink[]
    | {
        list_url?: string;
        total_items?: number;
        entities?: ShortcutStoryLink[];
      };
  [key: string]: unknown;
}

export interface ShortcutEpic {
  id: number | string;
  name?: string;
  description?: string;
  app_url?: string;
  archived?: boolean;
  completed?: boolean;
  updated_at?: string;
  owners?: {
    entities?: Array<{ id: string; name?: string }>;
  };
  owner_ids?: string[];
  [key: string]: unknown;
}

export interface ShortcutClientOptions {
  token: string;
  workspace?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  sleeper?: (milliseconds: number) => Promise<void>;
  maxRetries?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export function unwrapEntity(payload: unknown): unknown;
export function unwrapEntities(payload: unknown): unknown[];

export class ShortcutClient {
  constructor(options: ShortcutClientOptions);
  request(
    method: string,
    pathname: string,
    options?: { query?: Record<string, unknown>; body?: unknown },
  ): Promise<unknown>;
  listWorkflowStates(): Promise<ShortcutWorkflowState[]>;
  getEpic(id: number | string): Promise<ShortcutEpic>;
  listEpicStories(epicId: number | string): Promise<ShortcutStory[]>;
  getStory(id: number): Promise<ShortcutStory>;
  listStoryComments(id: number): Promise<Array<{ id: number; author?: unknown; text?: string; created_at?: string }>>;
  createStoryLink(body: {
    subject_story_id: number;
    object_story_id: number;
    verb: "blocks";
  }): Promise<ShortcutStoryLink>;
  storyLinks(story: ShortcutStory): Promise<ShortcutStoryLink[]>;
}
