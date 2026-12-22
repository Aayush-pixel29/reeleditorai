/**
 * Phase 1 Proof Tests
 * Verifies:
 *  1. Chat intent parser NEVER resolves to `public` — including "upload it but don't make it public"
 *  2. `parseYouTubeJson3Transcript` preserves per-word `tStartMs + tOffsetMs` timing
 *     and deduplicates overlapping rolling captions without duplicate words.
 *  3. `sliceTranscriptToCues` uses real word timings and returns [] when absent (no fabricated even spacing).
 */
import assert from 'node:assert/strict';
import { parseIntentWithGemini } from '../server/chatAgent.js';
import { parseYouTubeJson3Transcript, sliceTranscriptToCues } from '../server/ffmpegClipper.js';

async function main() {
  // Test 1: Accidental public upload protection
  const dangerousPrompts = [
    "upload it but don't make it public",
    'upload as public right now',
    'publish this publicly',
    'upload to youtube',
  ];
  for (const prompt of dangerousPrompts) {
    const intent = await parseIntentWithGemini({
      message: prompt,
      hasPodcast: true,
      candidateCount: 5,
      hasRenderedClip: true,
      hasYouTubeUrl: false,
    });
    assert.equal(
      intent.action,
      'upload_youtube',
      `Expected upload_youtube for "${prompt}", got ${intent.action}`
    );
    assert.equal(
      intent.privacyStatus,
      'private',
      `Expected forced private privacyStatus for "${prompt}", got ${String(intent.privacyStatus)}`
    );
  }
  console.log('PASS [1/3] All chat upload intents (including "don\'t make it public") forced to private');

  // Test 2: Per-word timing preservation (tStartMs + tOffsetMs) & rolling overlap dedupe
  const sampleJson3 = JSON.stringify({
    events: [
      {
        tStartMs: 1000,
        dDurationMs: 2500,
        segs: [
          { utf8: 'Be', tOffsetMs: 0 },
          { utf8: ' bored', tOffsetMs: 420 },
          { utf8: ' and', tOffsetMs: 980 },
          { utf8: ' do', tOffsetMs: 1210 },
          { utf8: ' nothing.', tOffsetMs: 1550 },
        ],
      },
      // Duplicate rolling echo within 250ms window
      {
        tStartMs: 1420,
        dDurationMs: 1200,
        segs: [
          { utf8: 'bored', tOffsetMs: 0 },
          { utf8: ' and', tOffsetMs: 560 },
        ],
      },
      // Noise markers
      {
        tStartMs: 3600,
        dDurationMs: 1200,
        segs: [
          { utf8: '>> [music]', tOffsetMs: 0 },
          { utf8: ' Ideas', tOffsetMs: 200 },
          { utf8: ' come.', tOffsetMs: 740 },
        ],
      },
    ],
  });

  const segs = parseYouTubeJson3Transcript(sampleJson3);
  assert.ok(segs.length >= 1, 'Expected at least 1 transcript segment');
  const allWords = segs.flatMap((s) => s.words || []);
  assert.deepEqual(
    allWords.map((w) => w.word),
    ['Be', 'bored', 'and', 'do', 'nothing.', 'Ideas', 'come.'],
    'Expected exact deduplicated words with noise stripped'
  );
  assert.equal(allWords[0].startSec, 1.0, 'First word tStartMs+tOffsetMs = 1.0s');
  assert.equal(allWords[1].startSec, 1.42, 'Second word tStartMs+tOffsetMs = 1.42s');
  assert.equal(allWords[2].startSec, 1.98, 'Third word tStartMs+tOffsetMs = 1.98s');
  assert.equal(allWords[4].startSec, 2.55, 'Fifth word tStartMs+tOffsetMs = 2.55s');
  assert.equal(allWords[5].startSec, 3.8, 'Ideas tStartMs+tOffsetMs = 3.8s');
  console.log('PASS [2/3] json3 preserves exact tStartMs+tOffsetMs word timings & dedupes rolling overlap');

  // Test 3: sliceTranscriptToCues uses real word timings and never fabricates even spacing
  const realCues = sliceTranscriptToCues(segs, 1.0, 4.5);
  assert.ok(realCues.length > 0, 'Expected cues from real word timings');
  assert.equal(realCues[0].start, 0, 'First cue starts relative to clip start');

  const noWordTimingSegs = [{ startSec: 0, endSec: 6, speaker: 'Podcast', text: 'fake timing test' }];
  const emptyCues = sliceTranscriptToCues(noWordTimingSegs, 0, 6);
  assert.equal(emptyCues.length, 0, 'Must NOT fabricate even spacing when word timings are missing');
  console.log('PASS [3/3] sliceTranscriptToCues uses real word timings only (0 fabricated timings)');

  console.log('ALL_PHASE1_TESTS_PASSED');
}

void main();
