/* Aplica o tema antes de desenhar a página (evita "piscar").
 * O padrão é o tema CLARO, qualquer que seja o tema do sistema. O escuro só aparece
 * se a pessoa tiver escolhido no botão do topo (a escolha fica guardada neste navegador). */
(function () {
  var tema = 'claro';
  try {
    if (localStorage.getItem('painel.tema') === 'escuro') tema = 'escuro';
  } catch (e) { /* sem armazenamento: fica no claro */ }
  document.documentElement.dataset.tema = tema;
})();
