export const porId = id => document.getElementById(id);

export function ativarAtalhoConteudo() {
  document.querySelector('[data-md-conteudo]')?.addEventListener('click', () => porId('tela').focus());
}

const entidades = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escaparHTML = texto => String(texto ?? '').replace(/[&<>"']/g, c => entidades[c]);

export function alternarTelas(ids, visivel, flex) {
  for (const id of ids) {
    const elemento = porId(id);
    elemento.classList.toggle('hidden', id !== visivel);
    if (id === flex) elemento.classList.toggle('flex', id === visivel);
  }
}
