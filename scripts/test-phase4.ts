/**
 * Phase 4 Proof Test — Targeted chat timeline patching, undo immutability,
 * and Director rules enforcement.
 */
import assert from 'node:assert/strict';
import { REFERENCE_TIMELINE_FULL } from '../tests/fixtures/referenceTimeline.js';
import { patchTimelineFromChat } from '../server/directorAgent.js';

function main() {
  const before = structuredClone(REFERENCE_TIMELINE_FULL);

  // 1. Zoom on guest at 0:11 (targets split scene s4-split [10.7..19.2])
  const p1 = patchTimelineFromChat(before, 'zoom on guest at 0:11');
  assert.equal(p1.timeline.scenes[3].id, 's4-split');
  assert.equal((p1.timeline.scenes[3] as { zoom: number }).zoom, 1.2);
  // Original timeline remains untouched (supports clean Undo stack)
  assert.equal((before.scenes[3] as { zoom: number }).zoom, 1.0);
  console.log('PASS [1/3] Timestamp-targeted patch "zoom on guest at 0:11" updates only s4-split');

  // 2. Switch aspect to 9:16
  const p2 = patchTimelineFromChat(p1.timeline, 'switch aspect to 9:16');
  assert.equal(p2.timeline.aspect, '9:16');
  console.log('PASS [2/3] Aspect patch switches timeline cleanly to 9:16');

  // 3. Custom creator handle (never hardcoded third-party handle)
  const p3 = patchTimelineFromChat(p2.timeline, 'set handle to @aayushclips');
  assert.equal(p3.timeline.style.handle, '@aayushclips');
  const outro = p3.timeline.scenes.find((s) => s.type === 'outro');
  assert.equal(outro?.type === 'outro' ? outro.handle : '', '@aayushclips');
  console.log('PASS [3/3] Handle patch updates style and outro scene');

  console.log('ALL_PHASE4_PATCH_TESTS_PASSED');
}

main();
