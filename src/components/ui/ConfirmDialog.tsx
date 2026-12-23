// Dialog konfirmasi: pertanyaan, akibatnya, lalu dua pilihan yang jelas.
import React from 'react';
import { Modal, StyleSheet, TouchableWithoutFeedback, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Text } from './Text';
import { Button } from './Button';
import { colors, fontSize, neoShadow, radius, spacing } from '../../theme';
import { useBack } from '../../utils/nav';

interface ConfirmDialogProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  /** Tidak digambar lagi; dipertahankan agar pemanggil lama tetap jalan. */
  icon?: keyof typeof Feather.glyphMap;
  variant?: 'danger' | 'primary';
  singleButton?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  visible,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Ya, Keluar',
  cancelText = 'Batal',
  variant = 'danger',
  singleButton = false,
}) => {
  useBack(visible, onClose);
  return (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <TouchableWithoutFeedback onPress={onClose}>
      <View style={styles.backdrop}>
        <TouchableWithoutFeedback>
          <View style={[styles.card, neoShadow.lg]}>
            <Text style={styles.title} accessibilityRole="header">{title}</Text>
            <Text style={styles.message}>{message}</Text>
            <Button title={confirmText} variant={variant} onPress={onConfirm} />
            {!singleButton && <Button title={cancelText} variant="outline" onPress={onClose} />}
          </View>
        </TouchableWithoutFeedback>
      </View>
    </TouchableWithoutFeedback>
  </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.55)', alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  card: { width: '100%', maxWidth: 400, backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.xl, gap: spacing.sm },
  title: { fontSize: fontSize.lg, lineHeight: 28, fontWeight: '600', color: colors.ink },
  message: { fontSize: fontSize.md, lineHeight: 25, color: colors.muted, marginBottom: spacing.sm },
});
