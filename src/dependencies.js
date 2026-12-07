import { assertNoCycle, linkEndpoints, storyEpicId } from "./domain.js";
import { conflictError } from "./errors.js";

export async function dependencyStories(client, spec, allowCrossEpic) {
  const [subject, object] = await Promise.all([
    client.getStory(spec.subjectId),
    client.getStory(spec.objectId),
  ]);
  const subjectEpic = storyEpicId(subject);
  const objectEpic = storyEpicId(object);
  const crossEpic = subjectEpic !== objectEpic;
  if (crossEpic && !allowCrossEpic) {
    throw conflictError(
      "cross_epic_dependency",
      "Cross-Epic dependencies require explicit permission (--allow-cross-epic)",
      { subject_epic_id: subjectEpic, object_epic_id: objectEpic },
    );
  }
  return { subject, object, subjectEpic, crossEpic };
}

export async function addDependency(client, spec, allowCrossEpic = false) {
  const { subject, object, subjectEpic, crossEpic } = await dependencyStories(client, spec, allowCrossEpic);
  const existingLinks = [
    ...(await client.storyLinks(subject)),
    ...(await client.storyLinks(object)),
  ]
    .map(linkEndpoints)
    .filter(
      (link) =>
        link.subjectId === spec.subjectId &&
        link.objectId === spec.objectId &&
        link.verb === spec.verb,
    );
  if (existingLinks.length) {
    return {
      ok: true,
      command: "dep add",
      link: existingLinks[0],
      unchanged: true,
      warnings: crossEpic
        ? ["Cross-Epic graph cycle safety could not be proven"]
        : [],
    };
  }
  if (spec.verb === "blocks" && !crossEpic) {
    const stories = await client.listEpicStories(subjectEpic);
    await Promise.all(
      stories.map(async (story) => {
        const nested = story.story_links;
        if (
          nested?.list_url &&
          Number(nested.total_items) > (nested.entities?.length ?? 0)
        ) {
          story.story_links = { entities: await client.storyLinks(story) };
        }
      }),
    );
    assertNoCycle(stories, spec.subjectId, spec.objectId);
  }
  const link = await client.createStoryLink({
    subject_story_id: spec.subjectId,
    object_story_id: spec.objectId,
    verb: spec.verb,
  });
  return {
    ok: true,
    command: "dep add",
    link: linkEndpoints(link),
    warnings: crossEpic
      ? ["Cross-Epic graph cycle safety could not be proven"]
      : [],
  };
}
