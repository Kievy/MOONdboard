// Sem console extra no Windows em builds de release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod storage;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use storage::{AssetInfo, RecentBoard, Result};
use tauri::ipc::{InvokeBody, Request};
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

struct AppState {
    /// `.../sessions`
    root: PathBuf,
    /// Pasta de configuração (lista de recentes).
    config_dir: PathBuf,
    /// Sessão do quadro aberto agora.
    session: Mutex<PathBuf>,
    /// Sessão de uma execução anterior com trabalho não salvo.
    recovery: Mutex<Option<PathBuf>>,
    /// Arquivo `.moond` passado na linha de comando (duplo clique no Explorer).
    launch_file: Mutex<Option<PathBuf>>,
}

impl AppState {
    fn session(&self) -> PathBuf {
        self.session.lock().unwrap().clone()
    }

    /// Troca a sessão atual e apaga a anterior.
    fn replace_session(&self, new: PathBuf) {
        let old = std::mem::replace(&mut *self.session.lock().unwrap(), new);
        let _ = fs::remove_dir_all(old);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionInfo {
    assets_dir: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedBoard {
    board: String,
    assets_dir: String,
    path: String,
}

fn session_info(session: &Path) -> SessionInfo {
    SessionInfo { assets_dir: storage::assets_dir(session).to_string_lossy().into_owned() }
}

fn media_filters() -> (&'static [&'static str], &'static [&'static str], &'static [&'static str]) {
    (
        &["png", "jpg", "jpeg", "jfif", "webp", "gif", "bmp", "svg", "avif"],
        &["mp4", "webm", "mov", "m4v", "ogv", "mkv"],
        &["mp3", "wav", "ogg", "m4a", "aac", "flac", "opus"],
    )
}

// ───────────────────────── sessão ─────────────────────────

#[tauri::command]
fn get_session(state: State<'_, AppState>) -> SessionInfo {
    session_info(&state.session())
}

#[tauri::command]
fn new_board(state: State<'_, AppState>) -> Result<SessionInfo> {
    let session = storage::create_session(&state.root)?;
    let info = session_info(&session);
    state.replace_session(session);
    Ok(info)
}

#[tauri::command]
async fn autosave(state: State<'_, AppState>, payload: String) -> Result<()> {
    fs::write(state.session().join(storage::AUTOSAVE_FILE), payload)
        .map_err(|e| format!("Falha no autosave: {e}"))
}

#[tauri::command]
fn clear_autosave(state: State<'_, AppState>) {
    let _ = fs::remove_file(state.session().join(storage::AUTOSAVE_FILE));
}

/// Devolve o autosave de uma execução anterior, se existir.
#[tauri::command]
fn get_recovery(state: State<'_, AppState>) -> Option<String> {
    let dir = state.recovery.lock().unwrap().clone()?;
    fs::read_to_string(dir.join(storage::AUTOSAVE_FILE)).ok()
}

/// `accept = true` adota a sessão recuperada; `false` a descarta.
#[tauri::command]
fn resolve_recovery(state: State<'_, AppState>, accept: bool) -> Option<SessionInfo> {
    let dir = state.recovery.lock().unwrap().take()?;
    if accept {
        let info = session_info(&dir);
        state.replace_session(dir);
        Some(info)
    } else {
        let _ = fs::remove_dir_all(dir);
        None
    }
}

// ───────────────────────── mídia ─────────────────────────

#[tauri::command]
async fn import_files(state: State<'_, AppState>, paths: Vec<String>) -> Result<Vec<AssetInfo>> {
    let session = state.session();
    Ok(paths
        .iter()
        .filter_map(|p| storage::import_file(&session, Path::new(p)).ok())
        .collect())
}

/// Recebe bytes crus (print colado). Cabeçalhos: `x-ext`, `x-name`.
#[tauri::command]
async fn import_bytes(state: State<'_, AppState>, request: Request<'_>) -> Result<AssetInfo> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Esperado corpo binário".into());
    };
    let header = |k: &str| {
        request
            .headers()
            .get(k)
            .and_then(|v| v.to_str().ok())
            .map(storage::percent_decode)
            .unwrap_or_default()
    };
    storage::import_bytes(&state.session(), bytes, &header("x-ext"), &header("x-name"))
}

#[tauri::command]
async fn pick_media(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<Vec<AssetInfo>> {
    let (img, vid, aud) = media_filters();
    let all: Vec<&str> = img.iter().chain(vid).chain(aud).copied().collect();
    let Some(files) = app
        .dialog()
        .file()
        .set_title("Adicionar ao quadro")
        .add_filter("Mídia", &all)
        .add_filter("Imagens e GIFs", img)
        .add_filter("Vídeos", vid)
        .add_filter("Áudio", aud)
        .add_filter("Qualquer arquivo", &["*"])
        .blocking_pick_files()
    else {
        return Ok(vec![]);
    };
    let session = state.session();
    Ok(files
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .filter_map(|p| storage::import_file(&session, &p).ok())
        .collect())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportAsset {
    /// Nome do arquivo na sessão (`assets/<name>`).
    name: String,
    /// Nome sugerido para o arquivo salvo (nome original da mídia).
    file_name: String,
}

/// Troca caracteres proibidos no Windows por `-`.
fn clean_file_name(s: &str) -> String {
    s.chars()
        .map(|c| if r#"\/:*?"<>|"#.contains(c) || c.is_control() { '-' } else { c })
        .collect::<String>()
        .trim()
        .trim_matches('.')
        .to_string()
}

/// Nome final: o original, garantindo a extensão real da mídia.
fn export_name(item: &ExportAsset) -> String {
    let ext = Path::new(&item.name).extension().and_then(|e| e.to_str()).unwrap_or("");
    let mut base = clean_file_name(&item.file_name);
    if base.is_empty() {
        base = item.name.clone();
    }
    let has_ext = Path::new(&base)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case(ext));
    if !ext.is_empty() && !has_ext {
        base = format!("{base}.{ext}");
    }
    base
}

/// `foto.png`, `foto (2).png`, `foto (3).png`…
fn unique_path(dir: &Path, file: &str) -> PathBuf {
    let first = dir.join(file);
    if !first.exists() {
        return first;
    }
    let p = Path::new(file);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(file);
    let ext = p.extension().and_then(|e| e.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    (2..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|c| !c.exists())
        .unwrap()
}

/// Copia mídias do quadro para fora: uma → "Salvar como"; várias → escolher pasta.
/// Devolve o destino, ou `None` se o usuário cancelar.
#[tauri::command]
async fn export_assets(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    items: Vec<ExportAsset>,
) -> Result<Option<String>> {
    if items.is_empty() || items.iter().any(|i| !storage::is_safe_name(&i.name)) {
        return Err("Mídia inválida".into());
    }
    let dir = storage::assets_dir(&state.session());
    let copy = |src: &Path, dest: &Path| {
        fs::copy(src, dest).map(|_| ()).map_err(|e| format!("Não foi possível salvar: {e}"))
    };

    if let [item] = items.as_slice() {
        let src = dir.join(&item.name);
        let file = export_name(item);
        let ext = Path::new(&file).extension().and_then(|e| e.to_str()).unwrap_or("").to_string();
        let mut dialog = app.dialog().file().set_title("Salvar mídia").set_file_name(&file);
        if !ext.is_empty() {
            dialog = dialog.add_filter(ext.to_uppercase(), &[ext.as_str()]);
        }
        let Some(dest) = dialog.blocking_save_file().and_then(|f| f.into_path().ok()) else {
            return Ok(None);
        };
        copy(&src, &dest)?;
        return Ok(Some(dest.to_string_lossy().into_owned()));
    }

    let Some(folder) = app
        .dialog()
        .file()
        .set_title("Salvar mídias na pasta")
        .blocking_pick_folder()
        .and_then(|f| f.into_path().ok())
    else {
        return Ok(None);
    };
    for item in &items {
        copy(&dir.join(&item.name), &unique_path(&folder, &export_name(item)))?;
    }
    Ok(Some(folder.to_string_lossy().into_owned()))
}

// ───────────────────────── quadros ─────────────────────────

#[tauri::command]
async fn pick_open(app: tauri::AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .set_title("Abrir quadro")
        .add_filter("MOONdboard", &[storage::BOARD_EXT])
        .blocking_pick_file()
        .and_then(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
async fn pick_save(app: tauri::AppHandle, suggested: String) -> Option<String> {
    let clean: String = suggested
        .chars()
        .map(|c| if r#"\/:*?"<>|"#.contains(c) { '-' } else { c })
        .collect();
    let name = format!("{}.{}", clean.trim().trim_end_matches(".moond"), storage::BOARD_EXT);
    app.dialog()
        .file()
        .set_title("Salvar quadro")
        .set_file_name(&name)
        .add_filter("MOONdboard", &[storage::BOARD_EXT])
        .blocking_save_file()
        .and_then(|f| f.into_path().ok())
        .map(|mut p| {
            if p.extension().map_or(true, |e| !e.eq_ignore_ascii_case(storage::BOARD_EXT)) {
                let mut s = p.into_os_string();
                s.push(".");
                s.push(storage::BOARD_EXT);
                p = PathBuf::from(s);
            }
            p.to_string_lossy().into_owned()
        })
}

#[tauri::command]
async fn save_board(state: State<'_, AppState>, path: String, board: String) -> Result<()> {
    let dest = PathBuf::from(&path);
    storage::save_board(&state.session(), &dest, &board)?;
    storage::push_recent(&state.config_dir, &dest, &storage::board_title(&board, &dest));
    Ok(())
}

#[tauri::command]
async fn open_board(state: State<'_, AppState>, path: String) -> Result<OpenedBoard> {
    let src = PathBuf::from(&path);
    let (session, board) = storage::open_board(&state.root, &src)?;
    storage::push_recent(&state.config_dir, &src, &storage::board_title(&board, &src));
    let assets_dir = session_info(&session).assets_dir;
    state.replace_session(session);
    Ok(OpenedBoard { board, assets_dir, path })
}

#[tauri::command]
fn recent_boards(state: State<'_, AppState>) -> Vec<RecentBoard> {
    storage::read_recent(&state.config_dir)
}

#[tauri::command]
fn take_launch_file(state: State<'_, AppState>) -> Option<String> {
    state
        .launch_file
        .lock()
        .unwrap()
        .take()
        .map(|p| p.to_string_lossy().into_owned())
}

// ───────────────────────── fontes ─────────────────────────

/// Famílias de fontes instaladas no sistema, em ordem alfabética.
#[tauri::command]
async fn list_fonts() -> Vec<String> {
    let mut db = fontdb::Database::new();
    db.load_system_fonts();
    let mut names: Vec<String> = db
        .faces()
        .filter_map(|f| f.families.first().map(|(name, _)| name.trim().to_string()))
        // `@Fonte` são variantes verticais (CJK); nomes com `.` costumam ser internos.
        .filter(|n| !n.is_empty() && !n.starts_with('@') && !n.starts_with('.'))
        .collect();
    names.sort_by_key(|n| n.to_lowercase());
    names.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    names
}

// ───────────────────────── abrir externos ─────────────────────────

#[tauri::command]
fn open_url(app: tauri::AppHandle, url: String) -> Result<()> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return Err("Somente links http(s)".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_asset(app: tauri::AppHandle, state: State<'_, AppState>, name: String) -> Result<()> {
    if !storage::is_safe_name(&name) {
        return Err("Nome inválido".into());
    }
    let path = storage::assets_dir(&state.session()).join(name);
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data = app.path().app_local_data_dir()?;
            let root = data.join("sessions");
            fs::create_dir_all(&root)?;
            let session = storage::create_session(&root).map_err(std::io::Error::other)?;
            let recovery = storage::sweep_sessions(&root, &session);
            let launch_file = std::env::args_os()
                .skip(1)
                .map(PathBuf::from)
                .find(|p| {
                    p.extension().is_some_and(|e| e.eq_ignore_ascii_case(storage::BOARD_EXT))
                        && p.is_file()
                });
            app.manage(AppState {
                root,
                config_dir: app.path().app_config_dir()?,
                session: Mutex::new(session),
                recovery: Mutex::new(recovery),
                launch_file: Mutex::new(launch_file),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_session,
            new_board,
            autosave,
            clear_autosave,
            get_recovery,
            resolve_recovery,
            import_files,
            import_bytes,
            pick_media,
            pick_open,
            pick_save,
            save_board,
            open_board,
            recent_boards,
            take_launch_file,
            open_url,
            open_asset,
            export_assets,
            list_fonts,
        ])
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o MOONdboard")
        .run(|app, event| {
            // Ao fechar: sessão sem autosave pendente é descartada.
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app.try_state::<AppState>() {
                    let session = state.session();
                    if !session.join(storage::AUTOSAVE_FILE).exists() {
                        let _ = fs::remove_dir_all(session);
                    }
                }
            }
        });
}
