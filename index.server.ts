import type { PluginServerContext } from "@getpaseo/plugin/server";
import { refresh, watch, type Snapshot } from "./shared/radar";
import { readRadar } from "./server/wanda";

export default function contribute(server: PluginServerContext) {
  const listeners = new Set<(s: Snapshot) => Promise<void>>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let latest: Awaited<ReturnType<typeof readRadar>> | undefined;
  let pending: Promise<Snapshot> | undefined;

  function poll() {
    return pending ??= readRadar().then(next => {
      const changed = latest?.key !== next.key;
      latest = next;
      if (changed) for (const push of listeners) void push(next.snapshot).catch(() => {});
      return next.snapshot;
    }).finally(() => { pending = undefined; });
  }

  server.handle(refresh, () => poll());
  server.handle(watch, (_, { push }) => {
    listeners.add(push);
    if (latest) void push(latest.snapshot).catch(() => {});
    if (!timer) {
      void poll();
      timer = setInterval(poll, 10_000);
    }
    return () => {
      listeners.delete(push);
      if (!listeners.size) {
        clearInterval(timer);
        timer = undefined;
      }
    };
  });
  return () => { clearInterval(timer); listeners.clear(); };
}
