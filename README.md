# Ship Story for bb

Ship Story shows which Stories in a [Shortcut](https://shortcut.com) Epic
are ready to start and which are blocked. Follow the arrows from each
prerequisite to the Stories it blocks, or open a card to read the description
and recent comments.

## Install the bb plugin

```sh
bb plugin install git:github.com/andreasmcdermott/bb-ship-story-plugin@main --plugin shortcut-epic
```

Follow the [setup guide](./plugins/bb-plugin-shortcut-epic/README.md#setup)
to connect your Shortcut workspace. To start work from the graph, install
the `ship-story` skill for your agent. Select a ready Story and choose
**Start work in bb** to launch `/ship-story <story-id> --watch` in a new thread.

## Development

The plugin, its Shortcut API client, and the tests live in
[`plugins/bb-plugin-shortcut-epic`](./plugins/bb-plugin-shortcut-epic).

```sh
cd plugins/bb-plugin-shortcut-epic
npm ci
npm test
npm run typecheck
npm run build
```

See the [plugin guide](./plugins/bb-plugin-shortcut-epic/README.md) for local
installation, project configuration, and optional dependency linking.
