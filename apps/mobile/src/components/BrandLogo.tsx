import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ViewStyle,
  ImageStyle,
  StyleProp,
  Platform,
  Animated,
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
  /** Enable window highlight breathing animation (default true) */
  animateWindow?: boolean;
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
  animateWindow = true,
}) => {
  const { colors, font } = useTheme();

  // Window shimmer pulse driver
  const windowGlowAnim = useRef(new Animated.Value(0.25)).current;
  const badgeAuraAnim = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    if (!animateWindow) return;

    // Periodic window highlight: pulses smoothly every 2.6 seconds
    const windowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(windowGlowAnim, {
          toValue: 1,
          duration: 750,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.delay(450),
        Animated.timing(windowGlowAnim, {
          toValue: 0.25,
          duration: 850,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.delay(1200),
      ])
    );

    // Subtle breathing ambient red aura behind the badge
    const auraLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(badgeAuraAnim, {
          toValue: 0.8,
          duration: 1600,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(badgeAuraAnim, {
          toValue: 0.35,
          duration: 1600,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ])
    );

    windowLoop.start();
    auraLoop.start();

    return () => {
      windowLoop.stop();
      auraLoop.stop();
    };
  }, [animateWindow]);

  // Compute image dimensions based on size
  const imageWidth = variant === 'badge' ? Math.round(size * 0.72) : size;
  const imageHeight = Math.round(imageWidth / LOGO_ASPECT_RATIO);

  // Badge container sizing
  const badgeBorderRadius = badgeShape === 'circle' ? size / 2 : Math.round(size * 0.3);

  // Scaled 4-pane window dimensions
  const windowBoxSize = Math.max(8, Math.round(size * 0.12));
  const paneSize = Math.max(3, Math.round((windowBoxSize - 2) / 2));

  // Raw emblem with animated window glow overlay
  const renderEmblem = () => (
    <View style={{ width: imageWidth, height: imageHeight, alignItems: 'center', justifyContent: 'center' }}>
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

      {/* Dynamic 4-pane Window Glow Overlay */}
      {animateWindow && (
        <Animated.View
          style={[
            styles.windowGlowContainer,
            {
              width: windowBoxSize,
              height: windowBoxSize,
              top: Math.round(imageHeight * 0.22),
              left: Math.round(imageWidth * 0.44),
              opacity: windowGlowAnim,
            },
          ]}
        >
          <View style={[styles.windowPane, { width: paneSize, height: paneSize }]} />
          <View style={[styles.windowPane, { width: paneSize, height: paneSize }]} />
          <View style={[styles.windowPane, { width: paneSize, height: paneSize }]} />
          <View style={[styles.windowPane, { width: paneSize, height: paneSize }]} />
        </Animated.View>
      )}
    </View>
  );

  // Badge container with ambient aura and smooth squircle shape
  const renderBadge = () => (
    <View style={[styles.badgeWrapper, { width: size + 16, height: size + 16 }]}>
      {/* Soft Rosy Ambient Aura */}
      <Animated.View
        style={[
          styles.badgeAura,
          {
            width: size + 10,
            height: size + 10,
            borderRadius: badgeBorderRadius + 4,
            opacity: badgeAuraAnim,
          },
        ]}
      />

      {/* Main Dark Luxury Squircle Badge */}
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
        {renderBadge()}
        <View style={styles.headerTextWrap}>
          <Text style={[styles.brandTitle, { color: colors.text }]}>
            Karam<Text style={{ color: '#FF385C' }}>Stay</Text>
          </Text>
          {showTagline && (
            <Text style={[styles.brandTagline, { color: '#FF385C' }]}>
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
      <Text style={[styles.fullTitle, { fontSize: font.h1.fontSize }]}>
        Karam<Text style={{ color: '#FF385C' }}>Stay</Text>
      </Text>
      {showTagline && (
        <Text style={[styles.fullTagline, { color: '#FF385C' }]}>
          {tagline.toUpperCase()}
        </Text>
      )}
      {subtitle ? (
        <Text style={[styles.fullSubtitle, { color: '#64748B', fontSize: font.body.fontSize }]}>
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
  badgeWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badgeAura: {
    position: 'absolute',
    backgroundColor: '#FF385C',
    ...Platform.select({
      web: {
        filter: 'blur(14px)',
      },
      default: {
        shadowColor: '#FF385C',
        shadowOpacity: 0.7,
        shadowRadius: 18,
        elevation: 8,
      },
    }),
  },
  badgeContainer: {
    backgroundColor: '#0D0E12',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.35,
        shadowRadius: 12,
      },
      android: {
        elevation: 8,
      },
      web: {
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
      },
    }),
  },
  windowGlowContainer: {
    position: 'absolute',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignContent: 'space-between',
    zIndex: 5,
    pointerEvents: 'none',
  },
  windowPane: {
    backgroundColor: '#FFFBEB',
    borderRadius: 1,
    ...Platform.select({
      web: {
        boxShadow: '0 0 6px 1px rgba(254, 240, 138, 0.95), 0 0 2px rgba(255, 255, 255, 1)',
      },
      default: {
        shadowColor: '#FEF08A',
        shadowOpacity: 0.9,
        shadowRadius: 4,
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
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  brandTagline: {
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 2,
    marginTop: 2,
  },
  fullContainer: {
    alignItems: 'center',
  },
  fullTitle: {
    color: '#0F172A',
    fontWeight: '800',
    letterSpacing: -0.4,
    marginTop: 10,
    marginBottom: 4,
  },
  fullTagline: {
    fontSize: 9.5,
    letterSpacing: 2.2,
    fontWeight: '800',
    marginBottom: 6,
    textAlign: 'center',
  },
  fullSubtitle: {
    textAlign: 'center',
  },
});
