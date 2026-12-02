import type { Vec } from "./motion";
/** Deployment integration contract only. No physical actuator implementation is installed. */
export interface AuditedPhysicalProfile {
  readonly exactFirmwareIdentity: string;
  readonly reviewedFirmwareBuildHash: string;
  readonly measuredTravel: Vec;
  readonly maxFeed: number;
  readonly homingProcedure: string;
  readonly verifiedCapabilities: readonly ("M114" | "M119" | "M400")[];
  readonly electricalReview: string;
}
/** No persisted setting can install or authorize a motion profile. */
export const installedPhysicalProfile: AuditedPhysicalProfile | null = null;
export const physicalMotionAvailable = (): false => false;
