use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::Manager;

#[derive(Clone, Debug)]
pub struct AutoDuckConfig {
    pub enabled: bool,
    pub depth: f32,           // 0.2..0.8 (e.g. 0.55 => duck down to 45% volume)
    pub threshold: f32,       // 0.01..0.25 peak meter threshold
    pub include_browsers: bool,
}

impl Default for AutoDuckConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            depth: 0.55,
            threshold: 0.035,
            include_browsers: false,
        }
    }
}

pub struct AutoDuckState(pub Arc<Mutex<AutoDuckConfig>>);

fn dispatch_duck(app: &tauri::AppHandle, mult: f32) {
    if let Some(window) = app.get_webview_window("main") {
        let js = format!(
            "window.__webAutoDuck && window.__webAutoDuck({:.3});",
            mult.clamp(0.1, 1.0)
        );
        let _ = window.eval(&js);
    }
}

#[cfg(target_os = "windows")]
fn query_process_exe_lower(pid: u32) -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    if pid == 0 {
        return None;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(handle);
        if !ok || len == 0 {
            return None;
        }
        let full = String::from_utf16_lossy(&buf[..len as usize]);
        let exe = full.rsplit(['\\', '/']).next()?.to_ascii_lowercase();
        Some(exe)
    }
}

#[cfg(target_os = "windows")]
fn is_duck_target(exe_lower: &str, include_browsers: bool) -> bool {
    const VOICE_APPS: &[&str] = &[
        "discord.exe",
        "discordptb.exe",
        "discordcanary.exe",
        "teamspeak3.exe",
        "ts3client_win64.exe",
        "ts5.exe",
        "telegram.exe",
        "zoom.exe",
        "skype.exe",
    ];
    if VOICE_APPS.contains(&exe_lower) {
        return true;
    }
    if include_browsers {
        const MEDIA_APPS: &[&str] = &[
            "chrome.exe",
            "msedge.exe",
            "firefox.exe",
            "opera.exe",
            "brave.exe",
            "yandex.exe",
            "vivaldi.exe",
            "vlc.exe",
            "mpv.exe",
        ];
        if MEDIA_APPS.contains(&exe_lower) {
            return true;
        }
    }
    false
}

#[cfg(target_os = "windows")]
fn poll_max_target_peak(
    enumerator: &windows::Win32::Media::Audio::IMMDeviceEnumerator,
    pid_cache: &mut std::collections::HashMap<u32, (String, Instant)>,
    own_pid: u32,
    include_browsers: bool,
) -> Option<f32> {
    use windows::core::Interface;
    use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
    use windows::Win32::Media::Audio::{
        eMultimedia, eRender, IAudioSessionControl2, IAudioSessionManager2,
    };
    use windows::Win32::System::Com::CLSCTX_ALL;

    unsafe {
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .ok()?;
        let mgr: IAudioSessionManager2 = device.Activate(CLSCTX_ALL, None).ok()?;
        let sessions = mgr.GetSessionEnumerator().ok()?;
        let count = sessions.GetCount().ok()?;
        let now = Instant::now();

        if pid_cache.len() > 64 {
            pid_cache.retain(|_, (_, at)| now.duration_since(*at) < Duration::from_secs(30));
        }

        let mut max_peak: f32 = 0.0;
        for i in 0..count {
            let Ok(ctrl) = sessions.GetSession(i) else {
                continue;
            };
            let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else {
                continue;
            };
            let Ok(pid) = ctrl2.GetProcessId() else {
                continue;
            };
            if pid == 0 || pid == own_pid {
                continue;
            }
            let exe = if let Some((cached, at)) = pid_cache.get(&pid) {
                if now.duration_since(*at) < Duration::from_secs(15) {
                    cached.clone()
                } else {
                    let fresh = query_process_exe_lower(pid).unwrap_or_default();
                    pid_cache.insert(pid, (fresh.clone(), now));
                    fresh
                }
            } else {
                let fresh = query_process_exe_lower(pid).unwrap_or_default();
                pid_cache.insert(pid, (fresh.clone(), now));
                fresh
            };
            if exe.is_empty() || !is_duck_target(&exe, include_browsers) {
                continue;
            }
            if let Ok(meter) = ctrl.cast::<IAudioMeterInformation>() {
                if let Ok(peak) = meter.GetPeakValue() {
                    if peak > max_peak {
                        max_peak = peak;
                    }
                }
            }
        }
        Some(max_peak)
    }
}

#[cfg(target_os = "windows")]
pub fn spawn_auto_duck_monitor(app_handle: tauri::AppHandle, cfg_arc: Arc<Mutex<AutoDuckConfig>>) {
    thread::spawn(move || {
        use std::collections::HashMap;
        use windows::Win32::Media::Audio::{IMMDeviceEnumerator, MMDeviceEnumerator};
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
        };

        let _com_ok = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).is_ok() };
        let mut enumerator: Option<IMMDeviceEnumerator> =
            unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok() };
        let mut pid_cache: HashMap<u32, (String, Instant)> = HashMap::new();
        let own_pid = std::process::id();
        let mut is_ducked = false;
        let mut last_loud_at: Option<Instant> = None;
        let mut last_sent_mult: f32 = 1.0;

        loop {
            let cfg = cfg_arc
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default();

            if !cfg.enabled {
                if is_ducked || (last_sent_mult - 1.0).abs() > 0.01 {
                    is_ducked = false;
                    last_loud_at = None;
                    last_sent_mult = 1.0;
                    dispatch_duck(&app_handle, 1.0);
                }
                thread::sleep(Duration::from_millis(350));
                continue;
            }

            if enumerator.is_none() {
                enumerator = unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok() };
            }
            let peak = enumerator
                .as_ref()
                .and_then(|en| poll_max_target_peak(en, &mut pid_cache, own_pid, cfg.include_browsers))
                .unwrap_or(0.0);
            let now = Instant::now();
            if peak >= cfg.threshold {
                last_loud_at = Some(now);
                let target_mult = (1.0 - cfg.depth).clamp(0.15, 0.92);
                if !is_ducked || (last_sent_mult - target_mult).abs() > 0.03 {
                    is_ducked = true;
                    last_sent_mult = target_mult;
                    dispatch_duck(&app_handle, target_mult);
                }
            } else if is_ducked {
                // 680ms hold-release hysteresis so pauses between spoken words don't pump music
                let release = last_loud_at
                    .map(|t| now.duration_since(t) >= Duration::from_millis(680))
                    .unwrap_or(true);
                if release {
                    is_ducked = false;
                    last_loud_at = None;
                    last_sent_mult = 1.0;
                    dispatch_duck(&app_handle, 1.0);
                }
            }

            thread::sleep(Duration::from_millis(120));
        }

        #[allow(unreachable_code)]
        if _com_ok {
            unsafe { CoUninitialize(); }
        }
    });
}

#[cfg(not(target_os = "windows"))]
pub fn spawn_auto_duck_monitor(_app_handle: tauri::AppHandle, _cfg_arc: Arc<Mutex<AutoDuckConfig>>) {}
