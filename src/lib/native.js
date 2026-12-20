// Quando o OnIt roda dentro do APK (Capacitor), alguns recursos do navegador não existem
// (compartilhar arquivo, baixar arquivo, manter a tela acesa): aqui usamos os nativos do Android.
// No navegador comum nada disso é carregado.
export const isNative = () => !!window.Capacitor?.isNativePlatform?.();

/** compartilha (ou salva) um arquivo de texto; devolve false se o usuário cancelou */
export async function shareFile(name, text, mime, title = name) {
  if (isNative()) {
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try { await Share.share({ title, files: [uri] }); } catch { return false; }
    return true;
  }
  const file = new File([text], name, { type: mime });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return true; } catch { return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return true;
}

/** tela acesa no APK (no navegador o Wake Lock do próprio navegador é usado) */
export async function nativeKeepAwake(on) {
  if (!isNative()) return false;
  try {
    const { KeepAwake } = await import('@capacitor-community/keep-awake');
    await (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
    return true;
  } catch { return false; }
}
