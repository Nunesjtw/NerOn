/* electron/config.js — Configurações do app desktop. EDITE AQUI antes de gerar o .exe.

   DEFAULT_SERVER_URL: endereço que já vem preenchido para os seus amigos (Modo Cliente).
     - Deixe "" para eles colarem o link na primeira vez (fica salvo depois).
     - Se você tem um domínio fixo no Cloudflare, coloque aqui, ex.: "https://neron.seudominio.com"
       Aí o .exe dos amigos conecta sozinho, sem digitar nada. */
const DEFAULT_SERVER_URL = '';

module.exports = {
  DEFAULT_SERVER_URL,

  /* porta do servidor no Modo Host (o cloudflared deve apontar para http://localhost:PORTA) */
  PORT: 3000,

  /* intervalo entre tentativas de "Aguardando o servidor ficar online…" (ms) */
  RETRY_MS: 3000,

  /* código de acesso opcional do servidor (vazio = qualquer um com o link entra).
     Também pode ser definido pela variável de ambiente ACCESS_CODE. */
  ACCESS_CODE: process.env.ACCESS_CODE || '',

  /* fechar a janela no X manda o NerOn para a bandeja (a call continua). Sair de verdade: menu da bandeja → Sair */
  CLOSE_TO_TRAY: true,
};
