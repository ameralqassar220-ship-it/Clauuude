import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export type Photo = { uri: string; base64: string; width: number; height: number };
export class CameraDenied extends Error {}

/** Takes or picks a photo and shrinks it to a JPEG. Null when the person cancels. */
export async function getPhoto(from: 'camera' | 'library', longest: number, compress: number): Promise<Photo | null> {
  if (from === 'camera' && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new CameraDenied();
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: 'images', quality: 0.9 };
  const shot = await (from === 'camera' ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options));
  if (shot.canceled) return null;
  const { uri, width, height } = shot.assets[0];
  const image = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > longest) image.resize(width > height ? { width: longest } : { height: longest });
  const saved = await (await image.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  if (!saved.base64) throw new Error('No image data');
  return { uri: saved.uri, base64: saved.base64.replace(/^data:[^,]*,/, ''), width: saved.width, height: saved.height };
}
