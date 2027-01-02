import { requireSupabase } from '@/lib/supabase';
import { frameCrop, type AvatarSource, type CropPose } from './crop-geometry';

const avatarPixels = 128;
const detailPixels = 768;
const maxDetailEncodedLength = 393_216;
export type AvatarImages = { thumbnail: string; detail: string | null };
const maxEncodedLength = 32_768;
const batchSize = 60;
const jpegShape = /^\/9j\/[A-Za-z0-9+/]*={0,2}$/;
function isAvatar(value: string, limit = maxEncodedLength) {
  return value.length >= 8 && value.length <= limit && value.length % 4 === 0 && jpegShape.test(value);
}

export function avatarUri(jpeg: string | null | undefined): string | null {
  return jpeg && isAvatar(jpeg) ? `data:image/jpeg;base64,${jpeg}` : null;
}

export function avatarDetailUri(jpeg: string | null | undefined): string | null {
  return jpeg && isAvatar(jpeg, maxDetailEncodedLength) ? `data:image/jpeg;base64,${jpeg}` : null;
}

export async function pickProfileAvatar(): Promise<AvatarSource | null> {
  const picker = await import('expo-image-picker');
  const result = await picker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsEditing: false, quality: 1,
    preferredAssetRepresentationMode: picker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  const image = result.assets?.[0];
  if (result.canceled || !image) return null;
  if (![image.width, image.height].every(n => Number.isInteger(n) && n > 0)) throw new Error('Invalid image dimensions');
  return { uri: image.uri, width: image.width, height: image.height };
}

async function renderCrop(source: AvatarSource, box: ReturnType<typeof frameCrop>, pixels: number, limit: number, compressions: number[]) {
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const context = ImageManipulator.manipulate(source.uri);
  try {
    context.crop(box);
    if (box.width > pixels) context.resize({ width: pixels, height: pixels });
    const rendered = await context.renderAsync();
    try {
      for (const compress of compressions) {
        const output = await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
        if (output.base64 && isAvatar(output.base64, limit)) return output.base64;
      }
      return null;
    } finally { rendered.release(); }
  } finally { context.release(); }
}

export async function renderProfileAvatar(source: AvatarSource, pose: CropPose): Promise<AvatarImages> {
  const box = frameCrop(source, pose);
  const thumbnail = await renderCrop(source, box, avatarPixels, maxEncodedLength, [0.72, 0.5]);
  if (!thumbnail) throw new Error('Invalid avatar thumbnail');
  // Same crop, not the original un-cropped gallery photo. Never upscale tiny originals.
  const detail = box.width > avatarPixels
    ? (await renderCrop(source, box, detailPixels, maxDetailEncodedLength, [0.85, 0.7, 0.5]) ?? await renderCrop(source, box, 512, maxDetailEncodedLength, [0.8, 0.6]))
    : null;
  return { thumbnail, detail };
}

const missingDetailColumn = (error: { code?: string } | null) => error?.code === 'PGRST204' || error?.code === '42703';

export async function readProfileAvatarDetail(userId: string): Promise<AvatarImages | null> {
  const client = requireSupabase();
  const result = await client.from('profile_avatars').select('jpeg_base64,detail_jpeg_base64').eq('user_id', userId).maybeSingle();
  if (missingDetailColumn(result.error)) {
    const legacy = await client.from('profile_avatars').select('jpeg_base64').eq('user_id', userId).maybeSingle();
    if (legacy.error) throw legacy.error;
    return legacy.data && isAvatar(legacy.data.jpeg_base64) ? { thumbnail: legacy.data.jpeg_base64, detail: null } : null;
  }
  if (result.error) throw result.error;
  const row = result.data;
  if (!row || !isAvatar(row.jpeg_base64)) return null;
  return { thumbnail: row.jpeg_base64, detail: row.detail_jpeg_base64 && isAvatar(row.detail_jpeg_base64, maxDetailEncodedLength) ? row.detail_jpeg_base64 : null };
}

export async function readProfileAvatars(ids: readonly string[]): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (!ids.length) return result;
  const client = requireSupabase();
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const { data, error } = await client.from('profile_avatars').select('user_id,jpeg_base64').in('user_id', ids.slice(offset, offset + batchSize));
    if (error) throw error;
    for (const row of data ?? []) if (isAvatar(row.jpeg_base64)) result[row.user_id] = row.jpeg_base64;
  }
  return result;
}

let revision = 0;
const listeners = new Set<() => void>();
export const subscribeToAvatarChanges = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const avatarRevision = () => revision;

export async function saveProfileAvatar(userId: string, value: AvatarImages | null) {
  if (value !== null && (!isAvatar(value.thumbnail) || (value.detail !== null && !isAvatar(value.detail, maxDetailEncodedLength)))) throw new Error('Invalid avatar image');
  const client = requireSupabase();
  const { data } = await client.auth.getSession();
  // Do not continue a dialog started by a previous account after a session change.
  if (data.session?.user.id !== userId) throw new Error('Avatar owner changed');
  if (value === null) {
    const { error } = await client.from('profile_avatars').delete().eq('user_id', userId);
    if (error) throw error;
  } else {
    const { error } = await client.from('profile_avatars').upsert({ user_id: userId, jpeg_base64: value.thumbnail, detail_jpeg_base64: value.detail });
    if (missingDetailColumn(error)) {
      // Preview/older backend: keep the current thumbnail contract intact.
      const current = await client.auth.getSession();
      if (current.data.session?.user.id !== userId) throw new Error('Avatar owner changed');
      const legacy = await client.from('profile_avatars').upsert({ user_id: userId, jpeg_base64: value.thumbnail });
      if (legacy.error) throw legacy.error;
    } else if (error) throw error;
  }
  revision++;
  listeners.forEach(listener => listener());
}
