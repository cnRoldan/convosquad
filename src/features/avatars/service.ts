import { requireSupabase } from '@/lib/supabase';

const avatarPixels = 128;
const maxEncodedLength = 32_768;
const batchSize = 60;
const jpegShape = /^\/9j\/[A-Za-z0-9+/]*={0,2}$/;
function isAvatar(value: string) {
  return value.length >= 8 && value.length <= maxEncodedLength && value.length % 4 === 0 && jpegShape.test(value);
}

export function avatarUri(jpeg: string | null | undefined): string | null {
  return jpeg && isAvatar(jpeg) ? `data:image/jpeg;base64,${jpeg}` : null;
}

export async function pickProfileAvatar(): Promise<string | null> {
  const picker = await import('expo-image-picker');
  const result = await picker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsEditing: false, quality: 1,
    preferredAssetRepresentationMode: picker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  const image = result.assets?.[0];
  if (result.canceled || !image) return null;
  const edge = Math.min(image.width, image.height);
  if (!Number.isInteger(edge) || edge <= 0) throw new Error('Invalid image dimensions');
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const context = ImageManipulator.manipulate(image.uri);
  try {
    context.crop({ originX: Math.floor((image.width - edge) / 2), originY: Math.floor((image.height - edge) / 2), width: edge, height: edge });
    if (edge > avatarPixels) context.resize({ width: avatarPixels, height: avatarPixels });
    const rendered = await context.renderAsync();
    try {
      for (const compress of [0.72, 0.5]) {
        const output = await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
        if (output.base64 && isAvatar(output.base64)) return output.base64;
      }
      throw new Error('Invalid avatar thumbnail');
    } finally { rendered.release(); }
  } finally { context.release(); }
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

export async function saveProfileAvatar(userId: string, value: string | null) {
  if (value !== null && !isAvatar(value)) throw new Error('Invalid avatar thumbnail');
  const client = requireSupabase();
  const { data } = await client.auth.getSession();
  // Do not continue a dialog started by a previous account after a session change.
  if (data.session?.user.id !== userId) throw new Error('Avatar owner changed');
  const { error } = value === null
    ? await client.from('profile_avatars').delete().eq('user_id', userId)
    : await client.from('profile_avatars').upsert({ user_id: userId, jpeg_base64: value });
  if (error) throw error;
  revision++;
  listeners.forEach(listener => listener());
}
