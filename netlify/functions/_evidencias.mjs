import { createHash } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpError } from './_comum.mjs';

export function jpegValidado(value) {
  const prefixo = 'data:image/jpeg;base64,';
  if (typeof value !== 'string' || value.length >= 420000 || !value.startsWith(prefixo)) return null;
  const base64 = value.slice(prefixo.length);
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('base64') !== base64 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff ||
      bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null;
  return bytes;
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fotoValida = value => jpegValidado(value) !== null;

function firebaseStorage(bucket) {
  return {
    async gravar(chave, bytes) {
      try {
        await bucket.file(chave).save(bytes, {
          resumable: false, validation: 'crc32c', preconditionOpts: { ifGenerationMatch: 0 },
          metadata: { contentType: 'image/jpeg', cacheControl: 'private, no-store' }
        });
      } catch (e) {
        if (Number(e.code) !== 412) throw e;
        const [existente] = await bucket.file(chave).download();
        if (digest(existente) !== digest(bytes)) throw new Error('Objeto de evidência divergente');
      }
    },
    async ler(chave) { const [bytes] = await bucket.file(chave).download(); return bytes; },
    remover: chave => bucket.file(chave).delete({ ignoreNotFound: true })
  };
}

export function objetosConfigurados(app) {
  if (process.env.MD_EVIDENCIAS_MODE !== 'objetos') return null;
  const { MD_EVIDENCIAS_BUCKET: bucket, MD_BACKEND_MODE: mode } = process.env;
  if (mode !== 'live' || !bucket || bucket !== app.options.projectId + '.firebasestorage.app') {
    throw new Error('Bucket de evidências indisponível ou não autorizado');
  }
  return firebaseStorage(getStorage(app).bucket(bucket));
}

export function adaptadorEvidencias(db, objetos = null) {
  return {
    usaObjetos: !!objetos,
    async reservar(entrega, ordemId, operacao) {
      if (!objetos) return null;
      const fotos = { foto: entrega.foto, ...(entrega.fotoNota ? { fotoNota: entrega.fotoNota } : {}) };
      if (!Object.values(fotos).every(fotoValida)) throw new HttpError(400, 'evidencia');
      const id = digest(`${ordemId}/${entrega.chave}/${operacao}`);
      const ref = db.doc(`_evidenciasPreparadas/${id}`);
      const lote = Object.entries(fotos).map(([tipo, foto]) => {
        const bytes = jpegValidado(foto);
        return { tipo, bytes, chave: `evidencias/${id}/${tipo}.jpg`, sha256: digest(bytes) };
      });
      const refs = Object.fromEntries(lote.map(({ tipo, chave, sha256 }) => [tipo, { chave, sha256 }]));
      try {
        await ref.create({ estado: 'preparado', ordemId, referencias: refs, expiraEm: new Date(Date.now() + 86400000) });
      } catch (e) { if (Number(e.code) !== 6) throw e; }
      return { ref, lote, refs };
    },
    async preparar(tx, entrega, reservado) {
      if (!objetos) return { foto: entrega.foto, ...(entrega.fotoNota ? { fotoNota: entrega.fotoNota } : {}) };
      const { ref, lote, refs } = reservado;
      const reserva = (await tx.get(ref)).data();
      if (reserva?.estado !== 'preparado' || reserva.expiraEm?.toMillis?.() <= Date.now() ||
          Object.keys(reserva.referencias || {}).length !== Object.keys(refs).length ||
          Object.entries(refs).some(([tipo, r]) => reserva.referencias[tipo]?.sha256 !== r.sha256)) {
        throw new HttpError(409, 'evidencia-reservada');
      }
      // A reserva preexiste aos objetos. O vínculo com a entrega e o estado
      // vinculado são confirmados no mesmo commit, ou ficam recuperáveis.
      for (const item of lote) await objetos.gravar(item.chave, item.bytes);
      tx.update(ref, { estado: 'vinculado', vinculadoEm: FieldValue.serverTimestamp() });
      return { evidencias: refs };
    },
    async ler(entrega, tipo) {
      if (entrega[tipo]) return jpegValidado(entrega[tipo]);
      const item = entrega.evidencias?.[tipo];
      if (!item || !objetos || !/^evidencias\/[a-f0-9]{64}\/(foto|fotoNota)\.jpg$/.test(item.chave)) return null;
      const bytes = await objetos.ler(item.chave);
      if (bytes.length >= 315000 || digest(bytes) !== item.sha256) throw new Error('Integridade de evidência inválida');
      return bytes;
    },
    async limpar(ref, clock = Date.now) {
      if (!objetos) return false;
      const itens = await db.runTransaction(async tx => {
        const d = (await tx.get(ref)).data();
        if (!['preparado', 'limpando'].includes(d?.estado) || d.expiraEm.toMillis() > clock()) return null;
        tx.update(ref, { estado: 'limpando' });
        return Object.values(d.referencias);
      });
      if (!itens) return false;
      for (const item of itens) await objetos.remover(item.chave);
      await ref.update({ estado: 'descartado', descartadoEm: FieldValue.serverTimestamp() });
      return true;
    }
  };
}
