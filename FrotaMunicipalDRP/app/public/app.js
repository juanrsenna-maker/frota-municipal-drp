// Comportamento das telas (sem bibliotecas externas)
(function () {
  'use strict';

  // aviso flutuante some sozinho
  var toast = document.querySelector('.toast');
  if (toast) setTimeout(function () { toast.classList.add('sai'); setTimeout(function () { toast.remove(); }, 450); }, 4500);

  // relatório do posto: lê o arquivo escolhido e envia para o servidor interpretar
  document.addEventListener('change', function (e) {
    var inp = e.target;
    if (!inp.matches || !inp.matches('input[type=file][data-arquivo]') || !inp.files[0]) return;
    var arq = inp.files[0], st = document.getElementById('arqStatus');
    if (arq.size > 18e6) { alert('Arquivo grande demais (máximo 18 MB).'); return; }
    if (st) st.textContent = 'Lendo ' + arq.name + '…';
    var fr = new FileReader();
    fr.onload = function () {
      document.getElementById('arqDados').value = String(fr.result).split(',')[1] || '';
      document.getElementById('arqNome').value = arq.name;
      inp.form.submit();
    };
    fr.onerror = function () { alert('Não consegui abrir este arquivo.'); };
    fr.readAsDataURL(arq);
  });

  // botão "Imprimir / salvar PDF" das folhas de relatório
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-imprimir]')) window.print();
  });

  // listas que enviam o formulário ao escolher (seletor de secretaria, ações de usuário)
  document.addEventListener('change', function (e) {
    var s = e.target;
    if (!s.matches || !s.matches('[data-autoenvio]')) return;
    var form = s.form;
    var senha = form && form.querySelector('.senha-prov');
    if (s.value === 'senha' && senha) { senha.hidden = false; senha.required = true; senha.focus(); return; }
    if (senha) { senha.hidden = true; senha.required = false; }
    if (!s.value && s.name === 'acao') return;
    if (/^desativar$/.test(s.value) && !confirm('Desativar este usuário? Ele não conseguirá mais entrar.')) { s.value = ''; return; }
    form.submit();
  });

  // fecha o formulário de exclusão ao clicar fora
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.del[open]').forEach(function (d) { if (!d.contains(e.target)) d.open = false; });
  });
  document.addEventListener('toggle', function (e) {
    if (e.target.matches && e.target.matches('details.del') && e.target.open) { var i = e.target.querySelector('input[name=motivo]'); if (i) i.focus(); }
  }, true);

  // foto do veículo: reduz para miniatura 420x280 JPEG antes de enviar
  document.addEventListener('change', function (e) {
    var inp = e.target;
    if (!inp.matches || !inp.matches('input[type=file][data-foto]') || !inp.files[0]) return;
    var url = URL.createObjectURL(inp.files[0]);
    var img = new Image();
    img.onload = function () {
      var W = 420, H = 280, c = document.createElement('canvas'); c.width = W; c.height = H;
      var x = c.getContext('2d'), s = Math.max(W / img.naturalWidth, H / img.naturalHeight), w = img.naturalWidth * s, h = img.naturalHeight * s;
      x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      var dados = c.toDataURL('image/jpeg', 0.8);
      document.getElementById(inp.dataset.foto).value = dados;
      var prev = document.getElementById(inp.dataset.prev);
      if (prev) { prev.innerHTML = ''; var im = new Image(); im.src = dados; im.alt = 'Prévia da foto'; prev.appendChild(im); }
      URL.revokeObjectURL(url);
    };
    img.onerror = function () { alert('Não consegui abrir esta imagem. Use uma foto JPG ou PNG.'); URL.revokeObjectURL(url); };
    img.src = url;
  });
})();
