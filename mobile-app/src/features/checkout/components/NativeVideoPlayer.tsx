import React, { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

const orderSuccessMp4 = require('../../../../assets/videos/order-success.mp4');
const orderSuccessPoster = require('../../../../assets/videos/order-success-poster.jpg');

export interface NativeVideoPlayerProps {
  onEnd: () => void;
}

/**
 * Stage 3.3.3C — Native Video Player with Seamless Poster & Audio Playback
 *
 * - Renders order-success-poster.jpg on the very first frame to eliminate any black screen.
 * - Plays order-success.mp4 natively with full audio.
 * - Listens for complete playback via 'playToEnd' and 'timeUpdate' events.
 * - Only triggers onEnd when the video has completely finished playing.
 */
export const NativeVideoPlayer: React.FC<NativeVideoPlayerProps> = ({ onEnd }) => {
  const [isReady, setIsReady] = useState(false);
  const isReadyRef = useRef(false);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;
  const hasEndedRef = useRef(false);

  const markReady = () => {
    if (!isReadyRef.current) {
      isReadyRef.current = true;
      setIsReady(true);
    }
  };

  const triggerEnd = () => {
    if (hasEndedRef.current) return;
    hasEndedRef.current = true;
    try {
      player.pause();
    } catch {}
    onEndRef.current();
  };

  const player = useVideoPlayer(orderSuccessMp4, (p) => {
    p.loop = false;
    p.muted = false;
    p.volume = 1.0;
    p.audioMixingMode = 'doNotMix';
    p.timeUpdateEventInterval = 0.2;
    p.play();
  });

  useEffect(() => {
    // 1. Primary completion event
    const endSub = player.addListener('playToEnd', () => {
      triggerEnd();
    });

    // 2. High-precision duration check near end (guarded by isReadyRef to avoid redundant re-renders)
    const timeSub = player.addListener('timeUpdate', (event) => {
      if (event.currentTime > 0.05) {
        markReady();
      }
      if (player.duration > 0 && event.currentTime >= player.duration - 0.05) {
        triggerEnd();
      }
    });

    // 3. Status changes (reveals video as soon as ready)
    const statusSub = player.addListener('statusChange', (event) => {
      if (event.status === 'readyToPlay') {
        markReady();
      } else if (event.status === 'error') {
        triggerEnd();
      }
    });

    // 4. Playing change
    const playingSub = player.addListener('playingChange', (event) => {
      if (event.isPlaying) {
        markReady();
      }
    });

    return () => {
      endSub.remove();
      timeSub.remove();
      statusSub.remove();
      playingSub.remove();
    };
  }, [player]);

  return (
    <View style={styles.container}>
      {/* Native Video Surface */}
      <VideoView
        player={player}
        style={styles.media}
        contentFit="cover"
        nativeControls={false}
        allowsFullscreen={false}
        allowsPictureInPicture={false}
        useExoShutter={false}
        onFirstFrameRender={markReady}
      />

      {/* Poster overlay displayed while the video prepares its first frame to prevent any black screen */}
      {!isReady && (
        <Image
          source={orderSuccessPoster}
          style={[styles.media, StyleSheet.absoluteFillObject]}
          resizeMode="cover"
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#E8EAEB',
    justifyContent: 'center',
    alignItems: 'center'
  },
  media: {
    width: '100%',
    height: '100%'
  }
});

export default NativeVideoPlayer;
