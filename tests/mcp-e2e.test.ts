import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function getText(result: Awaited<ReturnType<Client['callTool']>>): string {
  const first = result.content[0];
  if (!first || first.type !== 'text') {
    throw new Error(`Expected text content, got: ${JSON.stringify(result)}`);
  }
  return first.text;
}

function extractJsBlock(markdown: string): string {
  const m = /```js\n([\s\S]*?)\n```/.exec(markdown);
  if (!m?.[1]) {
    throw new Error(`No js code block found in:\n${markdown}`);
  }
  return m[1];
}

async function assertSnippetsPass(client: Client, toolOutputs: Array<{ label: string; output: string }>) {
  for (const { label, output } of toolOutputs) {
    const verify = getText(
      await client.callTool({
        name: 'anime_verify_snippet',
        arguments: { code: extractJsBlock(output) },
      })
    );
    expect(verify, `${label} failed typecheck:\n${verify}`).toContain('PASS:');
  }
}

describe('animejs-mcp end-to-end over stdio', () => {
  let client: Client;
  let transport: StdioClientTransport;

  beforeAll(async () => {
    transport = new StdioClientTransport({
      command: 'node',
      args: [path.join(ROOT, 'dist', 'index.js')],
      cwd: ROOT,
    });
    client = new Client({ name: 'animejs-mcp-test-client', version: '1.0.0' });
    await client.connect(transport);
  }, 15000);

  afterAll(async () => {
    await client?.close();
  });

  it('registers the animation and design tools, resources, templates, and prompts', async () => {
    const tools = await client.listTools();
    const toolNames = tools.tools.map((t) => t.name).sort();
    expect(toolNames).toEqual([
      'anime_animatable',
      'anime_animate',
      'anime_draggable',
      'anime_easing',
      'anime_engine',
      'anime_generate_imports',
      'anime_layout',
      'anime_scope',
      'anime_scroll',
      'anime_stagger',
      'anime_svg',
      'anime_text',
      'anime_threejs_adapter',
      'anime_timeline',
      'anime_timer',
      'anime_utilities',
      'anime_verify_snippet',
      'anime_waapi',
      'design_asset',
      'design_edit',
      'design_export',
      'design_history',
      'design_preview',
      'design_project',
      'design_scene',
      'docs_get',
      'docs_search',
    ]);

    const resources = await client.listResources();
    expect(resources.resources.map((r) => r.uri)).toEqual(
      expect.arrayContaining(['animejs://docs/index', 'animejs://easings', 'animejs://exports'])
    );

    const templates = await client.listResourceTemplates();
    expect(templates.resourceTemplates.map((t) => t.uriTemplate)).toContain('animejs://docs/{+slug}');

    const prompts = await client.listPrompts();
    expect(prompts.prompts.map((p) => p.name)).toEqual(
      expect.arrayContaining(['create-animation', 'migrate-v3-to-v4'])
    );
  });

  it('reads docs index, docs page resource, easings, exports, and both prompts', async () => {
    const indexRes = await client.readResource({ uri: 'animejs://docs/index' });
    expect(indexRes.contents[0]?.text).toContain('Anime.js Documentation Index (419 pages)');

    const pageRes = await client.readResource({ uri: 'animejs://docs/utilities/stagger' });
    expect(pageRes.contents[0]?.text).toContain('stagger()');

    const easingsRes = await client.readResource({ uri: 'animejs://easings' });
    expect(easingsRes.contents[0]?.text).toContain('"Spring"');

    const exportsRes = await client.readResource({ uri: 'animejs://exports' });
    expect(exportsRes.contents[0]?.text).toContain('"animejs/adapters/three"');

    const p1 = await client.getPrompt({
      name: 'create-animation',
      arguments: { goal: 'staggered grid card reveal', framework: 'react' },
    });
    expect(p1.messages[0]?.content).toMatchObject({ type: 'text' });

    const p2 = await client.getPrompt({
      name: 'migrate-v3-to-v4',
      arguments: { code: "anime({ targets: '.box', easing: 'easeOutExpo' });" },
    });
    expect(p2.messages[0]?.content).toMatchObject({ type: 'text' });
  });

  it('searches and retrieves docs and resolves main/subpath/threejs imports', async () => {
    const search = getText(
      await client.callTool({
        name: 'docs_search',
        arguments: { query: 'stagger grid', section: 'utilities', limit: 5 },
      })
    );
    expect(search).toContain('utilities/stagger');

    const page = getText(
      await client.callTool({
        name: 'docs_get',
        arguments: { slug: 'svg/morphto', includeExamples: true },
      })
    );
    expect(page).toContain('morphTo');
    expect(page).toContain('https://animejs.com/documentation/svg/morphto');

    const subpathImports = getText(
      await client.callTool({
        name: 'anime_generate_imports',
        arguments: {
          symbols: ['animate', 'createTimeline', 'stagger', 'threeAdapter', 'getInstances', 'commitChanges'],
          mode: 'subpath',
          framework: 'react',
        },
      })
    );
    expect(subpathImports).toContain("from 'animejs/animation'");
    expect(subpathImports).toContain("from 'animejs/timeline'");
    expect(subpathImports).toContain("from 'animejs/utils'");
    expect(subpathImports).toContain("from 'animejs/adapters/three'");
    expect(subpathImports).toContain('getInstances');
    expect(subpathImports).toContain('commitChanges');

    const mainImports = getText(
      await client.callTool({
        name: 'anime_generate_imports',
        arguments: {
          symbols: ['animate', 'getInstances'],
          mode: 'main',
        },
      })
    );
    expect(mainImports).toContain("import { animate } from 'animejs';");
    expect(mainImports).toContain("import { getInstances } from 'animejs/adapters/three';");
  });

  it('builds timer, animation, timeline, animatable, and typechecks all generated snippets', async () => {
    const timerOut = getText(
      await client.callTool({
        name: 'anime_timer',
        arguments: { duration: 500, delay: 100, loop: 2, loopDelay: 50, playbackRate: 2 },
      })
    );
    expect(timerOut).toContain('"totalDuration": 850');

    const animOut = getText(
      await client.callTool({
        name: 'anime_animate',
        arguments: {
          targets: '.card',
          properties: { x: 250, rotate: '1turn', opacity: [0, 1] },
          duration: 800,
          delay: 'stagger(50)',
          ease: 'cubicBezier(0.25, 0.1, 0.25, 1)',
          modifier: 'utils.round(1)',
        },
      })
    );

    const tlOut = getText(
      await client.callTool({
        name: 'anime_timeline',
        arguments: {
          defaults: { duration: 400, ease: 'outQuad' },
          loop: 1,
          playbackRate: 2,
          steps: [
            { kind: 'label', name: 'intro', position: 0 },
            { kind: 'animation', targets: '.hero', params: { opacity: [0, 1], delay: 'stagger(20)' }, position: 'stagger(50)' },
            { kind: 'animation', targets: '.sub', params: { y: [20, 0] }, position: 'intro+=100' },
            { kind: 'set', targets: '.badge', params: { opacity: 1 }, position: 'intro' },
            { kind: 'call', callbackExpr: '() => {}', position: '<' },
          ],
        },
      })
    );
    expect(tlOut).toContain('"singleIterationDurationMs": 500');
    expect(tlOut).toContain('"estimatedTotalDurationMs": 500');

    const animatableOut = getText(
      await client.callTool({
        name: 'anime_animatable',
        arguments: {
          targets: '.follower',
          properties: { x: 400, y: { duration: 400, unit: 'px', ease: 'outQuad', modifier: 'utils.round(0)' } },
          setterCalls: [{ property: 'x', value: 120 }],
        },
      })
    );

    await assertSnippetsPass(client, [
      { label: 'anime_timer', output: timerOut },
      { label: 'anime_animate', output: animOut },
      { label: 'anime_timeline', output: tlOut },
      { label: 'anime_animatable', output: animatableOut },
    ]);
  });

  it('builds and typechecks all branches of draggable, layout, scope, scroll, svg, and text tools', async () => {
    const outputs: Array<{ label: string; output: string }> = [];

    outputs.push({
      label: 'anime_draggable',
      output: getText(
        await client.callTool({
          name: 'anime_draggable',
          arguments: {
            target: '.knob',
            container: '.track',
            x: { snap: 20, modifier: 'utils.snap(20)' },
            y: false,
            releaseDamping: 12,
          },
        })
      ),
    });

    for (const pattern of ['update-callback', 'record-animate', 'enter-exit', 'swap-parent', 'modal-dialog'] as const) {
      outputs.push({
        label: `anime_layout(${pattern})`,
        output: getText(
          await client.callTool({
            name: 'anime_layout',
            arguments: { root: '#grid', children: '.card', duration: 500, pattern },
          })
        ),
      });
    }

    outputs.push({
      label: 'anime_scope(vanilla)',
      output: getText(
        await client.callTool({
          name: 'anime_scope',
          arguments: {
            root: '.section',
            mediaQueries: { reduceMotion: '(prefers-reduced-motion: reduce)' },
            bodyCode: "animate('.box', { x: 100 });",
          },
        })
      ),
    });

    const reactScopeOut = getText(
      await client.callTool({
        name: 'anime_scope',
        arguments: {
          includeReactEffect: true,
          bodyCode: "animate('.box', { x: 100 });",
        },
      })
    );
    expect(reactScopeOut).toContain('root: rootRef');
    expect(reactScopeOut).toContain('scope.revert()');

    outputs.push({
      label: 'anime_scroll',
      output: getText(
        await client.callTool({
          name: 'anime_scroll',
          arguments: {
            enter: 'bottom top',
            leave: 'top bottom',
            sync: 0.5,
            attachToAnimation: { targets: '.reveal', properties: { opacity: [0, 1], y: [40, 0] } },
          },
        })
      ),
    });

    for (const svgAction of [
      { kind: 'morphTo', fromSelector: '.a', toSelector: '.b', precision: 0.33 },
      { kind: 'createDrawable', selector: '.line', fromDraw: '0 0', toDraw: '0 1', duration: 1200 },
      { kind: 'createMotionPath', moverSelector: '.car', pathSelector: '.path', duration: 2000 },
    ]) {
      outputs.push({
        label: `anime_svg(${svgAction.kind})`,
        output: getText(await client.callTool({ name: 'anime_svg', arguments: { action: svgAction } })),
      });
    }

    outputs.push({
      label: 'anime_text(splitText)',
      output: getText(
        await client.callTool({
          name: 'anime_text',
          arguments: { action: { kind: 'splitText', target: 'h1', words: true, chars: true, animatePart: 'chars' } },
        })
      ),
    });

    outputs.push({
      label: 'anime_text(scrambleText)',
      output: getText(
        await client.callTool({
          name: 'anime_text',
          arguments: {
            action: {
              kind: 'scrambleText',
              target: '.title',
              text: 'Anime.js v4',
              chars: 'uppercase',
              revealRate: 50,
            },
          },
        })
      ),
    });

    await assertSnippetsPass(client, outputs);
  }, 20000);

  it('executes live stagger, easings (with subpath checks), utilities, waapi, engine, threejs adapter, and snippet failure checks', async () => {
    const outputsToVerify: Array<{ label: string; output: string }> = [];

    const staggerOut = getText(
      await client.callTool({
        name: 'anime_stagger',
        arguments: { value: [0, 100], targetCount: 8, grid: [2, 2, 2], from: 'center', ease: 'outQuad' },
      })
    );
    outputsToVerify.push({ label: 'anime_stagger', output: staggerOut });

    const stagger1dOut = getText(
      await client.callTool({
        name: 'anime_stagger',
        arguments: { value: [0, 100], targetCount: 5, from: 'center', ease: 'outQuad' },
      })
    );
    expect(stagger1dOut).toContain('"computedValues": [\n    100,\n    75,\n    0,\n    75,\n    100\n  ]');

    for (const action of [
      { kind: 'cubicBezier', x1: 0.2, y1: 0, x2: 0.4, y2: 1 },
      { kind: 'linear', stops: [0, '0.25 75%', 1] },
      { kind: 'steps', count: 5, fromStart: true },
      { kind: 'irregular', length: 8, randomness: 1 },
      { kind: 'spring', bounce: 0.4, duration: 600, convertToWaapi: true },
    ]) {
      const out = getText(
        await client.callTool({
          name: 'anime_easing',
          arguments: { action, useSubpath: true },
        })
      );
      if (action.kind === 'spring') {
        expect(out).toContain('waapiCssEasing');
        expect(out).toContain('linear(');
      }
      outputsToVerify.push({ label: `anime_easing(${action.kind}, subpath)`, output: out });
    }

    const easeListOut = getText(
      await client.callTool({ name: 'anime_easing', arguments: { action: { kind: 'list' } } })
    );
    expect(easeListOut).toContain('outExpo');

    const chainOut = getText(
      await client.callTool({
        name: 'anime_utilities',
        arguments: {
          action: {
            kind: 'chain',
            steps: [
              { fn: 'clamp', args: [0, 1] },
              { fn: 'round', args: [2] },
            ],
            inputValue: 0.4567,
          },
        },
      })
    );
    expect(chainOut).toContain('"result": 0.46');
    outputsToVerify.push({ label: 'anime_utilities(chain)', output: chainOut });

    const seededOut = getText(
      await client.callTool({
        name: 'anime_utilities',
        arguments: { action: { kind: 'math', fn: 'seededRandom', args: [0, 100, 2], seed: 42 } },
      })
    );
    expect(seededOut).toContain('"result": 60.11');

    const keepTimeOut = getText(
      await client.callTool({
        name: 'anime_utilities',
        arguments: { action: { kind: 'dom', fn: 'keepTime', target: '.box' } },
      })
    );
    outputsToVerify.push({ label: 'anime_utilities(keepTime)', output: keepTimeOut });

    const waapiOut = getText(
      await client.callTool({
        name: 'anime_waapi',
        arguments: {
          targets: '.pill',
          properties: { x: 100 },
          ease: 'outExpo',
          convertEaseExpr: 'spring({ bounce: .4 })',
        },
      })
    );
    expect(waapiOut).toContain('linear(');
    outputsToVerify.push({ label: 'anime_waapi', output: waapiOut });

    const engineOut = getText(
      await client.callTool({
        name: 'anime_engine',
        arguments: { timeUnit: 's', precision: 3, defaults: { duration: 0.6 } },
      })
    );
    outputsToVerify.push({ label: 'anime_engine', output: engineOut });

    await assertSnippetsPass(client, outputsToVerify);

    const threeOut = getText(
      await client.callTool({
        name: 'anime_threejs_adapter',
        arguments: { mode: 'instanced-mesh', targetVar: 'mesh', properties: { y: 40, rotateY: 90 } },
      })
    );
    expect(threeOut).toContain("import { getInstances } from 'animejs/adapters/three';");
    expect(threeOut).toContain('y: 40');

    const badVerify = getText(
      await client.callTool({
        name: 'anime_verify_snippet',
        arguments: { code: "import { animate } from 'animejs';\nanimate(12345, { x: 10 });" },
      })
    );
    expect(badVerify).toContain('FAIL:');
  }, 25000);
});
