import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { corpoJson, handler, HttpError, metodo, servicos, validarOrigem, verificarDono, verificarSessao } from './_comum.mjs';
import { chaveOrdemValida } from './_ordens.mjs';
import { adaptadorEvidencias, objetosConfigurados } from './_evidencias.mjs';

const textoPDF = value => String(value ?? '—').replace(/[^\x20-\x7e\xa0-\xff]/g, ' ').slice(0, 500);
const data = value => value?.toDate?.()?.toLocaleString('pt-BR', { timeZone: 'America/Manaus' }) || '—';

export async function gerarComprovante(ordem, protocolo, notas, fotos = []) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Comprovante ${protocolo} - MD Transportes`);
  pdf.setCreator('MD Transportes');
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  const destaque = await pdf.embedFont(StandardFonts.HelveticaBold);
  let pagina, y;
  const texto = (v, tam = 11, font = fonte, color = rgb(.086, .125, .173)) =>
    pagina.drawText(textoPDF(v), { x: 40, y, size: tam, font, color });
  const nova = () => {
    pagina = pdf.addPage([595, 842]);
    pagina.drawRectangle({ x: 0, y: 746, width: 595, height: 96, color: rgb(.086, .125, .173) });
    pagina.drawRectangle({ x: 0, y: 742, width: 595, height: 4, color: rgb(.894, .118, .173) });
    y = 790;
    texto('MD TRANSPORTES', 23, destaque, rgb(1, 1, 1));
    y = 762;
    texto(`Comprovante operacional - ${protocolo}`, 13, fonte, rgb(1, 1, 1));
    y = 708;
  };
  function detalhe(rotulo, v) {
    const palavras = textoPDF(v).match(/.{1,75}(?:\s|$)|.{1,75}/g) || ['—'];
    for (const [i, palavra] of palavras.entries()) {
      if (y < 45) nova();
      texto(i === 0 ? `${rotulo}: ${palavra}` : palavra);
      y -= 17;
    }
  }
  nova();
  detalhe('Serviço', ordem.servico);
  detalhe('Data de conclusão', data(ordem.encerradaEm));
  detalhe('Emissão', new Date().toLocaleString('pt-BR', { timeZone: 'America/Manaus' }));
  if (!notas.length && ordem.ultimaNota) detalhe('Resumo', ordem.ultimaNota);
  for (const nota of notas) {
    y -= 10;
    detalhe('Identificação da entrega', nota.chave);
    detalhe('Recebedor', nota.recebedor);
    detalhe('Recebimento', data(nota.entregueEm));
    if (Number.isFinite(nota.lat) && Number.isFinite(nota.lng)) detalhe('GPS', `${nota.lat}, ${nota.lng}`);
  }
  for (const [rotulo, bytes] of fotos) {
    if (!bytes) { detalhe(rotulo, 'Evidência indisponível'); continue; }
    let imagem;
    try { imagem = await pdf.embedJpg(bytes); }
    catch { detalhe(rotulo, 'Evidência JPEG não decodificável'); continue; }
    const tamanho = imagem.scaleToFit(500, 290);
    if (y < tamanho.height + 75) nova();
    texto(rotulo, 12, destaque);
    y -= tamanho.height + 17;
    pagina.drawImage(imagem, { x: 40, y, ...tamanho });
    y -= 27;
  }
  return pdf.save();
}

export function comprovante(getServices = servicos) {
  return handler(async req => {
    metodo(req, 'POST');
    const { auth, db, origin, app, objetos = objetosConfigurados(app) } = getServices();
    validarOrigem(req, origin);
    const sessao = await verificarSessao(req, auth);
    const gestor = sessao.mdAdmin === true && sessao.email_verified === true;
    if (gestor) await verificarDono(req, auth);
    const { id, chave } = await corpoJson(req, 512);
    if (!chaveOrdemValida(id) || (chave != null && (typeof chave !== 'string' || !/^\d{44}$/.test(chave)))) {
      throw new HttpError(400, 'comprovante');
    }
    const dados = await db.runTransaction(async tx => {
      const ordem = (await tx.get(db.doc(`ordens/${id}`))).data();
      if (!gestor) {
        const perfil = (await tx.get(db.doc(`equipe/${sessao.uid}`))).data();
        if (perfil?.ativo !== true || ordem?.responsavelUid !== sessao.uid) throw new HttpError(403, 'comprovante');
      }
      if (!ordem) throw new HttpError(404, 'comprovante');
      if (chave) {
        const nota = (await tx.get(db.doc(`entregas/${chave}`))).data();
        if (!nota || nota.ordemId !== id || nota.status !== 'entregue' || (!gestor && (nota.entreguePorUid || nota.uid) !== sessao.uid)) {
          throw new HttpError(404, 'comprovante');
        }
        return { ordem, notas: [nota] };
      }
      if (ordem.status !== 'concluida') throw new HttpError(409, 'ordem-aberta');
      const notas = await tx.get(db.collection('entregas').where('ordemId', '==', id).limit(21));
      return { ordem, notas: notas.docs.map(d => d.data()).filter(n => n.status === 'entregue' && (gestor || (n.entreguePorUid || n.uid) === sessao.uid)).sort((a, b) => a.chave.localeCompare(b.chave)) };
    }, { readOnly: true });
    const evidencias = adaptadorEvidencias(db, objetos);
    const fotos = chave ? [['Canhoto', await evidencias.ler(dados.notas[0], 'foto')]] : [];
    if (chave && (dados.notas[0].fotoNota || dados.notas[0].evidencias?.fotoNota)) {
      fotos.push(['Nota fiscal', await evidencias.ler(dados.notas[0], 'fotoNota')]);
    }
    const protocolo = 'MD-' + id.slice(-6).toUpperCase();
    const bytes = await gerarComprovante(dados.ordem, protocolo, dados.notas, fotos);
    return new Response(bytes, { headers: {
      'content-type': 'application/pdf', 'cache-control': 'private, no-store',
      'content-disposition': `inline; filename="${protocolo}.pdf"`, 'x-content-type-options': 'nosniff'
    } });
  });
}
export default comprovante();
export const config = { path: '/api/comprovante' };
