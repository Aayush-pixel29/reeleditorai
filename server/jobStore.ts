import fs from 'node:fs/promises';
import path from 'node:path';

export type JobState =
  | 'queued'
  | 'analysing'
  | 'editing'
  | 'rendering'
  | 'needs_review'
  | 'approved'
  | 'uploaded'
  | 'published'
  | 'failed';

export type JobMode = 'clip' | 'ai_video';
export type RightsAnswer = 'yes' | 'no' | 'unasked';

export interface StudioJob {
  id: string;
  mode: JobMode;
  title: string;
  sourceFilename?: string;
  mp4Filename?: string;
  state: JobState;
  rightsAnswer: RightsAnswer;
  containsSyntheticMedia: boolean;
  uploadedVideoId?: string;
  verifiedPrivacyStatus?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

const VALID_TRANSITIONS: Record<JobState, JobState[]> = {
  queued: ['analysing', 'editing', 'failed'],
  analysing: ['editing', 'failed'],
  editing: ['rendering', 'needs_review', 'failed'],
  rendering: ['needs_review', 'failed'],
  needs_review: ['approved', 'editing', 'failed'],
  approved: ['uploaded', 'failed'],
  uploaded: ['published', 'failed'],
  published: [],
  failed: ['queued', 'analysing', 'editing'],
};

export function getDefaultScheduledMode(date = new Date()): JobMode {
  const dayOfYear = Math.floor(
    (date.getTime() - new Date(date.getFullYear(), 0, 0).getTime()) / 86_400_000
  );
  return dayOfYear % 2 === 0 ? 'clip' : 'ai_video';
}

export async function readJobs(storePath: string): Promise<StudioJob[]> {
  try {
    const raw = await fs.readFile(storePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StudioJob[]) : [];
  } catch {
    return [];
  }
}

async function writeJobs(storePath: string, jobs: StudioJob[]): Promise<void> {
  await fs.mkdir(path.dirname(storePath), { recursive: true });
  await fs.writeFile(storePath, JSON.stringify(jobs, null, 2), 'utf8');
}

export async function createJob(
  storePath: string,
  input: {
    mode: JobMode;
    title: string;
    sourceFilename?: string;
    rightsAnswer?: RightsAnswer;
    containsSyntheticMedia?: boolean;
  }
): Promise<StudioJob> {
  const jobs = await readJobs(storePath);
  const now = new Date().toISOString();
  const job: StudioJob = {
    id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    mode: input.mode,
    title: input.title,
    sourceFilename: input.sourceFilename,
    state: 'queued',
    rightsAnswer: input.rightsAnswer || 'unasked',
    containsSyntheticMedia: Boolean(input.containsSyntheticMedia),
    createdAt: now,
    updatedAt: now,
  };
  jobs.unshift(job);
  await writeJobs(storePath, jobs.slice(0, 200));
  return job;
}

export async function updateJobState(
  storePath: string,
  jobId: string,
  nextState: JobState,
  patch?: Partial<Pick<StudioJob, 'mp4Filename' | 'uploadedVideoId' | 'verifiedPrivacyStatus' | 'error'>>
): Promise<StudioJob> {
  const jobs = await readJobs(storePath);
  const idx = jobs.findIndex((j) => j.id === jobId);
  if (idx < 0) throw new Error(`Job not found: ${jobId}`);

  const current = jobs[idx];
  const allowed = VALID_TRANSITIONS[current.state] || [];
  if (current.state !== nextState && !allowed.includes(nextState)) {
    throw new Error(`Invalid job state transition: ${current.state} -> ${nextState}`);
  }

  const updated: StudioJob = {
    ...current,
    ...patch,
    state: nextState,
    updatedAt: new Date().toISOString(),
  };
  jobs[idx] = updated;
  await writeJobs(storePath, jobs);
  return updated;
}

export async function setJobRightsAnswer(
  storePath: string,
  jobId: string,
  answer: RightsAnswer
): Promise<StudioJob> {
  const jobs = await readJobs(storePath);
  const idx = jobs.findIndex((j) => j.id === jobId);
  if (idx < 0) throw new Error(`Job not found: ${jobId}`);
  const updated: StudioJob = {
    ...jobs[idx],
    rightsAnswer: answer,
    updatedAt: new Date().toISOString(),
  };
  jobs[idx] = updated;
  await writeJobs(storePath, jobs);
  return updated;
}

/**
 * Hard rule (AGENTS.md Section 2):
 * "Before clipping, ask: Do you own this podcast or have permission to clip it?
 *  Store the answer. No = no upload."
 */
export function assertUploadAllowedByRights(job: StudioJob | undefined): void {
  if (!job) return;
  if (job.mode === 'clip' && job.rightsAnswer === 'no') {
    throw new Error(
      'Upload blocked: you answered "No" to podcast ownership/permission. Only clip podcasts you own or have permission to reuse.'
    );
  }
}
