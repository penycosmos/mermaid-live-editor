import type { State } from '$lib/types';
import { fromBase64, fromUint8Array, toBase64, toUint8Array } from 'js-base64';
import { deflate, inflate } from 'pako';

interface Serde {
  serialize: (state: string) => string;
  deserialize: (state: string) => string;
}

export const pakoSerde: Serde = {
  serialize: (state) =>
    fromUint8Array(deflate(new TextEncoder().encode(state), { level: 9 }), true),
  deserialize: (state) => inflate(toUint8Array(state), { to: 'string' })
};

const serdes = {
  base64: { serialize: (state: string) => toBase64(state, true), deserialize: fromBase64 },
  pako: pakoSerde
};
export type SerdeType = keyof typeof serdes;

function codec(type: string): Serde {
  if (type === 'pako' || type === 'base64') return serdes[type];
  throw new Error(`Unknown serde type: ${type}`);
}

export const serializeState = (state: State, serde: SerdeType = 'pako'): string =>
  `${serde}:${codec(serde).serialize(JSON.stringify(state))}`;

export const deserializeState = (state: string): State => {
  const [type, payload] = state.includes(':') ? state.split(':', 2) : ['base64', state];
  const json = codec(type).deserialize(payload);
  const parsed: unknown = JSON.parse(json);
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('code' in parsed) ||
    typeof parsed.code !== 'string'
  )
    throw new Error('图表数据格式无效');

  // Early share links stored config as an object instead of a JSON string.
  if ('mermaid' in parsed && typeof parsed.mermaid !== 'string') {
    const config = parsed.mermaid;
    if (!config || typeof config !== 'object' || Array.isArray(config))
      throw new Error('图表数据格式无效');
    parsed.mermaid = JSON.stringify(config, undefined, 2);
  }
  return parsed as State;
};
