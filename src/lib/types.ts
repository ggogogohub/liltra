export interface Track {
  id: string;
  title: string;
  author: string;
  thumbnail: string;
  durationText: string;
}

export interface LyricLine {
  time: number;
  text: string;
}

export interface Lyrics {
  synced: LyricLine[] | null;
  plain: string | null;
  source: string | null;
}

export interface PlayerResponse {
  id: string;
  title: string;
  author: string;
  thumbnail: string;
  duration: number;
  isLive: boolean;
  audio: { url: string } | null;
  hls: { url: string } | null;
  lyrics: Lyrics;
}
