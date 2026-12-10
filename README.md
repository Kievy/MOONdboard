<div align="center">

<img src="icons/icon.png" width="112" alt="Ícone do MOONdboard">

# MOONdboard

**Seu moodboard infinito, local e offline.**<br>
Prints, fotos, GIFs, vídeos, notas e desenhos — tudo num só lugar, e tudo junto num só arquivo.

[![Release](https://img.shields.io/github/v/release/Kievy/MOONdboard?style=flat-square&color=007AFF&label=vers%C3%A3o)](https://github.com/Kievy/MOONdboard/releases/latest) [![Downloads](https://img.shields.io/github/downloads/Kievy/MOONdboard/total?style=flat-square&color=34C759&label=downloads)](https://github.com/Kievy/MOONdboard/releases) ![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-1D1D1F?style=flat-square&logo=windows11&logoColor=white) ![Rust](https://img.shields.io/badge/Rust-Tauri%202-1D1D1F?style=flat-square&logo=rust&logoColor=white)

<a href="https://github.com/Kievy/MOONdboard/releases/latest/download/MOONdboard_0.1.1_x64-setup.exe"><img src="https://img.shields.io/badge/Baixar%20instalador-.exe-007AFF?style=for-the-badge&logo=windows11&logoColor=white" alt="Baixar instalador"></a> &nbsp; <a href="https://github.com/Kievy/MOONdboard/releases/latest/download/MOONdboard_0.1.1_x64-portable.exe"><img src="https://img.shields.io/badge/Vers%C3%A3o%20port%C3%A1til-.exe-1D1D1F?style=for-the-badge&logo=windows11&logoColor=white" alt="Baixar versão portátil"></a>

<br><br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img src="docs/screenshot-light.png" alt="MOONdboard com um moodboard aberto" width="900">
</picture>

</div>

<br>

## ✨ O que dá para fazer

<table>
<tr>
<td width="50%" valign="top">

### 🖼️ Jogue tudo no quadro
Imagens, **GIFs animados**, **vídeos**, áudios e qualquer outro arquivo.
Arraste do Explorer, **cole um print** (`Win`+`Shift`+`S` → `Ctrl`+`V`) ou use *Adicionar mídia*. Links e textos colados viram cartões.

</td>
<td width="50%" valign="top">

### ✏️ Escreva e desenhe
Textos com **qualquer fonte instalada** (com busca), notas adesivas, caneta e marca-texto, borracha, formas, setas e **amostras de cor com HEX** — como num caderno de referências.

</td>
</tr>
<tr>
<td valign="top">

### 🧭 Canvas infinito
Zoom suave, pan com `Espaço` ou trackpad, seleção múltipla (redimensionar, **alinhar e distribuir**), camadas, bloquear, duplicar com `Alt`+arrastar e **desfazer/refazer**. Perdeu-se? `Ctrl`+`0` volta à origem.

</td>
<td valign="top">

### 📦 Salva levando tudo
Cada quadro vira **um único arquivo `.moond`** com todas as mídias dentro. Mande para alguém, guarde no pendrive, abra em outro PC — nada se perde.

</td>
</tr>
<tr>
<td valign="top">

### ⏯️ Mídia viva
GIFs e vídeos rodam no quadro e podem ser pausados pelo **botão direito**, pela barra de contexto ou com duplo clique — o GIF para no frame exato.

</td>
<td valign="top">

### 🛟 Sem perder trabalho
Autosave em segundo plano. Se o app fechar sem salvar, ele oferece **recuperar** tudo na próxima vez que abrir.

</td>
</tr>
</table>

## 🚀 Começando

1. **Baixe** o [instalador](https://github.com/Kievy/MOONdboard/releases/latest) e abra o MOONdboard.
2. **Arraste** fotos e vídeos para a janela, ou cole um print com `Ctrl`+`V`.
3. **Organize**, anote e desenhe. Clique duas vezes no vazio para escrever.
4. **Salve** com `Ctrl`+`S` — pronto, seu `.moond` leva tudo junto.

> [!NOTE]
> Os executáveis ainda não são assinados digitalmente. Se o Windows SmartScreen avisar na primeira vez, clique em **Mais informações → Executar assim mesmo**.

<details>
<summary><b>⌨️ Atalhos de teclado</b></summary>
<br>

| Ferramenta | Tecla | | Ação | Atalho |
|---|:---:|---|---|---|
| Selecionar | `V` | | Desfazer / refazer | `Ctrl Z` · `Ctrl Shift Z` |
| Mover tela | `H` ou `Espaço` | | Salvar / salvar como | `Ctrl S` · `Ctrl Shift S` |
| Texto | `T` | | Abrir / novo quadro | `Ctrl O` · `Ctrl N` |
| Nota | `N` | | Duplicar / excluir | `Ctrl D` · `Del` |
| Desenhar | `P` | | Zoom / ajustar à tela | `Ctrl ±` · `Ctrl 1` |
| Borracha | `E` | | Voltar à origem (0,0) | `Ctrl 0` · `Home` |
| Forma | `R` | | Trazer à frente / para trás | `Ctrl ]` · `Ctrl [` |
| Seta | `A` | | Alinhar ← ↔ → | `Alt A` · `Alt H` · `Alt D` |
| Amostra de cor | `C` | | Alinhar ↑ ↕ ↓ | `Alt W` · `Alt V` · `Alt S` |
| Link / mídia | `L` · `I` | | Distribuir | `Alt Shift H` · `Alt Shift V` |
|  |  | | Mover 1px / 8px | setas · `Shift` + setas |
|  |  | | Editar texto | `Enter` ou duplo clique |
|  |  | | Proporção livre | `Shift` + redimensionar |
|  |  | | Todos os atalhos | `?` |

</details>

## 📦 O formato `.moond`

Um `.moond` é um ZIP comum — dá até para abrir com qualquer descompactador:

```
meu-quadro.moond
├── manifest.json     app, versão do formato e data
├── board.json        título, posição da câmera e todos os itens
└── assets/           cópia de cada mídia usada no quadro
```

Só entram as mídias que estão de fato no quadro. Ao abrir, o conteúdo é extraído para uma pasta de sessão em `%LOCALAPPDATA%\dev.moondboard.app\sessions\`, limpa automaticamente.

## 🎨 Design

Interface no espírito do macOS — painéis de vidro, cantos suaves, tema claro e escuro e controles de janela integrados — construída sobre a **regra de 8**: todo espaçamento, tamanho e raio é múltiplo de 8, com `4` como meio-passo.

| Token | Valores |
|---|---|
| Espaçamento | `8` `16` `24` `32` `40` `48` `56` `64` |
| Controles | botões `40×40` · ícones `24` · painéis `48` (40 + 4 + 4) |
| Raios | `8` `16` `24` · interno concêntrico `12` (16 − 4) |
| Line-height | `16` `24` `32` `40` |
| Itens do quadro | nota `192` · texto `320` · cartões `320×96` · amostra `128×160` · mídia até `480` |

Ícones da [Reicon](https://reicon.dev) (MIT), embutidos no app para funcionar 100% offline.

## 🛠️ Compilando do código

**Requisitos (Windows):** [Rust](https://rustup.rs) e o Visual Studio Build Tools com a carga *Desenvolvimento para desktop com C++*. O WebView2 já vem no Windows 11.

```powershell
git clone https://github.com/Kievy/MOONdboard.git
cd MOONdboard

cargo run                # abre o app em modo dev
cargo test               # testes do empacotamento .moond
cargo build --release    # gera target\release\moondboard.exe
```

Para gerar o instalador (`.exe` NSIS, com associação de arquivos `.moond`):

```powershell
cargo install tauri-cli --version "^2"
cargo tauri build --bundles nsis
```

<details>
<summary><b>🗂️ Estrutura do projeto</b></summary>
<br>

```
src/
├── main.rs          comandos Tauri: sessão, importação, diálogos, salvar/abrir
└── storage.rs       sessões, empacotamento .moond (zip), recentes, autosave
ui/
├── index.html       layout
├── styles.css       tokens de design e componentes
└── js/
    ├── app.js       canvas, ferramentas, seleção, histórico, clipboard, GIFs
    ├── api.js       ponte com o Rust (com mock para abrir no navegador)
    └── icons.js     subconjunto dos ícones Reicon
tools/make_icon.py   gera icons/icon.png e icons/icon.ico
```

O backend em Rust cuida de tudo que toca o disco; a interface é HTML/CSS/JS puro, sem framework e sem etapa de build.

</details>

<br>

<div align="center">
<sub>Feito com 🌙 em Rust · ícones <a href="https://reicon.dev">Reicon</a></sub>
</div>
