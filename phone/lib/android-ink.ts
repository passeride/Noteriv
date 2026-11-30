import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import type { Ref } from 'react';
import { Platform, type ViewProps } from 'react-native';
import type { HandwritingLanguage } from './handwriting';

type InkModule = {
  isBoox(): boolean;
  refreshDisplay(full: boolean): Promise<void>;
  isModelDownloaded(language: HandwritingLanguage): Promise<boolean>;
  downloadModel(language: HandwritingLanguage): Promise<void>;
};

export type InkPadHandle = {
  undo(): Promise<void>;
  clear(): Promise<void>;
  recognize(language: HandwritingLanguage, precedingText: string): Promise<string[]>;
};

type InkPadProps = ViewProps & {
  useBooxPen: boolean;
  inputEnabled: boolean;
  onStrokeCount(event: { nativeEvent: { count: number } }): void;
  ref?: Ref<InkPadHandle>;
};

export const androidInk = Platform.OS === 'android' ? requireOptionalNativeModule<InkModule>('NoterivInk') : null;
export const isBoox = androidInk?.isBoox() ?? false;
export const AndroidInkPad = androidInk ? requireNativeViewManager<InkPadProps>('NoterivInk') : null;
