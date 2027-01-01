import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";

// Pin the two trusted environments. Display names can change or collide.
export const mini = EnvironmentId.make("24493d14-cf12-4f71-a3e6-116c435d6ae3");
export const m5 = EnvironmentId.make("f6b4fa91-fad7-4191-9ab4-24b074da19c4");

export function mirrorHost(connected: ReadonlyArray<EnvironmentId>) {
  return connected.includes(mini) ? mini : connected.includes(m5) ? m5 : null;
}

const roster = Schema.Array(Schema.Struct({ id: EnvironmentId, saved: Schema.Boolean }));
const decode = Schema.decodeUnknownSync(Schema.fromJsonString(roster));

export async function mirrorEnvironments(options: {
  source: EnvironmentId;
  links: ReadonlyArray<EnvironmentId>;
  load: () => Promise<string | null>;
  save: (value: string) => Promise<void>;
  has: (id: EnvironmentId) => boolean;
  active: () => boolean;
  pair: (id: EnvironmentId) => Promise<boolean>;
}) {
  const { source, links, has, active } = options;
  if (source !== mini && source !== m5) return;
  const raw = await options.load();
  const previous = decode(raw ?? "[]");
  // A saved machine that disappears from the phone was removed intentionally.
  // Keep that decision until Mini drops it from its list.
  const linked = new Set(links);
  const saved = new Set(previous.filter((row) => row.saved).map((row) => row.id));
  const machines =
    source === mini
      ? [...linked]
          .filter((id) => id !== mini)
          .map((id) => ({
            id,
            saved: has(id) || saved.has(id),
          }))
      : previous.map((row) => ({ id: row.id, saved: row.saved || has(row.id) }));
  if (!active()) return;
  const next = JSON.stringify(machines);
  if (next !== raw && (raw !== null || machines.length)) await options.save(next);
  for (const machine of machines) {
    if (!active()) return;
    if (machine.saved || machine.id === source || !linked.has(machine.id)) continue;
    if (has(machine.id) || (await options.pair(machine.id))) {
      machine.saved = true;
      await options.save(JSON.stringify(machines));
    }
  }
}
