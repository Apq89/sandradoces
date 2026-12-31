# Sandriinha — site e API

Site responsivo para a Sandriinha, negócio familiar de doces regionais do Algarve em Olhão, com servidor e API em Node.js. Usa módulos nativos do Node, sem dependências externas.

## Executar

Requer Node.js 22.13 ou superior.

```sh
npm start
```

O site fica disponível em `http://localhost:3000`. Os pedidos são guardados em `data/sandra.sqlite` (a pasta e a base são criadas automaticamente). Para alterar a porta ou o endereço de escuta, defina `PORT` e `HOST`.

## API

- `GET /api/health` — estado do servidor.
- `POST /api/contact` — recebe `{ "name", "email", "phone", "message", "consent" }` em JSON. Nome, email, mensagem e consentimento são obrigatórios; telefone é opcional. Os dados são validados no servidor antes de serem guardados.

Executar os testes com `npm test`.
O formulário guarda os pedidos na base SQLite local; não envia notificações. Para confirmar disponibilidade e entregas, o site apresenta o Instagram `@sandriinha_regional` como contacto direto.

## Personalizar antes de publicar

- Confirme o catálogo e acrescente preços/disponibilidade apenas quando estiverem definidos.
- Telefone, email, horário e zonas de entrega não constavam do conteúdo de origem; adicione-os quando os tiver.
- Reveja a política de privacidade e o período de retenção dos pedidos antes de recolher dados reais.
- Confirme o texto, o título e a descrição para motores de pesquisa.
- Os ficheiros originais da marca estão em `Sandra marca 2027_1/`. As cópias usadas pelo site estão reunidas em `assets/brand/` (logótipos, selo e padrões Arcos e Ondas).
