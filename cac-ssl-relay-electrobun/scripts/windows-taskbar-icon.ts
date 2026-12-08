import { join } from "node:path";
import { loadWindowsKoffi } from "../src/bun/windows-ffi";

// Electrobun writes the app icon to group #1. Windows reads Bun's named
// IDI_MYICON group first when Explorer asks for the executable's default icon.
function setBunIcon(executable: string): void {
  const koffi = loadWindowsKoffi();
  const kernel = koffi.load("kernel32.dll");
  const open = kernel.func("uintptr_t __stdcall LoadLibraryExW(str16, uintptr_t, uint32_t)");
  const close = kernel.func("int __stdcall FreeLibrary(uintptr_t)");
  const find = kernel.func("uintptr_t __stdcall FindResourceW(uintptr_t, uintptr_t, uintptr_t)");
  const size = kernel.func("uint32_t __stdcall SizeofResource(uintptr_t, uintptr_t)");
  const load = kernel.func("uintptr_t __stdcall LoadResource(uintptr_t, uintptr_t)");
  const lock = kernel.func("void * __stdcall LockResource(uintptr_t)");
  const begin = kernel.func("uintptr_t __stdcall BeginUpdateResourceW(str16, int)");
  const update = kernel.func("int __stdcall UpdateResourceW(uintptr_t, uintptr_t, str16, uint16_t, void *, uint32_t)");
  const end = kernel.func("int __stdcall EndUpdateResourceW(uintptr_t, int)");
  const lastError = kernel.func("uint32_t __stdcall GetLastError()");
  const failure = (operation: string) => new Error(`${operation} failed for ${executable} (Windows error ${lastError()})`);

  const groupIcon = 14; // RT_GROUP_ICON
  const module = open(executable, 0, 2); // LOAD_LIBRARY_AS_DATAFILE
  if (!module) throw failure("LoadLibraryExW");
  let group: Buffer;
  try {
    const resource = find(module, 1, groupIcon);
    if (!resource) throw failure("FindResourceW");
    const length = size(module, resource);
    const data = lock(load(module, resource));
    if (!length || !data) throw failure("Loading the app icon group");
    group = Buffer.from(new Uint8Array(koffi.view(data, length)));
  } finally {
    close(module);
  }

  const transaction = begin(executable, 0);
  if (!transaction) throw failure("BeginUpdateResourceW");
  // Bun 1.4.4's IDI_MYICON is an en-US resource (0x0409). Both groups
  // can reference the same images already embedded by Electrobun.
  if (!update(transaction, groupIcon, "IDI_MYICON", 0x0409, group, group.length)) {
    const error = failure("UpdateResourceW");
    end(transaction, 1);
    throw error;
  }
  if (!end(transaction, 0)) throw failure("EndUpdateResourceW");
}

export default function postBuild(): void {
  if (process.env.ELECTROBUN_OS !== "win") return;
  const { ELECTROBUN_BUILD_DIR: buildDir, ELECTROBUN_APP_NAME: appName, ELECTROBUN_BUILD_ENV: channel } = process.env;
  if (!buildDir || !appName || !channel) throw new Error("Missing Electrobun build paths");
  const bundle = appName.replaceAll(" ", "") + (channel === "stable" ? "" : `-${channel}`);
  setBunIcon(join(buildDir, bundle, "bin", "bun.exe"));
}
