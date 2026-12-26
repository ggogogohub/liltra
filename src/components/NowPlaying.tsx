"use client";

import { useEffect, useState, type CSSProperties } from "react";

import { cleanAuthor, cleanTitle, formatTime } from "@/lib/music";
import { BrandMark, Equalizer, Icons } from "./icons";
import { LyricsPanel } from "./LyricsPanel";
import { usePlayer } from "./PlayerProvider";

export function NowPlaying() {
  const { current, meta, mode, playing, loading, error, time, duration, expanded, shuffle, repeat, autoplay, liked, videoShowing, embedActive, embedHostRef, lyrics, hlsAvailable, videoRef, actions } = usePlayer();
  const [pipReady, setPipReady] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  // Lyrics belong to the Audio side of the player: a button on the artwork swaps it for the lyrics card.
  const audioMode = mode === "audio";
  const showLyrics = lyricsOpen && audioMode;

  const trackDuration = duration > 0 ? duration : (meta?.duration ?? 0);
  const progress = trackDuration > 0 ? Math.min(time, trackDuration) : 0;
  const fill = trackDuration > 0 ? Math.min(100, (progress / trackDuration) * 100) : 0;
  const likedNow = Boolean(current && liked.some((t) => t.id === current.id));
  const isLive = Boolean(meta?.isLive);
  const art = meta?.thumbnail ?? current?.thumbnail;
  const title = current ? cleanTitle(meta?.title ?? current.title) : "Nothing playing";
  const author = current ? cleanAuthor(meta?.author ?? current.author) : "Pick a song to start listening.";

  useEffect(() => {
    setPipReady(typeof document !== "undefined" && document.pictureInPictureEnabled === true);
  }, []);

  // Close the mobile sheet on Escape and keep the page behind it still while open.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") actions.setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [expanded, actions]);

  async function enterPictureInPicture() {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled || document.pictureInPictureElement === video) return;
    try {
      await video.requestPictureInPicture();
    } catch {
      // The browser refused PiP (no active video frame yet); playback is unaffected.
    }
  }

  const statusText = error
    ? null
    : embedActive
      ? "Playing through YouTube"
      : mode === "video" && meta && !hlsAvailable
      ? "Audio only for this one"
      : videoShowing
        ? "Video on"
        : mode === "video" && !current
          ? "Video on"
          : "Audio only";
  const playState = loading ? "loading" : playing ? "playing" : "paused";

  return (
    <section
      className="now"
      data-open={expanded}
      data-video={videoShowing}
      data-embed={embedActive}
      data-playing={playing}
      data-idle={!current}
      aria-label="Now playing"
    >
      {art && !videoShowing ? (
        <div className="now-glow" aria-hidden="true" style={{ backgroundImage: `url(${art})` }} />
      ) : null}

      {/* In the collapsed embed bar this invisible strip on the left opens the full player; controls stay tappable. */}
      <button type="button" className="now-bar-open" aria-label="Open full player" onClick={() => actions.setExpanded(true)} />

      <header className="now-top">
        <button type="button" className="icon-btn now-close" onClick={() => actions.setExpanded(false)} aria-label="Close player">
          <Icons.ChevronDown />
        </button>
        <span className="now-kicker">Now playing</span>
        <div className="mode-switch" role="group" aria-label="Playback mode">
          <button type="button" className="mode-btn" aria-pressed={mode === "audio"} onClick={() => actions.setMode("audio")}>
            <Icons.Audio />
            Audio
          </button>
          <button type="button" className="mode-btn" aria-pressed={mode === "video"} onClick={() => actions.setMode("video")}>
            <Icons.Video />
            Video
          </button>
        </div>
      </header>

      <div className="now-scroll">
        <div className="stage">
          <div className="cover" data-idle={!current} hidden={videoShowing || showLyrics}>
            {current ? (
              <img src={meta?.thumbnail ?? current.thumbnail} alt="" width={600} height={600} decoding="async" />
            ) : (
              <BrandMark className="cover-brand" />
            )}
            {current ? (
              <span className="cover-eq">
                <Equalizer active={playing} />
              </span>
            ) : null}
          </div>
          {audioMode && current && !showLyrics ? (
            <button
              type="button"
              className="lyrics-toggle"
              aria-pressed={false}
              aria-label="Show lyrics"
              onClick={() => setLyricsOpen(true)}
            >
              <Icons.Lyrics />
              Lyrics
            </button>
          ) : null}
          {showLyrics ? (
            <div className="stage-lyrics">
              <LyricsPanel
                lyrics={lyrics}
                hasTrack={Boolean(current)}
                time={time}
                onSeek={(seconds) => actions.seek(seconds)}
                action={
                  <button type="button" className="chip-btn lyrics-hide" onClick={() => setLyricsOpen(false)}>
                    Hide lyrics
                  </button>
                }
              />
            </div>
          ) : null}
          <video
            ref={videoRef}
            className="now-video"
            playsInline
            preload="metadata"
            onClick={() => actions.toggle()}
            aria-label={current ? `${current.title} video` : "Video"}
          />
          <div className="now-embed" data-liltra-embed="true" ref={embedHostRef} />
          {/* Masks YouTube's own title and logo overlay; the API has no option to switch them off. */}
          <span className="embed-scrim" aria-hidden="true" />
        </div>

        <div className="now-meta">
          <div className="now-text">
            <h1 className="now-title" data-empty={!current}>
              {title}
            </h1>
            <p className="now-author">{author}</p>
          </div>
          <button
            type="button"
            className="icon-btn like-btn"
            aria-label={likedNow ? "Remove from liked" : "Save to liked"}
            aria-pressed={likedNow}
            disabled={!current}
            onClick={() => current && actions.toggleLike(current)}
          >
            <Icons.Heart filled={likedNow} />
          </button>
        </div>

        <div className="progress">
          <input
            className="range"
            type="range"
            min={0}
            max={trackDuration > 0 ? trackDuration : 100}
            step={0.1}
            value={progress}
            disabled={trackDuration <= 0 || loading}
            onChange={(event) => actions.seek(Number(event.target.value))}
            aria-label="Seek"
            style={{ "--fill": `${fill}%` } as CSSProperties}
          />
          <div className="times">
            <span>{formatTime(time)}</span>
            <span>{isLive ? "Live" : formatTime(trackDuration)}</span>
          </div>
        </div>

        <div className="controls">
          <button
            type="button"
            className="icon-btn"
            aria-label="Shuffle"
            aria-pressed={shuffle}
            disabled={!current}
            onClick={actions.toggleShuffle}
          >
            <Icons.Shuffle />
          </button>
          <button type="button" className="icon-btn" aria-label="Previous track" disabled={!current} onClick={actions.prev}>
            <Icons.Prev />
          </button>
          <button
            type="button"
            className="play-big"
            data-state={playState}
            aria-label={loading ? "Loading" : playing ? "Pause" : "Play"}
            disabled={!current}
            onClick={actions.toggle}
          >
            {loading ? <span className="spinner" aria-hidden="true" /> : playing ? <Icons.Pause /> : <Icons.Play />}
          </button>
          <button type="button" className="icon-btn" aria-label="Next track" disabled={!current} onClick={actions.next}>
            <Icons.Next />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Repeat this track"
            aria-pressed={repeat}
            disabled={!current}
            onClick={actions.toggleRepeat}
          >
            <Icons.Repeat />
          </button>
        </div>

        <div className="now-tools">
          {error ? (
            <div className="notice" role="alert">
              <span>{error}</span>
              <button type="button" className="chip-btn" onClick={actions.retry}>
                <Icons.Retry />
                Retry
              </button>
            </div>
          ) : (
            <span className="now-status">{statusText}</span>
          )}
          <span className="now-tools-actions">
            <button type="button" className="chip-btn" aria-pressed={autoplay} onClick={actions.toggleAutoplay}>
              Autoplay {autoplay ? "on" : "off"}
            </button>
            {videoShowing && !embedActive && pipReady ? (
              <button type="button" className="chip-btn" onClick={() => void enterPictureInPicture()}>
                <Icons.Pip />
                Picture in picture
              </button>
            ) : null}
          </span>
        </div>
      </div>
    </section>
  );
}
