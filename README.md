# animejs-mcp

`animejs-mcp` is a Model Context Protocol server for Anime.js v4 and editable graphic scenes. It runs over stdio.

- Search the Anime.js docs, generate JavaScript snippets, and check snippets against the installed Anime.js types.
- Build and edit layered scenes, preview motion, export SVG or PNG, and save projects as JSON.

## Set up the server

Use Node.js 20 or later.

```sh
gh repo clone lehani1/animejs-mcp
cd animejs-mcp
npm ci
npm run sync-docs
npm run build
```

The sync command downloads the Anime.js documentation and easing catalog. The server reads the resulting files locally, so you can search the docs offline after setup.

For MCP clients that use an `mcpServers` configuration, replace `/absolute/path/to/animejs-mcp` with the path to your checkout.

```json
{
	"mcpServers": {
		"animejs": {
			"command": "node",
			"args": ["/absolute/path/to/animejs-mcp/dist/index.js"]
		}
	}
}
```

Try `docs_search` with `{"query":"timeline"}`. To start a graphic, create a canvas with `design_scene`, add layers with `design_edit`, and render a PNG with `design_preview`.

## Run the tests

After setup, run `npm test` to exercise the animation and design tools over stdio. Rebuild with `npm run build` after changing the source.

The bundled Liberation Sans font is distributed under the [SIL Open Font License](fonts/LICENSE.txt).
