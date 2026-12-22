/**
 * Phase 2 Proof Test — Timeline Zod validation (no gaps, no overlaps, valid scenes).
 */
import assert from 'node:assert/strict';
import { REFERENCE_TIMELINE_FULL } from '../tests/fixtures/referenceTimeline.js';
import { TimelineSchema } from '../src/types/timeline.js';

function main() {
  // 1. Valid 41.6s 9-scene reference timeline passes
  const valid = TimelineSchema.parse(REFERENCE_TIMELINE_FULL);
  assert.equal(valid.scenes.length, 9);
  assert.equal(valid.aspect, '16:9');
  console.log('PASS [1/3] REFERENCE_TIMELINE_FULL (9 scenes, 41.6s, 16:9) passed Zod validation');

  // 2. Overlapping scenes MUST fail validation
  const overlapping = {
    ...REFERENCE_TIMELINE_FULL,
    scenes: [
      { id: 'a', type: 'speaker', from: 0, to: 5, who: 'Host' },
      { id: 'b', type: 'split', from: 4.0, to: 10 },
    ],
  };
  assert.throws(() => TimelineSchema.parse(overlapping), /overlaps/);
  console.log('PASS [2/3] Overlapping scenes rejected by Zod');

  // 3. Gaps between scenes MUST fail validation
  const gapped = {
    ...REFERENCE_TIMELINE_FULL,
    scenes: [
      { id: 'a', type: 'speaker', from: 0, to: 4 },
      { id: 'b', type: 'split', from: 6.5, to: 12 },
    ],
  };
  assert.throws(() => TimelineSchema.parse(gapped), /Gap of/);
  console.log('PASS [3/4] Gap between scenes rejected by Zod');

  // 4. Board camera keyframe outside scene bounds MUST fail validation
  const badCam = {
    ...REFERENCE_TIMELINE_FULL,
    scenes: [
      {
        id: 'b1',
        type: 'board',
        from: 0,
        to: 5,
        nodes: [
          { id: 'n1', text: 'A', x: 0, y: 0 },
          { id: 'n2', text: 'B', x: 300, y: 0 },
        ],
        camera: { keyframes: [{ at: 9.5, x: 0, y: 0, scale: 1 }] },
      },
    ],
  };
  assert.throws(() => TimelineSchema.parse(badCam), /exceeds scene duration/);
  console.log('PASS [4/4] Out-of-bounds Board camera keyframe rejected by Zod');

  console.log('ALL_PHASE2_SCHEMA_TESTS_PASSED');
}

main();
