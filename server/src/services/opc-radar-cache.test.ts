import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { cachedRadarSource } from "./opc-radar-cache.js";

it("restores the last actual result after a process restart, preserves its time, and expires it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opc-radar-snapshot-test-"));
  const file = join(directory, "world.json");
  const start = 1_795_000_000_000;
  let time = start;
  const now = () => time;
  const fetchSource = vi.fn(async () => ["真实快照"]);
  const offline = vi.fn(async (): Promise<string[]> => { throw new Error("offline"); });
  try {
    const initial = cachedRadarSource(file, fetchSource, 60_000, now);
    await Promise.all([initial(), initial()]);
    expect(fetchSource).toHaveBeenCalledTimes(1);
    time += 1_000;
    expect(await cachedRadarSource(file, offline, 60_000, now)()).toEqual({
      value: ["真实快照"], updatedAt: new Date(start).toISOString(), stale: false,
    });
    expect(offline).not.toHaveBeenCalled();
    time += 70_000;
    expect(await cachedRadarSource(file, offline, 60_000, now)()).toEqual({
      value: ["真实快照"], updatedAt: new Date(start).toISOString(), stale: true,
    });
    time += 25 * 60 * 60_000;
    expect(await cachedRadarSource(file, offline, 60_000, now)()).toEqual({ updatedAt: null, stale: true });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

