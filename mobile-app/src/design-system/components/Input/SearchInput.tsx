import React from 'react';
import {
  StyleSheet,
  TextInput as RNTextInput,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon } from '../Navigation/Icon';

export interface SearchInputProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onClear?: () => void;
  onSubmitEditing?: () => void;
  containerStyle?: ViewStyle;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChangeText,
  placeholder = 'Search groceries, fruits, bakeries...',
  onClear,
  onSubmitEditing,
  containerStyle
}) => {
  const { theme } = useTheme();

  const handleClear = () => {
    onChangeText('');
    onClear?.();
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.inputBackground,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.full, // Friendly pill-style search bar
          paddingHorizontal: theme.spacing.lg
        },
        containerStyle
      ]}
    >
      <Icon
        name="search-outline"
        size="md"
        color={theme.colors.textSecondary}
        style={styles.searchIcon}
      />

      <RNTextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textDisabled}
        returnKeyType="search"
        onSubmitEditing={onSubmitEditing}
        style={[
          styles.input,
          {
            color: theme.colors.textPrimary,
            fontSize: theme.typography.body.fontSize
          }
        ]}
      />

      {Boolean(value) && (
        <TouchableOpacity
          onPress={handleClear}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.clearBtn}
        >
          <Icon
            name="close-circle"
            size="sm"
            color={theme.colors.textSecondary}
          />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    minHeight: 46,
    marginVertical: 6,
    width: '100%'
  },
  searchIcon: {
    marginRight: 8
  },
  input: {
    flex: 1,
    paddingVertical: 10
  },
  clearBtn: {
    marginLeft: 6
  }
});

