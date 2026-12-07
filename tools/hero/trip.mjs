// The app's own Directions answer and wording for the hero's route: from
// the top of Chair 22 to Eagle Lodge, as directions() + trip.js give it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// The app's own code and data, from a mammoth-3d checkout beside this repo
// (or wherever MAMMOTH_3D points).
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.MAMMOTH_3D ?? join(HERE, '..', '..', '..', 'mammoth-3d');
const SRC = pathToFileURL(join(ROOT, 'web', 'src') + '/').href;
const DATA_DIR = join(ROOT, 'web', 'public', 'data', 'mammoth');
const { Heightfield } = await import(SRC + 'heightfield.js');
const { buildLinks, prepareRuns } = await import(SRC + 'route.js');
const { runInfo } = await import(SRC + 'waysdown.js');
const { buildNetwork, directions } = await import(SRC + 'network.js');
const T = await import(SRC + 'trip.js');
const F = await import(SRC + 'format.js');
const data = (n) => join(DATA_DIR, n);
const meta = JSON.parse(readFileSync(data('meta.json'), 'utf8'));
const buf = readFileSync(data('dem.bin'));
const hf = new Heightfield(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
const heightAt = (e, n) => hf.heightAt(e, n);
const { runs, lifts } = JSON.parse(readFileSync(data('runs.json'), 'utf8'));
const prepared = prepareRuns(runs, heightAt);
const net = buildNetwork(prepared, buildLinks(prepared), lifts, heightAt, { info: runInfo(runs) });
const line = lifts.find((l) => l.name === 'Chair 22').line;
const [e, n] = line.at(-1);
const found = directions({ kind: 'spot', e, n }, { kind: 'lodge', name: 'Eagle Lodge' }, net);
const subj = new Map([...runs, ...lifts].map((x) => [x.id, x]));
for (const kind of ['easiest', 'fastest']) {
  const r = found[kind]; if (!r) { console.log(kind, 'none'); continue; }
  const steps = T.tripSteps(r, (leg) => subj.get(leg.id));
  const mins = T.tripTotals(steps);
  console.log(kind, JSON.stringify(mins), F.formatMinutes?.(steps.reduce((a, s) => a + s.minutes, 0)));
  console.log('  ', T.tripSentence(steps));
  for (const s of steps) console.log('  ', s.n, T.stepTitle(s), '|', T.stepDetail(s), '|', s.listed.map((x) => x.name + ':' + x.difficulty).join(', '), '| arrive', s.arrive?.name, '| conn', s.connectors);
}
