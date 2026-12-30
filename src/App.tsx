// Codenames Duet: two agents, two secret keys, fifteen contacts, nine turns.
// Static build: pass and play runs locally with privacy gates between turns,
// online rooms run host-authoritative over PeerJS WebRTC. Same rules engine
// (src/game.ts) and design as the Muse Space version.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  applyChooseFirst,
  applyClue,
  applyEndTurn,
  applyGuess,
  applyInvalidCluePenalty,
  createGame,
  isDead,
  MISSION_PRESETS,
  other,
  publicView,
  validateClue,
  type GameState,
  type KeyKind,
  type PublicView,
  type Side,
} from "./game";


/* ---------------- Sound: real recorded assets, all CC0 ---------------- */
/* Card, chip and click recordings from Kenney packs (Casino Audio,
   Interface Sounds, Music Jingles) and stamp thuds from AntumDeluge's
   Thwack Sounds, all CC0, self-hosted under assets/sfx. Full credits in
   the field manual. Files are trimmed and level-matched; playback varies
   take and rate slightly so repeats do not sound canned. */

const shuffleUrl = "assets/sfx/shuffle.mp3";
const fanUrl = "assets/sfx/fan.mp3";
const slide1Url = "assets/sfx/slide-1.mp3";
const slide2Url = "assets/sfx/slide-2.mp3";
const slide3Url = "assets/sfx/slide-3.mp3";
const place1Url = "assets/sfx/place-1.mp3";
const place2Url = "assets/sfx/place-2.mp3";
const place3Url = "assets/sfx/place-3.mp3";
const shoveUrl = "assets/sfx/shove-1.mp3";
const chip1Url = "assets/sfx/chip-1.mp3";
const chip2Url = "assets/sfx/chip-2.mp3";
const chip3Url = "assets/sfx/chip-3.mp3";
const chipsUrl = "assets/sfx/chips.mp3";
const clickUrl = "assets/sfx/click.mp3";
const penUrl = "assets/sfx/pen.mp3";
const stamp1Url = "assets/sfx/stamp-1.mp3";
const stamp2Url = "assets/sfx/stamp-2.mp3";
const thudUrl = "assets/sfx/thud.mp3";
const thud2Url = "assets/sfx/thud-2.mp3";
const winUrl = "assets/sfx/win.mp3";
const lossUrl = "assets/sfx/loss.mp3";
const suddenUrl = "assets/sfx/sudden.mp3";

let soundMuted = false;
let soundVolume = 0.9;
const audioCache = new Map<string, HTMLAudioElement>();
const lastPlayedAt = new Map<string, number>();
let takeCounter = 0;

function preloadSounds() {
  for (const url of [shuffleUrl, fanUrl, slide1Url, slide2Url, slide3Url, place1Url, place2Url, place3Url, shoveUrl, chip1Url, chip2Url, chip3Url, chipsUrl, clickUrl, penUrl, stamp1Url, stamp2Url, thudUrl, thud2Url, winUrl, lossUrl, suddenUrl]) {
    if (!audioCache.has(url)) {
      const el = new Audio(url);
      el.preload = "auto";
      audioCache.set(url, el);
    }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", preloadSounds, { once: true });
  window.addEventListener("keydown", preloadSounds, { once: true });
}

/** Play one recorded take. `group` caps pileup: the same group cannot
    retrigger within 90ms, so rapid guesses stay clean. */
function playTake(url: string, volume: number, group: string, delayMs = 0, rate = 1) {
  if (soundMuted) return;
  const now = performance.now() + delayMs;
  if (now - (lastPlayedAt.get(group) ?? -1000) < 90) return;
  lastPlayedAt.set(group, now);
  const fire = () => {
    if (soundMuted) return;
    try {
      preloadSounds();
      const base = audioCache.get(url);
      const el = base ? (base.cloneNode() as HTMLAudioElement) : new Audio(url);
      el.volume = Math.min(1, Math.max(0, volume * soundVolume));
      el.playbackRate = rate * (0.97 + ((takeCounter++ * 37) % 7) * 0.01);
      void el.play().catch(() => undefined);
    } catch { /* audio unavailable, game continues silent */ }
  };
  if (delayMs > 0) window.setTimeout(fire, delayMs);
  else fire();
}

function pick(urls: string[]): string {
  return urls[takeCounter++ % urls.length] ?? urls[0] ?? "";
}

const sfx = {
  /** New board dealt: a real shuffle, then cards fanned out. */
  deal() {
    playTake(shuffleUrl, 0.85, "deal");
    playTake(fanUrl, 0.7, "fan", 420);
  },
  /** Paper handled: panels, key peek, handoffs. */
  paper() {
    playTake(pick([slide1Url, slide2Url, slide3Url]), 0.75, "paper");
  },
  /** Subtle recorded UI click. */
  tick() {
    playTake(clickUrl, 0.55, "tick");
  },
  /** Timer token spent: a chip laid on the table. */
  token() {
    playTake(pick([chip1Url, chip2Url, chip3Url]), 0.9, "token");
  },
  /** Agent found: card placed, then the stamp comes down. */
  stampGood() {
    playTake(pick([place1Url, place2Url, place3Url]), 0.85, "place");
    playTake(pick([stamp1Url, stamp2Url]), 0.95, "stamp", 90);
    playTake(pick([chip1Url, chip3Url]), 0.5, "chip", 200);
  },
  /** Bystander: card shoved aside, chip marker set down. */
  stampTan() {
    playTake(shoveUrl, 0.8, "place");
    playTake(pick([chip2Url, chip1Url]), 0.85, "chip", 130);
  },
  /** Assassin: the heavy thud, pitched down, chips scattered. */
  assassin() {
    playTake(thudUrl, 1, "thud", 0, 0.82);
    playTake(chipsUrl, 0.7, "chips", 180);
  },
  /** Clue sent: pen scratch, then the card slides across. */
  clue() {
    playTake(penUrl, 0.8, "pen");
    playTake(pick([slide2Url, slide1Url]), 0.8, "paper", 240);
  },
  /** Turn handed over. */
  turn() {
    playTake(pick([slide3Url, slide1Url]), 0.65, "paper");
    playTake(pick([chip3Url, chip2Url]), 0.6, "token", 160);
  },
  win() {
    playTake(stamp1Url, 0.9, "stamp");
    playTake(winUrl, 0.9, "jingle", 160);
  },
  loss() {
    playTake(thud2Url, 0.95, "thud", 0, 0.9);
    playTake(lossUrl, 0.85, "jingle", 220);
  },
  suddenDeath() {
    playTake(suddenUrl, 0.95, "jingle");
    playTake(chip1Url, 0.7, "token", 500);
  },
};

/* ---------------- Authored filled SVG icons, one hand ------------------ */

function SealIcon({ size = 44, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" className={className} aria-hidden="true">
      <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="24" cy="24" r="16.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path
        fill="currentColor"
        d="M24 13l3.1 6.6 7.2.8-5.3 4.9 1.4 7.1L24 29l-6.4 3.4 1.4-7.1-5.3-4.9 7.2-.8z"
      />
      <circle cx="24" cy="5.6" r="1.4" fill="currentColor" />
      <circle cx="24" cy="42.4" r="1.4" fill="currentColor" />
      <circle cx="5.6" cy="24" r="1.4" fill="currentColor" />
      <circle cx="42.4" cy="24" r="1.4" fill="currentColor" />
    </svg>
  );
}

function CheckIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M9.2 16.6 4.4 11.8l-2 2 6.8 6.8L21.6 8.2l-2-2z" />
    </svg>
  );
}

function SkullIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M12 2a8 8 0 0 0-8 8c0 2.9 1.6 5.3 4 6.6V20a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-3.4c2.4-1.3 4-3.7 4-6.6a8 8 0 0 0-8-8Zm-3.4 11.2a2 2 0 1 1 0-4 2 2 0 0 1 0 4Zm6.8 0a2 2 0 1 1 0-4 2 2 0 0 1 0 4ZM12 13.4l1.2 2.4h-2.4z"
      />
    </svg>
  );
}

function PersonIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 11a4.2 4.2 0 1 0 0-8.4A4.2 4.2 0 0 0 12 11Zm0 2.2c-4 0-8 2-8 4.6V21h16v-3.2c0-2.6-4-4.6-8-4.6Z"
      />
    </svg>
  );
}

function KeyIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M14.5 3a6.5 6.5 0 0 0-6.3 8.1L2 17.3V22h4.7v-3h3v-3h3l1.2-1.2A6.5 6.5 0 1 0 14.5 3Zm0 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z"
      />
    </svg>
  );
}

function EyeIcon({ size = 16, off = false }: { size?: number; off?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M12 5C6 5 1.7 12 1.7 12S6 19 12 19s10.3-7 10.3-7S18 5 12 5Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"
      />
      {off && <path fill="currentColor" d="M3.2 2 22 20.8 20.8 22 2 3.2z" />}
    </svg>
  );
}

function SoundIcon({ size = 16, off = false }: { size?: number; off?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M3 9v6h4l6 5V4L7 9H3Z" />
      {off ? (
        <path fill="currentColor" d="m15.5 9 5 6m0-6-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      ) : (
        <path fill="currentColor" d="M16 8.8a4.4 4.4 0 0 1 0 6.4l-1.2-1.2a2.8 2.8 0 0 0 0-4Zm2.2-2.4a7.6 7.6 0 0 1 0 11.2L17 16.4a6 6 0 0 0 0-8.8Z" />
      )}
    </svg>
  );
}

function HelpIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm.1 15.6a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM12 6c2 0 3.4 1.2 3.4 2.9 0 2.4-3 2.7-3 4.6h-2c0-3.2 3-3.4 3-4.6 0-.6-.6-1-1.4-1-.9 0-1.5.5-1.6 1.4H8.3C8.5 7.2 10 6 12 6Z"
      />
    </svg>
  );
}

function ArrowIcon({ size = 12, left = false }: { size?: number; left?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={left ? { transform: "scaleX(-1)" } : undefined}>
      <path fill="currentColor" d="M3 10.5h11.2L10 6.3 11.6 4.7 18.9 12l-7.3 7.3L10 17.7l4.2-4.2H3z" />
    </svg>
  );
}

/** Bystander timer token on a word: arrow points from clue giver to
    guesser, as on the physical token. Seats are fixed: A left, B right. */
function BystanderToken({ names, giver }: { names: Record<Side, string>; giver: Side }) {
  const guesser = other(giver);
  return (
    <span
      className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[11px] font-bold"
      style={{ background: "rgba(138,109,59,0.95)", color: "#f7efda", boxShadow: "0 1px 3px rgba(8,14,10,0.45)" }}
      title={`Bystander token: ${names[giver]} clued, ${names[guesser]} guessed`}
    >
      <PersonIcon size={10} />
      {chipLabel(names, giver)}
      <ArrowIcon size={9} left={giver === "B"} />
      {chipLabel(names, guesser)}
    </span>
  );
}

/* ---------------- Local storage: session, stats, preferences ----------- */

const STATS_KEY = "codenames-duet-stats";
const MUTE_KEY = "codenames-duet-muted";
const VOLUME_KEY = "codenames-duet-volume";
const NAME_KEY = "codenames-duet-name";

interface Stats {
  games: number;
  wins: number;
  best: number | null;
  streak: number;
  recorded: string[];
}

function loadStats(): Stats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (raw) return { games: 0, wins: 0, best: null, streak: 0, recorded: [], ...JSON.parse(raw) };
  } catch { /* fresh stats */ }
  return { games: 0, wins: 0, best: null, streak: 0, recorded: [] };
}

function recordResult(gameKey: string, won: boolean, score: number | null): Stats {
  const stats = loadStats();
  if (stats.recorded.includes(gameKey)) return stats;
  stats.games += 1;
  if (won) {
    stats.wins += 1;
    stats.streak += 1;
    if (score !== null) stats.best = stats.best === null ? score : Math.max(stats.best, score);
  } else {
    stats.streak = 0;
  }
  stats.recorded = [...stats.recorded.slice(-49), gameKey];
  try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch { /* ignore */ }
  return stats;
}

/* ---------------- Small shared pieces ---------------------------------- */

export interface MissionChoice {
  /** null for the standard/easier game, otherwise the mission-map city. */
  name: string | null;
  tokens: number;
  mistakes: number;
}

export const STANDARD_MISSION: MissionChoice = { name: "Prague", tokens: 9, mistakes: 9 };

export function missionLabel(m: MissionChoice): string {
  if (m.name) return `${m.name} ${m.tokens}-${m.mistakes}`;
  return `${m.tokens} tokens, easier`;
}

export function missionFromView(view: PublicView): MissionChoice {
  return { name: view.missionName, tokens: view.tokensTotal, mistakes: view.acceptableMistakes };
}

function MissionPicker({
  value, onChange, label, id,
}: {
  value: MissionChoice;
  onChange: (m: MissionChoice) => void;
  label: string;
  id: string;
}) {
  const key = (m: MissionChoice) => `${m.name ?? "easier"}-${m.tokens}-${m.mistakes}`;
  const options: MissionChoice[] = [
    STANDARD_MISSION,
    { name: null, tokens: 10, mistakes: 10 },
    { name: null, tokens: 11, mistakes: 11 },
    ...MISSION_PRESETS.filter((m) => m.name !== "Prague").map((m) => ({ name: m.name, tokens: m.tokens, mistakes: m.mistakes })),
  ];
  const describe = (m: MissionChoice): string => {
    if (m.name === "Prague") return "Prague 9-9, standard game";
    if (!m.name) return `${m.tokens} timer tokens, easier`;
    return `${m.name} ${m.tokens}-${m.mistakes}, mission map`;
  };
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      <select
        id={id}
        className="field mt-1.5 w-full px-3 py-2.5 font-semibold"
        value={key(value)}
        onChange={(e) => {
          const next = options.find((o) => key(o) === e.target.value);
          if (next) { onChange(next); sfx.tick(); }
        }}
      >
        {options.map((o) => (
          <option key={key(o)} value={key(o)}>{describe(o)}</option>
        ))}
      </select>
      <p className="mt-1.5 text-xs opacity-75">
        {value.name === "Prague"
          ? "The standard mission: 9 turns, every timer token bystander side up."
          : !value.name
            ? `Easier game with ${value.tokens} turns instead of 9.`
            : `${value.tokens} turns total, only ${value.mistakes} acceptable mistake${value.mistakes === 1 ? "" : "s"}: that many tokens start bystander side up, the rest checkmark side up. A bystander guess once those run out costs two tokens.`}
      </p>
    </div>
  );
}

function TokenBank({ view }: { view: PublicView }) {
  const bank = view.bankBystander + view.bankCheckmark;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label={`Time bank: ${bank} timer tokens, ${view.bankBystander} bystander side up, ${view.bankCheckmark} checkmark side up. ${view.checkmarkTaken} checkmark tokens taken for stopping.`}>
      <div className="flex flex-wrap items-center gap-1" aria-hidden="true">
        {Array.from({ length: view.bankBystander }, (_, i) => (
          <span key={`b-${i}`} className="token-disc" title="Bystander side up"><PersonIcon size={13} /></span>
        ))}
        {Array.from({ length: view.bankCheckmark }, (_, i) => (
          <span key={`c-${i}`} className="token-disc token-check" title="Checkmark side up"><CheckIcon size={12} /></span>
        ))}
        {bank === 0 && <span className="text-sm font-semibold opacity-80">bank empty</span>}
      </div>
      <span className="tabular text-sm font-bold whitespace-nowrap">
        {bank} in the time bank
      </span>
      {view.checkmarkTaken > 0 && (
        <span className="inline-flex items-center gap-1 text-xs font-semibold opacity-90" title="Tokens taken by guessers who stopped after a correct guess">
          <span className="token-disc token-check" style={{ width: 20, height: 20 }} aria-hidden="true"><CheckIcon size={10} /></span>
          x {view.checkmarkTaken} taken for stopping
        </span>
      )}
      {view.penaltyTokens > 0 && (
        <span className="text-xs font-semibold opacity-90">{view.penaltyTokens} discarded for invalid clue{view.penaltyTokens === 1 ? "" : "s"}</span>
      )}
    </div>
  );
}

function AgentPips({ found }: { found: number }) {
  return (
    <div className="flex items-center gap-2" aria-label={`${found} of 15 agents found`}>
      <div className="flex gap-[3px]" aria-hidden="true">
        {Array.from({ length: 15 }, (_, i) => (
          <span
            key={i}
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{
              background: i < found ? "#4caf7d" : "rgba(236,228,203,0.25)",
              boxShadow: i < found ? "0 0 6px rgba(76,175,125,0.7)" : "inset 0 0 0 1px rgba(236,228,203,0.4)",
            }}
          />
        ))}
      </div>
      <span className="tabular text-sm font-bold whitespace-nowrap">Agents {found}/15</span>
    </div>
  );
}

function kindIcon(kind: KeyKind, size = 13) {
  if (kind === "green") return <CheckIcon size={size} />;
  if (kind === "black") return <SkullIcon size={size + 2} />;
  return <PersonIcon size={size} />;
}
function kindLabel(kind: KeyKind): string {
  return kind === "green" ? "agent" : kind === "black" ? "assassin" : "bystander";
}

/** Short chip label for a player, disambiguated when initials collide. */
function chipLabel(names: Record<Side, string>, side: Side): string {
  const a = (names.A ?? "A").trim();
  const b = (names.B ?? "B").trim();
  const initial = (side === "A" ? a : b).slice(0, 1).toUpperCase() || side;
  if (a.slice(0, 1).toUpperCase() === b.slice(0, 1).toUpperCase()) {
    return `${initial}${side === "A" ? "1" : "2"}`;
  }
  return initial;
}

/* ---------------- Player strip: whose turn, at a glance --------------- */
/* Pattern borrowed from shipped board game sites: both players pinned
   above the board, the active side lit, score in big numerals between. */

function PlayerStrip({ view, viewer, names }: { view: PublicView; viewer: Side; names: Record<Side, string> }) {
  const over = view.phase === "won" || view.phase === "lost";
  const role = (side: Side): string => {
    if (over) return view.phase === "won" ? "mission complete" : "mission failed";
    if (view.phase === "chooseFirst") return "ready";
    if (view.phase === "suddenDeath") return view.completeSides.includes(side) ? "watching" : "guessing";
    if (view.phase === "clue") return view.giver === side ? "giving the clue" : "waiting";
    return view.giver === side ? "clue sent" : "guessing";
  };
  const active = (side: Side): boolean => {
    if (over || view.phase === "chooseFirst") return false;
    if (view.phase === "suddenDeath") return !view.completeSides.includes(side);
    if (view.phase === "clue") return view.giver === side;
    return view.giver !== side;
  };
  return (
    <div className="mb-3 grid grid-cols-[1fr_auto_1fr] items-stretch gap-2" aria-label="Players and score">
      {(["A", "B"] as Side[]).map((side, idx) => (
        <div key={side} className={`player-panel ${active(side) ? "player-active" : ""} ${idx === 1 ? "order-3 text-right" : "order-1"}`}>
          <p className="truncate font-display text-lg font-bold leading-tight sm:text-xl">
            {names[side]}{side === viewer ? <span className="ml-1.5 align-middle text-xs font-semibold opacity-70">you</span> : null}
          </p>
          <p className="text-xs font-semibold" style={{ color: active(side) ? "#63c98b" : "rgba(236,228,203,0.65)" }}>
            {role(side)}
          </p>
        </div>
      ))}
      <div className="order-2 flex flex-col items-center justify-center px-1 text-center">
        <p className="tabular font-display text-2xl font-bold leading-none sm:text-3xl">{view.agentsFound}<span className="opacity-60">/15</span></p>
        <p className="mt-0.5 text-[11px] font-semibold opacity-75">agents found</p>
        <p className="tabular mt-1 text-xs font-bold" style={{ color: view.tokensLeft <= 2 && !over ? "#e08a80" : undefined }}>
          {view.tokensLeft} turn{view.tokensLeft === 1 ? "" : "s"} left
        </p>
      </div>
    </div>
  );
}

/* ---------------- The board -------------------------------------------- */

interface BoardProps {
  view: PublicView;
  viewer: Side;
  names: Record<Side, string>;
  keyVisible: boolean;
  canGuess: (index: number) => boolean;
  onGuess: (index: number) => void;
  busy: boolean;
}

function Board({ view, viewer, names, keyVisible, canGuess, onGuess, busy }: BoardProps) {
  const over = view.phase === "won" || view.phase === "lost";
  const totalGuesses = view.history.reduce((n, t) => n + t.guesses.length, 0);
  const lastGuess = [...view.history].reverse().flatMap((t) => t.guesses).at(-1);
  return (
    <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5" role="grid" aria-label="Word board, 5 by 5">
      {view.words.map((word, i) => {
        const cell = view.cells[i] ?? { found: false, bystanderFrom: [] as Side[] };
        const dead = isDead(cell);
        const own = view.ownKey[i] ?? "tan";
        const reveal = view.reveal;
        const assassinHere = reveal ? reveal.keyA[i] === "black" || reveal.keyB[i] === "black" : false;
        const guessable = !busy && canGuess(i);
        const isLast = lastGuess?.index === i;
        let cls = "word-card paper";
        if (cell.found) cls += " card-found";
        else if (over && assassinHere) cls += " card-assassin";
        else if (dead) cls += " card-dead";
        else if (keyVisible && !over) cls += ` key-${own}`;
        if (guessable) cls += " guessable";
        const stateText = cell.found
          ? "found agent"
          : dead
            ? "bystander from both sides"
            : cell.bystanderFrom.length === 1
              ? `bystander on ${names[cell.bystanderFrom[0] ?? "A"]}'s clue, still guessable the other way`
              : "not guessed yet";
        return (
          <button
            key={`${view.gameId}-${i}`}
            type="button"
            disabled={!guessable}
            onClick={() => onGuess(i)}
            className={`${cls} card-in`}
            style={{ animationDelay: `${(i % 5) * 28 + Math.floor(i / 5) * 18}ms` }}
            aria-label={`${word}, ${stateText}${guessable ? ". Tap to guess." : ""}${keyVisible && !over && !cell.found ? `. On your key: ${kindLabel(own)}.` : ""}`}
          >
            {keyVisible && !over && !cell.found && (
              <span className="absolute right-1 top-1 inline-flex items-center gap-0.5 opacity-90" aria-hidden="true">
                {kindIcon(own, 12)}
              </span>
            )}
            <span className={`word ${word.length >= 9 ? "word-long" : ""}`}>{word}</span>
            {cell.found && !reveal && (
              <span key={`stamp-${totalGuesses}`} className={`stamp ${isLast ? "stamp-in" : ""}`}>
                <CheckIcon size={11} /> AGENT
              </span>
            )}
            {!cell.found && over && assassinHere && !reveal && (
              <span className={`stamp ${isLast ? "stamp-in" : ""}`} style={{ color: "#e08a80" }}>
                <SkullIcon size={12} /> ASSASSIN
              </span>
            )}
            {!cell.found && dead && !(over && assassinHere) && !reveal && (
              <span className="flex flex-wrap items-center justify-center gap-1" aria-hidden="true">
                <BystanderToken names={names} giver="A" />
                <BystanderToken names={names} giver="B" />
              </span>
            )}
            {!cell.found && cell.bystanderFrom.length === 1 && !reveal && (
              <span className="absolute bottom-1 left-1" aria-hidden="true">
                <BystanderToken names={names} giver={cell.bystanderFrom[0] ?? "A"} />
              </span>
            )}
            {cell.found && cell.bystanderFrom.length > 0 && !reveal && (
              <span className="flex flex-wrap items-center justify-center gap-1" aria-hidden="true" title="Timer token kept on top of the agent card">
                {cell.bystanderFrom.map((giver) => (
                  <BystanderToken key={giver} names={names} giver={giver} />
                ))}
              </span>
            )}
            {reveal && (
              <span className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold" aria-hidden="true">
                {(["A", "B"] as Side[]).map((s) => {
                  const kind = (s === "A" ? reveal.keyA[i] : reveal.keyB[i]) ?? "tan";
                  return (
                    <span
                      key={s}
                      className="inline-flex items-center gap-0.5 rounded px-1 py-px"
                      style={{
                        background: kind === "green" ? "#2e7d4f" : kind === "black" ? "#14161a" : "#cbbd97",
                        color: kind === "tan" ? "#3d372a" : "#f2f7e9",
                        outline: s === viewer ? "1.5px solid rgba(240,233,210,0.85)" : "none",
                      }}
                    >
                      {chipLabel(names, s)} {kindIcon(kind, 10)}
                    </span>
                  );
                })}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- History and help ------------------------------------- */

function HistoryPanel({ view, names }: { view: PublicView; names: Record<Side, string> }) {
  if (view.history.length === 0) {
    return <p className="text-sm opacity-80">No clues yet. The first transmission will be logged here.</p>;
  }
  return (
    <ol className="space-y-2.5 leading-relaxed">
      {view.history.map((turn, ti) => (
        <li key={ti} className="text-sm">
          {turn.suddenDeath ? (
            <span className="font-display font-bold" style={{ color: "#e08a80" }}>Sudden death</span>
          ) : (
            <span>
              <span className="font-semibold">{turn.giver ? names[turn.giver] : ""}:</span>{" "}
              <span className="font-display text-lg font-bold uppercase">{turn.clue}</span>{" "}
              <span className="tabular font-bold">: {turn.number}</span>
            </span>
          )}
          {turn.guesses.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-1.5">
              {turn.guesses.map((g, gi) => (
                <span
                  key={gi}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold"
                  style={{
                    background: g.result === "green" ? "#2e7d4f" : g.result === "black" ? "#14161a" : "#cbbd97",
                    color: g.result === "tan" ? "#3d372a" : "#f2f7e9",
                  }}
                >
                  {kindIcon(g.result, 11)} {g.word}
                  <span className="font-normal opacity-80">by {chipLabel(names, g.guesser)}</span>
                </span>
              ))}
            </span>
          )}
          {turn.penalty && <span className="ml-1 text-xs font-semibold" style={{ color: "#e08a80" }}>invalid clue penalty, one token discarded</span>}
          {turn.endedBy === "voluntary" && <span className="ml-1 text-xs opacity-75">stopped voluntarily, took a checkmark token</span>}
          {turn.endedBy === "bystander" && <span className="ml-1 text-xs opacity-75">bystander ended the turn</span>}
          {turn.endedBy === "tokens" && <span className="ml-1 text-xs font-semibold" style={{ color: "#e08a80" }}>bystander with one checkmark token left, mission failed</span>}
        </li>
      ))}
    </ol>
  );
}

function HelpPanel({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="How to play">
      <button type="button" aria-label="Close how to play" className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="paper relative max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-xl p-5 leading-[1.55] sm:p-7">
        <div className="mb-1 flex items-start justify-between gap-3">
          <h2 className="font-display text-3xl font-bold leading-none">Field manual</h2>
          <SealIcon size={40} className="shrink-0 opacity-70" />
        </div>
        <p className="mb-4 text-sm">
          Two agents, one board of 25 words in a 5 by 5 grid. Each of you secretly sees one side of
          a double-sided key card: <strong>9 green agents</strong> your partner must contact,
          <strong> 3 black assassins</strong> they must never touch, and 13 tan bystanders. Three agents
          are green on both sides, so there are <strong>15 agents</strong> to find together, marked with
          the 15 green agent cards. Of your 3 black words, one is black, one is green and one is tan
          on the other side, so one word you see as an assassin is a word you must guess. The standard
          game puts <strong>9 timer tokens</strong> in the time bank, bystander side up. Adding a 10th or
          11th token makes it easier.
        </p>
        <h3 className="font-display text-xl font-semibold leading-tight">A turn</h3>
        <ul className="mb-4 list-disc space-y-1.5 pl-5 text-sm">
          <li>Take turns giving clues. Either agent may give the first clue. Look for a clue that links two or more green words.</li>
          <li>A clue is <strong>one word and one number</strong>. The number says how many words on the table relate to the clue. It is not a guess limit.</li>
          <li>The clue cannot be a visible board word, any form of one, or part of a compound word on the table. A word is visible until it is covered by an agent card or by two bystander tokens. If HIDE is visible you cannot say hid, hidden or rawhide, but hideous is fine. EARTHQUAKE blocks earth and quake, but not hearth or ear.</li>
          <li>Clues are about meaning only. No clues about letters, spelling patterns or where a word sits, and the number itself cannot be the clue. Proper names are fine if they are one word.</li>
          <li>A <strong>zero clue</strong> is legal: it warns your partner away from a word, like lazy: 0 to steer them off SLOTH. Your partner still must guess at least one word.</li>
          <li>The guesser taps words one at a time, judged only by the clue giver's side of the key. A word that is green, tan or black on the guesser's own side means nothing on that turn. Green: cover it with an agent card and guess again, as many times as you dare, including wild guesses and words from earlier clues. Tan bystander: the turn ends. Black assassin: the mission fails on the spot.</li>
          <li>After at least one correct guess, the guesser may stop voluntarily and take a timer token checkmark side up. Every turn uses exactly one timer token, however it ends.</li>
        </ul>
        <h3 className="font-display text-xl font-semibold leading-tight">Bystander tokens</h3>
        <p className="mb-4 text-sm">
          A bystander is marked with a timer token from the bank, bystander side up, arrow pointing
          from the clue giver to the guesser. The word is not covered. Guessed from the other
          direction it might be an assassin, another bystander (a second token then covers it for
          good), or a green agent, in which case the agent card goes under the token and the token
          stays on top as a reminder. When all 9 greens on your side are covered, you must tell
          your partner: they give every remaining clue and you do the guessing.
        </p>
        <h3 className="font-display text-xl font-semibold leading-tight">Limited communication</h3>
        <p className="mb-4 text-sm">
          Your information should be limited to what you can deduce from each other's clues. Do not
          reveal anything about your side of the key: not what a guessed word looks like to you, not
          whether your partner found the word you meant, not how many words you have left, and no
          advice on when to stop guessing. The one exception is announcing that all your greens are
          covered. Stay poker-faced when your partner hovers over an assassin.
        </p>
        <h3 className="font-display text-xl font-semibold leading-tight">Invalid clues</h3>
        <p className="mb-4 text-sm">
          If a clue breaks the rules in a way software cannot judge, like a meaning, letter or
          position clue, apply the penalty by agreement: discard one timer token from the bank with
          the penalty button under the board, then the guesser guesses as though the clue were
          valid. The turn still ends in the usual way, which usually spends another token.
        </p>
        <h3 className="font-display text-xl font-semibold leading-tight">Sudden death and scoring</h3>
        <p className="mb-4 text-sm">
          Use the last timer token with agents still hidden and no more clues are allowed. Both of
          you guess from everything you have learned, in any order, each guess judged by the
          partner's key. If only one side has words left, only that player guesses. One wrong word,
          bystander or assassin, ends the mission. Finding the last agent wins. Scoring applies to a
          standard 9-token mission: 3 points per token left in the bank (the winning turn's token
          counts as used), 1 point per token taken for stopping after a correct guess, minus 1 if
          sudden death was needed. More than 5 is really good, 9 or 10 is awesome.
        </p>
        <h3 className="font-display text-xl font-semibold leading-tight">Mission map</h3>
        <p className="mb-4 text-sm">
          Prague 9-9 is the standard game. Other missions have two numbers: total turns, and
          acceptable mistakes. Only that many tokens start bystander side up, the rest checkmark side
          up. Stopping takes a checkmark token if one is left. A bystander guess takes a
          bystander-side token, but once those run out the mistake costs two checkmark tokens
          instead of one. With only one checkmark token left, a bystander guess loses immediately
          with no sudden death. Using the last token, or last two, otherwise means sudden death as
          usual.
        </p>
        <h3 className="font-display text-xl font-semibold leading-tight">Sound credits</h3>
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm">
          <li>Cards, chips and shuffle: Casino Audio by Kenney (kenney.nl), CC0.</li>
          <li>Clicks and pen scratch: Interface Sounds by Kenney, CC0.</li>
          <li>Win, loss and sudden death stingers: Music Jingles by Kenney, CC0.</li>
          <li>Stamp thuds: Thwack Sounds by Jordan Irwin (AntumDeluge) via OpenGameArt, CC0.</li>
        </ul>
        <button type="button" onClick={onClose} className="btn-ink w-full rounded-lg px-4 py-2.5 font-bold">
          Back to the mission
        </button>
      </div>
    </div>
  );
}

/* ---------------- Concise rule sheet (quick reference) ----------------- */

function RuleSheet({ onClose, onOpenManual }: { onClose: () => void; onOpenManual: () => void }) {
  const row = (icon: ReactNode, text: ReactNode) => (
    <li className="flex items-start gap-2.5">
      <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full" style={{ background: "rgba(34,39,31,0.08)" }} aria-hidden="true">{icon}</span>
      <span>{text}</span>
    </li>
  );
  const section = (title: string, children: ReactNode) => (
    <section className="mb-4">
      <h3 className="font-display mb-1.5 text-lg font-bold leading-tight">{title}</h3>
      <ul className="space-y-1.5 text-sm leading-snug">{children}</ul>
    </section>
  );
  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Rule sheet">
      <button type="button" aria-label="Dismiss rule sheet" className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="paper absolute inset-y-0 right-0 flex w-full max-w-md flex-col shadow-2xl sm:w-[26rem]">
        <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-5">
          <div>
            <h2 className="font-display text-3xl font-bold leading-none">Rule sheet</h2>
            <p className="mt-1 text-xs opacity-75">Quick reference. Your game is paused underneath, exactly as you left it.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close rule sheet" className="btn-ink shrink-0 rounded-lg px-3.5 py-2 font-bold">
            Close
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-5">
          {section("Goal", row(<SealIcon size={16} />, <span>Contact all <strong>15 agents</strong> before the timer tokens run out. Standard game: <strong>9 turns</strong>.</span>))}
          {section("Your key", <>
            {row(<span style={{ color: "var(--agent-deep)" }}><CheckIcon /></span>, <span><strong>9 green</strong> agents your partner must guess. <strong>3 black</strong> assassins. <strong>13 tan</strong> bystanders.</span>)}
            {row(<KeyIcon size={15} />, <span>Your partner sees a different side. <strong>3 greens are shared</strong>, so 9 + 9 makes 15. One of your black words is green for your partner, one is black for both, one is tan.</span>)}
          </>)}
          {section("A turn", <>
            {row(<ArrowIcon size={13} />, <span>Clue giver says <strong>one word plus a number</strong>: how many board words relate. The number is <strong>not a guess limit</strong>.</span>)}
            {row(<span className="tabular font-display text-base font-bold">0</span>, <span><strong>Zero clue</strong> is legal: it warns your partner away from a word. They still must guess.</span>)}
            {row(<EyeIcon size={15} />, <span>No form or part of a visible board word. Meaning only, nothing about letters or position.</span>)}
          </>)}
          {section("Guessing", <>
            {row(<span style={{ color: "var(--agent-deep)" }}><CheckIcon /></span>, <span><strong>Green:</strong> agent covered, guess again. Unlimited while correct, wild guesses and earlier clues allowed. After a correct guess you may stop.</span>)}
            {row(<span style={{ color: "var(--tan-mark)" }}><PersonIcon /></span>, <span><strong>Tan:</strong> bystander token on the word, arrow from clue giver to guesser, turn ends. That word can still be guessed from the other direction.</span>)}
            {row(<SkullIcon size={15} />, <span><strong>Black:</strong> assassin. Mission fails immediately.</span>)}
          </>)}
          {section("Tokens", <>
            {row(<span className="token-disc" style={{ width: 20, height: 20 }}><PersonIcon size={11} /></span>, <span>Every turn costs <strong>exactly one timer token</strong>. Bystander guess: token marks the word, bystander side up.</span>)}
            {row(<span className="token-disc token-check" style={{ width: 20, height: 20 }}><CheckIcon size={10} /></span>, <span>Stopping after a correct guess: guesser takes the token <strong>checkmark side up</strong>.</span>)}
            {row(<span className="tabular font-display text-base font-bold">9-5</span>, <span>Mission map: turns, then acceptable mistakes. Only that many tokens start bystander side up; a bystander guess after they run out costs two tokens.</span>)}
          </>)}
          {section("Side complete", row(<CheckIcon />, <span>All 9 greens on your side covered? Announce it. Your partner gives every remaining clue, you guess.</span>))}
          {section("Sudden death", row(<SkullIcon size={15} />, <span>Last token spent with agents hidden: no more clues. Both guess in any order, judged by the partner key. Any wrong word loses.</span>))}
          {section("Scoring, standard 9-9 only", row(<span className="tabular font-display text-base font-bold">3x</span>, <span>3 per token left in the bank, winning turn token counts as used. Plus 1 per checkmark token taken for stopping. Minus 1 if sudden death was needed.</span>))}
          {section("Invalid clue", row(<span style={{ color: "var(--danger)" }}><SkullIcon size={14} /></span>, <span>Discard one timer token with the penalty button, then the guesser guesses as though the clue were valid.</span>))}
          <button type="button" onClick={onOpenManual} className="btn-paper mt-1 w-full rounded-lg px-4 py-2.5 font-bold">
            Full field manual
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Guided tutorial mission ------------------------------ */
/* A scripted fixed board. The partner is played by the script so one
   person can learn by doing in about two minutes. Nothing here touches
   rooms, stats or any live game. */

const TUT_WORDS = [
  "APPLE", "BANANA", "ORANGE", "LEMON", "GRAPE",
  "DOG", "CAT", "HORSE", "TIGER", "BEAR",
  "OCEAN", "RIVER", "LAKE", "BEACH", "ISLAND",
  "TABLE", "CHAIR", "LAMP", "DOOR", "KEY",
  "SUN", "MOON", "STAR", "CLOUD", "RAIN",
];
// Player side (A) and scripted partner side (B), official joint distribution.
const TUT_KEY_A: KeyKind[] = [
  "green", "green", "tan", "tan", "tan",
  "green", "green", "tan", "black", "tan",
  "green", "green", "tan", "tan", "tan",
  "green", "green", "tan", "tan", "black",
  "green", "black", "tan", "tan", "tan",
];
const TUT_KEY_B: KeyKind[] = [
  "green", "tan", "green", "tan", "tan",
  "black", "tan", "green", "black", "black",
  "green", "tan", "green", "tan", "tan",
  "tan", "tan", "green", "tan", "green",
  "green", "tan", "green", "tan", "tan",
];
const tutIdx = (word: string) => TUT_WORDS.indexOf(word);

interface TutStep {
  title: string;
  body: string;
  /** Board words to ring-highlight. */
  highlight?: string[];
  keySide?: "A" | "B" | "shared" | null;
  found?: string[];
  bystander?: Array<{ word: string; giver: Side }>;
  bank?: number;
  checkmarkTaken?: number;
  /** Word the player must tap to advance. */
  tapWord?: string;
  tapHint?: string;
  /** Clue the player must send to advance. */
  sendClue?: { word: string; number: number };
  clueHint?: string;
}

const TUT_STEPS: TutStep[] = [
  {
    title: "The mission",
    body: "25 words, 15 hidden agents, 9 turns. You and your partner trade one-word clues to contact every agent, without ever touching an assassin. This practice board is fixed, and your partner is scripted, so you can learn solo.",
    bank: 9,
  },
  {
    title: "Your side of the key",
    body: "This is your secret key: 9 green agents your partner must guess, 3 black assassins they must avoid, 13 tan bystanders. In a real game only you see this side.",
    keySide: "A",
    bank: 9,
  },
  {
    title: "Your partner sees a different key",
    body: "Here is the other side, shown only for learning. It has its own 9 greens and 3 blacks. The 3 ringed agents are green on both sides, which is why 9 + 9 makes 15 agents, not 18. One of your black words, KEY, is green for your partner.",
    keySide: "shared",
    highlight: ["APPLE", "OCEAN", "SUN"],
    bank: 9,
  },
  {
    title: "Give a clue",
    body: "You open. APPLE and BANANA are green on your key. Send a one-word clue plus a number saying how many words relate. Try fruit: 2.",
    keySide: "A",
    highlight: ["APPLE", "BANANA"],
    sendClue: { word: "fruit", number: 2 },
    clueHint: "Type fruit, keep the number at 2, then send.",
    bank: 9,
  },
  {
    title: "Green means go again",
    body: "Your partner guessed APPLE, then BANANA. Both green on your key, so each is covered with an agent card and guessing can continue, unlimited while correct. The number was never a guess limit.",
    found: ["APPLE", "BANANA"],
    bank: 9,
  },
  {
    title: "Stopping costs a token",
    body: "Your partner stops voluntarily after correct guesses and takes a timer token checkmark side up. Every turn costs exactly one token, however it ends. 8 turns left.",
    found: ["APPLE", "BANANA"],
    bank: 8,
    checkmarkTaken: 1,
  },
  {
    title: "Now you guess",
    body: "Roles alternate. Your partner clues water: 2, judged only by their key. Tap OCEAN.",
    found: ["APPLE", "BANANA"],
    highlight: ["OCEAN"],
    tapWord: "OCEAN",
    tapHint: "Tap OCEAN on the board.",
    bank: 8,
    checkmarkTaken: 1,
  },
  {
    title: "A bystander ends the turn",
    body: "OCEAN was green. Feeling confident, tap RIVER, another water word.",
    found: ["APPLE", "BANANA", "OCEAN"],
    highlight: ["RIVER"],
    tapWord: "RIVER",
    tapHint: "Tap RIVER on the board.",
    bank: 8,
    checkmarkTaken: 1,
  },
  {
    title: "Read the arrow token",
    body: "RIVER is tan on your partner's key: an innocent bystander. A timer token marks it, arrow pointing from your partner, the clue giver, to you, the guesser. The turn ends and the token is spent. But RIVER is green on your key, so it can still be guessed from the other direction.",
    found: ["APPLE", "BANANA", "OCEAN"],
    bystander: [{ word: "RIVER", giver: "B" }],
    highlight: ["RIVER"],
    bank: 7,
    checkmarkTaken: 1,
  },
  {
    title: "Guess it from the other side",
    body: "Your clue again. Send flow: 1 to point your partner at RIVER.",
    keySide: "A",
    found: ["APPLE", "BANANA", "OCEAN"],
    bystander: [{ word: "RIVER", giver: "B" }],
    highlight: ["RIVER"],
    sendClue: { word: "flow", number: 1 },
    clueHint: "Type flow, set the number to 1, then send.",
    bank: 7,
    checkmarkTaken: 1,
  },
  {
    title: "Agent, token kept on top",
    body: "Your partner guessed RIVER. Green on your key, so it becomes an agent and the bystander token stays on top as a reminder. Your partner stops, taking another checkmark token.",
    found: ["APPLE", "BANANA", "OCEAN", "RIVER"],
    bystander: [{ word: "RIVER", giver: "B" }],
    bank: 6,
    checkmarkTaken: 2,
  },
  {
    title: "Black ends everything",
    body: "Your 3 black words are TIGER, KEY and MOON. If your partner guesses any of them on your clue, the mission fails at once. TIGER is black on both sides. KEY is the trap in reverse: black for you, green for your partner, so one day you must guess it yourself.",
    keySide: "A",
    found: ["APPLE", "BANANA", "OCEAN", "RIVER"],
    bystander: [{ word: "RIVER", giver: "B" }],
    highlight: ["TIGER", "KEY", "MOON"],
    bank: 6,
    checkmarkTaken: 2,
  },
  {
    title: "Your side is complete",
    body: "Fast forward: DOG, CAT, TABLE, CHAIR and SUN are found, so all 9 greens on your key are covered. You announce it, and from now on your partner gives every remaining clue while you guess. Your partner clues night: 1. Tap STAR.",
    found: ["APPLE", "BANANA", "OCEAN", "RIVER", "DOG", "CAT", "TABLE", "CHAIR", "SUN"],
    bystander: [{ word: "RIVER", giver: "B" }],
    highlight: ["STAR"],
    tapWord: "STAR",
    tapHint: "Tap STAR on the board.",
    bank: 2,
    checkmarkTaken: 3,
  },
  {
    title: "Sudden death",
    body: "The last tokens are spent with agents still hidden, so no more clues. Both of you guess from what you have learned, each guess judged by the partner key, and any wrong word loses. KEY is black on your key but green for your partner. Trust the clues and tap KEY.",
    found: ["APPLE", "BANANA", "OCEAN", "RIVER", "DOG", "CAT", "TABLE", "CHAIR", "SUN", "STAR", "ORANGE", "HORSE", "LAKE", "LAMP"],
    bystander: [{ word: "RIVER", giver: "B" }],
    highlight: ["KEY"],
    tapWord: "KEY",
    tapHint: "Tap KEY on the board.",
    bank: 0,
    checkmarkTaken: 3,
  },
  {
    title: "Scoring a standard win",
    body: "That was the 15th agent. A standard 9-9 win scores 3 points per token left in the bank, with the winning turn token counting as used, plus 1 per checkmark token taken for stopping, minus 1 if sudden death was needed. Win in 7 turns with 2 voluntary stops and no sudden death, and you score 3 x 2 + 2 = 8. Really good.",
    found: ["APPLE", "BANANA", "OCEAN", "RIVER", "DOG", "CAT", "TABLE", "CHAIR", "SUN", "STAR", "ORANGE", "HORSE", "LAKE", "LAMP", "KEY"],
    bystander: [{ word: "RIVER", giver: "B" }],
    bank: 0,
    checkmarkTaken: 3,
  },
];

function Tutorial({
  onExit, onStartPass, onGoOnline,
}: {
  onExit: () => void;
  onStartPass: () => void;
  onGoOnline: () => void;
}) {
  const [step, setStep] = useState(0);
  const [clue, setClue] = useState("");
  const [number, setNumber] = useState(2);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const current = TUT_STEPS[step] ?? TUT_STEPS[0]!;
  const isLast = step === TUT_STEPS.length - 1;
  const needsAction = Boolean(current.tapWord || current.sendClue);

  const go = (next: number) => {
    setStep(Math.max(0, Math.min(TUT_STEPS.length - 1, next)));
    setClue("");
    setFeedback(null);
    sfx.paper();
  };
  const advance = () => {
    if (isLast) { setDone(true); sfx.win(); }
    else go(step + 1);
  };
  const tap = (word: string) => {
    if (!current.tapWord) return;
    if (word === current.tapWord) { sfx.stampGood(); advance(); }
    else { setFeedback(`Not ${word}. ${current.tapHint ?? ""}`); sfx.stampTan(); }
  };
  const send = () => {
    if (!current.sendClue) return;
    if (clue.trim().toLowerCase() === current.sendClue.word && number === current.sendClue.number) {
      sfx.clue();
      advance();
    } else {
      setFeedback(current.clueHint ?? "Try the suggested clue.");
      sfx.stampTan();
    }
  };

  const found = new Set(current.found ?? []);
  const bystander = new Map((current.bystander ?? []).map((b) => [b.word, b.giver]));
  const highlight = new Set(current.highlight ?? []);
  const names: Record<Side, string> = { A: "You", B: "Partner" };

  return (
    <div className="desk fixed inset-0 z-40 overflow-y-auto" role="dialog" aria-modal="true" aria-label="Tutorial">
      <div className="mx-auto w-full max-w-4xl px-3 pb-10 pt-4 sm:px-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <SealIcon size={30} className="opacity-85" />
          <p className="font-display text-xl font-bold">Tutorial mission</p>
          <span className="tabular text-sm opacity-80" aria-label={`Step ${step + 1} of ${TUT_STEPS.length}`}>
            Step {done ? TUT_STEPS.length : step + 1} of {TUT_STEPS.length}
          </span>
          <span className="ml-auto flex gap-2">
            <button type="button" className="btn-paper rounded-lg px-3.5 py-2 text-sm font-bold" onClick={() => { setDone(false); go(0); }}>
              Replay
            </button>
            <button type="button" className="btn-paper rounded-lg px-3.5 py-2 text-sm font-bold" onClick={onExit} aria-label="Exit tutorial">
              Exit tutorial
            </button>
          </span>
        </div>
        <div className="mb-3 h-1.5 overflow-hidden rounded-full" style={{ background: "rgba(236,228,203,0.2)" }} aria-hidden="true">
          <div className="h-full rounded-full transition-all" style={{ width: `${((done ? TUT_STEPS.length : step + 1) / TUT_STEPS.length) * 100}%`, background: "#4caf7d" }} />
        </div>

        {done ? (
          <div className="paper rounded-xl p-6 text-center sm:p-8">
            <span className="stamp seal-in" style={{ color: "var(--agent-deep)", fontSize: "1.3rem", borderWidth: 3 }}>
              <CheckIcon size={18} /> TUTORIAL COMPLETE
            </span>
            <h2 className="font-display mt-5 text-3xl font-bold leading-tight">You know the ropes, agent.</h2>
            <p className="mx-auto mt-2 max-w-md text-sm">
              Fifteen agents, nine turns, one-word clues, arrow tokens, sudden death. The rule sheet
              stays one tap away during a real game.
            </p>
            <div className="mx-auto mt-6 grid max-w-md gap-2">
              <button type="button" className="btn-ink rounded-lg px-4 py-3 text-base font-bold" onClick={onStartPass}>
                Start pass and play
              </button>
              <button type="button" className="btn-ink rounded-lg px-4 py-3 text-base font-bold" onClick={onGoOnline}>
                Start an online room
              </button>
              <button type="button" className="btn-paper rounded-lg px-4 py-2.5 font-bold" onClick={() => { setDone(false); go(0); }}>
                Replay tutorial
              </button>
              <button type="button" className="btn-paper rounded-lg px-4 py-2.5 font-bold" onClick={onExit}>
                Back
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="board-mat">
              <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5" role="grid" aria-label="Tutorial board">
                {TUT_WORDS.map((word, i) => {
                  const isFound = found.has(word);
                  const giver = bystander.get(word);
                  let cls = "word-card paper";
                  if (isFound) cls += " card-found";
                  else if (current.keySide === "A") cls += ` key-${TUT_KEY_A[i]}`;
                  else if (current.keySide === "B" || current.keySide === "shared") cls += ` key-${TUT_KEY_B[i]}`;
                  const tappable = Boolean(current.tapWord) && !isFound;
                  if (tappable) cls += " guessable";
                  return (
                    <button
                      key={word}
                      type="button"
                      disabled={!tappable}
                      onClick={() => tap(word)}
                      className={cls}
                      style={highlight.has(word) ? { boxShadow: "0 0 0 3px #e0b64f, 0 6px 14px rgba(8,14,10,0.4)" } : undefined}
                      aria-label={`${word}${isFound ? ", found agent" : ""}${tappable ? ". Tap to guess." : ""}`}
                    >
                      {(current.keySide || isFound) && (
                        <span className="absolute right-1 top-1 opacity-90" aria-hidden="true">
                          {kindIcon(isFound ? "green" : (current.keySide === "A" ? TUT_KEY_A[i] : TUT_KEY_B[i]) ?? "tan", 12)}
                        </span>
                      )}
                      <span className={`word ${word.length >= 9 ? "word-long" : ""}`}>{word}</span>
                      {isFound && <span className="stamp"><CheckIcon size={11} /> AGENT</span>}
                      {giver && (
                        <span aria-hidden="true"><BystanderToken names={names} giver={giver} /></span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm" aria-label="Tutorial tokens">
              <span className="inline-flex items-center gap-1.5">
                <span className="flex gap-1" aria-hidden="true">
                  {Array.from({ length: current.bank ?? 9 }, (_, i) => (
                    <span key={i} className="token-disc" style={{ width: 22, height: 22 }}><PersonIcon size={11} /></span>
                  ))}
                </span>
                <strong className="tabular">{current.bank ?? 9} in the time bank</strong>
              </span>
              {(current.checkmarkTaken ?? 0) > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="token-disc token-check" style={{ width: 22, height: 22 }} aria-hidden="true"><CheckIcon size={11} /></span>
                  <span className="tabular">{current.checkmarkTaken} taken for stopping</span>
                </span>
              )}
              <span className="tabular font-semibold">Agents {found.size}/15</span>
            </div>

            <div className="paper relative mt-3 rounded-xl p-5">
              <span className="folder-tab absolute -top-3 left-4 h-4 w-28" style={{ background: "#c9b586" }} aria-hidden="true" />
              <h2 className="font-display text-2xl font-bold leading-tight sm:text-3xl">{current.title}</h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed sm:text-base">{current.body}</p>
              {current.sendClue && (
                <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
                  <div className="min-w-40 flex-1">
                    <label htmlFor="tut-clue" className="text-sm font-semibold">Your clue</label>
                    <input id="tut-clue" value={clue} onChange={(e) => setClue(e.target.value)} placeholder={current.sendClue.word}
                      autoComplete="off" autoCapitalize="none" maxLength={30}
                      className="field font-display mt-1 w-full px-3 py-2 text-2xl font-semibold uppercase" />
                  </div>
                  <fieldset>
                    <legend className="text-sm font-semibold">Points to</legend>
                    <div className="mt-1 flex gap-1" role="radiogroup" aria-label="Tutorial clue number">
                      {[0, 1, 2, 3].map((n) => (
                        <button key={n} type="button" role="radio" aria-checked={number === n} aria-label={`${n}`}
                          onClick={() => setNumber(n)}
                          className={`tabular rounded-md px-2.5 py-1.5 text-base font-bold ${number === n ? "btn-ink" : "btn-paper"}`}>
                          {n}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <button type="submit" className="btn-ink rounded-lg px-5 py-3 font-bold">Send clue</button>
                </form>
              )}
              {feedback && (
                <p role="alert" className="mt-3 rounded-md px-2.5 py-1.5 text-sm font-semibold" style={{ background: "rgba(179,53,43,0.14)", color: "#7c241c" }}>
                  {feedback}
                </p>
              )}
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <button type="button" disabled={step === 0} className="btn-paper rounded-lg px-4 py-2.5 font-bold disabled:opacity-40" onClick={() => go(step - 1)}>
                  Back
                </button>
                {!needsAction && (
                  <button type="button" className="btn-ink rounded-lg px-5 py-2.5 font-bold" onClick={advance}>
                    {isLast ? "Finish tutorial" : "Next"}
                  </button>
                )}
                {needsAction && <span className="text-sm font-semibold opacity-80">{current.tapHint ?? current.clueHint}</span>}
                <button type="button" className="btn-paper ml-auto rounded-lg px-4 py-2.5 font-bold" onClick={onExit}>
                  Skip tutorial
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Game screen (shared by both modes) ------------------- */

interface GameScreenProps {
  view: PublicView;
  viewer: Side;
  names: Record<Side, string>;
  mode: "online" | "pass";
  code?: string;
  partnerJoined?: boolean;
  partnerOnline?: boolean;
  busy: boolean;
  error: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onChooseFirst: (side: Side) => void;
  onClue: (clue: string, number: number) => void;
  onGuess: (index: number) => void;
  onEndTurn: () => void;
  onPenalty: () => void;
  onRematch: (mission: MissionChoice) => void;
  onSwitchGuesser?: () => void;
  onLeave: () => void;
  onAbandon?: () => void;
  onShowRules: () => void;
  onShowTutorial: () => void;
}

function GameScreen(props: GameScreenProps) {
  const { view, viewer, names, mode } = props;
  const over = view.phase === "won" || view.phase === "lost";
  const isGiver = view.giver === viewer;
  const guesser: Side | null = view.giver ? other(view.giver) : null;
  const iAmGuessing =
    (view.phase === "guess" && !isGiver) || view.phase === "suddenDeath";
  const hideKeyPanel = mode === "pass" && view.phase === "chooseFirst";
  const defaultKey = !over && !hideKeyPanel && (view.phase === "chooseFirst" || (view.phase === "clue" && isGiver) || (view.phase === "guess" && isGiver));
  const [keyVisible, setKeyVisible] = useState(defaultKey);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [rematchMission, setRematchMission] = useState<MissionChoice>(() => missionFromView(view));
  const [confirmPenalty, setConfirmPenalty] = useState(false);
  const [copied, setCopied] = useState(false);

  const phaseKey = `${view.gameId}-${view.phase}-${view.giver ?? ""}-${viewer}-${view.history.length}`;
  const lastPhaseKey = useRef(phaseKey);
  useEffect(() => {
    if (lastPhaseKey.current !== phaseKey) {
      lastPhaseKey.current = phaseKey;
      setKeyVisible(defaultKey);
      setConfirmAbandon(false);
      setConfirmLeave(false);
    }
  }, [phaseKey, defaultKey]);

  useEffect(() => { setRematchMission(missionFromView(view)); setConfirmPenalty(false); }, [view.gameId]); // eslint-disable-line react-hooks/exhaustive-deps

  const canGuess = useCallback(
    (index: number) => {
      const cell = view.cells[index];
      if (!cell || cell.found || isDead(cell)) return false;
      if (view.phase === "guess") return !isGiver;
      if (view.phase === "suddenDeath") return !view.completeSides.includes(other(viewer));
      return false;
    },
    [view, isGiver, viewer],
  );

  const lastGuess = [...view.history].reverse().flatMap((t) => t.guesses).at(-1);
  const announcement = useMemo(() => {
    if (view.phase === "won") return "Mission complete. All fifteen agents contacted.";
    if (view.phase === "lost") return view.lossReason === "assassin" ? "Assassin. The mission has failed." : view.lossReason === "tokens" ? "Bystander with one checkmark token left. The mission has failed." : "Sudden death guess missed. The mission has failed.";
    if (view.phase === "suddenDeath") return "Sudden death. No more clues. Every guess must be an agent.";
    if (view.phase === "guess" && view.clue) {
      const base = `${view.giver ? names[view.giver] : ""} clued ${view.clue}, ${view.clueNumber}. ${guesser ? names[guesser] : ""} is guessing.`;
      return lastGuess && view.guessesThisTurn > 0 ? `${base} Last guess ${lastGuess.word}: ${kindLabel(lastGuess.result)}.` : base;
    }
    if (view.phase === "clue" && view.giver) return `${names[view.giver]} to give a clue. ${view.tokensLeft} turns left, ${15 - view.agentsFound} agents hidden.`;
    if (view.phase === "chooseFirst") return "Either agent may give the first clue.";
    return "";
  }, [view, names, guesser, lastGuess]);

  const completeNote = !over && view.completeSides.length > 0
    ? view.completeSides.map((s) => `${names[s]}'s key is fully contacted, so ${names[other(s)]} gives every remaining clue and ${names[s]} does the guessing.`).join(" ")
    : null;

  return (
    <div className="mx-auto w-full max-w-6xl px-3 pb-8 pt-2 sm:px-5">
      <div aria-live="polite" className="sr-only">{announcement}</div>

      {/* Header strip: room code, presence, utilities. Kept quiet. */}
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <SealIcon size={30} className="opacity-80" />
        {mode === "online" && props.code ? (
          <>
            <span className="text-sm font-medium">
              Room <strong className="text-base tracking-[0.12em]">{props.code}</strong>
            </span>
            <button
              type="button"
              className="btn-paper rounded-md px-2 py-1 text-xs font-bold"
              onClick={() => {
                void navigator.clipboard?.writeText(props.code ?? "").then(() => {
                  setCopied(true);
                  sfx.tick();
                  window.setTimeout(() => setCopied(false), 1600);
                }).catch(() => undefined);
              }}
            >
              {copied ? "Copied" : "Copy code"}
            </button>
            <span className="inline-flex items-center gap-1.5 text-xs opacity-90">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ background: props.partnerOnline ? "#4caf7d" : props.partnerJoined ? "#c9b586" : "#8a8064" }}
                aria-hidden="true"
              />
              {props.partnerJoined
                ? props.partnerOnline
                  ? `${names[other(viewer)]} is here`
                  : `${names[other(viewer)]} stepped away`
                : "Waiting for your partner"}
            </span>
          </>
        ) : (
          <span className="text-sm font-medium">Pass and play, one device</span>
        )}
        <span className="rounded-md px-2 py-1 text-xs font-bold" style={{ background: "rgba(236,228,203,0.12)", boxShadow: "inset 0 0 0 1px rgba(236,228,203,0.25)" }}>
          {missionLabel(missionFromView(view))}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <button type="button" aria-label={props.muted ? "Turn sound on" : "Mute sound"} title={props.muted ? "Sound off" : "Sound on"}
            className="btn-paper rounded-md px-2.5 py-1.5" onClick={props.onToggleMute}>
            <SoundIcon off={props.muted} />
          </button>
          <button type="button" aria-label="Rule sheet" title="Rule sheet"
            className="btn-paper inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-bold" onClick={() => { props.onShowRules(); sfx.paper(); }}>
            <HelpIcon /> Rules
          </button>
          <button type="button" aria-label="Tutorial" title="Tutorial"
            className="btn-paper rounded-md px-2.5 py-1.5 text-xs font-bold" onClick={() => { props.onShowTutorial(); sfx.paper(); }}>
            Tutorial
          </button>
          <button type="button" aria-expanded={showHistory}
            className="btn-paper rounded-md px-2.5 py-1.5 text-xs font-bold"
            onClick={() => { setShowHistory((v) => !v); sfx.paper(); }}>
            Log
          </button>
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_330px] lg:gap-6">
        <section aria-label="Board and turn status">
          {/* Turn banner */}
          <div className="paper relative mb-3 rounded-lg px-4 py-3">
            <span className="folder-tab absolute -top-3 left-4 h-4 w-28" style={{ background: "#c9b586" }} aria-hidden="true" />
            {view.phase === "chooseFirst" && (
              <div>
                <p className="font-display text-2xl font-semibold leading-tight sm:text-3xl">
                  {mode === "online" && !props.partnerJoined
                    ? "Your partner has not arrived yet."
                    : "Who opens the channel?"}
                </p>
                <p className="mt-1 text-sm">
                  {mode === "online" && !props.partnerJoined
                    ? <>Share room code <strong className="font-type tracking-[0.12em]">{props.code}</strong>. Study your key while you wait. Either of you may give the first clue once you are both here.</>
                    : "Either agent may give the first clue. Fifteen agents, and the tokens below are all the turns you get."}
                </p>
              </div>
            )}
            {view.phase === "clue" && view.giver && (
              <p className="font-display text-2xl font-semibold leading-tight sm:text-3xl">
                {isGiver ? `Your clue, ${names[viewer]}.` : `${names[view.giver]} is composing a clue.`}
                <span className="ml-2 align-middle text-sm font-normal opacity-75">
                  {15 - view.agentsFound} agents still hidden
                </span>
              </p>
            )}
            {view.phase === "guess" && view.clue && (
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <p className="font-display text-4xl font-bold uppercase leading-none sm:text-5xl">
                  {view.clue} <span className="tabular">: {view.clueNumber}</span>
                </p>
                <p className="text-sm">
                  from <strong>{view.giver ? names[view.giver] : ""}</strong>.{" "}
                  {isGiver
                    ? `${guesser ? names[guesser] : ""} is guessing. Stay poker-faced.`
                    : "Tap a word to guess. Correct guesses let you keep going."}
                  <span className="tabular ml-2 font-semibold">
                    {view.guessesThisTurn} guess{view.guessesThisTurn === 1 ? "" : "es"} this turn
                    {view.correctThisTurn > 0 ? `, ${view.correctThisTurn} correct` : ""}
                  </span>
                </p>
              </div>
            )}
            {view.phase === "guess" && (
            <div className="paper rounded-lg p-4">
              {view.penaltyThisTurn ? (
                <p className="text-sm font-semibold">Invalid clue penalty applied: one timer token discarded. {guesser ? names[guesser] : "The guesser"} still guesses, and the turn ends in the usual way.</p>
              ) : confirmPenalty ? (
                <div>
                  <p className="text-sm font-semibold">Discard one timer token from the bank for an invalid clue? The guesser still guesses as though the clue were valid.</p>
                  <div className="mt-2.5 flex gap-2">
                    <button type="button" disabled={props.busy}
                      className="btn-danger flex-1 rounded-lg px-4 py-2.5 font-bold"
                      onClick={() => { setConfirmPenalty(false); props.onPenalty(); }}>
                      Apply penalty
                    </button>
                    <button type="button" className="btn-paper flex-1 rounded-lg px-4 py-2.5 font-bold" onClick={() => setConfirmPenalty(false)}>
                      Clue was fine
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" disabled={props.busy} className="btn-paper rounded-lg px-4 py-2.5 font-bold" onClick={() => setConfirmPenalty(true)}>
                    Invalid clue penalty
                  </button>
                  <p className="min-w-48 flex-1 text-xs opacity-75">For a clue that breaks the meaning, letter or position rules: discard one timer token, guesser still guesses.</p>
                </div>
              )}
            </div>
          )}

          {view.phase === "suddenDeath" && (
              <div>
                <p className="font-display text-3xl font-bold leading-none sm:text-4xl" style={{ color: "var(--danger)" }}>
                  Sudden death
                </p>
                <p className="mt-1 text-sm">
                  No more clues and no tokens left. {15 - view.agentsFound} agent{15 - view.agentsFound === 1 ? "" : "s"} still hidden.
                  Every guess must be right. One bystander or assassin ends the mission.
                  {mode === "pass" ? ` ${names[viewer]} is guessing now, judged by ${names[other(viewer)]}'s key.` : " Guess on your own device, judged by your partner's key."}
                </p>
              </div>
            )}
            {over && (
              <div className="flex flex-wrap items-center gap-4">
                <span className={`stamp seal-in text-lg ${view.phase === "won" ? "" : ""}`}
                  style={{ color: view.phase === "won" ? "var(--agent-deep)" : "var(--danger)", fontSize: "1.15rem", borderWidth: 3 }}>
                  {view.phase === "won" ? <><CheckIcon size={16} /> MISSION COMPLETE</> : <><SkullIcon size={18} /> MISSION FAILED</>}
                </span>
                <p className="text-sm">
                  {view.phase === "won"
                    ? "All fifteen agents contacted. The dossier below shows both keys."
                    : view.lossReason === "assassin"
                      ? "An assassin was touched. Both keys are revealed below."
                      : view.lossReason === "tokens"
                        ? "A bystander with only one checkmark token left: the mistake could not be paid for, so there is no sudden death. Both keys are revealed below."
                        : "A sudden death guess missed. Both keys are revealed below."}
                </p>
              </div>
            )}
            {completeNote && (
              <p className="mt-2 rounded-md px-2.5 py-1.5 text-sm font-semibold" style={{ background: "rgba(46,125,79,0.16)" }}>
                {completeNote}
              </p>
            )}
            {props.error && (
              <p role="alert" className="mt-2 rounded-md px-2.5 py-1.5 text-sm font-semibold" style={{ background: "rgba(179,53,43,0.14)", color: "#7c241c" }}>
                {props.error}
              </p>
            )}
          </div>

          <PlayerStrip view={view} viewer={viewer} names={names} />
          <div className="board-mat">
            <Board view={view} viewer={viewer} names={names} keyVisible={keyVisible} canGuess={canGuess} onGuess={(i) => { sfx.tick(); props.onGuess(i); }} busy={props.busy} />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
            <TokenBank view={view} />
            <AgentPips found={view.agentsFound} />
            {!over && (
              <span className="text-sm opacity-90">
                Your key: <strong className="tabular">{view.ownRemaining}</strong> of your 9 agents still hidden
              </span>
            )}
          </div>

          {/* Action bar pinned under the board */}
          <div className="mt-3 space-y-3">
          {view.phase === "chooseFirst" && (mode === "pass" || props.partnerJoined) && (
            <div className="paper rounded-lg p-4">
              {mode === "online" ? (
                <button type="button" disabled={props.busy} onClick={() => props.onChooseFirst(viewer)}
                  className="btn-ink w-full rounded-lg px-4 py-3 text-base font-bold">
                  Give the first clue
                </button>
              ) : (
                <div className="space-y-2">
                  {(["A", "B"] as Side[]).map((s) => (
                    <button key={s} type="button" disabled={props.busy} onClick={() => props.onChooseFirst(s)}
                      className="btn-ink w-full rounded-lg px-4 py-3 text-base font-bold">
                      {names[s]} gives the first clue
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-2 text-center text-xs opacity-75">Whoever claims it opens. Turns alternate after that.</p>
            </div>
          )}

          {view.phase === "clue" && isGiver && (
            <ClueForm view={view} busy={props.busy} onClue={props.onClue} />
          )}
          {view.phase === "clue" && !isGiver && mode === "online" && (
            <div className="paper rounded-lg p-4 text-sm">
              <p className="font-display text-lg font-bold">Hold position.</p>
              <p className="mt-1">{view.giver ? names[view.giver] : "Your partner"} is looking for a clue that threads between the assassins. Your key stays yours.</p>
            </div>
          )}

          {view.phase === "guess" && !isGiver && (
            <div className="paper rounded-lg p-4">
              <button type="button" disabled={props.busy || view.correctThisTurn < 1} onClick={props.onEndTurn}
                className="btn-ink w-full rounded-lg px-4 py-3 text-base font-bold">
                Stop guessing, end turn
              </button>
              <p className="mt-2 text-center text-xs opacity-75">
                {view.correctThisTurn < 1
                  ? "You must guess at least once. Find an agent and stopping becomes an option."
                  : "Stopping spends one timer token and banks a scoring point. Pushing on risks a bystander, or worse."}
              </p>
            </div>
          )}
          {view.phase === "guess" && isGiver && mode === "online" && (
            <div className="paper rounded-lg p-4 text-sm">
              <p className="font-display text-lg font-bold">Poker face.</p>
              <p className="mt-1">{guesser ? names[guesser] : "Your partner"} is working from your clue. Your key is showing so you can follow along.</p>
            </div>
          )}

          {view.phase === "suddenDeath" && (
            <div className="paper rounded-lg p-4" style={{ outline: "2px solid rgba(179,53,43,0.55)" }}>
              <p className="font-display text-lg font-bold" style={{ color: "var(--danger)" }}>Every word counts now.</p>
              {view.completeSides.includes(other(viewer)) ? (
                <p className="mt-1 text-sm">All agents on {names[other(viewer)]}'s key are found, so {names[other(viewer)]} does the guessing. Watch and hold your nerve.</p>
              ) : (
                <p className="mt-1 text-sm">Tap only words you believe are agents on {names[other(viewer)]}'s key.</p>
              )}
              {mode === "pass" && props.onSwitchGuesser && !view.completeSides.includes(viewer) && (
                <button type="button" disabled={props.busy} onClick={props.onSwitchGuesser}
                  className="btn-paper mt-3 w-full rounded-lg px-4 py-2.5 font-bold">
                  Hand over to {names[other(viewer)]}
                </button>
              )}
            </div>
          )}

          {over && (
            <div className="paper rounded-lg p-4">
              {view.phase === "won" && view.score && (
                <div className="mb-3">
                  <p className="font-display text-lg font-bold">Debrief score</p>
                  <dl className="tabular mt-1 space-y-1 text-sm">
                    <div className="flex justify-between"><dt>Unused tokens, {view.score.unusedTokens} at 3 points</dt><dd className="font-bold">{view.score.unusedPoints}</dd></div>
                    <div className="flex justify-between"><dt>Turns ended voluntarily</dt><dd className="font-bold">+{view.score.voluntaryPoints}</dd></div>
                    {view.score.suddenDeathPenalty > 0 && (
                      <div className="flex justify-between"><dt>Sudden death needed</dt><dd className="font-bold">-{view.score.suddenDeathPenalty}</dd></div>
                    )}
                    <div className="flex justify-between border-t border-current/30 pt-1 text-base">
                      <dt className="font-bold">Total</dt><dd className="font-display text-xl font-bold">{view.score.total}</dd>
                    </div>
                  </dl>
                  <p className="mt-1 text-xs opacity-75">
                    {view.score.total > 10 ? "Outstanding fieldwork. The mission map awaits." : view.score.total > 5 ? "Really good. Clean tradecraft." : "A win is a win. The assassins never saw you."}
                  </p>
                </div>
              )}
              {view.phase === "won" && !view.score && (
                <p className="mb-3 text-sm">Mission complete. Scoring is defined for the standard Prague 9-9 game, so there is no debrief score for this one.</p>
              )}
              <MissionPicker id="rematch-mission" value={rematchMission} onChange={setRematchMission} label="Rematch mission" />
              <button type="button" disabled={props.busy} onClick={() => props.onRematch(rematchMission)}
                className="btn-ink mt-3 w-full rounded-lg px-4 py-3 text-base font-bold">
                Rematch, fresh board
              </button>
              <p className="mt-2 text-center text-xs opacity-75">
                {mode === "online" ? "Same room, same partner, new words and a new key." : "Same agents, new words and a new key."}
              </p>
            </div>
          )}

          </div>
        </section>

        {/* Side panel: actions, key, log */}
        <aside className="space-y-3" aria-label="Turn actions">
          {!over && !hideKeyPanel && (
            <div className="paper rounded-lg p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 font-display text-base font-bold">
                  <KeyIcon /> Your key
                </span>
                <button type="button" aria-pressed={keyVisible}
                  className={`${keyVisible ? "btn-ink" : "btn-paper"} inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-bold`}
                  onClick={() => { setKeyVisible((v) => !v); sfx.paper(); }}>
                  <EyeIcon off={!keyVisible} /> {keyVisible ? "Showing" : "Hidden"}
                </button>
              </div>
              {keyVisible ? (
                <>
                  <ul className="mt-2 space-y-1 text-sm">
                    <li className="flex items-center gap-2"><span style={{ color: "var(--agent-deep)" }}><CheckIcon /></span> Green outline: your agents, clue your partner toward these</li>
                    <li className="flex items-center gap-2"><SkullIcon size={15} /> Black: assassins, steer every clue away</li>
                    <li className="flex items-center gap-2"><span style={{ color: "var(--tan-mark)" }}><PersonIcon /></span> Tan: bystanders, they end turns</li>
                  </ul>
                  {iAmGuessing && (
                    <p role="alert" className="mt-2 rounded-md px-2.5 py-1.5 text-sm font-semibold" style={{ background: "rgba(179,53,43,0.14)", color: "#7c241c" }}>
                      Careful: you are guessing now, judged by {names[other(viewer)]}'s key, not yours. A word that is black for you might be exactly the agent you need.
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-1.5 text-sm opacity-80">
                  {iAmGuessing
                    ? "Hidden while you guess, as it should be. Your partner's key decides."
                    : "Peek when you need to plan a clue. Nobody else can see this side."}
                </p>
              )}
            </div>
          )}

          <div className={`paper rounded-lg p-4 ${showHistory ? "" : "hidden lg:block"}`}>
              <p className="mb-2 font-display text-base font-bold">Transmission log</p>
              <HistoryPanel view={view} names={names} />
          </div>

          <div className="flex flex-wrap gap-2 px-1">
            {!over && (
              <button type="button" disabled={props.busy}
                className="btn-paper rounded-md px-3 py-1.5 text-xs font-bold"
                onClick={() => {
                  if (confirmLeave) props.onRematch(missionFromView(view));
                  else setConfirmLeave(true);
                }}>
                {confirmLeave ? "Sure? New board, same room" : "New game"}
              </button>
            )}
            <button type="button" className="btn-paper rounded-md px-3 py-1.5 text-xs font-bold" onClick={props.onLeave}>
              {mode === "online" ? "Leave room" : "Back to cover"}
            </button>
            {mode === "online" && props.onAbandon && (
              <button type="button" disabled={props.busy}
                className={`${confirmAbandon ? "btn-danger" : "btn-paper"} rounded-md px-3 py-1.5 text-xs font-bold`}
                onClick={() => {
                  if (confirmAbandon) props.onAbandon?.();
                  else setConfirmAbandon(true);
                }}>
                {confirmAbandon ? "Really abandon for both?" : "Abandon room"}
              </button>
            )}
          </div>
        </aside>
      </div>

    </div>
  );
}

function ClueForm({ view, busy, onClue }: { view: PublicView; busy: boolean; onClue: (clue: string, n: number) => void }) {
  const [clue, setClue] = useState("");
  const [number, setNumber] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const check = validateClue(view.words, view.cells, clue, number);
    if (!check.ok) {
      setError(check.error);
      sfx.stampTan();
      return;
    }
    setError(null);
    onClue(check.clue, number);
    setClue("");
  };
  return (
    <form
      className="paper rounded-lg p-4"
      onSubmit={(e) => { e.preventDefault(); submit(); }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-44 flex-1">
          <label htmlFor="clue-word" className="font-display text-base font-bold">Transmit a clue</label>
          <input
            id="clue-word"
            maxLength={30} required
            value={clue}
            onChange={(e) => { setClue(e.target.value); setError(null); }}
            placeholder="One word, e.g. river"
            autoComplete="off"
            autoCapitalize="none"
            className="field font-display mt-1.5 w-full px-3 py-2 text-2xl font-semibold uppercase"
          />
        </div>
        <fieldset>
          <legend className="text-sm font-semibold">Points to</legend>
          <div className="mt-1.5 flex flex-wrap gap-1" role="radiogroup" aria-label="Clue number">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={number === n}
                aria-label={n === 0 ? "Zero, a warning clue" : `${n}`}
                onClick={() => { setNumber(n); sfx.tick(); }}
                className={`tabular rounded-md px-2.5 py-1.5 text-base font-bold ${number === n ? "btn-ink" : "btn-paper"}`}>
                {n}
              </button>
            ))}
          </div>
        </fieldset>
        <button type="submit" disabled={busy} className="btn-ink rounded-lg px-6 py-3 text-base font-bold">
          Send clue
        </button>
      </div>
      {number === 0 && <p className="mt-2 text-xs opacity-80">Zero warns your partner away from a word. They still must guess something.</p>}
      {error && <p role="alert" className="mt-2 rounded-md px-2.5 py-1.5 text-sm font-semibold" style={{ background: "rgba(179,53,43,0.14)", color: "#7c241c" }}>{error}</p>}
      <p className="mt-2 text-xs opacity-75">One word only, and it cannot echo a visible board word.</p>
    </form>
  );
}

/* ---------------- Privacy gate for pass and play ----------------------- */

function PrivacyGate({ name, message, onReady }: { name: string; message: string; onReady: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center px-4 py-14 text-center">
      <SealIcon size={76} className="seal-in opacity-85" />
      <p className="mt-5 text-sm font-semibold opacity-80">Eyes only</p>
      <h2 className="mt-1 font-display text-4xl font-bold leading-none sm:text-5xl">Pass the device to {name}</h2>
      <p className="mt-3 max-w-md text-base opacity-90">{message}</p>
      <p className="mt-2 text-sm opacity-70">
        The board stays covered until {name} taps below. No peeking at the other key.
      </p>
      <button type="button" onClick={() => { sfx.paper(); onReady(); }}
        className="btn-paper mt-7 rounded-lg px-6 py-3.5 text-lg font-bold">
        I am {name}, show my side
      </button>
    </div>
  );
}

/* ---------------- App root (static build) ------------------------------ */
/* Pass and play runs locally. Online rooms use PeerJS WebRTC: the host
   creates a room code and is authoritative, the partner joins with the
   code and only ever receives their own key plus public state. There is
   no server; the public PeerJS broker only introduces the two browsers. */

declare const Peer: any;

const PEER_PREFIX = "codenames-duet-room-";
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newRoomCode(): string {
  let code = "";
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return code;
}

interface OnlineSession {
  role: "host" | "guest";
  code: string;
  side: Side;
  nameA: string;
  nameB: string | null;
  partnerJoined: boolean;
  partnerOnline: boolean;
  view: PublicView | null;
  status: string;
}

type WireMessage =
  | { type: "join"; name: string }
  | { type: "state"; nameA: string; nameB: string | null; view: PublicView }
  | { type: "action"; action: string; clue?: string; number?: number; index?: number; mission?: MissionChoice }
  | { type: "error"; message: string }
  | { type: "abandoned" }
  | { type: "leave" };

export function App() {
  const [muted, setMuted] = useState(() => {
    try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; }
  });
  const [volume, setVolume] = useState(() => {
    try { const v = Number(localStorage.getItem(VOLUME_KEY)); return v > 0 && v <= 1 ? v : 0.9; } catch { return 0.9; }
  });
  useEffect(() => {
    soundVolume = volume;
    try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch { /* ignore */ }
  }, [volume]);
  useEffect(() => {
    soundMuted = muted;
    try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch { /* ignore */ }
  }, [muted]);
  const toggleMute = useCallback(() => {
    setMuted((m) => {
      if (m) window.setTimeout(() => sfx.tick(), 30);
      return !m;
    });
  }, []);

  const [screen, setScreen] = useState<"home" | "online" | "pass">("home");
  const [stats, setStats] = useState<Stats>(() => loadStats());
  const [actionError, setActionError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [online, setOnline] = useState<OnlineSession | null>(null);
  const [onlineBusy, setOnlineBusy] = useState(false);

  const peerRef = useRef<any>(null);
  const connRef = useRef<any>(null);
  const hostStateRef = useRef<GameState | null>(null);
  const onlineRef = useRef<OnlineSession | null>(null);
  onlineRef.current = online;

  const prevViewRef = useRef<PublicView | null>(null);
  const playForViewChange = useCallback((next: PublicView | null) => {
    const prev = prevViewRef.current;
    prevViewRef.current = next;
    if (!next || !prev || prev.gameId !== next.gameId) return;
    const prevGuesses = prev.history.reduce((n, t) => n + t.guesses.length, 0);
    const nextGuesses = next.history.reduce((n, t) => n + t.guesses.length, 0);
    if (next.phase === "won" && prev.phase !== "won") { sfx.win(); return; }
    if (next.phase === "lost" && prev.phase !== "lost") {
      if (next.lossReason === "assassin") sfx.assassin(); else sfx.loss();
      return;
    }
    if (next.phase === "suddenDeath" && prev.phase !== "suddenDeath") { sfx.suddenDeath(); return; }
    if (nextGuesses > prevGuesses) {
      const last = [...next.history].reverse().flatMap((t) => t.guesses).at(-1);
      if (last?.result === "green") sfx.stampGood();
      else if (last?.result === "tan") sfx.stampTan();
      else if (last?.result === "black") sfx.assassin();
      return;
    }
    if (next.penaltyTokens > prev.penaltyTokens) sfx.stampTan();
    else if (next.phase === "guess" && prev.phase === "clue") sfx.clue();
    else if (next.phase === "clue" && prev.phase !== "clue") sfx.turn();
    else if (next.tokensLeft < prev.tokensLeft) sfx.token();
  }, []);

  const recordIfOver = useCallback((mode: string, view: PublicView | null) => {
    if (!view || (view.phase !== "won" && view.phase !== "lost")) return;
    setStats(recordResult(`${mode}-${view.gameId}`, view.phase === "won", view.score?.total ?? null));
  }, []);
  useEffect(() => {
    if (screen === "online") recordIfOver("online", online?.view ?? null);
  }, [screen, online?.view, recordIfOver]);

  /* ----- Online: host authoritative over PeerJS ----- */

  const broadcastHostState = useCallback(() => {
    const state = hostStateRef.current;
    const session = onlineRef.current;
    if (!state || !session) return;
    const hostView = publicView(state, "A");
    playForViewChange(hostView);
    setOnline((prev) => (prev ? { ...prev, view: hostView, nameB: session.nameB } : prev));
    const conn = connRef.current;
    if (conn && conn.open) {
      const msg: WireMessage = {
        type: "state",
        nameA: session.nameA,
        nameB: session.nameB,
        view: publicView(state, "B"),
      };
      conn.send(msg);
    }
  }, [playForViewChange]);

  const applyHostAction = useCallback((side: Side, msg: Extract<WireMessage, { type: "action" }>): string | null => {
    const state = hostStateRef.current;
    if (!state) return "The room is not ready yet.";
    let move: { ok: boolean; state?: GameState; error?: string };
    switch (msg.action) {
      case "chooseFirst":
        if (!onlineRef.current?.partnerJoined) return "Wait for your partner to join first.";
        move = applyChooseFirst(state, side);
        break;
      case "clue":
        move = applyClue(state, side, msg.clue ?? "", msg.number ?? 0);
        break;
      case "guess":
        move = applyGuess(state, side, msg.index ?? -1);
        break;
      case "endTurn":
        move = applyEndTurn(state, side);
        break;
      case "penalty":
        move = applyInvalidCluePenalty(state, side);
        break;
      case "rematch": {
        const mission = msg.mission ?? missionFromView(publicView(state, side));
        hostStateRef.current = createGame(mission.tokens, state.words, Math.random, {
          acceptableMistakes: mission.mistakes,
          missionName: mission.name,
        });
        prevViewRef.current = null;
        sfx.deal();
        broadcastHostState();
        return null;
      }
      default:
        return "Unknown move.";
    }
    if (!move.ok || !move.state) return move.error ?? "That move is not legal right now.";
    hostStateRef.current = move.state;
    broadcastHostState();
    return null;
  }, [broadcastHostState]);

  const teardownPeer = useCallback(() => {
    try { connRef.current?.close(); } catch { /* ignore */ }
    try { peerRef.current?.destroy(); } catch { /* ignore */ }
    connRef.current = null;
    peerRef.current = null;
    hostStateRef.current = null;
  }, []);

  const leaveOnline = useCallback((notify: boolean) => {
    const conn = connRef.current;
    if (notify && conn && conn.open) {
      try {
        conn.send(onlineRef.current?.role === "host" ? { type: "abandoned" } : { type: "leave" });
      } catch { /* ignore */ }
    }
    teardownPeer();
    setOnline(null);
    setScreen("home");
    setActionError(null);
    prevViewRef.current = null;
  }, [teardownPeer]);

  const brokerError = (err: any): string => {
    const type = err?.type ?? "";
    if (type === "peer-unavailable") return "No room with that code is online. Check the code, and make sure your partner has the room open.";
    if (type === "unavailable-id") return "That room code was just taken. Try creating the room again.";
    if (type === "network" || type === "server-error" || type === "socket-error" || type === "socket-closed") {
      return "Could not reach the PeerJS connection broker, so online rooms cannot start right now. Pass and play on one device still works.";
    }
    if (type === "browser-incompatible") return "This browser does not support WebRTC, so online rooms cannot run here. Pass and play still works.";
    return "The online connection failed. Check your connection and try again, or play pass and play on one device.";
  };

  const createOnlineRoom = useCallback((name: string, mission: MissionChoice, onError: (msg: string) => void) => {
    if (typeof Peer === "undefined") {
      onError("The online library did not load. Pass and play on one device still works.");
      return;
    }
    teardownPeer();
    setOnlineBusy(true);
    let attempts = 0;
    const attempt = () => {
      attempts += 1;
      const code = newRoomCode();
      const peer = new Peer(PEER_PREFIX + code, { debug: 0 });
      peerRef.current = peer;
      peer.on("open", () => {
        const state = createGame(mission.tokens, null, Math.random, {
          acceptableMistakes: mission.mistakes,
          missionName: mission.name,
        });
        hostStateRef.current = state;
        prevViewRef.current = null;
        setOnline({
          role: "host", code, side: "A", nameA: name, nameB: null,
          partnerJoined: false, partnerOnline: false,
          view: publicView(state, "A"),
          status: "Room open. Share the code with your partner and keep this tab open.",
        });
        setScreen("online");
        setOnlineBusy(false);
        sfx.deal();
      });
      peer.on("connection", (conn: any) => {
        conn.on("data", (raw: any) => {
          const msg = raw as WireMessage;
          if (msg.type === "join") {
            const session = onlineRef.current;
            const existing = connRef.current;
            const isRejoin = session?.partnerJoined && session.nameB === msg.name;
            if (existing && existing !== conn && existing.open && session?.partnerOnline && !isRejoin) {
              try { conn.send({ type: "error", message: "That room already has two players." }); } catch { /* ignore */ }
              setTimeout(() => { try { conn.close(); } catch { /* ignore */ } }, 300);
              return;
            }
            if (existing && existing !== conn) {
              try { existing.close(); } catch { /* ignore */ }
            }
            connRef.current = conn;
            setOnline((prev) => (prev ? { ...prev, nameB: msg.name, partnerJoined: true, partnerOnline: true, status: isRejoin ? `${msg.name} rejoined.` : `${msg.name} joined.` } : prev));
            window.setTimeout(broadcastHostState, 30);
          } else if (msg.type === "action") {
            if (connRef.current !== conn) return;
            const error = applyHostAction("B", msg);
            if (error && conn.open) conn.send({ type: "error", message: error });
          } else if (msg.type === "leave") {
            setOnline((prev) => (prev ? { ...prev, partnerOnline: false, status: "Your partner left the room. They can rejoin with the same code." } : prev));
          }
        });
        conn.on("close", () => {
          if (connRef.current === conn) {
            setOnline((prev) => (prev ? { ...prev, partnerOnline: false, status: "Your partner disconnected. They can rejoin with the same code while this tab stays open." } : prev));
          }
        });
        conn.on("error", () => undefined);
      });
      peer.on("disconnected", () => {
        setOnline((prev) => (prev ? { ...prev, status: "Connection to the broker dropped. Reconnecting." } : prev));
        try { peer.reconnect(); } catch { /* ignore */ }
      });
      peer.on("error", (err: any) => {
        if (err?.type === "unavailable-id" && attempts < 6 && !onlineRef.current) {
          try { peer.destroy(); } catch { /* ignore */ }
          attempt();
          return;
        }
        setOnlineBusy(false);
        if (!onlineRef.current) onError(brokerError(err));
        else setActionError(brokerError(err));
      });
    };
    attempt();
  }, [applyHostAction, broadcastHostState, teardownPeer]);

  const joinOnlineRoom = useCallback((codeRaw: string, name: string, onError: (msg: string) => void) => {
    if (typeof Peer === "undefined") {
      onError("The online library did not load. Pass and play on one device still works.");
      return;
    }
    const code = codeRaw.trim().toUpperCase();
    teardownPeer();
    setOnlineBusy(true);
    const peer = new Peer(undefined, { debug: 0 });
    peerRef.current = peer;
    let settled = false;
    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      setOnlineBusy(false);
      onError(msg);
      teardownPeer();
    };
    const timeout = window.setTimeout(() => {
      fail("No answer from that room. Check the code, and make sure your partner has the room open in their browser.");
    }, 20000);
    peer.on("open", () => {
      const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
      connRef.current = conn;
      conn.on("open", () => {
        conn.send({ type: "join", name });
      });
      conn.on("data", (raw: any) => {
        const msg = raw as WireMessage;
        if (msg.type === "state") {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            setOnlineBusy(false);
            prevViewRef.current = null;
            setScreen("online");
            sfx.deal();
            try { localStorage.setItem("codenames-duet-rejoin", JSON.stringify({ code, name })); } catch { /* ignore */ }
          }
          playForViewChange(msg.view);
          setOnline({
            role: "guest", code, side: "B", nameA: msg.nameA, nameB: msg.nameB ?? name,
            partnerJoined: true, partnerOnline: true, view: msg.view,
            status: "Connected to your partner.",
          });
          setActionError(null);
        } else if (msg.type === "error") {
          if (!settled) { window.clearTimeout(timeout); fail(msg.message); }
          else setActionError(msg.message);
        } else if (msg.type === "abandoned") {
          setOnline((prev) => (prev ? { ...prev, partnerOnline: false, status: "The host closed this room. Start a new room or play pass and play." } : prev));
        }
      });
      conn.on("close", () => {
        if (!settled) { window.clearTimeout(timeout); fail("The room closed before you could join."); return; }
        setOnline((prev) => (prev ? { ...prev, partnerOnline: false, status: "Disconnected from your partner. Use Rejoin to reconnect with the same code." } : prev));
      });
      conn.on("error", () => undefined);
    });
    peer.on("error", (err: any) => {
      window.clearTimeout(timeout);
      if (!settled) fail(brokerError(err));
      else setActionError(brokerError(err));
    });
  }, [playForViewChange, teardownPeer]);

  const onlineAction = useCallback((msg: Extract<WireMessage, { type: "action" }>) => {
    const session = onlineRef.current;
    if (!session) return;
    setActionError(null);
    if (session.role === "host") {
      const error = applyHostAction("A", msg);
      if (error) setActionError(error);
    } else {
      const conn = connRef.current;
      if (!conn || !conn.open) {
        setActionError("You are disconnected. Use Rejoin to reconnect, then try again.");
        return;
      }
      conn.send(msg);
    }
  }, [applyHostAction]);

  /* ----- Pass and play ----- */
  const [passNames, setPassNames] = useState<Record<Side, string>>({ A: "Player 1", B: "Player 2" });
  const [passGame, setPassGame] = useState<GameState | null>(null);
  const [passViewer, setPassViewer] = useState<Side>("A");
  const [gate, setGate] = useState<{ to: Side; message: string } | null>(null);
  const passView = useMemo(
    () => (passGame ? publicView(passGame, passViewer) : null),
    [passGame, passViewer],
  );
  useEffect(() => {
    if (screen === "pass") recordIfOver("pass", passView);
  }, [screen, passView, recordIfOver]);

  const passMove = useCallback(
    (next: GameState, gateTo: Side | null, gateMessage: string) => {
      playForViewChange(publicView(next, gateTo ?? passViewer));
      setPassGame(next);
      setActionError(null);
      if (gateTo && next.phase !== "won" && next.phase !== "lost") {
        setGate({ to: gateTo, message: gateMessage });
      } else {
        setGate(null);
      }
    },
    [passViewer, playForViewChange],
  );

  const startPass = useCallback((names: Record<Side, string>, mission: MissionChoice) => {
    const game = createGame(mission.tokens, null, Math.random, {
      acceptableMistakes: mission.mistakes,
      missionName: mission.name,
    });
    setPassNames(names);
    prevViewRef.current = null;
    setPassGame(game);
    setPassViewer("A");
    setGate(null);
    setScreen("pass");
    setActionError(null);
    sfx.deal();
  }, []);

  const passHandlers = {
    onChooseFirst: (side: Side) => {
      if (!passGame) return;
      const move = applyChooseFirst(passGame, side);
      if (!move.ok) { setActionError(move.error); return; }
      setPassViewer(side);
      passMove(move.state, side, `${passNames[side]} opens the channel. Your key is on the board, green agents and black assassins alike.`);
    },
    onClue: (clue: string, number: number) => {
      if (!passGame || !passGame.giver) return;
      const giver = passGame.giver;
      const move = applyClue(passGame, giver, clue, number);
      if (!move.ok) { setActionError(move.error); return; }
      const guesser = other(giver);
      setPassViewer(guesser);
      passMove(move.state, guesser, `${passNames[giver]} sent a clue: ${clue} : ${number}. Time to guess, judged by ${passNames[giver]}'s key.`);
    },
    onGuess: (index: number) => {
      if (!passGame) return;
      const before = passGame;
      const move = applyGuess(passGame, passViewer, index);
      if (!move.ok) { setActionError(move.error); return; }
      const next = move.state;
      if (next.phase === "clue" && next.giver && next.giver !== passViewer) {
        const giver = next.giver;
        setPassViewer(giver);
        passMove(next, giver, move.result === "tan"
          ? `A bystander. The turn ends and a token is spent. ${passNames[giver]} gives the next clue.`
          : `${passNames[giver]} gives the next clue.`);
      } else if (next.phase === "suddenDeath" && before.phase !== "suddenDeath") {
        passMove(next, null, "");
      } else {
        passMove(next, null, "");
      }
    },
    onEndTurn: () => {
      if (!passGame) return;
      const move = applyEndTurn(passGame, passViewer);
      if (!move.ok) { setActionError(move.error); return; }
      const next = move.state;
      if (next.phase === "clue" && next.giver && next.giver !== passViewer) {
        const giver = next.giver;
        setPassViewer(giver);
        passMove(next, giver, `Turn banked. ${passNames[giver]} gives the next clue.`);
      } else {
        passMove(next, null, "");
      }
    },
    onPenalty: () => {
      if (!passGame) return;
      const move = applyInvalidCluePenalty(passGame, passViewer);
      if (!move.ok) { setActionError(move.error); return; }
      passMove(move.state, null, "");
    },
    onRematch: (mission: MissionChoice) => {
      if (!passGame) return;
      const next = createGame(mission.tokens, passGame.words, Math.random, {
        acceptableMistakes: mission.mistakes,
        missionName: mission.name,
      });
      prevViewRef.current = null;
      setPassGame(next);
      setGate(null);
      setActionError(null);
      sfx.deal();
    },
    onSwitchGuesser: () => {
      const to = other(passViewer);
      setPassViewer(to);
      setGate({ to, message: `Sudden death. ${passNames[to]} guesses now, judged by ${passNames[other(to)]}'s key.` });
    },
  };

  return (
    <div className="desk min-h-screen">
      <main className="pt-safe">
        {screen === "home" && (
          <Home
            stats={stats}
            muted={muted}
            onlineBusy={onlineBusy}
            onToggleMute={toggleMute}
            onShowRules={() => setShowRules(true)}
            onShowTutorial={() => setShowTutorial(true)}
            onCreateOnline={createOnlineRoom}
            onJoinOnline={joinOnlineRoom}
            onPass={startPass}
          />
        )}

        {screen === "online" && online && online.view && (
          <>
            <div className="mx-auto w-full max-w-6xl px-3 pt-2 sm:px-5" role="status">
              <p className="text-sm opacity-90">{online.status}</p>
              {!online.partnerOnline && online.role === "guest" && (
                <button
                  type="button"
                  disabled={onlineBusy}
                  className="btn-paper mt-2 rounded-lg px-4 py-2 font-bold"
                  onClick={() => joinOnlineRoom(online.code, online.nameB ?? "Player 2", (msg) => setActionError(msg))}
                >
                  {onlineBusy ? "Rejoining..." : `Rejoin room ${online.code}`}
                </button>
              )}
            </div>
            <GameScreen
              view={online.view}
              viewer={online.side}
              names={{ A: online.nameA, B: online.nameB ?? "Partner" }}
              mode="online"
              code={online.code}
              partnerJoined={online.partnerJoined}
              partnerOnline={online.partnerOnline}
              busy={onlineBusy}
              error={actionError}
              muted={muted}
              onToggleMute={toggleMute}
              onChooseFirst={() => onlineAction({ type: "action", action: "chooseFirst" })}
              onClue={(clue, number) => onlineAction({ type: "action", action: "clue", clue, number })}
              onGuess={(index) => onlineAction({ type: "action", action: "guess", index })}
              onEndTurn={() => onlineAction({ type: "action", action: "endTurn" })}
              onPenalty={() => onlineAction({ type: "action", action: "penalty" })}
              onRematch={(mission) => onlineAction({ type: "action", action: "rematch", mission })}
              onShowRules={() => setShowRules(true)}
              onShowTutorial={() => setShowTutorial(true)}
              onLeave={() => leaveOnline(true)}
              onAbandon={() => leaveOnline(true)}
            />
          </>
        )}

        {screen === "pass" && passGame && passView && (
          gate ? (
            <PrivacyGate
              name={passNames[gate.to]}
              message={gate.message}
              onReady={() => { setPassViewer(gate.to); setGate(null); }}
            />
          ) : (
            <GameScreen
              view={passView}
              viewer={passViewer}
              names={passNames}
              mode="pass"
              busy={false}
              error={actionError}
              muted={muted}
              onToggleMute={toggleMute}
              onChooseFirst={passHandlers.onChooseFirst}
              onClue={passHandlers.onClue}
              onGuess={passHandlers.onGuess}
              onEndTurn={passHandlers.onEndTurn}
              onPenalty={passHandlers.onPenalty}
              onRematch={passHandlers.onRematch}
              onSwitchGuesser={passHandlers.onSwitchGuesser}
              onShowRules={() => setShowRules(true)}
              onShowTutorial={() => setShowTutorial(true)}
              onLeave={() => { setScreen("home"); setPassGame(null); setGate(null); }}
            />
          )
        )}
      </main>
      <footer className="px-4 pb-safe pt-2 text-center text-xs opacity-80">
        <label className="mb-1.5 flex items-center justify-center gap-2 font-semibold">
          <SoundIcon size={14} off={muted} /> Volume
          <input type="range" min={0} max={100} value={Math.round(volume * 100)} aria-label="Sound volume"
            className="w-28 accent-[#4caf7d]"
            onChange={(e) => { setVolume(Number(e.target.value) / 100); if (muted) setMuted(false); }}
            onPointerUp={() => sfx.paper()} />
          <span className="tabular w-9 text-left">{muted ? "off" : `${Math.round(volume * 100)}%`}</span>
        </label>
        Unofficial fan recreation for two players. Original CSS and SVG artwork. Sounds are CC0 recordings by Kenney and AntumDeluge, credited in the field manual.
      </footer>
      {showRules && (
        <RuleSheet
          onClose={() => setShowRules(false)}
          onOpenManual={() => { setShowRules(false); setShowHelp(true); }}
        />
      )}
      {showHelp && <HelpPanel onClose={() => setShowHelp(false)} />}
      {showTutorial && (
        <Tutorial
          onExit={() => setShowTutorial(false)}
          onStartPass={() => {
            setShowTutorial(false);
            startPass({ A: "Player 1", B: "Player 2" }, STANDARD_MISSION);
          }}
          onGoOnline={() => {
            setShowTutorial(false);
            setScreen(online ? "online" : "home");
          }}
        />
      )}
    </div>
  );
}

/* ---------------- Cover / setup (static build) ------------------------- */

function Home({
  stats, muted, onlineBusy, onToggleMute, onShowRules, onShowTutorial, onCreateOnline, onJoinOnline, onPass,
}: {
  stats: Stats;
  muted: boolean;
  onlineBusy: boolean;
  onToggleMute: () => void;
  onShowRules: () => void;
  onShowTutorial: () => void;
  onCreateOnline: (name: string, mission: MissionChoice, onError: (msg: string) => void) => void;
  onJoinOnline: (code: string, name: string, onError: (msg: string) => void) => void;
  onPass: (names: Record<Side, string>, mission: MissionChoice) => void;
}) {
  const [myName, setMyName] = useState(() => {
    try { return localStorage.getItem(NAME_KEY) ?? ""; } catch { return ""; }
  });
  const [joinCode, setJoinCode] = useState("");
  const [mission, setMission] = useState<MissionChoice>(STANDARD_MISSION);
  const [passA, setPassA] = useState("Player 1");
  const [passB, setPassB] = useState("Player 2");
  const [passMission, setPassMission] = useState<MissionChoice>(STANDARD_MISSION);
  const [error, setError] = useState<string | null>(null);
  const [rejoin] = useState<{ code: string; name: string } | null>(() => {
    try {
      const raw = localStorage.getItem("codenames-duet-rejoin");
      return raw ? (JSON.parse(raw) as { code: string; name: string }) : null;
    } catch { return null; }
  });

  const rememberName = (name: string) => {
    try { localStorage.setItem(NAME_KEY, name); } catch { /* ignore */ }
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-6 pt-6 sm:pt-10">
      <div className="relative mb-8 text-center">
        <SealIcon size={64} className="seal-in mx-auto opacity-90" />
        <h1 className="game-title mt-4 text-5xl sm:text-7xl">
          Codenames <span style={{ color: "#63c98b" }}>Duet</span>
        </h1>
        <p className="font-display mt-3 text-2xl font-semibold leading-tight sm:text-3xl">
          Fifteen agents. Nine turns. No mistakes.
        </p>
        <p className="mx-auto mt-3 max-w-xl text-base opacity-90">
          You and your partner each hold a different secret key to the same 25 words.
          Trade one-word clues, contact all 15 agents, and never, ever touch an assassin.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={onShowTutorial} className="btn-ink inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-bold">
            <SealIcon size={16} /> Tutorial, learn by playing
          </button>
          <button type="button" onClick={onShowRules} className="btn-paper inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-bold">
            <HelpIcon /> Rule sheet
          </button>
          <button type="button" aria-label={muted ? "Turn sound on" : "Mute sound"} onClick={onToggleMute}
            className="btn-paper inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-bold">
            <SoundIcon off={muted} /> {muted ? "Sound off" : "Sound on"}
          </button>
        </div>
        <ol className="mx-auto mt-5 grid max-w-2xl grid-cols-3 gap-2 text-left text-xs sm:text-sm" aria-label="How a mission runs">
          {["Open a room or sit together", "Trade one-word clues", "Find 15 agents, dodge assassins"].map((step, i) => (
            <li key={step} className="rounded-lg px-3 py-2" style={{ background: "rgba(236,228,203,0.08)", boxShadow: "inset 0 0 0 1px rgba(236,228,203,0.18)" }}>
              <span className="tabular font-display text-base font-bold" style={{ color: "#63c98b" }}>{i + 1}.</span>{" "}
              <span className="font-medium">{step}</span>
            </li>
          ))}
        </ol>
        {stats.games > 0 && (
          <p className="tabular mt-4 text-sm opacity-85" aria-label="Your record on this device">
            Record on this device: <strong>{stats.wins} wins</strong> in {stats.games} missions
            {stats.best !== null ? <> · best score <strong>{stats.best}</strong></> : null}
            {stats.streak > 1 ? <> · streak <strong>{stats.streak}</strong></> : null}
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="paper mx-auto mb-4 max-w-xl rounded-lg px-4 py-2.5 text-center text-sm font-semibold" style={{ color: "#7c241c" }}>
          {error}
        </p>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <section className="paper relative rounded-xl p-5 sm:p-6" aria-label="Online room">
          <span className="folder-tab absolute -top-3.5 left-5 h-4 w-32" style={{ background: "#c9b586" }} aria-hidden="true" />
          <h2 className="font-display text-3xl font-bold leading-none">Online room</h2>
          <p className="mt-1 text-sm opacity-80">Two devices, two keys, direct browser-to-browser. One of you opens a room and shares the code.</p>
          <label htmlFor="my-name" className="mt-4 block text-sm font-semibold">Your codename</label>
          <input id="my-name" maxLength={24} value={myName}
            onChange={(e) => setMyName(e.target.value)} placeholder="Player 1"
            autoComplete="off" className="field mt-1 w-full px-3 py-2.5 font-semibold" />
          <div className="mt-4">
            <MissionPicker id="online-mission" value={mission} onChange={setMission} label="Mission" />
          </div>
          <button type="button" disabled={onlineBusy}
            onClick={() => { setError(null); rememberName(myName.trim() || "Player 1"); onCreateOnline(myName.trim() || "Player 1", mission, setError); }}
            className="btn-ink mt-4 w-full rounded-lg px-4 py-3 text-base font-bold">
            {onlineBusy ? "Opening room..." : "Create a room"}
          </button>
          <div className="my-4 flex items-center gap-3 text-xs font-bold opacity-60" aria-hidden="true">
            <span className="h-px flex-1 bg-current" /> or join your partner <span className="h-px flex-1 bg-current" />
          </div>
          <label htmlFor="join-code" className="block text-sm font-semibold">Room code</label>
          <div className="mt-1 flex gap-2">
            <input id="join-code" maxLength={8} value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="ABC12"
              autoComplete="off" autoCapitalize="characters"
              className="field font-type w-full px-3 py-2.5 text-lg font-bold tracking-[0.12em]" />
            <button type="button" disabled={onlineBusy || joinCode.trim().length < 4}
              onClick={() => { setError(null); rememberName(myName.trim() || "Player 2"); onJoinOnline(joinCode, myName.trim() || "Player 2", setError); }}
              className="btn-ink shrink-0 rounded-lg px-5 py-2.5 font-bold">
              {onlineBusy ? "Joining..." : "Join"}
            </button>
          </div>
          {rejoin && (
            <button type="button" disabled={onlineBusy}
              className="btn-paper mt-3 w-full rounded-lg px-4 py-2.5 font-bold"
              onClick={() => { setError(null); onJoinOnline(rejoin.code, rejoin.name, setError); }}>
              Rejoin room {rejoin.code} as {rejoin.name}
            </button>
          )}
          <p className="mt-2 text-xs opacity-70">
            The host browser holds the game, so the host keeps this tab open. Your partner only ever
            receives their own key. If the connection broker is unreachable, pass and play still works.
          </p>
        </section>

        <section className="paper relative rounded-xl p-5 sm:p-6" aria-label="Pass and play">
          <span className="folder-tab absolute -top-3.5 left-5 h-4 w-32" style={{ background: "#b7a678" }} aria-hidden="true" />
          <h2 className="font-display text-3xl font-bold leading-none">Pass and play</h2>
          <p className="mt-1 text-sm opacity-80">One device, handed back and forth. A covered screen guards each handoff.</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pass-a" className="block text-sm font-semibold">First agent</label>
              <input id="pass-a" value={passA} maxLength={24} onChange={(e) => setPassA(e.target.value)}
                className="field mt-1 w-full px-3 py-2.5 font-semibold" autoComplete="off" />
            </div>
            <div>
              <label htmlFor="pass-b" className="block text-sm font-semibold">Second agent</label>
              <input id="pass-b" value={passB} maxLength={24} onChange={(e) => setPassB(e.target.value)}
                className="field mt-1 w-full px-3 py-2.5 font-semibold" autoComplete="off" />
            </div>
          </div>
          <div className="mt-4">
            <MissionPicker id="pass-mission" value={passMission} onChange={setPassMission} label="Mission" />
          </div>
          <button type="button"
            onClick={() => onPass({ A: passA.trim() || "Player 1", B: passB.trim() || "Player 2" }, passMission)}
            className="btn-ink mt-4 w-full rounded-lg px-4 py-3 text-base font-bold">
            Start mission
          </button>
          <p className="mt-2 text-xs opacity-70">You will pick who gives the first clue once the board is dealt.</p>
        </section>
      </div>
    </div>
  );
}
