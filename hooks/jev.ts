// The Jev version hcp judges with. Pinned here, not taken from the decision-pipeline
// core's default: the thresholds in reach.ts and surface.ts are tuned on one version,
// and an alias or a library bump would move them without a re-check.
// After changing it, run the build/calibrate*.ts scripts and update docs/pipelines.md.
export const JEV_MODEL = 'jev-1.16.0'
