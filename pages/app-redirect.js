  // App único: se o dono já entrou neste aparelho, o app abre direto no MD Gestão (pedidos em tempo real).
  // "?cliente=1" abre a visão do cliente mesmo assim.
  try {
    if (!/[?&]cliente=1/.test(location.search)) {
      if (localStorage.getItem('md_dono') === '1') location.replace('gestao.html' + (location.hash.startsWith('#p-') ? location.hash : ''));
      else if (localStorage.getItem('md_equipe') === '1') location.replace('equipe.html');
    }
  } catch (e) {}
