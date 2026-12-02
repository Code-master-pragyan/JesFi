import React, { useState, useEffect, useRef } from 'react';
import {
  Music,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Upload,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Radio,
  FileAudio,
  Check
} from 'lucide-react';
import Card from '../common/Card';
import Button from '../common/Button';
import Badge from '../common/Badge';
import {
  getOrderSuccessSound,
  updateOrderSuccessSound,
  toggleOrderSuccessSound,
  resetOrderSuccessSound
} from '../../api/admin';

export default function OrderSuccessAudioSettingsCard() {
  const [audioConfig, setAudioConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const audioRef = useRef(null);
  const fileInputRef = useRef(null);

  // Helper to ensure audio URL is reachable by current browser host
  const resolveAudioUrl = (rawUrl, relativeUrl) => {
    if (rawUrl && (rawUrl.startsWith('http://') || rawUrl.startsWith('https://'))) {
      if (typeof window !== 'undefined' && window.location && window.location.hostname !== 'localhost') {
        try {
          const parsed = new URL(rawUrl);
          if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
            parsed.hostname = window.location.hostname;
            return parsed.toString();
          }
        } catch {}
      }
      return rawUrl;
    }
    if (typeof window !== 'undefined' && window.location) {
      const proto = window.location.protocol;
      const host = window.location.hostname;
      const cleanPath = (relativeUrl || rawUrl || '').startsWith('/') ? (relativeUrl || rawUrl) : `/${relativeUrl || rawUrl}`;
      return `${proto}//${host}:5000${cleanPath}`;
    }
    return rawUrl || '';
  };

  const loadSoundConfig = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getOrderSuccessSound();
      if (res && res.success && res.data) {
        const fullUrl = resolveAudioUrl(res.data.url, res.data.relativeUrl);
        setAudioConfig({
          ...res.data,
          url: fullUrl
        });
      }
    } catch (err) {
      setError(err.message || 'Could not load celebration music settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSoundConfig();
  }, []);

  // Reload audio media when URL changes
  useEffect(() => {
    if (audioRef.current && audioConfig?.url) {
      audioRef.current.pause();
      setIsPlaying(false);
      audioRef.current.load();
    }
  }, [audioConfig?.url]);

  // Stop audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
    };
  }, []);

  const handleTogglePlay = () => {
    if (!audioRef.current || !audioConfig?.url) return;

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.currentTime = 0;
      audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch((err) => {
          setError('Could not play audio preview in browser: ' + err.message);
          setIsPlaying(false);
        });
    }
  };

  const handleAudioEnded = () => {
    setIsPlaying(false);
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input
    e.target.value = '';

    setUploading(true);
    setError('');
    setSuccess('');

    // Stop current preview
    if (audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    }

    try {
      const formData = new FormData();
      formData.append('audio', file);

      const res = await updateOrderSuccessSound(formData);
      if (res && res.success && res.data) {
        const fullUrl = resolveAudioUrl(res.data.url, res.data.relativeUrl);
        setAudioConfig({
          ...res.data,
          url: fullUrl
        });
        setSuccess('Celebration music updated successfully! The new track will now play on the customer Order Success page.');
        setTimeout(() => setSuccess(''), 5000);
      } else {
        throw new Error(res?.message || 'Failed to update audio file.');
      }
    } catch (err) {
      setError(err.message || 'Upload failed. Please ensure the file is an audio file under 10MB.');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleEnabled = async () => {
    if (!audioConfig) return;
    setError('');
    setSuccess('');
    try {
      const newEnabled = !audioConfig.enabled;
      const res = await toggleOrderSuccessSound(newEnabled);
      if (res && res.success && res.data) {
        const fullUrl = resolveAudioUrl(res.data.url, res.data.relativeUrl);
        setAudioConfig({
          ...res.data,
          url: fullUrl
        });
        setSuccess(`Celebration music ${newEnabled ? 'enabled' : 'disabled'}.`);
        setTimeout(() => setSuccess(''), 4000);
      }
    } catch (err) {
      setError(err.message || 'Could not toggle music status.');
    }
  };

  const handleResetToDefault = async () => {
    if (!window.confirm('Reset the Order Placed celebration music back to the original default track?')) {
      return;
    }

    setError('');
    setSuccess('');
    // Stop current preview
    if (audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    }

    try {
      const res = await resetOrderSuccessSound();
      if (res && res.success && res.data) {
        const fullUrl = resolveAudioUrl(res.data.url, res.data.relativeUrl);
        setAudioConfig({
          ...res.data,
          url: fullUrl
        });
        setSuccess('Celebration music reset to the original default track.');
        setTimeout(() => setSuccess(''), 5000);
      }
    } catch (err) {
      setError(err.message || 'Could not reset music.');
    }
  };

  return (
    <Card
      title="Order Placed Celebration Music"
      subtitle="Configure the audio track that plays once when customers complete checkout and the panda celebration completes."
    >
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.mpeg,.wav,.m4a,.aac,.ogg,.webm"
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="space-y-4">
        {/* Status & Feedback Notifications */}
        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{success}</span>
          </div>
        )}

        {/* Music Overview Card */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-50/70 via-yellow-50/50 to-orange-50/60 border border-amber-200/80 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-300 text-amber-900 flex items-center justify-center shrink-0">
              <Music size={22} className="text-amber-800" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-extrabold text-slate-900 text-sm truncate max-w-[280px] sm:max-w-none">
                  {audioConfig?.name || 'Order Celebration Chime'}
                </span>
                <Badge variant={audioConfig?.enabled ? 'success' : 'neutral'}>
                  {audioConfig?.enabled ? 'Active' : 'Muted'}
                </Badge>
                {audioConfig?.isCustom ? (
                  <Badge variant="warning">Custom Music</Badge>
                ) : (
                  <Badge variant="neutral">Default Track</Badge>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Plays once when the Order Placed Successfully page appears after the celebration video.
                {audioConfig?.sizeBytes ? ` · ${(audioConfig.sizeBytes / 1024).toFixed(0)} KB` : ''}
              </p>
            </div>
          </div>

          {/* Embedded Native HTML5 Audio Player for full browser playback, timeline, and volume controls */}
          {audioConfig?.url && (
            <div className="pt-2 border-t border-amber-200/60">
              <audio
                ref={audioRef}
                src={audioConfig.url}
                controls
                preload="metadata"
                className="w-full h-8 rounded-lg"
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={handleAudioEnded}
                onError={() => {
                  setIsPlaying(false);
                  const mediaErr = audioRef.current?.error;
                  if (mediaErr) {
                    const msgs = {
                      1: 'Audio aborted by browser.',
                      2: 'Network error downloading audio.',
                      3: 'Audio decoding error / unsupported format.',
                      4: 'Audio file not found or blocked.'
                    };
                    setError(`Audio error: ${msgs[mediaErr.code] || 'Could not load audio'}`);
                  }
                }}
              />
            </div>
          )}
        </div>

        {/* Management Controls */}
        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
          <div className="flex items-center gap-2">
            {/* Upload / Change Music Button */}
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5"
            >
              <Upload size={14} />
              <span>{uploading ? 'Uploading Music...' : 'Change Music'}</span>
            </Button>

            {/* Reset to Default Button */}
            {audioConfig?.isCustom && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetToDefault}
                className="flex items-center gap-1.5 text-slate-700"
              >
                <RotateCcw size={13} />
                <span>Reset to Default</span>
              </Button>
            )}
          </div>

          {/* Right Controls: Yellow Listen Button + Enable/Disable Toggle */}
          <div className="flex items-center gap-2">
            {/* In-Browser Audio Quick Play Button - Yellow Themed */}
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={loading || !audioConfig?.url}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm border border-[#E5CD00] bg-[#FFE500] hover:bg-[#F5DC00] text-[#171717] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed`}
              title={isPlaying ? 'Stop listening to music' : 'Listen to celebration music preview'}
            >
              {isPlaying ? (
                <>
                  <Pause size={14} className="text-[#171717]" />
                  <span>Stop Listening</span>
                </>
              ) : (
                <>
                  <Play size={14} className="fill-current text-[#171717]" />
                  <span>Listen Music</span>
                </>
              )}
            </button>

            {/* Toggle Enable / Disable */}
            <button
              type="button"
              onClick={handleToggleEnabled}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5 ${
                audioConfig?.enabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {audioConfig?.enabled ? (
                <>
                  <Volume2 size={14} className="text-emerald-700" />
                  <span>Music Enabled</span>
                </>
              ) : (
                <>
                  <VolumeX size={14} className="text-slate-500" />
                  <span>Music Muted (Disabled)</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Guidance Note */}
        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-slate-500 leading-relaxed">
          <span className="font-semibold text-slate-700">Supported Formats:</span> MP3, MPEG, WAV, M4A, AAC (Max 10MB).
          When you upload new music, the Customer App automatically streams the updated track on subsequent order completions without requiring an app store update.
        </div>
      </div>
    </Card>
  );
}
