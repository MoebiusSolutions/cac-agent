import { Tray, type BrowserWindow, type ElectrobunEvent } from "electrobun/main";
import { loadWindowsKoffi } from "./windows-ffi";

const IDYES = 6;
const MB_YESNO_DEFAULT_NO = 0x04 | 0x100;

// If the webview cannot display the dialog, keep an exit path that does not block relay traffic.
function confirmQuitWithoutView(window: BrowserWindow): Promise<boolean> {
  const messageBox = loadWindowsKoffi().load("user32.dll")
    .func("int __stdcall MessageBoxW(uintptr_t, str16, str16, uint32_t)");
  const message = "The relay window is unavailable. Stop the relay and quit?";
  return new Promise((resolve, reject) => {
    messageBox.async(window.ptr, message, "CAC SSL Relay", MB_YESNO_DEFAULT_NO,
      (error: Error | null, choice: number) => {
        if (error || !choice) reject(error ?? new Error("Windows could not show the close prompt."));
        else resolve(choice === IDYES);
      });
  });
}

export function installWindowsTray(window: BrowserWindow, iconPath: string, quit: () => void, showPrompt: () => Promise<void>) {
  let tray: Tray | undefined;
  let prompting = false;
  let shuttingDown = false;

  function moveToTray(): void {
    if (!tray) {
      const icon = new Tray({ title: "CAC SSL Relay", image: iconPath, template: false });
      if (!icon.visible) throw new Error("The Windows system tray is unavailable.");
      try {
        icon.setMenu([
          { type: "normal", label: "Open CAC SSL Relay", action: "open" },
          { type: "normal", label: "Quit", action: "quit" },
        ]);
        icon.on("tray-clicked", event => {
          if (shuttingDown) return;
          const { action } = (event as ElectrobunEvent<{ action: string }, {}>).data;
          if (action === "open") {
            if (window.isMinimized()) window.unminimize();
            window.show();
            icon.setVisible(false);
          } else if (action === "quit") quit();
        });
        tray = icon;
      } catch (error) {
        icon.remove();
        throw error;
      }
    } else {
      tray.setVisible(true);
      if (!tray.visible) throw new Error("The Windows system tray is unavailable.");
    }
    window.hide();
  }

  async function openPrompt(): Promise<void> {
    prompting = true;
    try {
      if (window.isMinimized()) window.unminimize();
      window.show();
      await showPrompt();
    } catch (error) {
      if (shuttingDown) return;
      console.warn("Could not display the in-app close dialog:", error);
      if (await confirmQuitWithoutView(window) && !shuttingDown) quit();
    } finally {
      prompting = false;
    }
  }

  window.on("will-close", event => {
    (event as ElectrobunEvent<{ id: number }, { allow: boolean }>).response = { allow: false };
    if (!shuttingDown && !prompting) void openPrompt().catch(error => console.warn("Could not confirm exit:", error));
  });
  return {
    moveToTray,
    dispose() {
      shuttingDown = true;
      tray?.remove();
    },
  };
}
