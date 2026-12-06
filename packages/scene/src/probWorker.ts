import { estimateProbabilities } from '@core/sim';
import type { LevelSpec, PlacementMap, ProbabilityEstimate } from '@core/types';

export interface ProbWorkerRequest {
  readonly reqId: number;
  readonly level: LevelSpec;
  readonly placement: PlacementMap;
  readonly samples?: number;
}

export interface ProbWorkerResponse {
  readonly reqId: number;
  readonly estimate: ProbabilityEstimate;
}

self.onmessage = (event: MessageEvent<ProbWorkerRequest>) => {
  const { reqId, level, placement, samples = 512 } = event.data;
  const estimate = estimateProbabilities(level, placement, samples);
  const reply: ProbWorkerResponse = { reqId, estimate };
  self.postMessage(reply);
};
