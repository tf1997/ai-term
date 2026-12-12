use tauri::Window;

#[cfg(windows)]
mod win32 {
    use std::ffi::c_void;

    #[repr(C)]
    struct Margins {
        cx_left_width: i32,
        cx_right_width: i32,
        cy_top_height: i32,
        cy_bottom_height: i32,
    }

    const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWA_BORDER_COLOR: u32 = 34;
    const DWMWA_CAPTION_COLOR: u32 = 35;
    const DWMWCP_ROUND: u32 = 2;

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: *mut c_void,
            dw_attribute: u32,
            pv_attribute: *const c_void,
            cb_attribute: u32,
        ) -> i32;
        fn DwmExtendFrameIntoClientArea(hwnd: *mut c_void, p_mar_inset: *const Margins) -> i32;
    }

    pub fn configure_window(window: &tauri::Window, dark: bool) {
        let _ = window.set_decorations(false);
        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        let raw_hwnd = hwnd.0 as *mut c_void;
        let corner = DWMWCP_ROUND;
        let margins = Margins {
            cx_left_width: 1,
            cx_right_width: 1,
            cy_top_height: 1,
            cy_bottom_height: 1,
        };
        unsafe {
            let _ = DwmSetWindowAttribute(
                raw_hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner as *const u32 as *const c_void,
                std::mem::size_of::<u32>() as u32,
            );
            let _ = DwmExtendFrameIntoClientArea(raw_hwnd, &margins);
        }
        apply_theme(window, dark);
    }

    pub fn apply_theme(window: &tauri::Window, dark: bool) {
        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        let raw_hwnd = hwnd.0 as *mut c_void;
        let dark_flag: i32 = if dark { 1 } else { 0 };
        // Win32 COLORREF uses 0x00BBGGRR byte order.
        let border_color: u32 = if dark { 0x0032_2822 } else { 0x00DE_D7D0 };
        let caption_color: u32 = if dark { 0x0018_1310 } else { 0x00F6_F3F1 };
        unsafe {
            let _ = DwmSetWindowAttribute(
                raw_hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                &dark_flag as *const i32 as *const c_void,
                std::mem::size_of::<i32>() as u32,
            );
            let _ = DwmSetWindowAttribute(
                raw_hwnd,
                DWMWA_BORDER_COLOR,
                &border_color as *const u32 as *const c_void,
                std::mem::size_of::<u32>() as u32,
            );
            let _ = DwmSetWindowAttribute(
                raw_hwnd,
                DWMWA_CAPTION_COLOR,
                &caption_color as *const u32 as *const c_void,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }
}

pub fn configure_main_window(window: &Window) {
    #[cfg(windows)]
    win32::configure_window(window, true);

    #[cfg(debug_assertions)]
    if super::dev_bridge::is_headless() {
        return;
    }

    // Fallback safety net: ensure the window always becomes visible even if the
    // frontend fails to invoke appWindow.show() after first paint.
    let fallback_window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1200));
        if !fallback_window.is_visible().unwrap_or(true) {
            let _ = fallback_window.show();
        }
    });
}

#[tauri::command]
pub fn sync_window_theme(window: Window, theme: String) -> Result<(), String> {
    let dark = theme != "light";
    #[cfg(windows)]
    win32::apply_theme(&window, dark);
    #[cfg(not(windows))]
    {
        let _ = (&window, dark);
    }
    Ok(())
}
