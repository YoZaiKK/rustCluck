use crate::{Bus, desktop, storage::Action};
use tauri::{AppHandle, Manager};
use windows_sys::Win32::UI::{
    Input::KeyboardAndMouse::{
        MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, RegisterHotKey, UnregisterHotKey,
    },
    WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY},
};

pub fn attach(app: AppHandle) -> std::io::Result<()> {
    std::thread::Builder::new()
        .name("shortcuts".into())
        .spawn(move || {
            let window = std::ptr::null_mut();
            let modifiers = MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT;
            for (id, key) in [(1, b'R'), (2, b'P')] {
                // SAFETY: A null HWND binds registration to this thread's message queue.
                if unsafe { RegisterHotKey(window, id, modifiers, key.into()) } == 0 {
                    desktop::error(
                        &app,
                        format!("Atajo Ctrl+Mayús+{} no disponible", char::from(key)),
                    );
                }
            }
            let mut msg = MSG::default();
            // SAFETY: GetMessageW writes to a live MSG on this thread.
            while unsafe { GetMessageW(&mut msg, window, WM_HOTKEY, WM_HOTKEY) } > 0 {
                match msg.wParam {
                    1 => {
                        if let Err(e) = desktop::toggle(&app) {
                            desktop::error(&app, e)
                        }
                    }
                    2 => {
                        if app
                            .state::<Bus>()
                            .0
                            .send((Action::ToggleTimer, None))
                            .is_err()
                        {
                            break;
                        }
                    }
                    _ => (),
                }
            }
            // SAFETY: Unregister on the same thread with the same identifiers.
            unsafe {
                UnregisterHotKey(window, 1);
                UnregisterHotKey(window, 2);
            }
        })?;
    Ok(())
}
