import { addAutoEntry } from '$/components/History/historyState.svelte';
import { defaultState } from '$/constants';
import type { ErrorHash, MarkerData, State, ValidatedState } from '$/types';
import { resolve } from '$app/paths';
import debounce from 'lodash-es/debounce';
import type { MermaidConfig } from 'mermaid';
import { untrack } from 'svelte';
import { v4 as uuid } from 'uuid';
import { RenderQueue } from './autoSync';
import {
  extractErrorLineText,
  findMostRelevantLineNumber,
  replaceLineNumberInErrorMessage
} from './errorHandling';
import {
  darkVariantOf,
  detectDiagramType,
  getDefaultTheme,
  isManagedTheme,
  parse
} from './mermaid';
import { persisted, readJSON, writeJSON } from './persist.svelte';
import {
  normalizeThemePreferences,
  resolveDiagramTheme,
  type DiagramMode,
  type DiagramThemeId
} from './diagramThemes';
import { deserializeState, serializeState } from './serde';
import { formatJSON } from './util';

export { defaultState };

const urlParseFailedState = `flowchart TD
    A[无法读取图表链接] --> B[请检查链接是否完整]
    B --> C[也可以打开历史记录恢复本机图表]`;

const CODE_STORE_KEY = 'codeStore';
const VIEWPORT_KEY = 'diagramViewport';
const RELOAD_KEY = 'diagramReload';
type Viewport = Pick<State, 'pan' | 'zoom' | 'renderCount'>;
type StoredDocument = State & { viewportId?: string };

export function readStoredDiagram(): State {
  const { viewportId, ...document } = readJSON<StoredDocument>(CODE_STORE_KEY, { ...defaultState });
  const viewport = readJSON<Viewport & { id?: string }>(VIEWPORT_KEY, {});
  if (viewportId && viewport.id === viewportId) {
    const { pan, zoom, renderCount } = viewport;
    return { ...document, pan, zoom, renderCount };
  }
  return document;
}

let viewportId: string | undefined;
const themePreferenceStore = persisted<unknown>('diagramThemePreferences', {});
const savedThemes = $derived(normalizeThemePreferences(themePreferenceStore.value));
export const themePreferences = {
  get current() {
    return savedThemes;
  }
};

// The single mutable input state; only update() below may write to it.
// The fallback is cloned so mutations never write through to defaultState.
const input = $state<State>(readStoredDiagram());

// inputState is shared externally when exporting via URL, History, etc.
// It is reactive for reads; the read-only type keeps writes inside this
// module, where update() persists every change and validates changed content.
export const inputState: Readonly<State> = input;

// Pending file reads must not overwrite a later edit or document replacement.
let codeRevision = $state(0);
export const getCodeRevision = (): number => codeRevision;

const validatedStateOf = (state: State): ValidatedState => {
  let encoded: string | undefined;
  return {
    ...state,
    editorMode: state.editorMode ?? 'code',
    errorMarkers: [],
    get serialized() {
      return (encoded ??= serializeState(state));
    }
  };
};

let snapshot = $state.snapshot(input);
let latest = validatedStateOf(snapshot);
let validatedCurrent = $state.raw<ValidatedState>(latest);

let lastDiagramType = '';

type ContentValidation = Pick<ValidatedState, 'diagramType' | 'error' | 'errorMarkers'>;

type PreviewValidator = (
  code: string,
  config: MermaidConfig,
  sourceConfig: string
) => Promise<string | undefined>;
let previewValidator: PreviewValidator | undefined;
let previewStartedAt: number | undefined;
let lastPreviewMs = 0;

export const reportPreviewTime = (duration: number): void => {
  lastPreviewMs = duration;
};

export function attachPreviewValidator(validate: PreviewValidator) {
  previewValidator = validate;
  validationQueue.schedule(processLatest);
  return () => {
    if (previewValidator === validate) previewValidator = undefined;
  };
}

const validateContent = async (state: Pick<State, 'code' | 'mermaid'>) => {
  const processed: ContentValidation = { error: undefined, errorMarkers: [] };
  try {
    const config: unknown = JSON.parse(state.mermaid);
    if (!config || typeof config !== 'object' || Array.isArray(config))
      throw new Error('渲染配置必须是 JSON 对象');
    if (previewValidator) {
      const settings = config as MermaidConfig;
      const type = detectDiagramType(state.code, settings);
      processed.diagramType = await previewValidator(
        state.code,
        managedConfig(settings, type),
        state.mermaid
      );
    } else {
      processed.diagramType = (await parse(state.code)).diagramType;
    }
  } catch (error) {
    processed.error = error as Error;
    console.error(error);
    if (error && typeof error === 'object' && 'hash' in error) {
      try {
        let errorString = processed.error.toString();
        const errorLineText = extractErrorLineText(errorString);
        const location = (error.hash as ErrorHash | null)?.loc;
        const reported =
          location?.first_line ?? Number(/error on line (\d+)/i.exec(errorString)?.[1] ?? 1);
        const realLineNumber = findMostRelevantLineNumber(errorLineText, state.code, reported);
        const { first_line, last_line, first_column, last_column } = location ?? {
          first_line: reported,
          last_line: reported,
          first_column: 0,
          last_column: 0
        };

        errorString = replaceLineNumberInErrorMessage(errorString, realLineNumber);

        processed.error = new Error(errorString);
        const marker: MarkerData = {
          endColumn: last_column + (first_column === last_column ? 0 : 5),
          endLineNumber: last_line + (realLineNumber - first_line),
          message: errorString || 'Syntax error',
          severity: 8, // Error
          startColumn: first_column,
          startLineNumber: realLineNumber
        };
        processed.errorMarkers = [marker];
      } catch (error) {
        console.error('Error without line helper', error);
      }
    }
  }
  return processed;
};

let updateHash: (() => void) | undefined;
const validationQueue = new RenderQueue();
let lastEdit = -Infinity;
let lastValidation: { code: string; mermaid: string; result: ContentValidation } | undefined;

const processLatest = async () => {
  const { code, mermaid } = latest;
  if (lastValidation?.code !== code || lastValidation.mermaid !== mermaid) {
    previewStartedAt = previewValidator ? performance.now() : undefined;
    const result = await validateContent({ code, mermaid }).finally(() => {
      previewStartedAt = undefined;
    });
    if (!result.diagramType && !result.error) return;
    lastValidation = { code, mermaid, result };
  }
  if (code !== latest.code || mermaid !== latest.mermaid) return;
  const needsTheme =
    code !== validatedCurrent.code ||
    mermaid !== validatedCurrent.mermaid ||
    lastValidation.result.diagramType !== validatedCurrent.diagramType;
  const published = Object.assign(latest, lastValidation.result);
  validatedCurrent = published;
  updateHash?.();
  if (published.diagramType) {
    if (lastDiagramType === 'zenuml' && published.diagramType !== lastDiagramType) {
      setTimeout(() => window.location.reload(), 500);
    }
    lastDiagramType = published.diagramType;
  }
  if (needsTheme) syncManagedTheme(published.diagramType);
};

export const waitForValidation = () => validationQueue.flush();

export async function snapshotForSave(): Promise<State> {
  const saved = $state.snapshot(input);
  const revision = codeRevision;
  const edit = lastEdit;
  await waitForValidation();
  // 保存点击时的文档与位置，只接收同一次编辑产生的自动主题。
  if (revision === codeRevision && edit === lastEdit) saved.mermaid = input.mermaid;
  return saved;
}

const saveViewport = () => {
  if (!viewportId || readJSON<{ id?: string }>(VIEWPORT_KEY, {}).id !== viewportId) return;
  const { pan, zoom, renderCount } = snapshot;
  writeJSON(VIEWPORT_KEY, { id: viewportId, pan, zoom, renderCount });
};

const saveZoom = debounce(saveViewport, 100, { maxWait: 500 });

const persistAndProcess = (typing: boolean): void => {
  saveZoom.cancel();
  const previous = snapshot;
  snapshot = $state.snapshot(input);
  viewportId = uuid();
  // 完整存档自带恢复位置。版本号防止另一标签页的旧位置套到新图上。
  writeJSON(CODE_STORE_KEY, { ...snapshot, viewportId });
  writeJSON(VIEWPORT_KEY, {
    id: viewportId,
    pan: snapshot.pan,
    zoom: snapshot.zoom,
    renderCount: snapshot.renderCount
  });
  latest = validatedStateOf(snapshot);
  const now = performance.now();
  const edited =
    typing && (previous.code !== snapshot.code || previous.mermaid !== snapshot.mermaid);
  // 小图即时刷新，慢图等输入停顿后再画。
  const activeMs = previewStartedAt === undefined ? 0 : now - previewStartedAt;
  const previewMs = Math.max(lastPreviewMs, activeMs);
  const delay = edited && previewMs > 100 ? Math.min(500, Math.round(previewMs * 2)) : 0;
  if (edited) lastEdit = now;
  validationQueue.schedule(processLatest, delay);
};

// The single mutation gateway: every update function funnels its writes
// through here. The mutator runs untracked so effects that call an update
// function never subscribe to the input state it reads, and the trailing
// persist + re-validate cannot be forgotten by a new update function.
const update = (mutate: (state: State) => void, typing = false): void => {
  untrack(() => {
    mutate(input);
    persistAndProcess(typing);
  });
};

// All internal reads should be done via validatedState, but it should not be
// persisted/shared externally.
export const validatedState = {
  get current(): ValidatedState {
    return validatedCurrent;
  }
};

let linkHash = $state('');
const newUrl = $derived(`${resolve('/edit', {})}#${serializeState(defaultState)}`);
const urlsCurrent = $derived({
  edit: `${resolve('/edit', {})}#${linkHash}`,
  new: newUrl,
  view: `${resolve('/view', {})}#${linkHash}`
});
export const urls = {
  get current() {
    return urlsCurrent;
  }
};

export const refreshLinks = () => {
  linkHash = latest.serialized;
  return urlsCurrent;
};

export const loadState = (data: string): void => {
  console.log(`Loading '${data}'`);
  update((state) => {
    let next: State;
    try {
      next = deserializeState(data);
      next.mermaid ||= defaultState.mermaid;
    } catch (error) {
      next = $state.snapshot(state) as State;
      if (data) {
        console.error('Init error', error);
        next.code = urlParseFailedState;
        next.mermaid = defaultState.mermaid;
      }
    }
    applyPartial(state, { pan: undefined, zoom: undefined, ...next });
  });
};

let renderCount = 0;
const applyPartial = (state: State, newState: Partial<State>): void => {
  if (newState.code !== undefined) codeRevision++;
  renderCount++;
  Object.assign(state, newState, { renderCount });
};

export const updateCodeStore = (newState: Partial<State>, deferViewport = false): void => {
  const keys = Object.keys(newState);
  if (viewportId && keys.length && keys.every((key) => key === 'pan' || key === 'zoom')) {
    untrack(() => {
      applyPartial(input, newState);
      const viewport = {
        pan: $state.snapshot(input.pan),
        zoom: input.zoom,
        renderCount: input.renderCount
      };
      snapshot = { ...snapshot, ...viewport };
      if (deferViewport) saveZoom();
      else {
        saveZoom.cancel();
        saveViewport();
      }
      latest = validatedStateOf(snapshot);
      if (lastValidation?.code === snapshot.code && lastValidation.mermaid === snapshot.mermaid)
        validatedCurrent = Object.assign(latest, lastValidation.result);
      updateHash?.();
    });
    return;
  }
  update((state) => applyPartial(state, newState));
};

export const updateCode = (
  code: string,
  {
    updateDiagram = false,
    resetPanZoom = false
  }: { updateDiagram?: boolean; resetPanZoom?: boolean } = {}
): void => {
  update((state) => {
    codeRevision++;
    if (resetPanZoom) {
      state.pan = undefined;
      state.zoom = undefined;
    }
    state.code = code;
    state.updateDiagram = updateDiagram;
  }, !updateDiagram);
};

export const updateConfig = (config: string): void => {
  update((state) => applyPartial(state, { mermaid: config }), true);
};

let siteDark = false;
let manageAppearance = true;

// The editor manages the diagram theme unless the user picked one of their
// own. A missing theme, mermaid's global default, a config section's default
// or any of their dark variants (see isManagedTheme) is replaced by the
// current diagram type's default, or its dark counterpart while the site is
// dark. Runs after every validation, since the diagram type may have changed,
// and whenever the site mode changes. Converges after one update: the next
// validation finds the theme already in place. Reads are untracked so an
// effect calling toggleDarkTheme does not subscribe to the input state.
function managedConfig(config: MermaidConfig, diagramType: string | undefined): MermaidConfig {
  if (!diagramType || !manageAppearance) return config;
  const preferences = themePreferences.current;
  if (preferences.enabled) {
    const mode = siteDark ? 'dark' : 'light';
    return resolveDiagramTheme(config, preferences[mode], mode, diagramType);
  }
  if (!isManagedTheme(config.theme)) return config;
  const defaultTheme = getDefaultTheme(diagramType);
  const theme = siteDark ? darkVariantOf(defaultTheme) : defaultTheme;
  return config.theme === theme ? config : { ...config, theme: theme as MermaidConfig['theme'] };
}

const syncManagedTheme = (diagramType: string | undefined): void => {
  if (!diagramType || !manageAppearance) return;
  untrack(() => {
    let config: MermaidConfig;
    try {
      config = JSON.parse(input.mermaid) as MermaidConfig;
    } catch {
      return;
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) return;
    const next = managedConfig(config, diagramType);
    if (config !== next && JSON.stringify(config) !== JSON.stringify(next))
      update((state) => {
        state.mermaid = formatJSON(next);
      });
  });
};

export const toggleDarkTheme = (dark: boolean, manage = true): void => {
  siteDark = dark;
  manageAppearance = manage;
  syncManagedTheme(untrack(() => validatedCurrent.diagramType));
};

export const selectDiagramTheme = (mode: DiagramMode, id: DiagramThemeId): void => {
  const prefs = themePreferences.current;
  if (!prefs.enabled) addAutoEntry($state.snapshot(input));
  themePreferenceStore.value = { ...prefs, enabled: true, [mode]: id };
  toggleDarkTheme(mode === 'dark');
};

const isOnlyDefaultTheme = (config: string): boolean => {
  try {
    const parsed: unknown = JSON.parse(config);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      Object.keys(parsed).length === 1 &&
      (parsed as MermaidConfig).theme === 'default'
    );
  } catch {
    return false;
  }
};

// One-time migration (registered in migrations.svelte.ts): before mermaid 12
// every install was seeded with `{ "theme": "default" }`. A config that still
// only pins that value is cleared so mermaid's own defaults apply. Any other
// config is the user's and is left alone. Goes through updateConfig because
// the input state was already read from localStorage when this runs.
export const clearDefaultThemeConfig = (): void => {
  if (isOnlyDefaultTheme(inputState.mermaid)) {
    updateConfig(formatJSON({}));
  }
};

// Replaces the whole input state (e.g. when restoring a history entry),
// dropping keys the next state does not define.
export const replaceInputState = (next: State): void => {
  update((state) => {
    codeRevision++;
    for (const key of Object.keys(state)) {
      if (!(key in next)) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- full-replace semantics
        delete (state as unknown as Record<string, unknown>)[key];
      }
    }
    Object.assign(state, next);
  });
};

export const loadStateFromURL = (): void => {
  const saved = sessionStorage.getItem(RELOAD_KEY);
  sessionStorage.removeItem(RELOAD_KEY);
  const navigation = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  if (saved && navigation?.type === 'reload') {
    const { id } = readJSON<{ id?: string }>(VIEWPORT_KEY, {});
    if (id && saved === `${id} ${location.href}`) return;
  }
  loadState(location.hash.slice(1));
};

export const initURLSubscription = (): void => {
  if (!updateHash) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) saveZoom.flush();
    });
    // 刷新可能发生在地址同步之前，按标签页与原地址识别尚未同步的位置。
    window.addEventListener('pagehide', () => {
      saveZoom.flush();
      if (viewportId) sessionStorage.setItem(RELOAD_KEY, `${viewportId} ${location.href}`);
    });
    let timer: ReturnType<typeof setTimeout>;
    updateHash = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        refreshLinks();
        history.replaceState(history.state, '', `#${linkHash}`);
      }, 250);
    };
  }
  updateHash();
};

export const verifyState = (): void => {
  update((state) => applyPartial(state, state.panZoom ? {} : { panZoom: true }));
};
