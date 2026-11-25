/**
 * View tools: tools a view registers with its host, for the model to call.
 *
 * This file is the only vendor-specific runtime code in the views. It picks
 * its paths by feature detection alone: it never checks the host's name and
 * never touches `window.openai`.
 *
 * SDK 2.1.0 of `@modelcontextprotocol/ext-apps` mirrors `app.registerTool`
 * to WebMCP itself. When upgrading to it, delete the WebMCP bridge here, or
 * each tool is registered with WebMCP twice.
 */
import type { CallToolResult } from '@modelcontextprotocol/client';
import type { App } from '@modelcontextprotocol/ext-apps';

/** A view tool. It takes no input. */
export type ViewTool = {
  name: string;
  /** Hosts may show the model only the first line, so it must stand alone. */
  description: string;
  /** Written once: both registrations call it. */
  handler: () => Promise<CallToolResult>;
};

/** Disables a view tool everywhere it was registered. */
export type ViewToolHandle = { disable: () => void };

/**
 * Registers `tool` with the host the MCP Apps way (`app.registerTool`), and
 * with WebMCP (`document.modelContext`) where the browser has it. Call it
 * before the view connects (`useMcpView`'s `onAppCreated`): the handshake
 * then declares the tools capability.
 */
export function registerViewTool(app: App, tool: ViewTool): ViewToolHandle {
  const registered = app.registerTool(
    tool.name,
    { description: tool.description },
    () => tool.handler()
  );
  const unregisterWebMcp = registerWithWebMcp(tool);
  return {
    disable: () => {
      registered.disable();
      unregisterWebMcp?.();
    },
  };
}

/**
 * The WebMCP part: `document.modelContext.registerTool(tool, { signal })`.
 * Aborting the signal removes the tool. WebMCP reports most registration
 * failures (such as a duplicate name) by rejecting, and a missing or throwing
 * API is possible too; neither is allowed to affect the MCP Apps
 * registration. Returns how to unregister, or undefined when the browser has
 * no WebMCP or registering threw.
 */
function registerWithWebMcp(tool: ViewTool): (() => void) | undefined {
  const modelContext = (document as { modelContext?: WebMcpModelContext })
    .modelContext;
  if (typeof modelContext?.registerTool !== 'function') return undefined;

  const abort = new AbortController();
  try {
    const registration = modelContext.registerTool(
      {
        name: tool.name,
        description: tool.description,
        inputSchema: { type: 'object', properties: {} },
        execute: async () => toWebMcpResult(await tool.handler()),
      },
      { signal: abort.signal }
    );
    Promise.resolve(registration).catch(() => {});
  } catch {
    return undefined;
  }

  return () => abort.abort();
}

/**
 * WebMCP serialises what `execute` returns for the model and reports failure
 * by rejection, so the handler's MCP result becomes its text, or an Error.
 */
export function toWebMcpResult(result: CallToolResult): string {
  const text = result.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n');
  if (result.isError) throw new Error(text || 'The tool failed.');
  return text;
}

/** The part of WebMCP's `ModelContext` this file uses. */
type WebMcpModelContext = {
  registerTool?: (
    tool: {
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
      execute: (
        input: object,
        options: { signal: AbortSignal }
      ) => Promise<unknown>;
    },
    options?: { signal?: AbortSignal }
  ) => Promise<undefined> | undefined;
};
