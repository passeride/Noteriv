import { Image } from 'expo-image';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';

export default function MarkdownAttachmentImage({ uri, alt, width, height }: {
  uri: string; alt: string; width?: number; height?: number;
}) {
  const { colors } = useTheme();
  const [aspect, setAspect] = useState<number>();
  const [failed, setFailed] = useState(false);
  return <View style={{ marginVertical: 6 }}>
    {failed ? <Text style={{ color: colors.textMuted }}>{alt || 'Image unavailable'}</Text> : <Image
      source={{ uri }}
      accessible
      accessibilityLabel={alt || 'Image'}
      contentFit="contain"
      contentPosition="left center"
      style={{ width: width || '100%', maxWidth: '100%', maxHeight: 680,
        ...(height ? { height } : aspect ? { aspectRatio: aspect } : { height: 220 }) }}
      onError={() => setFailed(true)}
      onLoad={({ source }) => {
        if (source.width > 0 && source.height > 0) setAspect(source.width / source.height);
      }}
    />}
  </View>;
}
