/** Desktop updates exist only in the web bundle (see update.web.ts). */
export async function installDesktopUpdate(
  _confirm: (version: string) => Promise<boolean>,
): Promise<void> {}
