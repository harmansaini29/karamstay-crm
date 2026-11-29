import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Dimensions,
  Platform,
  Easing,
} from 'react-native';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

interface CloudFlythroughProps {
  visible: boolean;
  onComplete: () => void;
  welcomeName?: string;
  roleTitle?: string;
}

export const CloudFlythroughTransition: React.FC<CloudFlythroughProps> = ({
  visible,
  onComplete,
  welcomeName = 'Welcome to KaramStay',
  roleTitle = 'Secured Session • Entering Portal',
}) => {
  // Animation drivers
  const masterProgress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      masterProgress.setValue(0);

      Animated.timing(masterProgress, {
        toValue: 1,
        duration: 1600,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: Platform.OS !== 'web',
      }).start(() => {
        onComplete();
      });
    }
  }, [visible]);

  if (!visible) return null;

  // Sky Backdrop: transitions from deep twilight aura to radiant sunrise sky to clear view
  const bgOpacity = masterProgress.interpolate({
    inputRange: [0, 0.2, 0.85, 1],
    outputRange: [0, 1, 0.95, 0],
  });

  // Layer 1: Distant Ethereal Clouds (Slow scale, depth z: -400)
  const layer1Scale = masterProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.85, 1.8],
  });
  const layer1Opacity = masterProgress.interpolate({
    inputRange: [0, 0.25, 0.75, 1],
    outputRange: [0, 0.9, 0.6, 0],
  });

  // Layer 2: Mid-tier Cloud Formations (Zooming towards screen, parting left/right)
  const layer2Scale = masterProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1.0, 3.2],
  });
  const layer2TranslateLeft = masterProgress.interpolate({
    inputRange: [0, 0.4, 1],
    outputRange: [0, -60, -SCREEN_WIDTH * 0.75],
  });
  const layer2TranslateRight = masterProgress.interpolate({
    inputRange: [0, 0.4, 1],
    outputRange: [0, 60, SCREEN_WIDTH * 0.75],
  });
  const layer2Opacity = masterProgress.interpolate({
    inputRange: [0, 0.2, 0.7, 0.95],
    outputRange: [0, 0.95, 0.8, 0],
  });

  // Layer 3: Foreground Rush Clouds (Fly right past the camera)
  const layer3Scale = masterProgress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [1.2, 2.8, 5.0],
  });
  const layer3TranslateY = masterProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, SCREEN_HEIGHT * 0.4],
  });
  const layer3Opacity = masterProgress.interpolate({
    inputRange: [0, 0.15, 0.55, 0.85],
    outputRange: [0, 0.85, 0.4, 0],
  });

  // Radiant Center Light Beam (Sunburst breaking through clouds)
  const sunScale = masterProgress.interpolate({
    inputRange: [0, 0.6, 1],
    outputRange: [0.3, 2.2, 4.0],
  });
  const sunOpacity = masterProgress.interpolate({
    inputRange: [0, 0.35, 0.8, 1],
    outputRange: [0, 1, 0.6, 0],
  });

  // Welcome Text Portal
  const textScale = masterProgress.interpolate({
    inputRange: [0, 0.35, 0.75, 1],
    outputRange: [0.85, 1.05, 1.0, 1.3],
  });
  const textOpacity = masterProgress.interpolate({
    inputRange: [0, 0.2, 0.75, 0.95],
    outputRange: [0, 1, 1, 0],
  });

  return (
    <View style={[styles.fullscreenOverlay, { pointerEvents: 'none' }]}>
      {/* Dynamic Sky Gradient Layer */}
      <Animated.View style={[styles.skyBackdrop, { opacity: bgOpacity }]}>
        <View style={styles.skyGlowTop} />
        <View style={styles.skyGlowMid} />
        <View style={styles.skyGlowBottom} />
      </Animated.View>

      {/* Central Radiant Sunburst */}
      <Animated.View
        style={[
          styles.sunburst,
          {
            opacity: sunOpacity,
            transform: [{ scale: sunScale }],
          },
        ]}
      />

      {/* Cloud Layer 1: Distant Ethereal Clouds */}
      <Animated.View
        style={[
          styles.cloudLayer,
          {
            opacity: layer1Opacity,
            transform: [{ scale: layer1Scale }],
          },
        ]}
      >
        <View style={[styles.cloudPuff, styles.puffDistant1]} />
        <View style={[styles.cloudPuff, styles.puffDistant2]} />
        <View style={[styles.cloudPuff, styles.puffDistant3]} />
      </Animated.View>

      {/* Cloud Layer 2: Mid-tier Formations Parting Left & Right */}
      <Animated.View
        style={[
          styles.cloudHalfLeft,
          {
            opacity: layer2Opacity,
            transform: [
              { scale: layer2Scale },
              { translateX: layer2TranslateLeft },
            ],
          },
        ]}
      >
        <View style={[styles.cloudPuff, styles.puffMidLeft1]} />
        <View style={[styles.cloudPuff, styles.puffMidLeft2]} />
        <View style={[styles.cloudPuff, styles.puffMidLeft3]} />
      </Animated.View>

      <Animated.View
        style={[
          styles.cloudHalfRight,
          {
            opacity: layer2Opacity,
            transform: [
              { scale: layer2Scale },
              { translateX: layer2TranslateRight },
            ],
          },
        ]}
      >
        <View style={[styles.cloudPuff, styles.puffMidRight1]} />
        <View style={[styles.cloudPuff, styles.puffMidRight2]} />
        <View style={[styles.cloudPuff, styles.puffMidRight3]} />
      </Animated.View>

      {/* Cloud Layer 3: Foreground Billowing Clouds Rushing Overhead */}
      <Animated.View
        style={[
          styles.cloudLayer,
          {
            opacity: layer3Opacity,
            transform: [
              { scale: layer3Scale },
              { translateY: layer3TranslateY },
            ],
          },
        ]}
      >
        <View style={[styles.cloudPuff, styles.puffNear1]} />
        <View style={[styles.cloudPuff, styles.puffNear2]} />
        <View style={[styles.cloudPuff, styles.puffNear3]} />
      </Animated.View>

      {/* Center Welcome HUD */}
      <Animated.View
        style={[
          styles.centerHUD,
          {
            opacity: textOpacity,
            transform: [{ scale: textScale }],
          },
        ]}
      >
        <View style={styles.hudBadge}>
          <Text style={styles.hudBadgeDot}>●</Text>
          <Text style={styles.hudBadgeText}>{roleTitle}</Text>
        </View>

        <Text style={styles.hudMainTitle}>{welcomeName}</Text>
        <Text style={styles.hudTagline}>WHERE EVERY BED HAS A STORY</Text>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  fullscreenOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 999999,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  skyBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0F172A',
  },
  skyGlowTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '45%',
    backgroundColor: '#FF385C',
    opacity: 0.28,
  },
  skyGlowMid: {
    position: 'absolute',
    top: '30%',
    left: 0,
    right: 0,
    height: '40%',
    backgroundColor: '#FB7185',
    opacity: 0.35,
  },
  skyGlowBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '40%',
    backgroundColor: '#E0E7FF',
    opacity: 0.65,
  },
  sunburst: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: '#FFF1F2',
    ...Platform.select({
      web: {
        boxShadow: '0 0 120px 60px rgba(255, 220, 230, 0.95), 0 0 200px 100px rgba(255, 56, 92, 0.4)',
      },
      default: {
        shadowColor: '#FF5A79',
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.9,
        shadowRadius: 50,
        elevation: 20,
      },
    }),
  },
  cloudLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cloudHalfLeft: {
    position: 'absolute',
    left: '-20%',
    top: '10%',
    width: '80%',
    height: '80%',
  },
  cloudHalfRight: {
    position: 'absolute',
    right: '-20%',
    top: '10%',
    width: '80%',
    height: '80%',
  },
  cloudPuff: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    borderRadius: 9999,
    ...Platform.select({
      web: {
        filter: 'blur(18px)',
      },
      default: {
        opacity: 0.88,
      },
    }),
  },
  // Distant Layer Shapes
  puffDistant1: {
    width: 280,
    height: 180,
    top: '25%',
    left: '20%',
    opacity: 0.85,
    backgroundColor: '#FFF0F3',
  },
  puffDistant2: {
    width: 320,
    height: 200,
    top: '40%',
    right: '15%',
    opacity: 0.8,
    backgroundColor: '#FFE4E6',
  },
  puffDistant3: {
    width: 260,
    height: 160,
    top: '35%',
    left: '35%',
    opacity: 0.9,
    backgroundColor: '#FFFFFF',
  },
  // Mid Left Shapes
  puffMidLeft1: {
    width: 260,
    height: 220,
    top: '20%',
    left: '10%',
    opacity: 0.92,
  },
  puffMidLeft2: {
    width: 300,
    height: 240,
    top: '45%',
    left: '5%',
    opacity: 0.95,
  },
  puffMidLeft3: {
    width: 220,
    height: 180,
    top: '35%',
    left: '25%',
    opacity: 0.9,
  },
  // Mid Right Shapes
  puffMidRight1: {
    width: 280,
    height: 230,
    top: '18%',
    right: '10%',
    opacity: 0.92,
  },
  puffMidRight2: {
    width: 320,
    height: 260,
    top: '42%',
    right: '5%',
    opacity: 0.95,
  },
  puffMidRight3: {
    width: 240,
    height: 190,
    top: '32%',
    right: '25%',
    opacity: 0.9,
  },
  // Near Foreground Billows
  puffNear1: {
    width: SCREEN_WIDTH * 0.9,
    height: 260,
    bottom: '-5%',
    left: '-10%',
    opacity: 0.95,
  },
  puffNear2: {
    width: SCREEN_WIDTH * 0.95,
    height: 280,
    bottom: '-10%',
    right: '-10%',
    opacity: 0.95,
  },
  puffNear3: {
    width: SCREEN_WIDTH * 0.7,
    height: 200,
    top: '-5%',
    left: '15%',
    opacity: 0.9,
  },
  // Center HUD Badge & Text
  centerHUD: {
    alignItems: 'center',
    paddingHorizontal: 28,
    zIndex: 10,
  },
  hudBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    marginBottom: 16,
    ...Platform.select({
      web: {
        boxShadow: '0 4px 20px rgba(0, 0, 0, 0.15)',
        backdropFilter: 'blur(8px)',
      },
      default: {
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 10,
        elevation: 6,
      },
    }),
  },
  hudBadgeDot: {
    fontSize: 10,
    color: '#059669',
    marginRight: 6,
  },
  hudBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: 0.5,
  },
  hudMainTitle: {
    fontSize: 32,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.5,
    textAlign: 'center',
    ...Platform.select({
      web: {
        textShadow: '0 4px 16px rgba(0, 0, 0, 0.45)',
      },
      default: {
        textShadowColor: 'rgba(0, 0, 0, 0.45)',
        textShadowOffset: { width: 0, height: 4 },
        textShadowRadius: 16,
      },
    }),
    marginBottom: 8,
  },
  hudTagline: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFE4E6',
    letterSpacing: 3,
    textAlign: 'center',
    ...Platform.select({
      web: {
        textShadow: '0 2px 12px rgba(255, 56, 92, 0.8)',
      },
      default: {
        textShadowColor: 'rgba(255, 56, 92, 0.8)',
        textShadowOffset: { width: 0, height: 2 },
        textShadowRadius: 12,
      },
    }),
  },
});
