/** A camera the Learned Tracking runtime can open (its `--list-cameras`). */
export interface LearnedCamera {
  index: number;
  name: string;
  /** Persistent device id (Linux), the same after replugging; null without one. */
  id?: string | null;
}

/** The camera part of a Learned Tracking behavior's config. */
export interface LearnedCameraConfig {
  camera?: number;
  cameraId?: string | null;
  cameraName?: string | null;
}

/** True when the config names a device (id or name) instead of only an index. */
export const storedByDevice = (cfg: LearnedCameraConfig): boolean =>
  !!(cfg.cameraId || cfg.cameraName);

/**
 * The connected camera a config means, the way the runtime finds it: by id,
 * then by name; a config with neither (from before the id was stored) by its
 * index. Undefined when that camera is not in the list.
 */
export function configuredCamera(
  cfg: LearnedCameraConfig,
  cameras: LearnedCamera[]
): LearnedCamera | undefined {
  if (!storedByDevice(cfg))
    return cameras.find((c) => c.index === (cfg.camera ?? 0));
  return (
    (cfg.cameraId ? cameras.find((c) => c.id === cfg.cameraId) : undefined) ??
    (cfg.cameraName
      ? cameras.find((c) => c.name === cfg.cameraName)
      : undefined)
  );
}

/** What picking a camera stores: the id and name, and the index it has now. */
export const cameraConfigOf = (c: LearnedCamera): LearnedCameraConfig => ({
  camera: c.index,
  cameraId: c.id ?? null,
  cameraName: c.name,
});
