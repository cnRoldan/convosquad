import AsyncStorage from '@react-native-async-storage/async-storage';
import { firstClubGuideKeys, type FirstClubGuideProgress, type FirstClubGuideStep } from './first-club-guide-state';

export function startFirstClubGuide(userId: string, clubId: string) {
  return AsyncStorage.setItem(firstClubGuideKeys(userId, clubId).status, 'active');
}

export async function readFirstClubGuide(userId: string, clubId: string): Promise<FirstClubGuideProgress | null> {
  const keys = firstClubGuideKeys(userId, clubId);
  const values = new Map(await AsyncStorage.multiGet(Object.values(keys)));
  if (values.get(keys.status) !== 'active') return null;
  return { profileLinked: values.get(keys.profile) === 'done', invited: values.get(keys.invite) === 'done', shareOpened: values.get(keys.share) === 'done',
    called: values.get(keys['call-up']) === 'done', callUpDeferred: values.get(keys['call-up']) === 'deferred', rosterSeen: values.get(keys.roster) === 'done' };
}

export async function completeFirstClubGuideStep(userId: string, clubId: string, step: FirstClubGuideStep) {
  const keys = firstClubGuideKeys(userId, clubId);
  if (await AsyncStorage.getItem(keys.status) !== 'active') return false;
  await AsyncStorage.setItem(keys[step], 'done');
  return true;
}

export function dismissFirstClubGuide(userId: string, clubId: string) {
  return AsyncStorage.setItem(firstClubGuideKeys(userId, clubId).status, 'dismissed');
}

export async function deferFirstClubGuideCallUp(userId: string, clubId: string) {
  const keys = firstClubGuideKeys(userId, clubId);
  if (await AsyncStorage.getItem(keys.status) !== 'active') return false;
  await AsyncStorage.setItem(keys['call-up'], 'deferred');
  return true;
}
