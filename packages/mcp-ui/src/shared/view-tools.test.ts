import type { App } from '@modelcontextprotocol/ext-apps';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerViewTool, toWebMcpResult, type ViewTool } from './view-tools';

const result = { content: [{ type: 'text' as const, text: 'Done.' }] };
const errorResult = {
  content: [{ type: 'text' as const, text: 'Could not reload.' }],
  isError: true,
};

const tool: ViewTool = {
  name: 'refresh_test_view',
  description: 'Reloads the test view.',
  handler: vi.fn(async () => result),
};

/** A fake app: `registerTool` returns a handle whose `disable` is a spy. */
function fakeApp() {
  const registered = { disable: vi.fn() };
  const registerTool = vi.fn((..._args: unknown[]) => registered);
  return {
    app: { registerTool } as unknown as App,
    registerTool,
    registered,
    /** The callback the app was given. */
    callback: () => registerTool.mock.calls[0]![2] as () => Promise<unknown>,
  };
}

/** Gives the document a WebMCP `modelContext` for this test. */
function withModelContext(modelContext: Record<string, unknown>) {
  Object.defineProperty(document, 'modelContext', {
    value: modelContext,
    configurable: true,
  });
}

afterEach(() => {
  delete (document as { modelContext?: unknown }).modelContext;
  vi.clearAllMocks();
});

describe('toWebMcpResult', () => {
  it('returns the text of a single text block exactly', () => {
    expect(toWebMcpResult(result)).toBe('Done.');
  });

  it('joins several text blocks with a newline', () => {
    expect(
      toWebMcpResult({
        content: [
          { type: 'text', text: 'One.' },
          { type: 'image', data: 'AAAA', mimeType: 'image/png' },
          { type: 'text', text: 'Two.' },
        ],
      })
    ).toBe('One.\nTwo.');
  });

  it('returns an empty string when there is no text', () => {
    expect(toWebMcpResult({ content: [] })).toBe('');
  });

  it('throws an error with the text when the result is an error', () => {
    expect(() => toWebMcpResult(errorResult)).toThrow(
      new Error('Could not reload.')
    );
  });

  it('throws a fallback message when an error result has no text', () => {
    expect(() => toWebMcpResult({ content: [], isError: true })).toThrow(
      new Error('The tool failed.')
    );
  });
});

describe('registerViewTool', () => {
  it('registers with the app only, where the browser has no WebMCP', async () => {
    const { app, registerTool, callback } = fakeApp();
    registerViewTool(app, tool);

    expect(registerTool).toHaveBeenCalledWith(
      'refresh_test_view',
      { description: 'Reloads the test view.' },
      expect.any(Function)
    );
    await expect(callback()()).resolves.toBe(result);
  });

  it('registers with the app and WebMCP, both calling the one handler', async () => {
    const registerWebMcp = vi.fn();
    withModelContext({ registerTool: registerWebMcp });
    const { app, callback } = fakeApp();
    registerViewTool(app, tool);

    expect(registerWebMcp).toHaveBeenCalledTimes(1);
    const [definition] = registerWebMcp.mock.calls[0]!;
    expect(definition).toMatchObject({
      name: 'refresh_test_view',
      description: 'Reloads the test view.',
      inputSchema: { type: 'object', properties: {} },
    });
    await expect(definition.execute()).resolves.toBe('Done.');
    await expect(callback()()).resolves.toBe(result);
    expect(tool.handler).toHaveBeenCalledTimes(2);
  });

  it('rejects in WebMCP on an error result, and returns it to the app', async () => {
    const registerWebMcp = vi.fn();
    withModelContext({ registerTool: registerWebMcp });
    const failing: ViewTool = {
      ...tool,
      handler: vi.fn(async () => errorResult),
    };
    const { app, callback } = fakeApp();
    registerViewTool(app, failing);

    const [definition] = registerWebMcp.mock.calls[0]!;
    await expect(definition.execute()).rejects.toThrow('Could not reload.');
    await expect(callback()()).resolves.toBe(errorResult);
  });

  it('rejects in WebMCP with the error when the handler throws', async () => {
    const registerWebMcp = vi.fn();
    withModelContext({ registerTool: registerWebMcp });
    const boom = new Error('boom');
    const throwing: ViewTool = {
      ...tool,
      handler: vi.fn(async () => {
        throw boom;
      }),
    };
    const { app } = fakeApp();
    registerViewTool(app, throwing);

    const [definition] = registerWebMcp.mock.calls[0]!;
    await expect(definition.execute()).rejects.toBe(boom);
  });

  it('disables the tool in both places with one handle', () => {
    const registerWebMcp = vi.fn();
    withModelContext({ registerTool: registerWebMcp });
    const { app, registered } = fakeApp();

    const handle = registerViewTool(app, tool);
    const [, options] = registerWebMcp.mock.calls[0] as unknown as [
      unknown,
      { signal: AbortSignal },
    ];
    expect(options.signal.aborted).toBe(false);

    handle.disable();

    expect(registered.disable).toHaveBeenCalledTimes(1);
    expect(options.signal.aborted).toBe(true);
  });

  it('can be disabled more than once', () => {
    withModelContext({ registerTool: vi.fn() });
    const { app } = fakeApp();
    const handle = registerViewTool(app, tool);

    expect(() => {
      handle.disable();
      handle.disable();
    }).not.toThrow();
  });

  it('keeps the app registration when WebMCP throws', () => {
    withModelContext({
      registerTool: () => {
        throw new Error('Tool already registered');
      },
    });
    const { app, registerTool, registered } = fakeApp();

    const handle = registerViewTool(app, tool);
    expect(registerTool).toHaveBeenCalledTimes(1);
    handle.disable();
    expect(registered.disable).toHaveBeenCalledTimes(1);
  });

  it('keeps the app registration when WebMCP rejects', async () => {
    withModelContext({
      registerTool: () => Promise.reject(new Error('Tool already registered')),
    });
    const { app, registerTool, registered } = fakeApp();

    const handle = registerViewTool(app, tool);
    handle.disable();
    await Promise.resolve();

    expect(registerTool).toHaveBeenCalledTimes(1);
    expect(registered.disable).toHaveBeenCalledTimes(1);
  });
});
