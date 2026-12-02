export type AvatarSource = { uri: string; width: number; height: number };
export type CropPose = { x: number; y: number; zoom: number };
export const centeredCrop: CropPose = { x: 0.5, y: 0.5, zoom: 1 };
export const maxAvatarZoom = 4;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function frameCrop(source: Pick<AvatarSource, 'width' | 'height'>, pose: CropPose) {
  const { width, height } = source;
  const zoom = clamp(pose.zoom, 1, maxAvatarZoom);
  const size = Math.max(1, Math.round(Math.min(width, height) / zoom));
  const originX = clamp(Math.round(pose.x * width - size / 2), 0, width - size);
  const originY = clamp(Math.round(pose.y * height - size / 2), 0, height - size);
  return { originX, originY, width: size, height: size };
}

export function constrainCrop(source: Pick<AvatarSource, 'width' | 'height'>, pose: CropPose): CropPose {
  const box = frameCrop(source, pose);
  return { x: (box.originX + box.width / 2) / source.width, y: (box.originY + box.height / 2) / source.height,
    zoom: clamp(pose.zoom, 1, maxAvatarZoom) };
}

export function dragCrop(source: Pick<AvatarSource, 'width' | 'height'>, pose: CropPose, viewport: number, dx: number, dy: number) {
  const ratio = frameCrop(source, pose).width / viewport;
  return constrainCrop(source, { x: pose.x - dx * ratio / source.width, y: pose.y - dy * ratio / source.height, zoom: pose.zoom });
}
