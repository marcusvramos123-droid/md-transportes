// Entrega a chave PÚBLICA do Web Push para o MD Gestão inscrever o celular do dono.
import { chavesPush, resposta } from './_comum.mjs';
export default async () => { const k = await chavesPush(); return resposta(200, { chave: k.publicKey }); };
export const config = { path: '/api/alerta-chave' };
