// Desktop shell: a window showing the same pages as the extension, plus a tray icon,
// notifications, starting with Windows and a file for the progress.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, io, path::PathBuf, sync::{atomic::{AtomicBool, Ordering}, Mutex}};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_updater::{Updater, UpdaterExt};

const HIDDEN: &str = "--hidden"; // passed when started with Windows
const TRAY: &str = "main";
// The sites the pages link to: Jisho and the credits.
const LINKS: [&str; 5] = [
    "https://jisho.org/",
    "https://www.edrdg.org/",
    "https://www.tofugu.com/",
    "https://www.wanikani.com/",
    "https://creativecommons.org/",
];

// Whether to stay in the tray when the window is closed, so the reminder can appear.
struct KeepRunning(AtomicBool);

// A new version that has been downloaded, but not installed yet.
struct Download {
    version: String,
    details: serde_json::Value,
    installer: Vec<u8>,
}
struct Pending(Mutex<Option<Download>>);

// What to do after installing an update.
enum Then {
    Open,
    StayInTray,
    Quit,
}

type Result<T> = std::result::Result<T, String>;
fn text(error: impl ToString) -> String {
    error.to_string()
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn data_file(app: &AppHandle, name: &str) -> Result<PathBuf> {
    let dir = app.path().app_data_dir().map_err(text)?;
    fs::create_dir_all(&dir).map_err(text)?;
    Ok(dir.join(name))
}
const STATE: &str = "progress.json";
const TRIED: &str = "last-update.txt"; // the version of the last update started

#[tauri::command]
fn load_state(app: AppHandle) -> Result<Option<String>> {
    match fs::read_to_string(data_file(&app, STATE)?) {
        Ok(state) => Ok(Some(state)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(text(e)),
    }
}

// Written to a second file first, so a crash halfway can't damage the progress.
#[tauri::command(rename_all = "snake_case")]
fn save_state(app: AppHandle, text: String) -> Result<()> {
    let file = data_file(&app, STATE)?;
    let new = file.with_extension("new");
    fs::write(&new, text).map_err(|e| e.to_string())?;
    fs::rename(&new, &file).map_err(|e| e.to_string())
}

// Saves a backup in the downloads folder, without replacing an older one.
#[tauri::command]
fn save_backup(app: AppHandle, name: String, text: String) -> Result<String> {
    if name.contains(['/', '\\', ':']) {
        return Err("not a file name".into());
    }
    let paths = app.path();
    let dir = paths.download_dir().or_else(|_| paths.home_dir()).map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let (stem, extension) = name.rsplit_once('.').unwrap_or((&name, "json"));
    let file = (1..)
        .map(|n| match n {
            1 => dir.join(&name),
            n => dir.join(format!("{stem} ({n}).{extension}")),
        })
        .find(|file| !file.exists())
        .expect("there is always a free number");
    fs::write(&file, text).map_err(|e| e.to_string())?;
    Ok(file.display().to_string())
}

#[tauri::command]
fn show_status(app: AppHandle, keep: State<KeepRunning>, left: usize, reminder: bool) -> Result<()> {
    keep.0.store(reminder, Ordering::Relaxed);
    let status = match left {
        0 => "Kotsukotsu: all done".to_string(),
        n => format!("Kotsukotsu: {n} to do"),
    };
    match app.tray_by_id(TRAY) {
        Some(tray) => tray.set_tooltip(Some(status)).map_err(text),
        None => Ok(()),
    }
}

#[cfg(windows)]
#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Result<()> {
    use tauri_winrt_notification::Toast;
    let id = app.config().identifier.clone();
    Toast::new(&id)
        .title(&title)
        .text1(&body)
        .on_activated(move |_| {
            show(&app);
            Ok(())
        })
        .show()
        .map_err(text)
}

// Only Windows is supported; elsewhere the app is run for development.
#[cfg(not(windows))]
#[tauri::command]
fn notify(title: String, body: String) {
    println!("NOTIFICATION {title}: {body}");
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> Result<bool> {
    app.autolaunch().is_enabled().map_err(text)
}

#[tauri::command]
fn set_autostart(app: AppHandle, on: bool) -> Result<()> {
    let autostart = app.autolaunch();
    if on { autostart.enable() } else { autostart.disable() }.map_err(text)
}

#[tauri::command]
fn open_link(url: String) -> Result<()> {
    if !LINKS.iter().any(|site| url.starts_with(site)) {
        return Err("not one of the app's links".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(text)
}

// ---------- Updates ----------

fn updater(app: &AppHandle, then: Then) -> Result<Updater> {
    let builder = app.updater_builder().restart_after_install(false);
    // These are options of the installer: /R starts the app again, with what follows /ARGS.
    let builder = match then {
        Then::Open => builder.installer_args(["/R"]),
        Then::StayInTray => builder.installer_args(["/R", "/ARGS", HIDDEN]),
        Then::Quit => builder,
    };
    builder.build().map_err(text)
}

// Installs the downloaded update, if there is one. If that works, this closes the app.
fn install(app: &AppHandle, then: Then) -> Result<()> {
    let Some(download) = app.state::<Pending>().0.lock().map_err(text)?.take() else {
        return Ok(());
    };
    fs::write(data_file(app, TRIED)?, &download.version).map_err(text)?;
    match updater(app, then)?.restore_update(download.details).map_err(text)? {
        Some(update) => update.install(download.installer).map_err(text),
        None => Ok(()),
    }
}

// Installs it without being asked, while the app isn't being used. Only once for each
// version: if that didn't work, it would go on forever, so then it is left to the user.
fn install_quietly(app: &AppHandle, then: Then) {
    let tried = data_file(app, TRIED).and_then(|file| fs::read_to_string(file).map_err(text));
    let is_new = match app.state::<Pending>().0.lock() {
        Ok(pending) => pending.as_ref().is_some_and(|d| tried.as_ref() != Ok(&d.version)),
        Err(_) => false,
    };
    if is_new {
        let _ = install(app, then);
    }
}

// Looks for a new version and downloads it. Returns the version that is ready, if any.
#[tauri::command]
async fn check_update(app: AppHandle, pending: State<'_, Pending>) -> Result<Option<String>> {
    if let Some(download) = pending.0.lock().map_err(text)?.as_ref() {
        return Ok(Some(download.version.clone()));
    }
    let Some(update) = updater(&app, Then::Quit)?.check().await.map_err(text)? else {
        return Ok(None);
    };
    let installer = update.download(|_, _| {}, || {}).await.map_err(text)?; // checks the signature
    let version = update.version.clone();
    *pending.0.lock().map_err(text)? =
        Some(Download { version: version.clone(), details: update.raw_json, installer });

    let window = app.get_webview_window("main");
    if window.is_some_and(|w| !w.is_visible().unwrap_or(true)) {
        install_quietly(&app, Then::StayInTray);
    }
    Ok(Some(version))
}

#[tauri::command]
fn install_update(app: AppHandle) -> Result<()> {
    install(&app, Then::Open)
}

#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

fn main() {
    tauri::Builder::default()
        // First, so a second start only brings up the window of the first.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_autostart::Builder::new().args([HIDDEN]).build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(KeepRunning(AtomicBool::new(true)))
        .manage(Pending(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            load_state, save_state, save_backup, show_status, notify, get_autostart, set_autostart, open_link,
            check_update, install_update, app_version
        ])
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            TrayIconBuilder::with_id(TRAY)
                .icon(app.default_window_icon().expect("the app has an icon").clone())
                .tooltip("Kotsukotsu")
                .menu(&Menu::with_items(app, &[&open, &quit])?)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show(app),
                    _ => app.exit(0),
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show(tray.app_handle());
                    }
                })
                .build(app)?;
            if !std::env::args().any(|arg| arg == HIDDEN) {
                show(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<KeepRunning>().0.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                    install_quietly(window.app_handle(), Then::StayInTray);
                } else {
                    install_quietly(window.app_handle(), Then::Quit);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Kotsukotsu could not start");
}
