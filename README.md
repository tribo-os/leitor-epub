# Leitor EPUB

Aplicativo do Tribo OS para ler EPUBs do Workspace, com sumário, posição de leitura, ajustes de fonte e tema, e marcadores. Para destacar um trecho, selecione o texto e use **Marcar trecho**. O marcador pode ter nota, categoria e hashtags. A busca em **Marcadores** reúne todos os livros da conta e aceita termos como `#estudo`.

O seletor começa em Livros. No Saci, use **Organizar para leitura** para preparar um EPUB que está em Downloads. O leitor abre arquivos com o manifesto `livro.json` na biblioteca Livros.

O serviço FastAPI do Tribo OS guarda os dados da conta em SQLite, em `/var/db/tribo-leitor`. A atualização do sistema registra o MIME `application/epub+zip` e dá preferência a este aplicativo quando instalado. A leitura apresenta o texto e as imagens locais do EPUB. Os arquivos são abertos em modo de leitura.

O pacote inclui fflate 0.8.2 com sua licença em `vendor/fflate-LICENSE`.
