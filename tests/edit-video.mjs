// Edit the demo video: speed up the model-load wait (honest time-lapse — the
// spinner and status text still show), keep everything else at normal speed.
// Reads demo-video/timings.json, outputs demo-video/flashforge-demo.mp4.
// Usage: node tests/edit-video.mjs [speed]  (default 2.5x for the load segment)
import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const DIR = '/home/hatch/workspace/slay-hacks-build/flashforge/demo-video';
const SPEED = Number(process.argv[2] || 2.5);
const timings = JSON.parse(readFileSync(`${DIR}/timings.json`, 'utf8'));
const raw = timings.video;
if (!existsSync(raw)) { console.error('raw video missing:', raw); process.exit(1); }

const t = Object.fromEntries(timings.steps.map((s) => [s.label, s.t]));
const end = Number(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${raw}"`).toString().trim());
console.log('raw duration:', end.toFixed(1), 's');

const aEnd = t['generate clicked'] + 3;      // intro + sample + spinner start
const bEnd = t['summary ready'] - 1;          // the load wait (sped up)
const cStart = bEnd;
console.log(`A: 0 -> ${aEnd}s (1x); B: ${aEnd} -> ${bEnd.toFixed(1)}s (${SPEED}x); C: ${cStart.toFixed(1)} -> ${end.toFixed(1)}s (1x)`);

const out = `${DIR}/flashforge-demo.mp4`;
execSync(`ffmpeg -y -v error -i "${raw}" -filter_complex ` +
  `"[0:v]trim=0:${aEnd},setpts=PTS-STARTPTS[v0];` +
  `[0:v]trim=${aEnd}:${bEnd.toFixed(1)},setpts=PTS/${SPEED}-STARTPTS[v1];` +
  `[0:v]trim=${cStart.toFixed(1)}:${end.toFixed(1)},setpts=PTS-STARTPTS[v2];` +
  `[v0][v1][v2]concat=n=3:v=1:a=0[out]" ` +
  `-map "[out]" -c:v libx264 -pix_fmt yuv420p -r 30 -crf 20 "${out}"`, { stdio: 'inherit' });

const dur = Number(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${out}"`).toString().trim());
console.log('final video:', out, `${dur.toFixed(1)}s (${(dur / 60).toFixed(2)} min)`);
