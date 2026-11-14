import type { WorkerRequest, WorkerResponse } from './protocol';
import { isRunResult, isWorkerRequest, toWireOptions } from './protocol';

interface EmModule {
  cwrap(
    name: string,
    returnType: string,
    argTypes: string[],
  ): (...args: string[]) => string;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

let modulePromise: Promise<EmModule> | null = null;
let runFunction: ((ir: string, options: string) => string) | null = null;
let lastErrorFunction: (() => string) | null = null;

async function getRunFunction(): Promise<(ir: string, options: string) => string> {
  if (runFunction) return runFunction;
  if (!modulePromise) {
    modulePromise = (async () => {
      const wasmBase = new URL(
        `${import.meta.env.BASE_URL}wasm/`,
        scope.location.href,
      );
      const moduleUrl = new URL('llubi.js', wasmBase).href;
      const imported = (await import(/* @vite-ignore */ moduleUrl)) as {
        default: (options: Record<string, unknown>) => Promise<EmModule>;
      };
      return imported.default({
        locateFile: (path: string) => new URL(path, wasmBase).href,
        noExitRuntime: true,
      });
    })();
  }
  const module = await modulePromise;
  runFunction = module.cwrap('llubi_run', 'string', ['string', 'string']);
  lastErrorFunction = module.cwrap('llubi_last_error', 'string', []);
  return runFunction;
}

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request: unknown = event.data;
  if (!isWorkerRequest(request)) {
    scope.postMessage({ id: 0, error: 'The interpreter received an invalid request.' });
    return;
  }
  const { id, ir, options } = request;
  try {
    const run = await getRunFunction();
    scope.postMessage({ id, started: true } satisfies WorkerResponse);
    const text = run(ir, JSON.stringify(toWireOptions(options)));
    const parsed: unknown = JSON.parse(text);
    if (!isRunResult(parsed)) throw new Error('The interpreter returned a malformed result.');
    const response: WorkerResponse = { id, result: parsed };
    scope.postMessage(response);
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    try {
      const fatal = lastErrorFunction?.();
      if (fatal) message += `\nLLVM fatal error: ${fatal}`;
    } catch {
      // The wasm runtime may be unusable after a trap; keep the abort message.
    }
    const response: WorkerResponse = { id, error: message };
    scope.postMessage(response);
  }
};
