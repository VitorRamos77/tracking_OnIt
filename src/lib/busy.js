// Marca quando o app não pode recarregar sozinho (correndo ou editando) para segurar a atualização.
const flags = new Set();
const subs = new Set();
export function setBusy(name, on) {
  if (on) flags.add(name); else flags.delete(name);
  subs.forEach((f) => f(flags.size > 0));
}
export const isBusy = () => flags.size > 0;
export const onBusyChange = (f) => { subs.add(f); return () => subs.delete(f); };
