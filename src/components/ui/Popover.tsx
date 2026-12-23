// Panel melayang di dekat sebuah kolom. Tidak mendorong isi halaman dan tidak terpotong kartu atau daftar gulir.
import React, { RefObject, useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { colors, radius } from '../../theme';
import { useBack } from '../../utils/nav';

const EDGE = 8;
const GAP = 6;

interface Props {
  anchor: RefObject<View | null>;
  onClose: () => void;
  /** Lebar mengikuti kolomnya, tapi tidak kurang dari ini. */
  minWidth?: number;
  maxWidth?: number;
  children: React.ReactNode;
}

export const Popover: React.FC<Props> = ({ anchor, onClose, minWidth = 0, maxWidth = Infinity, children }) => {
  useBack(true, onClose);
  const win = useWindowDimensions();
  const [at, setAt] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    anchor.current?.measureInWindow((x, y, w, h) => setAt({ x, y, w, h }));
  }, [win.width, win.height]);

  const width = Math.min(Math.max(at?.w ?? 0, minWidth), maxWidth, win.width - EDGE * 2);
  const left = Math.max(EDGE, Math.min(at?.x ?? 0, win.width - width - EDGE));
  const below = (at?.y ?? 0) + (at?.h ?? 0) + GAP;
  const above = (at?.y ?? 0) - GAP - height;
  // Di bawah kolom; kalau tidak muat di atasnya; kalau dua-duanya tidak muat, digeser sampai muat
  const top = below + height <= win.height - EDGE ? below : above >= EDGE ? above : Math.max(EDGE, win.height - height - EDGE);

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} focusable={false} accessible={false} />
      {at && (
        <View
          style={[styles.panel, { left, top, width, maxHeight: win.height - EDGE * 2, opacity: height ? 1 : 0 }]}
          onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        >
          {children}
        </View>
      )}
    </Modal>
  );
};

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    overflow: 'hidden',
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 8,
  },
});
