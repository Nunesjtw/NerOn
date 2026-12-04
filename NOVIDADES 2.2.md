# NerOn 2.2 (04/12/2026)

## O que mudou
- Visual novo: preto e grafite, laranja queimado (#D97736) e branco, com painéis de vidro fosco.
- Ícones novos (Phosphor): contorno em repouso, preenchido quando está ativo (mic mutado, transmitindo, canal atual, Sair).
- Canal selecionado em vidro cinza-esbranquiçado (sem laranja); o anel de quem fala agora é laranja em todo lugar.
- Mascote de cristal viva, sentada em cima do chat (posição B):
  - respira, pisca e mexe as orelhas sozinha;
  - fica curiosa quando o mouse chega perto ou você manda mensagem;
  - fica feliz quando alguém entra no seu canal;
  - fica sonolenta depois de 5 min parado.
- Fonte DM Sans embutida: não depende mais do Google Fonts e funciona sem internet.
- Ícone do app novo (o coelho de cristal).
- Tela inicial (host/cliente) e seletor de tela com a mesma paleta.

## O que NÃO mudou
- Servidor, protocolo, WebRTC, compartilhamento de tela, chat, Modo Sofá e configurações salvas.
- Nenhum id, classe ou ordem de scripts que o app usa foi renomeado.
- Para voltar ao visual antigo, basta tirar a linha `<link rel="stylesheet" href="css/v22.css">` do `public/index.html`.

## Gerar o instalador de novo (opcional)
No PowerShell, dentro desta pasta:
    npm install
    npm run build
Os .exe saem na pasta `dist`.
