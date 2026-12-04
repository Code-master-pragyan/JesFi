import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
} from 'react-native';

interface SlipInstructionsInputProps {
  value: string;
  onChangeText: (text: string) => void;
  maxLength?: number;
  disabled?: boolean;
}

export const SlipInstructionsInput: React.FC<SlipInstructionsInputProps> = ({
  value,
  onChangeText,
  maxLength = 300,
  disabled = false,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>Special Notes & Preferences (Optional)</Text>
        <Text style={styles.counter}>
          {value.length}/{maxLength}
        </Text>
      </View>

      <TextInput
        style={styles.textInput}
        placeholder="e.g., Preferred brand of milk, 1 kg ripe bananas, replace if out of stock..."
        placeholderTextColor="#9CA3AF"
        value={value}
        onChangeText={onChangeText}
        maxLength={maxLength}
        multiline
        numberOfLines={3}
        textAlignVertical="top"
        editable={!disabled}
        accessibilityLabel="Special Notes and Preferences Input"
      />

      <Text style={styles.helpText}>
        Our store team will check your notes when packing and itemizing your list.
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 12,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 6,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  counter: {
    fontSize: 11,
    color: '#9CA3AF',
  },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    padding: 12,
    fontSize: 13,
    color: '#111827',
    minHeight: 76,
  },
  helpText: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 4,
    lineHeight: 16,
  },
});
