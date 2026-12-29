import { answer, Job } from './jobs';

self.onmessage = (e: MessageEvent<{ id: number; job: Job }>) => {
  self.postMessage({ id: e.data.id, res: answer(e.data.job) });
};
