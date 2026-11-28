import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerPrompts } from './prompts.js';
import { registerResources } from './resources.js';
import { SceneStore } from './scene/model.js';
import { registerEditTools } from './scene/edit-tools.js';
import { registerAssetTools } from './scene/assets.js';
import { registerRenderTools } from './scene/render.js';
import { registerProjectTools } from './scene/project.js';
import { registerAdaptersTools } from './tools/adapters.js';
import { registerAnimatableTools } from './tools/animatable.js';
import { registerAnimationTools } from './tools/animation.js';
import { registerDocsTools } from './tools/docs.js';
import { registerDraggableTools } from './tools/draggable.js';
import { registerEasingsTools } from './tools/easings.js';
import { registerEngineTools } from './tools/engine.js';
import { registerLayoutTools } from './tools/layout.js';
import { registerScopeTools } from './tools/scope.js';
import { registerScrollTools } from './tools/scroll.js';
import { registerStaggerTools } from './tools/stagger.js';
import { registerSvgTools } from './tools/svg.js';
import { registerTextTools } from './tools/text.js';
import { registerTimelineTools } from './tools/timeline.js';
import { registerTimerTools } from './tools/timer.js';
import { registerUtilitiesTools } from './tools/utilities.js';
import { registerVerifyTools } from './tools/verify.js';
import { registerWaapiTools } from './tools/waapi.js';

export function createAnimeJsMcpServer(): McpServer {
  const server = new McpServer({
    name: 'animejs-mcp',
    version: '1.0.0',
  });

  registerDocsTools(server);
  registerTimerTools(server);
  registerAnimationTools(server);
  registerTimelineTools(server);
  registerAnimatableTools(server);
  registerDraggableTools(server);
  registerLayoutTools(server);
  registerScopeTools(server);
  registerScrollTools(server);
  registerSvgTools(server);
  registerTextTools(server);
  registerStaggerTools(server);
  registerEasingsTools(server);
  registerWaapiTools(server);
  registerEngineTools(server);
  registerUtilitiesTools(server);
  registerAdaptersTools(server);
  registerVerifyTools(server);
  const scenes = new SceneStore();
  registerEditTools(server, scenes);
  registerAssetTools(server, scenes);
  registerRenderTools(server, scenes);
  registerProjectTools(server, scenes);

  registerResources(server);
  registerPrompts(server);

  return server;
}
