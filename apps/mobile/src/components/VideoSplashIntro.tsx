import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Platform,
  StatusBar,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

// Native video loader (lazy-required to avoid web bundle breakages if native modules vary)
let NativeVideoView: any = null;
let useNativeVideoPlayer: any = null;

if (Platform.OS !== 'web') {
  try {
    const ExpoVideo = require('expo-video');
    NativeVideoView = ExpoVideo.VideoView;
    useNativeVideoPlayer = ExpoVideo.useVideoPlayer;
  } catch (err) {
    console.warn('[VideoSplashIntro] expo-video not available on native:', err);
  }
}

interface VideoSplashIntroProps {
  onComplete: () => void;
}

export const VideoSplashIntro: React.FC<VideoSplashIntroProps> = ({ onComplete }) => {
  const [isMuted, setIsMuted] = useState(true);
  const [hasStarted, setHasStarted] = useState(false);
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const isFinishedRef = useRef(false);

  // Asset references
  const localVideoAsset = require('../../assets/intro_splash.mp4');
  const webVideoSrc = '/intro_splash.mp4';

  const handleFinish = () => {
    if (isFinishedRef.current) return;
    isFinishedRef.current = true;

    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 350,
      useNativeDriver: Platform.OS !== 'web',
    }).start(() => {
      onComplete();
    });
  };

  // Safety fallback timeout: Video is ~10.03s, fallback at 10.8s
  useEffect(() => {
    const fallbackTimer = setTimeout(() => {
      handleFinish();
    }, 10800);

    return () => clearTimeout(fallbackTimer);
  }, []);

  // Web Video Element
  if (Platform.OS === 'web') {
    return (
      <Animated.View style={[introStyles.container, { opacity: fadeAnim }]}>
        <StatusBar barStyle="light-content" backgroundColor="#000000" />
        
        {/* HTML5 Video for Web */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            overflow: 'hidden',
            backgroundColor: '#000000',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <video
            src={webVideoSrc}
            autoPlay
            playsInline
            muted={isMuted}
            preload="auto"
            disablePictureInPicture
            onPlay={() => setHasStarted(true)}
            onEnded={handleFinish}
            onError={() => {
              console.warn('[VideoSplashIntro] Video error encountered, skipping to login');
              handleFinish();
            }}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              transform: 'translateZ(0)',
              backfaceVisibility: 'hidden',
            }}
          />
        </div>

        {/* Top Control Bar: Audio Toggle & Skip Button */}
        <View style={introStyles.topControls}>
          <TouchableOpacity
            style={introStyles.controlPill}
            onPress={() => setIsMuted((prev) => !prev)}
            activeOpacity={0.7}
          >
            <Ionicons
              name={isMuted ? 'volume-mute' : 'volume-high'}
              size={18}
              color="#FFFFFF"
            />
            <Text style={introStyles.controlText}>
              {isMuted ? 'Unmute' : 'Muted'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={introStyles.skipPill}
            onPress={handleFinish}
            activeOpacity={0.7}
          >
            <Text style={introStyles.skipText}>Skip</Text>
            <Ionicons name="arrow-forward" size={14} color="#FFFFFF" style={{ marginLeft: 4 }} />
          </TouchableOpacity>
        </View>

        {/* Bottom subtle progress indicator / branding hint */}
        <View style={introStyles.bottomBar}>
          <Text style={introStyles.brandTagline}>Where every bed has a story</Text>
        </View>
      </Animated.View>
    );
  }

  // Native Mobile Player (Android / iOS)
  return (
    <NativeVideoSplash
      videoAsset={localVideoAsset}
      fadeAnim={fadeAnim}
      onFinish={handleFinish}
    />
  );
};

// Separate helper for Native to safely use hooks if expo-video is present
const NativeVideoSplash: React.FC<{
  videoAsset: any;
  fadeAnim: Animated.Value;
  onFinish: () => void;
}> = ({ videoAsset, fadeAnim, onFinish }) => {
  let player: any = null;

  if (useNativeVideoPlayer) {
    player = useNativeVideoPlayer(videoAsset, (p: any) => {
      p.loop = false;
      p.muted = false;
      p.play();
    });
  }

  useEffect(() => {
    if (!player) return;

    const sub = player.addListener('playToEnd', () => {
      onFinish();
    });

    return () => {
      sub?.remove();
    };
  }, [player, onFinish]);

  return (
    <Animated.View style={[introStyles.container, { opacity: fadeAnim }]}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" translucent />

      {NativeVideoView && player ? (
        <NativeVideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000' }]} />
      )}

      {/* Top Skip Button */}
      <View style={introStyles.topControls}>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          style={introStyles.skipPill}
          onPress={onFinish}
          activeOpacity={0.7}
        >
          <Text style={introStyles.skipText}>Skip</Text>
          <Ionicons name="arrow-forward" size={14} color="#FFFFFF" style={{ marginLeft: 4 }} />
        </TouchableOpacity>
      </View>

      <View style={introStyles.bottomBar}>
        <Text style={introStyles.brandTagline}>Where every bed has a story</Text>
      </View>
    </Animated.View>
  );
};

const introStyles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    backgroundColor: '#000000',
    justifyContent: 'space-between',
  },
  topControls: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 54 : 36,
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 10000,
  },
  controlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  controlText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 6,
    letterSpacing: 0.3,
  },
  skipPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  skipText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  bottomBar: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 36 : 24,
    alignSelf: 'center',
    zIndex: 10000,
  },
  brandTagline: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontSize: 11,
    letterSpacing: 2,
    textTransform: 'uppercase',
    fontWeight: '500',
  },
});
