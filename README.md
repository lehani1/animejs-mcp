# animejs-mcp

`animejs-mcp` is a Model Context Protocol server for Anime.js v4 and editable graphic scenes. It runs over stdio.

- Search the Anime.js docs, generate JavaScript snippets, and check snippets against the installed Anime.js types.
- Build and edit layered scenes, preview motion, export SVG or PNG, and save projects as JSON.

## Install a release

Use Node.js 20 or later.

Download the `animejs-mcp-v*.tar.gz` asset from [GitHub Releases](https://github.com/lehani1/animejs-mcp/releases). Sign in to GitHub with an account that has access to the repository.

```sh
mkdir animejs-mcp
cd animejs-mcp
gh release download --repo lehani1/animejs-mcp --pattern 'animejs-mcp-v*.tar.gz'
tar -xzf animejs-mcp-v*.tar.gz
npm ci --omit=dev
npm run sync-docs
```

The archive includes the compiled server. The sync command downloads the Anime.js documentation and easing catalog. After setup, the server can search the docs offline.

## Build from source

```sh
gh repo clone lehani1/animejs-mcp
cd animejs-mcp
npm ci
npm run sync-docs
npm run build
```

## Connect an MCP client

For MCP clients that use an `mcpServers` configuration, replace `/absolute/path/to/animejs-mcp` with the path to the extracted release or source checkout.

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

From a source checkout, run `npm test` after building to exercise the animation and design tools over stdio. Rebuild with `npm run build` after changing the source.

## Publish a release

The [Build MCP workflow](.github/workflows/build.yml) builds and tests pull requests, pushes to `main`, and version tags. To publish a release, update the version in `package.json` and `package-lock.json`, then commit and push those changes to `main`. Tag the release commit with the version prefixed by `v` and push the tag.

```sh
git tag v1.0.0
git push origin v1.0.0
```

After the tests pass, GitHub Actions attaches `animejs-mcp-v1.0.0.tar.gz` to the release for that tag.

The bundled Liberation Sans font is distributed under the [SIL Open Font License](fonts/LICENSE.txt).
