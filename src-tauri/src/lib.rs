mod autoduck;

use autoduck::{spawn_auto_duck_monitor, AutoDuckConfig, AutoDuckState};
use std::fs;
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[cfg(target_os = "windows")]
#[repr(C)]
struct WinPoint {
    x: i32,
    y: i32,
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct WinMsg {
    hwnd: isize,
    message: u32,
    wparam: usize,
    lparam: isize,
    time: u32,
    pt: WinPoint,
}

#[cfg(target_os = "windows")]
#[link(name = "user32")]
extern "system" {
    fn FindWindowW(lp_class_name: *const u16, lp_window_name: *const u16) -> isize;
    fn IsIconic(hwnd: isize) -> i32;
    fn ShowWindow(hwnd: isize, n_cmd_show: i32) -> i32;
    fn SetForegroundWindow(hwnd: isize) -> i32;
    fn RegisterHotKey(hwnd: isize, id: i32, fs_modifiers: u32, vk: u32) -> i32;
    fn UnregisterHotKey(hwnd: isize, id: i32) -> i32;
    fn GetMessageW(lp_msg: *mut WinMsg, hwnd: isize, wmsg_filter_min: u32, wmsg_filter_max: u32) -> i32;
}

#[cfg(target_os = "windows")]
struct SingleInstanceGuard(windows::Win32::Foundation::HANDLE);

#[cfg(target_os = "windows")]
impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = windows::Win32::Foundation::CloseHandle(self.0);
        }
    }
}

#[cfg(target_os = "windows")]
fn acquire_single_instance_lock() -> Option<SingleInstanceGuard> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
    use windows::Win32::System::Threading::CreateMutexW;

    let name: Vec<u16> = "Local\\WEB_Player_SingleInstance_v1\0".encode_utf16().collect();
    // Retry briefly (up to ~600ms) so rapid restarts wait cleanly for an exiting process to release WebView2 locks
    for attempt in 0..6 {
        unsafe {
            if let Ok(handle) = CreateMutexW(None, false, PCWSTR(name.as_ptr())) {
                if GetLastError() == ERROR_ALREADY_EXISTS {
                    let _ = CloseHandle(handle);
                    if attempt < 5 {
                        thread::sleep(Duration::from_millis(120));
                        continue;
                    }
                    return None;
                }
                return Some(SingleInstanceGuard(handle));
            }
        }
        break;
    }
    None
}

#[cfg(not(target_os = "windows"))]
struct SingleInstanceGuard;

#[cfg(not(target_os = "windows"))]
fn acquire_single_instance_lock() -> Option<SingleInstanceGuard> {
    Some(SingleInstanceGuard)
}

#[cfg(target_os = "windows")]
fn focus_existing_window() -> bool {
    let title: Vec<u16> = "WEB\0".encode_utf16().collect();
    unsafe {
        let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
        if hwnd != 0 {
            if IsIconic(hwnd) != 0 {
                ShowWindow(hwnd, 9); // SW_RESTORE
            } else {
                ShowWindow(hwnd, 5); // SW_SHOW
            }
            SetForegroundWindow(hwnd);
            return true;
        }
    }
    false
}

#[cfg(not(target_os = "windows"))]
fn focus_existing_window() -> bool {
    false
}

struct BackendGuard(Arc<Mutex<Option<Child>>>);
struct CloseToTrayState(Arc<AtomicBool>);

impl BackendGuard {
    fn kill(&self) {
        if let Ok(mut guard) = self.0.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

fn dispatch_media_action(app: &tauri::AppHandle, action: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let js = format!(
            "window.__webMediaAction && window.__webMediaAction('{}');",
            action
        );
        let _ = window.eval(&js);
    }
}

fn restore_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn trigger_clean_exit(app: &tauri::AppHandle) {
    if let Some(bg) = app.try_state::<BackendGuard>() {
        bg.kill();
    }
    app.exit(0);
    thread::spawn(|| {
        thread::sleep(Duration::from_millis(350));
        std::process::exit(0);
    });
}

#[cfg(target_os = "windows")]
fn spawn_global_media_hotkeys(app_handle: tauri::AppHandle) {
    thread::spawn(move || {
        const WM_HOTKEY: u32 = 0x0312;
        const MOD_NOREPEAT: u32 = 0x4000;
        const MOD_ALT: u32 = 0x0001;
        const MOD_CONTROL: u32 = 0x0002;
        const VK_MEDIA_NEXT_TRACK: u32 = 0xB0;
        const VK_MEDIA_PREV_TRACK: u32 = 0xB1;
        const VK_MEDIA_STOP: u32 = 0xB2;
        const VK_MEDIA_PLAY_PAUSE: u32 = 0xB3;
        const VK_SPACE: u32 = 0x20;
        const VK_LEFT: u32 = 0x25;
        const VK_RIGHT: u32 = 0x27;

        unsafe {
            // Dedicated hardware media keys
            let _ = RegisterHotKey(0, 1, MOD_NOREPEAT, VK_MEDIA_PLAY_PAUSE);
            let _ = RegisterHotKey(0, 2, MOD_NOREPEAT, VK_MEDIA_NEXT_TRACK);
            let _ = RegisterHotKey(0, 3, MOD_NOREPEAT, VK_MEDIA_PREV_TRACK);
            let _ = RegisterHotKey(0, 4, MOD_NOREPEAT, VK_MEDIA_STOP);
            // Universal fallback shortcuts (Ctrl+Alt+Space / Left / Right)
            let _ = RegisterHotKey(0, 11, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_SPACE);
            let _ = RegisterHotKey(0, 12, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_RIGHT);
            let _ = RegisterHotKey(0, 13, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_LEFT);

            let mut msg = WinMsg {
                hwnd: 0,
                message: 0,
                wparam: 0,
                lparam: 0,
                time: 0,
                pt: WinPoint { x: 0, y: 0 },
            };

            while GetMessageW(&mut msg, 0, 0, 0) > 0 {
                if msg.message == WM_HOTKEY {
                    match msg.wparam {
                        1 | 11 => dispatch_media_action(&app_handle, "toggle"),
                        2 | 12 => dispatch_media_action(&app_handle, "next"),
                        3 | 13 => dispatch_media_action(&app_handle, "prev"),
                        4 => dispatch_media_action(&app_handle, "pause"),
                        _ => {}
                    }
                }
            }

            for id in [1, 2, 3, 4, 11, 12, 13] {
                let _ = UnregisterHotKey(0, id);
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn spawn_global_media_hotkeys(_app_handle: tauri::AppHandle) {}

#[tauri::command]
fn win_minimize(window: tauri::Window) {
    let _ = window.minimize();
}

#[tauri::command]
fn win_toggle_maximize(window: tauri::Window) {
    if let Ok(is_max) = window.is_maximized() {
        if is_max {
            let _ = window.unmaximize();
        } else {
            let _ = window.maximize();
        }
    }
}

#[tauri::command]
fn win_close(app: tauri::AppHandle, window: tauri::Window, close_to_tray: tauri::State<'_, CloseToTrayState>) {
    if close_to_tray.0.load(Ordering::Relaxed) {
        let _ = window.hide();
    } else {
        trigger_clean_exit(&app);
    }
}

#[tauri::command]
fn win_quit(app: tauri::AppHandle) {
    trigger_clean_exit(&app);
}

#[tauri::command]
fn set_close_to_tray(enabled: bool, close_to_tray: tauri::State<'_, CloseToTrayState>) {
    close_to_tray.0.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn set_auto_duck(
    enabled: bool,
    depth: f32,
    threshold: f32,
    include_browsers: bool,
    duck_state: tauri::State<'_, AutoDuckState>,
) {
    if let Ok(mut cfg) = duck_state.0.lock() {
        cfg.enabled = enabled;
        cfg.depth = depth.clamp(0.15, 0.85);
        cfg.threshold = threshold.clamp(0.008, 0.25);
        cfg.include_browsers = include_browsers;
    }
}

#[tauri::command]
fn win_start_dragging(window: tauri::Window) {
    let _ = window.start_dragging();
}

fn is_backend_ready() -> bool {
    use std::io::{Read, Write};
    let addr: SocketAddr = "127.0.0.1:3000".parse().unwrap();
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(120)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(150)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(150)));
    if stream
        .write_all(b"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:3000\r\nConnection: close\r\n\r\n")
        .is_err()
    {
        return false;
    }
    let mut buf = [0u8; 256];
    let n = stream.read(&mut buf).unwrap_or(0);
    if n == 0 {
        return false;
    }
    let resp = String::from_utf8_lossy(&buf[..n]);
    resp.contains("web-player")
}

#[cfg(target_os = "windows")]
fn attach_child_to_kill_job(child: &Child) {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    unsafe {
        if let Ok(job) = CreateJobObjectW(None, None) {
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let _ = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            let proc_handle = HANDLE(child.as_raw_handle());
            let _ = AssignProcessToJobObject(job, proc_handle);
            // Intentionally keep job handle alive for the lifetime of the process so OS closes it & kills child on crash/exit
            std::mem::forget(job);
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn attach_child_to_kill_job(_child: &Child) {}

fn find_app_root() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|p| p.to_path_buf());
        for _ in 0..5 {
            if let Some(d) = dir {
                if d.join("server.js").is_file() {
                    return Some(d);
                }
                dir = d.parent().map(|p| p.to_path_buf());
            } else {
                break;
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        if cwd.join("server.js").is_file() {
            return Some(cwd);
        }
    }
    None
}

fn find_node_binary(root: &PathBuf) -> PathBuf {
    let mut candidates: Vec<PathBuf> = Vec::new();
    // 1. Portable bundled node.exe next to WEB.exe or inside app root/bin/
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join("bin").join("node.exe"));
            candidates.push(exe_dir.join("node.exe"));
        }
    }
    candidates.push(root.join("bin").join("node.exe"));
    candidates.push(root.join("node.exe"));
    // 2. Standard system Node.js install paths
    candidates.push(PathBuf::from(r"C:\Program Files\nodejs\node.exe"));
    candidates.push(PathBuf::from(r"C:\Program Files (x86)\nodejs\node.exe"));

    for c in &candidates {
        if c.is_file() {
            return c.clone();
        }
    }
    // 3. Fallback to PATH
    PathBuf::from("node")
}

fn ensure_backend_started() -> Option<Child> {
    if is_backend_ready() {
        return None;
    }

    let root = find_app_root()?;
    let node_bin = find_node_binary(&root);
    let mut cmd = Command::new(&node_bin);
    cmd.arg("server.js")
        .current_dir(&root)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().ok().or_else(|| {
        let mut fallback = Command::new("node");
        fallback
            .arg("server.js")
            .current_dir(&root)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(target_os = "windows")]
        {
            fallback.creation_flags(CREATE_NO_WINDOW);
        }
        fallback.spawn().ok()
    })?;

    attach_child_to_kill_job(&child);

    let deadline = Instant::now() + Duration::from_secs(6);
    while Instant::now() < deadline {
        if is_backend_ready() {
            break;
        }
        if let Ok(Some(_)) = child.try_wait() {
            return None;
        }
        thread::sleep(Duration::from_millis(50));
    }

    Some(child)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let log_root = find_app_root();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(ref root) = log_root {
            let log_path = root.join("data").join("crash.log");
            let _ = fs::create_dir_all(root.join("data"));
            let _ = fs::write(&log_path, format!("{info}\n"));
        }
    }));

    let _instance_guard = match acquire_single_instance_lock() {
        Some(g) => g,
        None => {
            focus_existing_window();
            std::process::exit(0);
        }
    };

    if focus_existing_window() {
        std::process::exit(0);
    }

    let backend_arc: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(ensure_backend_started()));
    let backend_cleanup = Arc::clone(&backend_arc);
    let close_to_tray_arc = Arc::new(AtomicBool::new(true));
    let close_to_tray_evt = Arc::clone(&close_to_tray_arc);
    let auto_duck_arc = Arc::new(Mutex::new(AutoDuckConfig::default()));
    let auto_duck_bg = Arc::clone(&auto_duck_arc);

    let app = tauri::Builder::default()
        .manage(BackendGuard(backend_arc))
        .manage(CloseToTrayState(close_to_tray_arc))
        .manage(AutoDuckState(auto_duck_arc))
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_icon(tauri::include_image!("icons/128x128@2x.png"));
            }

            // Native Windows System Tray with playback controls + Clean Quit
            let show_i = MenuItem::with_id(app, "tray_show", "Открыть WEB", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let toggle_i = MenuItem::with_id(app, "tray_toggle", "Плей / Пауза", true, None::<&str>)?;
            let next_i = MenuItem::with_id(app, "tray_next", "Следующий трек", true, None::<&str>)?;
            let prev_i = MenuItem::with_id(app, "tray_prev", "Предыдущий трек", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit_i = MenuItem::with_id(app, "tray_quit", "Выйти", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &sep1, &toggle_i, &next_i, &prev_i, &sep2, &quit_i])?;

            let _tray = TrayIconBuilder::with_id("web-tray")
                .icon(tauri::include_image!("icons/32x32.png"))
                .tooltip("WEB")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app_handle, event| match event.id.as_ref() {
                    "tray_show" => restore_main_window(app_handle),
                    "tray_toggle" => dispatch_media_action(app_handle, "toggle"),
                    "tray_next" => dispatch_media_action(app_handle, "next"),
                    "tray_prev" => dispatch_media_action(app_handle, "prev"),
                    "tray_quit" => trigger_clean_exit(app_handle),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        restore_main_window(tray.app_handle());
                    }
                })
                .build(app)?;

            spawn_global_media_hotkeys(app.handle().clone());
            spawn_auto_duck_monitor(app.handle().clone(), auto_duck_bg);
            Ok(())
        })
        .on_window_event(move |window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if close_to_tray_evt.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    trigger_clean_exit(window.app_handle());
                }
            }
            tauri::WindowEvent::Destroyed => {
                trigger_clean_exit(window.app_handle());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            win_minimize,
            win_toggle_maximize,
            win_close,
            win_quit,
            set_close_to_tray,
            set_auto_duck,
            win_start_dragging
        ])
        .build(tauri::generate_context!());

    let app = match app {
        Ok(a) => a,
        Err(err) => {
            let msg = err.to_string();
            // Graceful exit if WebView2 user-data-dir is transiently busy (0x800700AA) during double-launch
            if msg.contains("0x800700AA") || msg.contains("800700AA") {
                focus_existing_window();
                if let Ok(mut guard) = backend_cleanup.lock() {
                    if let Some(mut child) = guard.take() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
                std::process::exit(0);
            }
            panic!("error while building tauri application: {msg}");
        }
    };

    app.run(move |_app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Ok(mut guard) = backend_cleanup.lock() {
                if let Some(mut child) = guard.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
            std::process::exit(0);
        }
    });
}
