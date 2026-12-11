import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { isSpeechSupported, speak, stopSpeaking } from '@/core/speak';
import { SpeakerIcon, cx } from '@/ui';

interface SpeakButtonProps {
  text: string;
  ariaLabel?: string;
  lang?: string;
  // 'large' is the 48px prompt button from the design; 'inline' sits in a
  // line of text but keeps a 44px tap target.
  variant?: 'large' | 'inline';
  className?: string;
}

export default function SpeakButton({ text, ariaLabel, lang, variant = 'inline', className }: SpeakButtonProps) {
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (playingRef.current) stopSpeaking();
    };
  }, []);

  if (!isSpeechSupported() || !text.trim()) return null;

  function handleClick(e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (playing) {
      stopSpeaking();
      playingRef.current = false;
      setPlaying(false);
      return;
    }
    const ok = speak(text, {
      lang,
      onEnd: () => {
        playingRef.current = false;
        setPlaying(false);
      },
    });
    if (ok) {
      playingRef.current = true;
      setPlaying(true);
    }
  }

  const label = ariaLabel ?? (playing ? 'Stop pronunciation' : 'Speak aloud');

  if (variant === 'large') {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-label={playing ? 'Stop pronunciation' : label}
        aria-pressed={playing}
        title={label}
        className={cx(
          'flex size-12 shrink-0 items-center justify-center rounded-full border border-rule bg-paper text-clay-fill transition-colors hover:bg-chip',
          playing && 'border-clay bg-clay-tint',
          className,
        )}
      >
        <SpeakerIcon />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={playing ? 'Stop pronunciation' : label}
      aria-pressed={playing}
      title={label}
      className={cx(
        'relative inline-flex size-7 shrink-0 items-center justify-center rounded-md align-middle transition-colors hover:bg-chip',
        // 28px visual, 44px tap target.
        "after:absolute after:-inset-2 after:content-['']",
        playing ? 'text-clay' : 'text-muted',
        className,
      )}
    >
      <SpeakerIcon size={16} />
    </button>
  );
}
