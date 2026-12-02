import { useCallback, useEffect, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSharedValue, withSpring } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';

export const drawerSpring = { damping: 32, stiffness: 390, overshootClamping: true };

export function useFileDrawerMotion(open: boolean, onOpen: () => void) {
  const { width } = useWindowDimensions();
  const { metrics } = useTheme();
  const [peeking, setPeeking] = useState(false);
  const progress = useSharedValue(open ? 1 : 0);

  useEffect(() => {
    if (open) progress.set(withSpring(1, drawerSpring));
    else if (!peeking) progress.set(0);
  }, [open, peeking, progress]);

  const begin = useCallback(() => setPeeking(true), []);
  const cancel = useCallback(() => setPeeking(false), []);
  const commit = useCallback(() => {
    onOpen();
    setPeeking(false);
  }, [onOpen]);

  return { visible: open || peeking, width: Math.min(metrics.drawerWidth, width * 0.75), progress, begin, cancel, commit };
}

export type FileDrawerMotion = ReturnType<typeof useFileDrawerMotion>;
