/** Looks for a newer direct-download build, asks, installs it and restarts. */
export async function installDesktopUpdate(
  confirm: (version: string) => Promise<boolean>,
): Promise<void> {
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update || !(await confirm(update.version))) return;
  await update.downloadAndInstall();
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}
