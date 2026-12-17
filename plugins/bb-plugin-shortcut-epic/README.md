# Ship Story

Open **Ship Story** in bb and select a Shortcut Epic. Arrows run from a prerequisite to the Story it blocks. Open a card for the description and recent comments. Completed Stories are hidden until you select **Completed**.

On a ready Story, choose **Start work in bb**, select the execution settings and click **Start work**. The new project thread receives `/ship-story <story-id> --watch`. Install the `ship-story` skill for the agent you select. The plugin checks readiness again when you start. Launching a thread only reads Shortcut.

## Setup

Install Ship Story from GitHub using its bb plugin ID, `shortcut-epic`.

```sh
bb plugin install git:github.com/andreasmcdermott/bb-ship-story-plugin@main --plugin shortcut-epic
```

For local development, run this command from the repository root instead.

```sh
bb plugin install ./plugins/bb-plugin-shortcut-epic
```

Set **Extensions → Plugins → Ship Story → Shortcut API token**, or provide `SHORTCUT_API_TOKEN` to the bb server. In the project checkout, use the existing `.shortcut-agent.json` or create one with the workspace slug and an optional default Epic:

```json
{ "workspace": "acme", "epic_id": 42 }
```

The panel remembers the selected Epic per project. Set **Default bb project** when opening the panel without project context and several projects have this file.

Enable **Allow agents to link dependencies** to give agents `ship_story_add_dependency` when planning work. The blocker is the prerequisite. The tool reuses existing links, checks for cycles inside an Epic, and requires an explicit override for cross-Epic links. Existing installations keep the same plugin ID, settings and browser preferences.

## Development

Run `npm ci`, `npm test`, `npm run typecheck` and `npm run build` in this directory. The build syncs the shared Shortcut client and dependency helpers from the repository. Reload a local path installation with `bb plugin reload shortcut-epic`.
