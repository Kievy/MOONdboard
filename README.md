# 🌙 MOONdboard

Moodboard **local** e infinito, escrito em **Rust** ([Tauri 2](https://tauri.app)) com interface leve em HTML/CSS/JS.
Jogue prints, fotos, GIFs, vídeos, áudios e arquivos. Escreva, desenhe e organize. Na hora de salvar, **tudo vai junto** num único arquivo `.moond`.

## Recursos

| | |
|---|---|
| **Mídia** | Imagens (PNG, JPG, WebP, SVG, AVIF), **GIFs animados**, **vídeos** (MP4, WebM, MOV*), áudio (MP3, WAV, OGG, M4A…) e qualquer arquivo (cartão que abre no app padrão) |
| **Entrada** | Arrastar e soltar do Explorer · **colar prints** (`Win+Shift+S` → `Ctrl+V`) · botão *Adicionar mídia* · colar links e textos |
| **Criar** | Texto (3 fontes, tamanho, negrito, alinhamento, cor) · notas adesivas · desenho livre com caneta e marca-texto · borracha · formas · setas · links · amostras de cor com HEX |
| **Reproduzir** | GIFs, vídeos e áudios com play/pause pelo botão direito, pela barra de contexto ou com duplo clique (o GIF pausa no frame exato) |
| **Organizar** | Canvas infinito · pan (Espaço / botão do meio / trackpad) · zoom (Ctrl+roda, pinça) · seleção múltipla · redimensionar · duplicar (Alt+arrastar) · camadas · bloquear |
| **Arquivo** | Salvar / Salvar como / Abrir · recentes · **autosave e recuperação** se o app fechar sem salvar · desfazer/refazer (100 passos) |
| **Visual** | Estilo Apple, tema claro/escuro, grade de 8pt, ícones [Reicon](https://reicon.dev) · janela sem barra do sistema, com fechar/minimizar/maximizar integrados (arraste pela barra superior, duplo clique maximiza) |

\* MOV com codec H.264 funciona; HEVC depende dos codecs do Windows.

## Formato `.moond`

É um ZIP comum:

```
meu-quadro.moond
├── manifest.json     { app, format, savedAt }
├── board.json        título, viewport e todos os itens
└── assets/           cópias de todas as mídias usadas no quadro
```

Só os arquivos realmente usados no quadro são empacotados. Ao abrir, o conteúdo é extraído para uma sessão em
`%LOCALAPPDATA%\dev.moondboard.app\sessions\` (limpa automaticamente).

## Rodar

Pré-requisitos (Windows): [Rust](https://rustup.rs) + **Visual Studio Build Tools** com a carga *Desenvolvimento para desktop com C++*. O WebView2 já vem no Windows 11.

```powershell
cargo run              # modo dev
cargo build --release  # gera target\release\moondboard.exe
cargo test             # testes do empacotamento .moond
```

Instalador (opcional, cria `.msi`/`.exe` e associa a extensão `.moond`):

```powershell
cargo install tauri-cli --version "^2"
cargo tauri build
```

## Atalhos

| Ação | Tecla |
|---|---|
| Selecionar / Mover tela | `V` / `H` ou segurar `Espaço` |
| Texto · Nota · Desenhar · Borracha | `T` · `N` · `P` · `E` |
| Forma · Seta · Cor · Link · Mídia | `R` · `A` · `C` · `L` · `I` |
| Editar texto selecionado | `Enter` ou duplo clique |
| Duplicar · Excluir | `Ctrl D` · `Del` |
| Desfazer · Refazer | `Ctrl Z` · `Ctrl Shift Z` |
| Salvar · Salvar como · Abrir · Novo | `Ctrl S` · `Ctrl Shift S` · `Ctrl O` · `Ctrl N` |
| Zoom · 100% · Ajustar | `Ctrl +/−` · `Ctrl 0` · `Ctrl 1` |
| Mover 1px / 8px | setas / `Shift` + setas |
| Todos os atalhos | `?` |

## Design: regra de 8

Todo espaçamento, tamanho e raio é múltiplo de **8** (com `4` como meio-passo para ajustes finos), definidos como tokens em
[`ui/styles.css`](ui/styles.css):

- Espaços `8 · 16 · 24 · 32 · 40 · 48 · 56 · 64`
- Botões `40×40` com ícones `24` · painéis `48` de altura (40 + 4 + 4)
- Raios `8 · 16 · 24` (interno concêntrico 12 = 16 − 4)
- Line-heights `16 · 24 · 32 · 40`
- Tamanhos padrão dos itens também: nota `192`, texto `320`, cartões `320×96`, amostra `128×160`, mídia até `480`

## Estrutura

```
src/main.rs        comandos Tauri (sessão, importação, diálogos, salvar/abrir)
src/storage.rs     sessões, empacotamento .moond (zip), recentes, autosave
ui/index.html      layout
ui/styles.css      tokens de design + componentes
ui/js/app.js       canvas, ferramentas, seleção, histórico, clipboard
ui/js/api.js       ponte com o Rust (com mock para abrir no navegador)
ui/js/icons.js     subconjunto dos ícones Reicon (MIT) embutido para uso offline
tools/make_icon.py gera icons/icon.png e icon.ico
```

Ícones: [Reicon](https://reicon.dev) — MIT.
