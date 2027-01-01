import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ShowcaseBannerData } from '../../../services/showcaseBannerService';
import {
  getCloudinaryVideoPosterUrl,
  optimizeCloudinaryImageUrl,
  optimizeCloudinaryVideoUrl
} from '../../../utils/mediaUrl';

const DEFAULT_ASPECT_RATIO = 1.65;
const AUTO_SCROLL_INTERVAL_MS = 4500;

export interface HomepageShowcaseBannerProps {
  banners?: ShowcaseBannerData[];
  banner?: ShowcaseBannerData | null;
  onPress?: (banner: ShowcaseBannerData) => void;
  isVisible?: boolean;
  style?: ViewStyle;
}

function getFramingTransform(slide: ShowcaseBannerData, width: number, height: number) {
  const focusX = slide.mediaFraming?.focusX ?? 50;
  const focusY = slide.mediaFraming?.focusY ?? 50;
  const zoom = Math.min(3, Math.max(1, slide.mediaFraming?.zoom ?? 1));
  if (zoom <= 1 && focusX === 50 && focusY === 50) {
    return undefined;
  }
  const maxShiftX = (width * (zoom - 1)) / 2;
  const maxShiftY = (height * (zoom - 1)) / 2;
  const translateX = ((50 - focusX) / 50) * maxShiftX;
  const translateY = ((50 - focusY) / 50) * maxShiftY;
  return [{ translateX }, { translateY }, { scale: zoom }];
}

function isVideoSlide(slide?: ShowcaseBannerData | null): boolean {
  if (!slide?.imageUrl) return false;
  return (
    slide.mediaType === 'video' ||
    /\.(mp4|webm|mov)(\?|$)/i.test(slide.imageUrl) ||
    slide.imageUrl.startsWith('data:video/')
  );
}

const ShowcaseVideoSlide: React.FC<{
  slide: ShowcaseBannerData;
  width: number;
  height: number;
  isActiveSlide: boolean;
  shouldLoop: boolean;
  onVideoEnd?: () => void;
}> = ({ slide, width, height, isActiveSlide, shouldLoop, onVideoEnd }) => {
  const onVideoEndRef = useRef(onVideoEnd);
  onVideoEndRef.current = onVideoEnd;

  const optimizedVideoUrl = useMemo(
    () => optimizeCloudinaryVideoUrl(slide.imageUrl),
    [slide.imageUrl]
  );

  const player = useVideoPlayer(
    optimizedVideoUrl ? { uri: optimizedVideoUrl, useCaching: true } : null,
    (p) => {
      p.loop = shouldLoop;
      p.muted = true;
      if (isActiveSlide) {
        p.play();
      }
    }
  );

  useEffect(() => {
    try {
      player.loop = shouldLoop;
    } catch {
      // Ignore player lifecycle transitions
    }
  }, [player, shouldLoop]);

  useEffect(() => {
    try {
      if (isActiveSlide) {
        player.currentTime = 0;
        player.play();
      } else {
        player.pause();
      }
    } catch {
      // Ignore player lifecycle transitions
    }
  }, [isActiveSlide, player]);

  useEffect(() => {
    if (shouldLoop) return;
    let endSub: { remove: () => void } | null = null;
    let statusSub: { remove: () => void } | null = null;
    try {
      endSub = player.addListener('playToEnd', () => {
        if (isActiveSlide) {
          onVideoEndRef.current?.();
        }
      });
      statusSub = player.addListener('statusChange', ({ status }) => {
        if (status === 'error' && isActiveSlide) {
          onVideoEndRef.current?.();
        }
      });
    } catch {
      // Ignore player lifecycle listener errors
    }
    return () => {
      try {
        endSub?.remove();
        statusSub?.remove();
      } catch {
        // Ignore player cleanup errors
      }
    };
  }, [isActiveSlide, player, shouldLoop]);

  const transform = getFramingTransform(slide, width, height);

  return (
    <View style={[styles.slideInner, { width, height }]}>
      <VideoView
        player={player}
        style={[styles.mediaFill, transform ? { transform } : null]}
        contentFit="cover"
        nativeControls={false}
      />
    </View>
  );
};

const ShowcaseImageSlide: React.FC<{
  slide: ShowcaseBannerData;
  width: number;
  height: number;
}> = ({ slide, width, height }) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const transform = getFramingTransform(slide, width, height);
  const optimizedImageUrl = useMemo(
    () => optimizeCloudinaryImageUrl(slide.imageUrl, 1080),
    [slide.imageUrl]
  );

  if (failed) {
    return <View style={[styles.slideInner, { width, height, backgroundColor: '#F3F4F6' }]} />;
  }

  return (
    <View style={[styles.slideInner, { width, height }]}>
      <Image
        source={{ uri: optimizedImageUrl }}
        style={[styles.mediaFill, transform ? { transform } : null]}
        resizeMode="cover"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        accessibilityRole="image"
        accessibilityLabel={slide.altText || slide.title || 'Promotional Showcase Banner'}
      />
      {!loaded && (
        <View style={styles.loadingPlaceholder}>
          <ActivityIndicator size="small" color="#FFE500" />
        </View>
      )}
    </View>
  );
};

/**
 * Dynamic Homepage Showcase Carousel
 *
 * - Renders active posters and promo videos in a clean full-width carousel.
 * - Auto-scrolls smoothly from right to left without arrow buttons.
 * - Matches Super Admin's 1.9:1 viewport framing exactly.
 */
export const HomepageShowcaseBanner: React.FC<HomepageShowcaseBannerProps> = ({
  banners,
  banner,
  onPress,
  isVisible = true,
  style
}) => {
  const slides = useMemo(() => {
    const raw = Array.isArray(banners) && banners.length > 0 ? banners : banner ? [banner] : [];
    return raw.filter((s) => Boolean(s && s.imageUrl));
  }, [banners, banner]);

  const renderedSlides = useMemo(() => {
    if (slides.length <= 1) return slides;
    return [...slides, slides[0]];
  }, [slides]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [containerWidth, setContainerWidth] = useState(() => Dimensions.get('window').width);
  const scrollRef = useRef<ScrollView>(null);
  const isUserInteractingRef = useRef(false);
  const scrollIndexRef = useRef(0);
  const snapTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const aspectRatio = DEFAULT_ASPECT_RATIO;
  const bannerHeight = Math.round(containerWidth / aspectRatio);
  const activeSlideIsVideo = isVideoSlide(slides[activeIndex]);

  const advanceToNextSlide = useCallback(() => {
    if (!isVisible || slides.length <= 1 || containerWidth <= 0 || isUserInteractingRef.current) return;
    const nextRawIdx = scrollIndexRef.current + 1;
    scrollIndexRef.current = nextRawIdx;

    scrollRef.current?.scrollTo({
      x: nextRawIdx * containerWidth,
      animated: true
    });

    if (nextRawIdx >= slides.length) {
      setActiveIndex(0);
      if (snapTimeoutRef.current) clearTimeout(snapTimeoutRef.current);
      snapTimeoutRef.current = setTimeout(() => {
        if (!isUserInteractingRef.current) {
          scrollIndexRef.current = 0;
          scrollRef.current?.scrollTo({ x: 0, animated: false });
        }
      }, 550);
    } else {
      setActiveIndex(nextRawIdx);
    }
  }, [containerWidth, isVisible, slides.length]);

  // Reset scroll position if slides change
  useEffect(() => {
    if (snapTimeoutRef.current) clearTimeout(snapTimeoutRef.current);
    scrollIndexRef.current = 0;
    setActiveIndex(0);
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [slides.length]);

  // Auto-advance image slides after 4.5s; video slides wait until playToEnd finishes
  useEffect(() => {
    if (!isVisible || slides.length <= 1 || containerWidth <= 0 || activeSlideIsVideo) return;

    const timer = setTimeout(() => {
      advanceToNextSlide();
    }, AUTO_SCROLL_INTERVAL_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [activeIndex, activeSlideIsVideo, advanceToNextSlide, containerWidth, isVisible, slides.length]);

  useEffect(() => {
    return () => {
      if (snapTimeoutRef.current) clearTimeout(snapTimeoutRef.current);
    };
  }, []);

  if (slides.length === 0) {
    return null;
  }

  const handleMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    isUserInteractingRef.current = false;
    const offsetX = e.nativeEvent.contentOffset.x;
    if (containerWidth > 0) {
      const idx = Math.round(offsetX / containerWidth);
      if (slides.length > 1 && idx >= slides.length) {
        scrollIndexRef.current = 0;
        setActiveIndex(0);
        scrollRef.current?.scrollTo({ x: 0, animated: false });
      } else if (idx >= 0 && idx < slides.length) {
        scrollIndexRef.current = idx;
        setActiveIndex(idx);
      }
    }
  };

  return (
    <View
      style={[styles.wrapper, style]}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - containerWidth) > 1) {
          setContainerWidth(w);
        }
      }}
    >
      <View style={[styles.carouselContainer, { height: bannerHeight }]}>
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScrollBeginDrag={() => {
            isUserInteractingRef.current = true;
          }}
          onMomentumScrollEnd={handleMomentumScrollEnd}
          bounces={false}
        >
          {renderedSlides.map((slide, idx) => {
            const logicalIdx = slides.length > 0 ? idx % slides.length : 0;
            const isVideo = isVideoSlide(slide);
            const isWrapClone = slides.length > 1 && idx >= slides.length;
            const isCurrentLogicalSlide = logicalIdx === activeIndex && idx < slides.length;
            const posterUrl = isVideo ? getCloudinaryVideoPosterUrl(slide.imageUrl) : '';
            const shouldMountVideo = isVideo && isCurrentLogicalSlide && (!isWrapClone || !posterUrl);

            const mediaElement = shouldMountVideo ? (
              <ShowcaseVideoSlide
                slide={slide}
                width={containerWidth}
                height={bannerHeight}
                isActiveSlide={isVisible && isCurrentLogicalSlide}
                shouldLoop={slides.length <= 1}
                onVideoEnd={isCurrentLogicalSlide ? advanceToNextSlide : undefined}
              />
            ) : (
              <ShowcaseImageSlide
                slide={posterUrl ? { ...slide, imageUrl: posterUrl, mediaType: 'image' } : slide}
                  width={containerWidth}
                  height={bannerHeight}
                />
              );

            return onPress || slide.targetUrl ? (
              <TouchableOpacity
                key={`${slide.id || 'slide'}-${idx}`}
                activeOpacity={0.92}
                onPress={() => onPress?.(slide)}
                accessibilityRole="button"
                accessibilityLabel={slide.title || 'Showcase Promotion'}
              >
                {mediaElement}
              </TouchableOpacity>
            ) : (
              <View key={`${slide.id || 'slide'}-${idx}`}>{mediaElement}</View>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    backgroundColor: 'transparent'
  },
  carouselContainer: {
    width: '100%',
    overflow: 'hidden',
    backgroundColor: '#171717',
    position: 'relative'
  },
  slideInner: {
    overflow: 'hidden',
    backgroundColor: '#171717',
    position: 'relative'
  },
  mediaFill: {
    width: '100%',
    height: '100%'
  },
  loadingPlaceholder: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  }
});

export default HomepageShowcaseBanner;
