import { expect, it, vi } from "vitest";
import { addDependency } from "./dependencies.js";

const spec = { subjectId: 1, objectId: 2, verb: "blocks" };

function clientFor(stories) {
  return {
    getStory: async (id) => stories.find((story) => story.id === id),
    storyLinks: async (story) => story.story_links ?? [],
    listEpicStories: async () => stories,
    createStoryLink: vi.fn(async (body) => ({ id: 10, ...body })),
  };
}

it("reuses a blocking link found on the dependent Story", async () => {
  const link = { id: 10, subject_story_id: 1, object_story_id: 2, verb: "blocks" };
  const client = clientFor([{ id: 1, epic_id: 7 }, { id: 2, epic_id: 7, story_links: [link] }]);
  await expect(addDependency(client, spec)).resolves.toMatchObject({
    unchanged: true,
    link: { id: 10, ...spec },
  });
  expect(client.createStoryLink).not.toHaveBeenCalled();
});

it("requires explicit permission for cross-Epic links and warns about cycles", async () => {
  const client = clientFor([{ id: 1, epic_id: 7 }, { id: 2, epic_id: 8 }]);
  await expect(addDependency(client, spec)).rejects.toMatchObject({ code: "cross_epic_dependency" });
  expect(client.createStoryLink).not.toHaveBeenCalled();
  const result = await addDependency(client, spec, true);
  expect(result.warnings).toHaveLength(1);
  expect(client.createStoryLink).toHaveBeenCalledOnce();
});
