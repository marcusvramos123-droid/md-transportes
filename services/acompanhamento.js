const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');

export function criarTokenAcompanhamento() {
  return globalThis.crypto?.subtle ? hex(crypto.getRandomValues(new Uint8Array(32))) : null;
}

export async function hashAcompanhamento(token) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));
}

export function linkAcompanhamento(protocolo, token) {
  return /^MD-[A-Z0-9]{6}$/.test(protocolo) && /^[a-f0-9]{64}$/.test(token || '')
    ? `acompanhar.html#${protocolo}/${token}` : '';
}
