export function vincularLogin(formulario, autenticar, falhar) {
  formulario.addEventListener('submit', async evento => {
    evento.preventDefault();
    try { await autenticar(); } catch (erro) { falhar(erro); }
  });
}
