// Lembar dari bawah layar untuk rincian dan formulir.

import React from 'react';
import {
  KeyboardAvoidingView,
  Modal as RNModal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from './Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, neoShadow, radius, spacing } from '../../theme';
import { tap } from '../../services/feedbackService';
import { t } from '../../i18n';
import { useBack } from '../../utils/nav';

interface ModalProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({ visible, onClose, title, children }) => {
  useBack(visible, onClose);
  return (
    <RNModal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <SafeAreaView style={[styles.sheet, neoShadow.lg]}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <TouchableOpacity
              onPress={() => {
                tap();
                onClose();
              }}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={t('Tutup')}
            >
              <Feather name="x" size={22} color={colors.ink} />
            </TouchableOpacity>
          </View>
          {/* Isi panjang bisa di-scroll; tinggi sheet dibatasi maxHeight 90% */}
          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </RNModal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '90%',
    minHeight: '30%',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderMuted,
  },
  title: {
    fontSize: fontSize.lg,
    fontWeight: '600',
    color: colors.ink,
    flex: 1,
  },
  closeBtn: {
    borderRadius: radius.md,
    width: 44,
    height: 44,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    marginTop: spacing.sm,
    marginHorizontal: -6, // ruang garis fokus, supaya tidak terpotong daftar gulir
    flexShrink: 1,
  },
  bodyContent: {
    paddingHorizontal: 6,
    paddingTop: 6,
    paddingBottom: spacing.sm,
  },
});
