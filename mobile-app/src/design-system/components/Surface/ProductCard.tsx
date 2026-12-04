import React from 'react';
import {
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Button } from '../Button/Button';
import { Icon } from '../Navigation/Icon';
import { Badge } from './Badge';

export interface ProductCardProps {
  name: string;
  price: number;
  originalPrice?: number;
  unit?: string;
  category?: string;
  imageUrl?: string;
  isAvailable?: boolean;
  stock?: number;
  quantityInCart?: number;
  onAddToCart?: () => void;
  onIncrement?: () => void;
  onDecrement?: () => void;
  onPress?: () => void;
  style?: ViewStyle;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  name,
  price,
  originalPrice,
  unit,
  category,
  imageUrl,
  isAvailable = true,
  stock = 10,
  quantityInCart = 0,
  onAddToCart,
  onIncrement,
  onDecrement,
  onPress,
  style
}) => {
  const { theme } = useTheme();

  const isOutOfStock = !isAvailable || stock <= 0;
  const hasDiscount = Boolean(originalPrice && originalPrice > price);
  const discountPercent = hasDiscount && originalPrice
    ? Math.round(((originalPrice - price) / originalPrice) * 100)
    : 0;

  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.8 : 1}
      onPress={onPress}
      disabled={!onPress}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.lg
        },
        style
      ]}
    >
      {/* Product Image Slot */}
      <View
        style={[
          styles.imageContainer,
          {
            backgroundColor: theme.colors.surfaceSecondary,
            borderTopLeftRadius: theme.radius.lg,
            borderTopRightRadius: theme.radius.lg
          }
        ]}
      >
        {imageUrl ? (
          <Image
            source={{ uri: imageUrl }}
            style={styles.image}
            resizeMode="cover"
          />
        ) : (
          <View style={styles.imagePlaceholder}>
            <Icon name="basket-outline" size="xl" color={theme.colors.textDisabled} />
          </View>
        )}

        {/* Badges Overlay */}
        <View style={styles.badgeOverlay}>
          {hasDiscount && (
            <Badge label={`${discountPercent}% OFF`} variant="brand" size="sm" />
          )}
          {isOutOfStock && (
            <Badge label="Out of Stock" variant="error" size="sm" />
          )}
        </View>
      </View>

      {/* Product Content Details */}
      <View style={[styles.body, { padding: theme.spacing.cardPadding }]}>
        {category && (
          <Text
            style={[
              styles.category,
              {
                color: theme.colors.textSecondary,
                fontSize: theme.typography.metadata.fontSize
              }
            ]}
          >
            {category.toUpperCase()}
          </Text>
        )}

        <Text
          numberOfLines={2}
          style={[
            styles.title,
            {
              color: theme.colors.textPrimary,
              fontSize: theme.typography.cardTitle.fontSize,
              fontWeight: theme.typography.cardTitle.fontWeight
            }
          ]}
        >
          {name}
        </Text>

        {unit && (
          <Text
            style={[
              styles.unit,
              {
                color: theme.colors.textSecondary,
                fontSize: theme.typography.caption.fontSize
              }
            ]}
          >
            {unit}
          </Text>
        )}

        {/* Pricing and Cart Stepper Row */}
        <View style={styles.actionRow}>
          <View style={styles.priceContainer}>
            <Text
              style={[
                styles.price,
                {
                  color: theme.colors.textPrimary,
                  fontSize: theme.typography.price.fontSize,
                  fontWeight: theme.typography.price.fontWeight
                }
              ]}
            >
              ₹{price}
            </Text>
            {hasDiscount && (
              <Text
                style={[
                  styles.originalPrice,
                  {
                    color: theme.colors.textDisabled,
                    fontSize: theme.typography.caption.fontSize
                  }
                ]}
              >
                ₹{originalPrice}
              </Text>
            )}
          </View>

          {/* Stepper or Add Button */}
          {isOutOfStock ? (
            <Text style={[styles.soldOutText, { color: theme.colors.semantic.outOfStock }]}>
              Unavailable
            </Text>
          ) : quantityInCart > 0 ? (
            <View
              style={[
                styles.stepperContainer,
                {
                  backgroundColor: theme.colors.brandPrimary,
                  borderRadius: theme.radius.sm
                }
              ]}
            >
              <TouchableOpacity
                onPress={onDecrement}
                style={styles.stepperBtn}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Icon name="remove" size="sm" color={theme.colors.textOnBrand} />
              </TouchableOpacity>
              <Text style={[styles.stepperQuantity, { color: theme.colors.textOnBrand }]}>
                {quantityInCart}
              </Text>
              <TouchableOpacity
                onPress={onIncrement}
                style={styles.stepperBtn}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Icon name="add" size="sm" color={theme.colors.textOnBrand} />
              </TouchableOpacity>
            </View>
          ) : (
            <Button
              label="ADD"
              size="sm"
              variant="primary"
              onPress={onAddToCart || (() => {})}
            />
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    overflow: 'hidden',
    marginVertical: 6,
    width: '100%'
  },
  imageContainer: {
    width: '100%',
    height: 130,
    overflow: 'hidden',
    position: 'relative'
  },
  image: {
    width: '100%',
    height: '100%'
  },
  imagePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeOverlay: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    gap: 4
  },
  body: {
    flex: 1
  },
  category: {
    letterSpacing: 0.5,
    marginBottom: 2
  },
  title: {
    marginBottom: 2
  },
  unit: {
    marginBottom: 8
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4
  },
  priceContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6
  },
  price: {},
  originalPrice: {
    textDecorationLine: 'line-through'
  },
  soldOutText: {
    fontSize: 12,
    fontWeight: '700'
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    height: 34
  },
  stepperBtn: {
    padding: 4
  },
  stepperQuantity: {
    fontWeight: '800',
    fontSize: 14,
    paddingHorizontal: 8
  }
});

