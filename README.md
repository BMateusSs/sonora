# Sonora

Aplicação para gerar charts semanais a partir do histórico de scrobbles do Last.fm.

## Stack inicial

- Next.js e TypeScript
- PostgreSQL
- Drizzle ORM

## Organização

- `src/domain`: regras de negócio independentes de banco e interface.
- `src/infrastructure`: integrações e persistência.
- `src/app`: páginas e endpoints HTTP.

## Configuração local

1. Instale Node.js 20 ou superior e PostgreSQL.
2. Copie `.env.example` para `.env` e configure `DATABASE_URL`.
3. Execute `npm install`.
4. Execute `npm run dev`.

O endpoint `GET /api/health` confirma que a aplicação está no ar. O cálculo inicial em `src/domain/charts/rank-week.ts` implementa a ordenação semanal e não depende de banco de dados.

## Validar acesso ao Last.fm

Configure `SONORA_LASTFM_USERNAME` e `SONORA_LASTFM_API_KEY` no `.env`, então rode `npm run lastfm:inspect`. O comando consulta uma amostra de até 10 scrobbles e mostra artista, álbum, faixa e horário para validar o formato antes do backfill. A chave fica apenas no servidor e nunca deve ser enviada ao navegador.

Com o PostgreSQL iniciado e `DATABASE_URL` configurada, `npm run lastfm:import-sample` grava os 10 scrobbles mais recentes de forma idempotente. Use esse comando apenas para uma amostra manual; o backfill completo usa o comando abaixo.

Para importar o histórico completo, rode `npm run lastfm:backfill`. O progresso e a data-limite ficam em `sync_state`, então uma interrupção pode ser retomada executando o mesmo comando novamente. O processo busca até 200 scrobbles por página e grava cada página de forma idempotente.

Depois do backfill, `npm run chart:create-initial` cria as semanas e edições de artistas, álbuns e faixas. O padrão inicial é sexta-feira, fuso `America/Sao_Paulo`, 50 posições e início automático na semana local do primeiro scrobble.

Na página inicial, **Sincronizar agora** busca os scrobbles desde a última sincronização incremental. Se uma ou mais semanas já tiverem fechado, o chart dessas semanas também é calculado e exibido.

A página inicial, o chart semanal e as páginas de itens começam no tema claro e oferecem um seletor para alternar entre claro e escuro. A escolha fica salva neste navegador e é renderizada no servidor para evitar um flash do tema incorreto; as outras páginas continuam com o visual atual. Instrument Serif é usada nos títulos e Figtree nos demais textos, com fallbacks locais.

## Consultar charts

- `GET /api/charts?kind=track` retorna o chart de faixas da semana completa mais recente.
- `GET /api/charts?kind=artist&week=42` retorna o chart de artistas da semana 42.
- `kind` aceita `artist`, `album` ou `track`; `week` pode ser `latest` ou o número de uma semana completa.
- `GET /api/library?kind=artist&page=1` retorna 50 itens por página, ordenados por pontos acumulados (desempate por vendas, plays e nome). A contagem de plays inclui todos os scrobbles importados até o momento, mesmo na semana aberta; pontos e posições continuam considerando apenas semanas completas.
- `GET /api/items/artist/123` retorna resumo e trajetória de um item; artistas incluem álbuns e músicas, álbuns incluem músicas ouvidas naquele álbum, e músicas mostram álbuns associados aos scrobbles.

## Corrigir tags e mesclar duplicatas

A página `/settings/tags` permite buscar artistas, álbuns ou músicas, corrigir o nome exibido sem alterar o histórico e mesclar duplicatas. Antes de um merge, a prévia informa as semanas afetadas; a operação exige confirmação e recalcula somente essas semanas nos charts correspondentes. Álbuns e músicas só podem ser mesclados quando pertencem ao mesmo artista. Ao mesclar músicas, scrobbles duplicados no mesmo instante são consolidados e os charts de músicas e álbuns das semanas afetadas são recalculados. O merge não pode ser desfeito pela interface.

## Configurações dos charts

A página `/settings/charts` permite configurar fuso horário, dia inicial da semana, posições máximas, critério de desempate, pesos de vendas para álbuns e músicas e metas de certificação. Mudanças no calendário, no limite de posições ou no desempate recalculam o histórico; alterações nos pesos e nas metas atualizam os valores consultados sem reconstruir as edições dos charts. A fórmula de vendas é `peso de plays × plays + peso de pontos × pontos da posição`.

## Imagens dos charts

As imagens são consultadas fora das requisições da página e guardadas como URLs em `image_asset`; o site só lê o cache. O comando `npm run images:refresh` atualiza o chart completo mais recente; `npm run images:refresh-all` percorre todos os artistas, álbuns e faixas sem imagem no histórico. A busca usa Last.fm, Cover Art Archive para capas de álbuns com MBID e Spotify como fallback. As faixas recebem a capa do álbum que mais aparece no histórico daquela faixa. Resultados sem imagem também ficam em cache por 30 dias para evitar repetir buscas sem necessidade. Imagens do Spotify levam ao item de origem no Spotify.

Configure `SONORA_SPOTIFY_CLIENT_ID` e `SONORA_SPOTIFY_CLIENT_SECRET` no `.env`. Essas credenciais são usadas apenas pelo script no servidor; não as exponha em código de navegador nem em arquivos versionados.

O esquema também reserva tabelas para substituições de imagem por perfil. A tela de configuração para escolher substituições e o envio de arquivos próprios ainda não estão implementados.

O esquema é uma base de trabalho. Relações completas de artistas/álbuns/faixas, reconciliação de scrobbles removidos e geração das edições semanais serão adicionadas nas próximas etapas.

## Year-End Charts (YEC)

A página `/charts` oferece os charts semanais e os Year-End Charts. O YEC agrega diretamente os scrobbles por ano no fuso configurado no chart e apresenta até 100 artistas, álbuns e músicas por categoria. A prévia do ano corrente considera todos os scrobbles disponíveis de janeiro até o momento atual e é atualizada a cada sincronização. Anos anteriores aparecem como edições finais. Como o ranking é derivado dos scrobbles, a carga inicial não exige backfill adicional nem uma tabela de rankings duplicada.

- `GET /api/year-end` lista os anos com dados e sempre inclui o ano corrente para a prévia.
- `GET /api/year-end?year=2025` retorna as três categorias, métricas e estado parcial/final daquele ano.
