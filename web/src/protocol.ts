export type UndefBehavior = 'nondet' | 'zero';
export type NaNBehavior =
  | 'nondet'
  | 'preferred'
  | 'quieting'
  | 'unchanged'
  | 'target-specific';

export interface RunOptions {
  entryFunction: string;
  fakeArgv0: string;
  argv: string[];
  maxMemMiB: number;
  maxSteps: number;
  maxStackDepth: number;
  vscale: number;
  seed: number;
  deterministic: boolean;
  fuseFMulAdd: boolean;
  disableVerify: boolean;
  verbose: boolean;
  undefBehavior: UndefBehavior;
  nanBehavior: NaNBehavior;
}

export const DEFAULT_OPTIONS: RunOptions = {
  entryFunction: 'main',
  fakeArgv0: '',
  argv: [],
  maxMemMiB: 64,
  maxSteps: 10_000_000,
  maxStackDepth: 256,
  vscale: 4,
  seed: 0,
  deterministic: false,
  fuseFMulAdd: true,
  disableVerify: false,
  verbose: true,
  undefBehavior: 'nondet',
  nanBehavior: 'nondet',
};

export function toWireOptions(options: RunOptions): Record<string, unknown> {
  return {
    entryFunction: options.entryFunction,
    fakeArgv0: options.fakeArgv0,
    argv: options.argv,
    maxMem: Math.max(1, Math.trunc(options.maxMemMiB)) * 1024 * 1024,
    maxSteps: Math.max(0, Math.trunc(options.maxSteps)),
    maxStackDepth: Math.max(0, Math.trunc(options.maxStackDepth)),
    vscale: Math.max(1, Math.trunc(options.vscale)),
    seed: Math.max(0, Math.trunc(options.seed)),
    deterministic: options.deterministic,
    fuseFMulAdd: options.fuseFMulAdd,
    disableVerify: options.disableVerify,
    verbose: options.verbose,
    undefBehavior: options.undefBehavior,
    nanBehavior: options.nanBehavior,
  };
}

export interface StackFrame {
  function: string;
  instruction: string;
  line?: number;
  column?: number;
}

export interface Diagnostic {
  phase: string;
  severity: 'error' | 'warning' | string;
  message: string;
  line?: number;
  column?: number;
  detail?: string;
  kind?: string;
  frames?: StackFrame[];
}

export interface TraceEntry {
  line: number;
  kind?: string;
  text: string;
  targetLine?: number;
  targetName?: string;
}

export interface RunResult {
  ok: boolean;
  exit: {
    kind: 'returned' | 'failed' | 'exited' | 'aborted' | 'terminated' | string;
    code: number;
  };
  stdout: string;
  stderr: string;
  trace: TraceEntry[];
  diagnostics: Diagnostic[];
  truncated: boolean;
  durationMs: number;
}

export interface IntrinsicSuggestion {
  name: string;
  overloaded: boolean;
}

export interface CompletionCatalog {
  keywords: string[];
  instructions: string[];
  types: string[];
  attributes: string[];
  metadata: string[];
  intrinsics: IntrinsicSuggestion[];
  libcalls: string[];
}

export interface LicenseComponent {
  id: string;
  title: string;
  description: string;
  license: string;
  raw: string;
  text: string;
}

export interface LicensePackage {
  name: string;
  version: string;
  license: string;
}

export interface LicenseGroup {
  license: string;
  text: string;
  packages: Array<{ name: string; version: string }>;
}

export interface LicenseCatalog {
  core: LicenseComponent[];
  frontend: {
    packages: LicensePackage[];
    licenseGroups: LicenseGroup[];
  };
}

export interface LangRefIndex {
  baseUrl: string;
  instructions: Record<string, string>;
  intrinsics: Record<string, string>;
  keywords: Record<string, string>;
  metadata: Record<string, string>;
  instructionKeywords: Record<string, string[]>;
}

export type LangRefKind = 'instruction' | 'intrinsic' | 'keyword' | 'metadata';

export interface LangRefReference {
  label: string;
  kind: LangRefKind;
  anchor: string;
}

export interface ExampleEntry {
  name: string;
  ir: string;
  options?: Partial<RunOptions>;
  run?: string;
}

export interface ExampleCatalog {
  examples: ExampleEntry[];
}

export interface BuildInfo {
  llvmVersion: string;
  llvmCommit: string;
  llvmCommitShort: string;
  llvmCommitDate: string;
  buildTime: string;
  emscriptenVersion: string;
  wasmBytes: number;
}

export interface WorkerRequest {
  id: number;
  ir: string;
  options: RunOptions;
}

export interface WorkerResponse {
  id: number;
  started?: boolean;
  result?: RunResult;
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isOptionalInteger(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isInteger(value));
}

function isStackFrame(value: unknown): value is StackFrame {
  if (!isRecord(value)) return false;
  return (
    typeof value.function === 'string' &&
    (value.instruction === undefined || typeof value.instruction === 'string') &&
    isOptionalInteger(value.line) &&
    isOptionalInteger(value.column)
  );
}

function isDiagnostic(value: unknown): value is Diagnostic {
  if (!isRecord(value)) return false;
  if (
    typeof value.phase !== 'string' ||
    typeof value.severity !== 'string' ||
    typeof value.message !== 'string' ||
    !isOptionalInteger(value.line) ||
    !isOptionalInteger(value.column) ||
    (value.detail !== undefined && typeof value.detail !== 'string') ||
    (value.kind !== undefined && typeof value.kind !== 'string')
  )
    return false;
  return value.frames === undefined || (
    Array.isArray(value.frames) && value.frames.every(isStackFrame)
  );
}

function isTraceEntry(value: unknown): value is TraceEntry {
  if (!isRecord(value)) return false;
  return (
    (value.line === undefined || (typeof value.line === 'number' && Number.isInteger(value.line))) &&
    (value.kind === undefined || typeof value.kind === 'string') &&
    typeof value.text === 'string' &&
    isOptionalInteger(value.targetLine) &&
    (value.targetName === undefined || typeof value.targetName === 'string')
  );
}

export function isRunResult(value: unknown): value is RunResult {
  if (!isRecord(value)) return false;
  if (
    typeof value.ok !== 'boolean' ||
    typeof value.stdout !== 'string' ||
    typeof value.stderr !== 'string' ||
    typeof value.truncated !== 'boolean' ||
    typeof value.durationMs !== 'number' ||
    !Number.isFinite(value.durationMs) ||
    !isRecord(value.exit) ||
    typeof value.exit.kind !== 'string' ||
    typeof value.exit.code !== 'number' ||
    !Number.isInteger(value.exit.code) ||
    !Array.isArray(value.trace) ||
    !value.trace.every(isTraceEntry) ||
    !Array.isArray(value.diagnostics) ||
    !value.diagnostics.every(isDiagnostic)
  )
    return false;
  return true;
}

export function isWorkerRequest(value: unknown): value is WorkerRequest {
  return (
    isRecord(value) &&
    typeof value.id === 'number' &&
    Number.isInteger(value.id) &&
    typeof value.ir === 'string' &&
    isRecord(value.options)
  );
}

export function isWorkerResponse(value: unknown): value is WorkerResponse {
  if (!isRecord(value) || typeof value.id !== 'number' || !Number.isInteger(value.id))
    return false;
  if (value.started !== undefined && typeof value.started !== 'boolean') return false;
  if (value.error !== undefined && typeof value.error !== 'string') return false;
  if (value.result !== undefined && !isRunResult(value.result)) return false;
  return value.started === true || value.error !== undefined || value.result !== undefined;
}

export function isCompletionCatalog(value: unknown): value is CompletionCatalog {
  if (!isRecord(value)) return false;
  return (
    isStringArray(value.keywords) &&
    isStringArray(value.instructions) &&
    isStringArray(value.types) &&
    isStringArray(value.attributes) &&
    isStringArray(value.metadata) &&
    isStringArray(value.libcalls) &&
    Array.isArray(value.intrinsics) &&
    value.intrinsics.every(
      (item) =>
        isRecord(item) &&
        typeof item.name === 'string' &&
        typeof item.overloaded === 'boolean',
    )
  );
}

export function isExampleCatalog(value: unknown): value is ExampleCatalog {
  if (!isRecord(value) || !Array.isArray(value.examples)) return false;
  return value.examples.every(
    (item) =>
      isRecord(item) &&
      typeof item.name === 'string' &&
      typeof item.ir === 'string' &&
      (item.run === undefined || typeof item.run === 'string') &&
      (item.options === undefined || isRecord(item.options)),
  );
}
