//! Armazenamento do MOONdboard.
//!
//! Cada quadro aberto vive numa *sessão*: uma pasta temporária em
//! `%LOCALAPPDATA%/dev.moondboard.app/sessions/<id>/` com `assets/` (todas as
//! mídias copiadas para lá) e, opcionalmente, `autosave.json`.
//!
//! Ao salvar, tudo vira um único arquivo `.moond` (um ZIP) contendo
//! `manifest.json`, `board.json` e `assets/*` — o quadro "leva tudo".

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub const BOARD_FILE: &str = "board.json";
pub const MANIFEST_FILE: &str = "manifest.json";
pub const ASSETS_DIR: &str = "assets";
pub const AUTOSAVE_FILE: &str = "autosave.json";
pub const BOARD_EXT: &str = "moond";
const MAX_RECENT: usize = 12;

pub type Result<T> = std::result::Result<T, String>;

fn err<E: std::fmt::Display>(context: &str) -> impl FnOnce(E) -> String + '_ {
    move |e| format!("{context}: {e}")
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AssetInfo {
    /// Nome do arquivo dentro de `assets/` (ex.: `3f2a….png`).
    pub name: String,
    /// `image` | `video` | `audio` | `file`
    pub kind: String,
    /// Nome original, para exibir em cartões de arquivo/áudio.
    pub original_name: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecentBoard {
    pub path: String,
    pub title: String,
    pub opened_at: u64,
}

pub fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

/// Nomes de asset aceitos: só ASCII alfanumérico, `.`, `-`, `_` — impede
/// path traversal ao extrair um `.moond` vindo de qualquer lugar.
pub fn is_safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
}

pub fn sanitize_ext(ext: &str) -> String {
    let e: String = ext
        .trim_start_matches('.')
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect::<String>()
        .to_ascii_lowercase();
    if e.is_empty() {
        "bin".into()
    } else {
        e
    }
}

pub fn kind_for_ext(ext: &str) -> &'static str {
    match ext {
        "png" | "jpg" | "jpeg" | "jfif" | "webp" | "gif" | "bmp" | "svg" | "avif" | "ico" => "image",
        "mp4" | "webm" | "mov" | "m4v" | "ogv" | "mkv" => "video",
        "mp3" | "wav" | "ogg" | "oga" | "m4a" | "aac" | "flac" | "opus" => "audio",
        _ => "file",
    }
}

pub fn create_session(root: &Path) -> Result<PathBuf> {
    let dir = root.join(new_id());
    fs::create_dir_all(dir.join(ASSETS_DIR)).map_err(err("Não foi possível criar a sessão"))?;
    Ok(dir)
}

pub fn assets_dir(session: &Path) -> PathBuf {
    session.join(ASSETS_DIR)
}

/// Copia um arquivo do disco para dentro da sessão.
pub fn import_file(session: &Path, src: &Path) -> Result<AssetInfo> {
    if !src.is_file() {
        return Err(format!("Não é um arquivo: {}", src.display()));
    }
    let ext = sanitize_ext(&src.extension().map(|e| e.to_string_lossy()).unwrap_or_default());
    let name = format!("{}.{}", new_id(), ext);
    fs::copy(src, assets_dir(session).join(&name)).map_err(err("Falha ao copiar arquivo"))?;
    Ok(AssetInfo {
        kind: kind_for_ext(&ext).into(),
        original_name: src
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| name.clone()),
        name,
    })
}

/// Grava bytes (ex.: print colado da área de transferência) na sessão.
pub fn import_bytes(session: &Path, bytes: &[u8], ext: &str, original_name: &str) -> Result<AssetInfo> {
    let ext = sanitize_ext(ext);
    let name = format!("{}.{}", new_id(), ext);
    fs::write(assets_dir(session).join(&name), bytes).map_err(err("Falha ao gravar mídia"))?;
    Ok(AssetInfo {
        kind: kind_for_ext(&ext).into(),
        original_name: if original_name.is_empty() { name.clone() } else { original_name.into() },
        name,
    })
}

/// Coleta os assets realmente referenciados pelo quadro.
fn referenced_assets(board: &serde_json::Value) -> HashSet<String> {
    board
        .get("items")
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|it| it.get("asset").and_then(|a| a.as_str()))
                .filter(|a| is_safe_name(a))
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

/// Empacota quadro + mídias num `.moond`. Escreve num `.tmp` e renomeia,
/// para nunca deixar um arquivo corrompido se algo falhar no meio.
pub fn save_board(session: &Path, dest: &Path, board_json: &str) -> Result<()> {
    let board: serde_json::Value =
        serde_json::from_str(board_json).map_err(err("Quadro inválido"))?;
    let assets = referenced_assets(&board);

    let tmp = dest.with_extension(format!("{BOARD_EXT}.tmp"));
    let write = || -> std::result::Result<(), Box<dyn std::error::Error>> {
        let mut zip = ZipWriter::new(BufWriter::new(File::create(&tmp)?));
        let deflate = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        // Mídia já é comprimida: guardar "stored" é bem mais rápido.
        let stored = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Stored)
            .large_file(true);

        zip.start_file(MANIFEST_FILE, deflate)?;
        zip.write_all(
            serde_json::json!({ "app": "MOONdboard", "format": 1, "savedAt": now_secs() })
                .to_string()
                .as_bytes(),
        )?;
        zip.start_file(BOARD_FILE, deflate)?;
        zip.write_all(board_json.as_bytes())?;

        let mut names: Vec<_> = assets.iter().collect();
        names.sort();
        for name in names {
            let path = assets_dir(session).join(name);
            if path.is_file() {
                zip.start_file(format!("{ASSETS_DIR}/{name}"), stored)?;
                io::copy(&mut File::open(&path)?, &mut zip)?;
            }
        }
        zip.finish()?.flush()?;
        Ok(())
    };

    if let Err(e) = write() {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Falha ao salvar: {e}"));
    }
    fs::rename(&tmp, dest).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Falha ao salvar: {e}")
    })
}

/// Abre um `.moond` numa sessão nova. Retorna (sessão, board.json).
pub fn open_board(root: &Path, src: &Path) -> Result<(PathBuf, String)> {
    let file = File::open(src).map_err(err("Não foi possível abrir o arquivo"))?;
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(err("Arquivo .moond inválido"))?;
    let session = create_session(root)?;

    let extract = |zip: &mut ZipArchive<BufReader<File>>| -> std::result::Result<Option<String>, Box<dyn std::error::Error>> {
        let mut board = None;
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i)?;
            if entry.is_dir() {
                continue;
            }
            let name = entry.name().to_string();
            if name == BOARD_FILE {
                let mut s = String::new();
                entry.read_to_string(&mut s)?;
                board = Some(s);
            } else if let Some(asset) = name.strip_prefix(&format!("{ASSETS_DIR}/")) {
                if is_safe_name(asset) {
                    let mut out = BufWriter::new(File::create(assets_dir(&session).join(asset))?);
                    io::copy(&mut entry, &mut out)?;
                    out.flush()?;
                }
            }
        }
        Ok(board)
    };

    match extract(&mut zip) {
        Ok(Some(board)) => Ok((session, board)),
        Ok(None) => {
            let _ = fs::remove_dir_all(&session);
            Err("Arquivo .moond inválido: board.json não encontrado".into())
        }
        Err(e) => {
            let _ = fs::remove_dir_all(&session);
            Err(format!("Falha ao abrir: {e}"))
        }
    }
}

/// Na inicialização: apaga sessões antigas sem autosave e devolve a mais
/// recente que tenha autosave (trabalho não salvo de uma execução anterior).
pub fn sweep_sessions(root: &Path, keep: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(root).ok()?;
    let mut candidates: Vec<(SystemTime, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() || path == keep {
            continue;
        }
        let autosave = path.join(AUTOSAVE_FILE);
        match fs::metadata(&autosave).and_then(|m| m.modified()) {
            Ok(modified) => candidates.push((modified, path)),
            Err(_) => {
                let _ = fs::remove_dir_all(&path);
            }
        }
    }
    candidates.sort_by(|a, b| b.0.cmp(&a.0));
    let mut iter = candidates.into_iter();
    let newest = iter.next().map(|(_, p)| p);
    for (_, old) in iter {
        let _ = fs::remove_dir_all(old);
    }
    newest
}

pub fn read_recent(config_dir: &Path) -> Vec<RecentBoard> {
    fs::read_to_string(config_dir.join("recent.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<RecentBoard>>(&s).ok())
        .unwrap_or_default()
        .into_iter()
        .filter(|r| Path::new(&r.path).is_file())
        .collect()
}

pub fn push_recent(config_dir: &Path, path: &Path, title: &str) {
    let path_str = path.to_string_lossy().into_owned();
    let mut list = read_recent(config_dir);
    list.retain(|r| !r.path.eq_ignore_ascii_case(&path_str));
    list.insert(
        0,
        RecentBoard { path: path_str, title: title.to_string(), opened_at: now_secs() },
    );
    list.truncate(MAX_RECENT);
    if fs::create_dir_all(config_dir).is_ok() {
        if let Ok(json) = serde_json::to_string_pretty(&list) {
            let _ = fs::write(config_dir.join("recent.json"), json);
        }
    }
}

/// Lê o título salvo dentro de board.json (para a lista de recentes).
pub fn board_title(board_json: &str, fallback: &Path) -> String {
    serde_json::from_str::<serde_json::Value>(board_json)
        .ok()
        .and_then(|v| v.get("title").and_then(|t| t.as_str()).map(str::to_owned))
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| {
            fallback
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Sem título".into())
        })
}

/// Decodifica `%XX` (o JS manda nomes de arquivo via `encodeURIComponent`).
pub fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = |b: u8| (b as char).to_digit(16);
            if let (Some(h), Some(l)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_names() {
        assert!(is_safe_name("abc123.png"));
        assert!(!is_safe_name("../evil.png"));
        assert!(!is_safe_name("a/b.png"));
        assert!(!is_safe_name("a\\b.png"));
        assert!(!is_safe_name(".hidden"));
        assert!(!is_safe_name(""));
    }

    #[test]
    fn decode() {
        assert_eq!(percent_decode("Captura%20de%20tela.png"), "Captura de tela.png");
        assert_eq!(percent_decode("caf%C3%A9.jpg"), "café.jpg");
        assert_eq!(percent_decode("100%"), "100%");
    }

    #[test]
    fn roundtrip() {
        let root = std::env::temp_dir().join(format!("moond-test-{}", new_id()));
        let session = create_session(&root).unwrap();
        let a = import_bytes(&session, b"hello", "PNG", "x.png").unwrap();
        assert_eq!(a.kind, "image");
        let board = format!(r#"{{"title":"T","items":[{{"id":"1","asset":"{}"}}]}}"#, a.name);
        let dest = root.join("q.moond");
        save_board(&session, &dest, &board).unwrap();
        let (s2, json) = open_board(&root, &dest).unwrap();
        assert_eq!(json, board);
        assert_eq!(fs::read(assets_dir(&s2).join(&a.name)).unwrap(), b"hello");
        fs::remove_dir_all(root).unwrap();
    }
}
