// Every chair lift's easiest way to the nearest lodge, as the app finds
// it, with the part actually skied cut from each run (routeLegs +
// legSlice), so the hero draws exactly what the app would.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// The app's own code and data, from a mammoth-3d checkout beside this repo
// (or wherever MAMMOTH_3D points).
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.MAMMOTH_3D ?? join(HERE, '..', '..', '..', 'mammoth-3d');
const SRC = pathToFileURL(join(ROOT, 'web', 'src') + '/').href;
const DATA_DIR = join(ROOT, 'web', 'public', 'data', 'mammoth');
const { Heightfield } = await import(SRC + 'heightfield.js');
const { buildLinks, prepareRuns, routeLegs, legSlice } = await import(SRC + 'route.js');
const { lodgePoints } = await import(SRC + 'lodges.js');
const { liftEnds, runInfo, wayToLodge } = await import(SRC + 'waysdown.js');
const data = (n) => join(DATA_DIR, n);
const meta = JSON.parse(readFileSync(data('meta.json'), 'utf8'));
const buf = readFileSync(data('dem.bin'));
const hf = new Heightfield(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
const heightAt = (e, n) => hf.heightAt(e, n);
const { runs, lifts } = JSON.parse(readFileSync(data('runs.json'), 'utf8'));
const prepared = prepareRuns(runs, heightAt);
const links = buildLinks(prepared);
const info = runInfo(runs);
const lodges = lodgePoints(lifts, heightAt);
const runById = new Map(runs.map((r) => [r.id, r]));
const out = [];
for (const lift of lifts.filter((l) => l.type === 'chair_lift')) {
  const way = wayToLodge(liftEnds(lift, heightAt), lodges, prepared, links, info, { budgetMs: Infinity });
  if (!way) continue;
  const lodge = lodges.find((l) => l.name === way.lodge);
  const legs = routeLegs(way.ids, links, prepared, { start: way.start, finish: lodge });
  const path = [];
  way.ids.forEach((id, i) => {
    const lines = runById.get(id).lines ?? [runById.get(id).line];
    for (const piece of legSlice(lines, legs?.[i])) path.push(...piece);
  });
  out.push({ lift: lift.name, lodge: way.lodge, lodgeAt: [lodge.e, lodge.n], top: lift.line.at(-1),
    ids: way.ids, names: way.ids.map((id) => runById.get(id).name ?? null),
    diffs: way.ids.map((id) => runById.get(id).difficulty), path });
}
writeFileSync(join(HERE, 'ways.json'), JSON.stringify(out));
for (const w of out) console.log(w.lift.padEnd(22), '->', w.lodge.padEnd(13), w.path.length, w.names.filter(Boolean).join(' > '));
