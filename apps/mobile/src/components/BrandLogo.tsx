import React from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ViewStyle,
  ImageStyle,
  StyleProp,
  Platform,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

export interface BrandLogoProps {
  /** Logo display variant */
  variant?: 'badge' | 'emblem' | 'header' | 'full';
  /** Base dimension (width or badge diameter/width) */
  size?: number;
  /** Shape for badge variant */
  badgeShape?: 'squircle' | 'circle';
  /** Whether to render the brand slogan / CTA */
  showTagline?: boolean;
  /** Custom slogan / CTA text (defaults to 'Where every bed has a story') */
  tagline?: string;
  /** Custom title (defaults to 'KaramStay') */
  title?: string;
  /** Custom subtitle under tagline */
  subtitle?: string;
  /** Container style */
  style?: StyleProp<ViewStyle>;
  /** Image style override */
  imageStyle?: StyleProp<ImageStyle>;
}

// Aspect ratio of the clean logo is ~1.5018 (838 / 558)
const LOGO_ASPECT_RATIO = 1.5018;

// Local logo asset
const BRAND_LOGO_ASSET = require('../../assets/logo.png');

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'badge',
  size = 72,
  badgeShape = 'squircle',
  showTagline = true,
  tagline = 'Where every bed has a story',
  title = 'KaramStay',
  subtitle,
  style,
  imageStyle,
}) => {
  const { colors, font } = useTheme();

  // Compute image dimensions based on size
  const imageWidth = variant === 'badge' ? Math.round(size * 0.72) : size;
  const imageHeight = Math.round(imageWidth / LOGO_ASPECT_RATIO);

  // Badge container sizing
  const badgeBorderRadius = badgeShape === 'circle' ? size / 2 : Math.round(size * 0.3);

  // Raw emblem
  const renderEmblem = () => (
    <Image
      source={BRAND_LOGO_ASSET}
      style={[
        {
          width: imageWidth,
          height: imageHeight,
        },
        imageStyle,
      ]}
      resizeMode="contain"
      accessibilityLabel="KaramStay Logo"
    />
  );

  // Badge container (dark luxury background so red + white emblem pop on any theme)
  const renderBadge = () => (
    <View
      style={[
        styles.badgeContainer,
        {
          width: size,
          height: size,
          borderRadius: badgeBorderRadius,
        },
      ]}
    >
      {renderEmblem()}
    </View>
  );

  if (variant === 'emblem') {
    return <View style={[styles.emblemContainer, style]}>{renderEmblem()}</View>;
  }

  if (variant === 'badge') {
    return <View style={[styles.emblemContainer, style]}>{renderBadge()}</View>;
  }

  if (variant === 'header') {
    return (
      <View style={[styles.headerRow, style]}>
        <View
          style={[
            styles.badgeContainer,
            {
              width: size,
              height: size,
              borderRadius: badgeBorderRadius,
            },
          ]}
        >
          <Image
            source={BRAND_LOGO_ASSET}
            style={[
              {
                width: Math.round(size * 0.72),
                height: Math.round((size * 0.72) / LOGO_ASPECT_RATIO),
              },
              imageStyle,
            ]}
            resizeMode="contain"
          />
        </View>
        <View style={styles.headerTextWrap}>
          <Text style={[styles.brandTitle, { color: colors.text }]}>{title}</Text>
          {showTagline && (
            <Text style={[styles.brandTagline, { color: colors.primary }]}>
              {tagline.toUpperCase()}
            </Text>
          )}
        </View>
      </View>
    );
  }

  // variant === 'full'
  return (
    <View style={[styles.fullContainer, style]}>
      {renderBadge()}
      <Text style={[styles.fullTitle, { color: colors.text, fontSize: font.h1.fontSize }]}>
        {title}
      </Text>
      {showTagline && (
        <Text style={[styles.fullTagline, { color: colors.primary }]}>
          {tagline.toUpperCase()}
        </Text>
      )}
      {subtitle ? (
        <Text style={[styles.fullSubtitle, { color: colors.textMuted, fontSize: font.body.fontSize }]}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  emblemContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeContainer: {
    backgroundColor: '#16161A',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 10,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
      },
    }),
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTextWrap: {
    marginLeft: 12,
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  brandTagline: {
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 2,
    marginTop: 2,
  },
  fullContainer: {
    alignItems: 'center',
  },
  fullTitle: {
    fontWeight: '700',
    letterSpacing: -0.3,
    marginTop: 14,
    marginBottom: 4,
  },
  fullTagline: {
    fontSize: 9.5,
    letterSpacing: 2.2,
    fontWeight: '700',
    marginBottom: 6,
    textAlign: 'center',
  },
  fullSubtitle: {
    textAlign: 'center',
  },
});
