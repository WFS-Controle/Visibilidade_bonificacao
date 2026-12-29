/* Aplica o tema salvo antes de desenhar a página (evita "piscar"). */
(function () {
  try {
    var t = localStorage.getItem('painel.tema');
    if (t === 'claro' || t === 'escuro') document.documentElement.dataset.tema = t;
  } catch (e) { /* sem armazenamento: segue o tema do sistema */ }
})();
