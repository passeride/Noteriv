import { Platform, useWindowDimensions } from 'react-native';
import { GestureStateManager, State, usePanGesture } from 'react-native-gesture-handler';
import { useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { fileDrawerProgress, fileSwipeAction, shouldOpenFileDrawer } from '@/lib/file-navigation';
import { drawerSpring, type FileDrawerMotion } from '@/components/useFileDrawerMotion';

export function useFileSwipes(enabled: boolean, drawer: FileDrawerMotion, commands: () => void, forward: () => void, edgesOnly = false) {
  const { width } = useWindowDimensions();
  const { progress, width: drawerWidth, begin, cancel, commit } = drawer;
  const draggingDrawer = useSharedValue(false);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  return usePanGesture({
    enabled: enabled && Platform.OS !== 'web',
    maxPointers: 1,
    manualActivation: true,
    onTouchesDown: event => {
      'worklet';
      const touch = event.allTouches[0];
      if (!touch || event.allTouches.length !== 1) {
        GestureStateManager.fail(event.handlerTag);
        return;
      }
      draggingDrawer.value = false;
      startX.value = touch.absoluteX;
      startY.value = touch.absoluteY;
      const edge = Math.min(76, width * 0.24);
      if (edgesOnly && startX.value > edge && startX.value < width - edge) {
        GestureStateManager.fail(event.handlerTag);
      }
    },
    onTouchesMove: event => {
      'worklet';
      if (event.state === State.ACTIVE) return;
      const touch = event.allTouches[0];
      if (!touch) return;
      const dx = touch.absoluteX - startX.value;
      const dy = touch.absoluteY - startY.value;
      const edge = Math.min(76, width * 0.24);
      const action = fileSwipeAction(startX.value, width, dx, dy, edgesOnly);
      const earlyEdgeDrag = startX.value <= edge && dx >= 9 && dx > Math.abs(dy) * 1.5;
      if (earlyEdgeDrag || action) {
        draggingDrawer.value = earlyEdgeDrag || action === 'files';
        GestureStateManager.activate(event.handlerTag);
      } else if ((Math.abs(dy) > 16 && Math.abs(dy) * 1.5 >= Math.abs(dx)) || Math.abs(dx) >= 64) {
        GestureStateManager.fail(event.handlerTag);
      }
    },
    onTouchesUp: event => {
      'worklet';
      // Release taps promptly so native buttons and inputs can recognize them.
      if (event.state !== State.ACTIVE) GestureStateManager.fail(event.handlerTag);
    },
    onActivate: event => {
      'worklet';
      if (!draggingDrawer.value) return;
      progress.set(fileDrawerProgress(event.absoluteX - startX.value, drawerWidth));
      scheduleOnRN(begin);
    },
    onUpdate: event => {
      'worklet';
      if (draggingDrawer.value) progress.set(fileDrawerProgress(event.absoluteX - startX.value, drawerWidth));
    },
    onDeactivate: event => {
      'worklet';
      if (draggingDrawer.value) {
        draggingDrawer.value = false;
        const position = fileDrawerProgress(event.absoluteX - startX.value, drawerWidth);
        if (!event.canceled && shouldOpenFileDrawer(position, event.velocityX, drawerWidth)) {
          progress.set(withSpring(1, drawerSpring));
          scheduleOnRN(commit);
        } else {
          progress.set(withSpring(0, drawerSpring, finished => {
            if (finished) scheduleOnRN(cancel);
          }));
        }
        return;
      }
      if (event.canceled || event.numberOfPointers > 1) return;
      const action = fileSwipeAction(startX.value, width, event.absoluteX - startX.value, event.absoluteY - startY.value, edgesOnly);
      if (action === 'commands') scheduleOnRN(commands);
      if (action === 'forward') scheduleOnRN(forward);
    },
  });
}
