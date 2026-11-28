import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import ts from 'typescript';
import { z } from 'zod';
import { textResult } from '../utils/format.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function hasAnimeJsPackage(): boolean {
  try {
    require.resolve('animejs/package.json');
    return true;
  } catch {
    return fs.existsSync(path.join(PROJECT_ROOT, 'node_modules/animejs/package.json'));
  }
}

export function verifyAnimeJsSnippet(code: string, includeDomLib = true): {
  valid: boolean;
  diagnostics: Array<{ line: number; column: number; code: number; message: string }>;
} {
  const virtualFile = path.join(PROJECT_ROOT, '__mcp_verify_snippet__.ts');
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowJs: true,
    lib: includeDomLib ? ['lib.es2023.d.ts', 'lib.dom.d.ts'] : ['lib.es2023.d.ts'],
  };

  const defaultHost = ts.createCompilerHost(options);
  const host: ts.CompilerHost = {
    ...defaultHost,
    fileExists(fileName) {
      if (path.resolve(fileName) === virtualFile) return true;
      return defaultHost.fileExists(fileName);
    },
    readFile(fileName) {
      if (path.resolve(fileName) === virtualFile) return code;
      return defaultHost.readFile(fileName);
    },
    getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile) {
      if (path.resolve(fileName) === virtualFile) {
        return ts.createSourceFile(fileName, code, languageVersion);
      }
      return defaultHost.getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);
    },
  };

  const program = ts.createProgram([virtualFile], options, host);
  const rawDiagnostics = [
    ...program.getSyntacticDiagnostics(program.getSourceFile(virtualFile)),
    ...program.getSemanticDiagnostics(program.getSourceFile(virtualFile)),
  ];

  const diagnostics = rawDiagnostics.map((d) => {
    const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
    if (d.file && d.start !== undefined) {
      const pos = d.file.getLineAndCharacterOfPosition(d.start);
      return {
        line: pos.line + 1,
        column: pos.character + 1,
        code: d.code,
        message: msg,
      };
    }
    return { line: 0, column: 0, code: d.code, message: msg };
  });

  return {
    valid: diagnostics.length === 0 && hasAnimeJsPackage(),
    diagnostics,
  };
}

export function registerVerifyTools(server: McpServer): void {
  server.registerTool(
    'anime_verify_snippet',
    {
      title: 'Type-Check Anime.js v4 Snippet',
      description:
        'Type-check an Anime.js v4 TypeScript or ES module snippet directly against the installed animejs@4.5.0 type declarations using TypeScript strict mode.',
      inputSchema: {
        code: z.string().min(1).describe('TypeScript or JavaScript ESM snippet using animejs'),
        includeDomLib: z.boolean().default(true).describe('Include DOM lib types (HTMLElement, document, SVGElement)'),
      },
    },
    async ({ code, includeDomLib }) => {
      const result = verifyAnimeJsSnippet(code, includeDomLib);
      if (result.valid) {
        return textResult('PASS: Snippet type-checks cleanly against animejs@4.5.0 under TypeScript strict mode.');
      }
      const formatted = result.diagnostics
        .map((d) => `- Line ${d.line}:${d.column} (TS${d.code}): ${d.message}`)
        .join('\n');
      return textResult(`FAIL: Found ${result.diagnostics.length} TypeScript diagnostic(s):\n\n${formatted}`);
    }
  );
}
