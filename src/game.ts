// Codenames Duet rules engine. Pure TypeScript with no server imports so the
// same engine drives the authoritative online rooms (server) and pass and
// play on one device (client). The client imports this file directly.
//
// Key card joint distribution (official Duet key cards):
//   3 green/green, 5 green-A/tan-B, 5 tan-A/green-B,
//   1 green-A/black-B, 1 black-A/green-B, 1 black/black,
//   1 black-A/tan-B, 1 tan-A/black-B, 7 tan/tan.
// Each side sees 9 green, 3 black, 13 tan. Distinct agents total 15.

export type Side = "A" | "B";
export type KeyKind = "green" | "black" | "tan";
export type Phase = "chooseFirst" | "clue" | "guess" | "suddenDeath" | "won" | "lost";
export type GuessResult = "green" | "tan" | "black";

export interface CellState {
  found: boolean;
  /** Sides whose clue led to a bystander mark on this word. Two marks = dead. */
  bystanderFrom: Side[];
}

export interface GuessRecord {
  index: number;
  word: string;
  result: GuessResult;
  guesser: Side;
}

export interface TurnRecord {
  giver: Side | null;
  clue: string | null;
  number: number | null;
  suddenDeath: boolean;
  guesses: GuessRecord[];
  endedBy: "voluntary" | "bystander" | "win" | "assassin" | "suddenDeath" | "tokens" | null;
  /** Invalid-clue penalty token discarded this turn (rulebook p.10). */
  penalty?: boolean;
}

export interface GameState {
  id: string;
  words: string[];
  keyA: KeyKind[];
  keyB: KeyKind[];
  cells: CellState[];
  phase: Phase;
  giver: Side | null;
  clue: string | null;
  clueNumber: number | null;
  guessesThisTurn: number;
  correctThisTurn: number;
  tokensTotal: number;
  tokensLeft: number;
  /** Mission-map parameters: name (null = standard/easier), acceptable
      mistakes = bystander-side-up tokens at setup. Standard game is 9-9. */
  missionName: string | null;
  acceptableMistakes: number;
  /** Time bank composition by token side (rulebook p.9). tokensLeft is
      always bankBystander + bankCheckmark. */
  bankBystander: number;
  bankCheckmark: number;
  /** Checkmark tokens taken by guessers who stopped after a correct guess. */
  checkmarkTaken: number;
  /** Tokens discarded for invalid clues. */
  penaltyTokens: number;
  penaltyThisTurn: boolean;
  voluntaryStops: number;
  suddenDeathUsed: boolean;
  lossReason: "assassin" | "suddenDeath" | "tokens" | null;
  history: TurnRecord[];
  /** Sides whose 9 greens are all covered. Announced per the rules. */
  completeSides: Side[];
}

export interface ScoreBreakdown {
  unusedTokens: number;
  unusedPoints: number;
  voluntaryPoints: number;
  suddenDeathPenalty: number;
  total: number;
}

/** What one player may see. Never contains the partner key during play. */
export interface PublicView {
  gameId: string;
  words: string[];
  cells: CellState[];
  ownKey: KeyKind[];
  phase: Phase;
  giver: Side | null;
  clue: string | null;
  clueNumber: number | null;
  guessesThisTurn: number;
  correctThisTurn: number;
  tokensTotal: number;
  tokensLeft: number;
  missionName: string | null;
  acceptableMistakes: number;
  bankBystander: number;
  bankCheckmark: number;
  checkmarkTaken: number;
  penaltyTokens: number;
  penaltyThisTurn: boolean;
  agentsFound: number;
  ownRemaining: number;
  completeSides: Side[];
  history: TurnRecord[];
  voluntaryStops: number;
  suddenDeathUsed: boolean;
  lossReason: "assassin" | "suddenDeath" | "tokens" | null;
  score: ScoreBreakdown | null;
  reveal: { keyA: KeyKind[]; keyB: KeyKind[] } | null;
}

export function other(side: Side): Side {
  return side === "A" ? "B" : "A";
}

export function keyFor(state: GameState, side: Side): KeyKind[] {
  return side === "A" ? state.keyA : state.keyB;
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = arr[i];
    const b = arr[j];
    if (a !== undefined && b !== undefined) {
      arr[i] = b;
      arr[j] = a;
    }
  }
  return arr;
}

const KEY_PAIRS: Array<[KeyKind, KeyKind]> = [
  ["green", "green"], ["green", "green"], ["green", "green"],
  ["green", "tan"], ["green", "tan"], ["green", "tan"], ["green", "tan"], ["green", "tan"],
  ["tan", "green"], ["tan", "green"], ["tan", "green"], ["tan", "green"], ["tan", "green"],
  ["green", "black"],
  ["black", "green"],
  ["black", "black"],
  ["black", "tan"],
  ["tan", "black"],
  ["tan", "tan"], ["tan", "tan"], ["tan", "tan"], ["tan", "tan"],
  ["tan", "tan"], ["tan", "tan"], ["tan", "tan"],
];

/** Mission-map presets from the official rulebook (p.9 map inset):
    total turns - acceptable mistakes. Prague 9-9 is the standard game. */
export interface MissionPreset { name: string; tokens: number; mistakes: number }
export const MISSION_PRESETS: MissionPreset[] = [
  { name: "Prague", tokens: 9, mistakes: 9 },
  { name: "Berlin", tokens: 11, mistakes: 2 },
  { name: "Moscow", tokens: 8, mistakes: 8 },
  { name: "Cairo", tokens: 9, mistakes: 5 },
  { name: "London", tokens: 10, mistakes: 2 },
  { name: "Paris", tokens: 11, mistakes: 0 },
  { name: "Monte Carlo", tokens: 9, mistakes: 0 },
  { name: "Madrid", tokens: 10, mistakes: 0 },
  { name: "Vatican City", tokens: 8, mistakes: 0 },
  { name: "Casablanca", tokens: 9, mistakes: 3 },
  { name: "Baghdad", tokens: 8, mistakes: 5 },
  { name: "Dubai", tokens: 7, mistakes: 5 },
  { name: "Mumbai", tokens: 6, mistakes: 5 },
  { name: "Bangkok", tokens: 7, mistakes: 7 },
  { name: "Singapore", tokens: 6, mistakes: 6 },
  { name: "Hong Kong", tokens: 6, mistakes: 4 },
  { name: "Shanghai", tokens: 7, mistakes: 4 },
  { name: "Tokyo", tokens: 8, mistakes: 1 },
  { name: "Yakutsk", tokens: 8, mistakes: 4 },
  { name: "Sydney", tokens: 9, mistakes: 1 },
  { name: "Cape Town", tokens: 10, mistakes: 1 },
  { name: "Rio de Janeiro", tokens: 7, mistakes: 3 },
];

export interface CreateOptions {
  acceptableMistakes?: number;
  missionName?: string | null;
}

/** Fill fields added after launch so stored online rooms keep working. */
export function normalizeState(state: GameState): GameState {
  const s = state as GameState & Partial<GameState>;
  if (s.bankBystander === undefined || s.bankCheckmark === undefined) {
    s.bankBystander = s.tokensLeft;
    s.bankCheckmark = 0;
  }
  if (s.acceptableMistakes === undefined) s.acceptableMistakes = s.tokensTotal;
  if (s.missionName === undefined) s.missionName = null;
  if (s.checkmarkTaken === undefined) s.checkmarkTaken = s.voluntaryStops ?? 0;
  if (s.penaltyTokens === undefined) s.penaltyTokens = 0;
  if (s.penaltyThisTurn === undefined) s.penaltyThisTurn = false;
  s.tokensLeft = s.bankBystander + s.bankCheckmark;
  return s as GameState;
}

export function createGame(
  tokensTotal: number,
  avoidWords: string[] | null = null,
  rng: () => number = Math.random,
  opts: CreateOptions = {},
): GameState {
  const mistakes = Math.max(0, Math.min(tokensTotal, opts.acceptableMistakes ?? tokensTotal));
  const avoidSet = avoidWords ? [...avoidWords].sort().join("|") : null;
  let words: string[] = [];
  for (let attempt = 0; attempt < 50; attempt++) {
    words = shuffle(WORD_POOL, rng).slice(0, 25);
    if (!avoidSet || [...words].sort().join("|") !== avoidSet) break;
  }
  const pairs = shuffle(KEY_PAIRS, rng);
  return {
    id: `${Date.now().toString(36)}-${Math.floor(rng() * 1e9).toString(36)}`,
    words,
    keyA: pairs.map((p) => p[0]),
    keyB: pairs.map((p) => p[1]),
    cells: words.map(() => ({ found: false, bystanderFrom: [] })),
    phase: "chooseFirst",
    giver: null,
    clue: null,
    clueNumber: null,
    guessesThisTurn: 0,
    correctThisTurn: 0,
    tokensTotal,
    tokensLeft: tokensTotal,
    missionName: opts.missionName ?? null,
    acceptableMistakes: mistakes,
    bankBystander: mistakes,
    bankCheckmark: tokensTotal - mistakes,
    checkmarkTaken: 0,
    penaltyTokens: 0,
    penaltyThisTurn: false,
    voluntaryStops: 0,
    suddenDeathUsed: false,
    lossReason: null,
    history: [],
    completeSides: [],
  };
}

export function agentsFound(state: GameState): number {
  return state.cells.filter((c) => c.found).length;
}

export function sideComplete(state: GameState, side: Side): boolean {
  const key = keyFor(state, side);
  return key.every((kind, i) => kind !== "green" || (state.cells[i]?.found ?? false));
}

function refreshCompleteSides(state: GameState): void {
  for (const side of ["A", "B"] as Side[]) {
    if (sideComplete(state, side) && !state.completeSides.includes(side)) {
      state.completeSides.push(side);
    }
  }
}

export function isDead(cell: CellState): boolean {
  return cell.bystanderFrom.length >= 2;
}

function normalize(word: string): string {
  return word.toLowerCase().replace(/[^a-z]/g, "");
}

/**
 * Clue validation shared by client (inline errors) and server (authority).
 * Rulebook p.4 and p.10: the clue cannot be a visible board word, any form
 * of one (HIDE blocks hid, hidden, rawhide, but not hideous), or part of a
 * compound word on the table (EARTHQUAKE blocks earth, quake, earthy and
 * quaking, but not hearth or ear; RAINBOW blocks rain). A word is visible
 * until covered by an agent card or two bystander tokens. Meaning, letters
 * and position are for the players to judge; an invalid clue on those
 * grounds uses the manual penalty (applyInvalidCluePenalty).
 */
const CLUE_SUFFIXES = [
  "s", "es", "ed", "d", "ing", "er", "est", "ly", "y", "ness", "ful",
  "less", "able", "ible", "ment", "ments", "tion", "sion", "al", "ic",
  "ist", "ism", "ity", "en", "ies", "ied", "ier", "iest", "ily", "ally",
];
const COMPOUND_PARTS = new Set([
  "bow", "quake", "raw", "pan", "cake", "butter", "fly", "sun", "flower",
  "moon", "light", "house", "book", "ball", "man", "woman", "day", "night",
  "water", "fire", "snow", "rain", "earth", "sea", "air", "land", "wood",
  "stone", "gold", "silver", "black", "white", "red", "blue", "green",
  "head", "hand", "foot", "eye", "ear", "arm", "leg", "back", "side",
  "top", "bottom", "over", "under", "out", "in", "up", "down", "off",
  "work", "play", "game", "room", "door", "key", "lock", "ship", "boat",
  "car", "train", "plane", "bird", "fish", "cat", "dog", "horse", "bear",
  "wolf", "fox", "bee", "ant", "egg", "milk", "bread", "cheese", "apple",
  "berry", "melon", "lemon", "orange", "peach", "pear", "grape", "cherry",
  "star", "sky", "cloud", "storm", "wind", "ice", "sand", "rock", "tree",
  "leaf", "grass", "rose", "lily", "king", "queen", "prince", "knight",
  "witch", "ghost", "angel", "baby", "mother", "father", "sister",
  "brother", "friend", "doctor", "nurse", "teacher", "chef", "farmer",
  "soldier", "pirate", "wizard", "robot", "vampire", "saint", "poet",
  "dancer", "clown", "guard", "agent", "spy", "thief", "hunter", "sailor",
  "captain", "judge", "writer", "actor", "singer", "artist", "city",
  "village", "farm", "school", "market", "store", "hotel", "garden",
  "park", "zoo", "circus", "station", "office", "kitchen", "bedroom",
  "bathroom", "basement", "attic", "desk", "corner", "street", "square",
  "plaza", "dock", "pier", "tunnel", "dam", "love", "peace", "war",
  "dream", "secret", "magic", "luck", "fate", "time", "death", "life",
  "party", "music", "dance", "song", "story", "poem", "joke", "trick",
  "puzzle", "map", "power", "energy", "shadow", "silence", "noise",
  "speed", "victory", "honor", "glory", "freedom", "justice", "truth",
  "lie", "promise", "memory", "future", "history", "legend", "spring",
  "summer", "autumn", "winter", "morning", "evening", "midnight",
  "sunset", "sunrise", "holiday", "circle", "oval", "triangle", "money",
  "coin", "ticket", "letter", "package", "gift", "prize", "trophy",
  "medal", "flag", "sign", "signal", "alarm", "bell", "whistle",
  "anchor", "compass", "battery", "magnet", "prism", "lens", "gear",
  "lever", "coil", "valve", "piston", "rocket", "orbit", "comet",
  "meteor", "eclipse", "hide", "seek", "chase", "escape", "fight",
  "kiss", "hug", "wave", "smile", "whisper", "shout", "climb", "dig",
  "sail", "ride", "drive", "run", "jump", "swim", "sing", "laugh",
  "cry", "sleep", "wake", "eat", "drink", "read", "write", "draw",
  "paint", "build", "break", "catch", "throw", "kick", "push", "pull",
  "open", "close", "hot", "cold", "warm", "cool", "big", "small",
  "tall", "short", "long", "fast", "slow", "happy", "sad", "angry",
  "brave", "strong", "weak", "rich", "poor", "young", "ancient",
  "bright", "dark", "loud", "quiet", "sweet", "sour", "bitter", "soft",
  "hard", "rough", "smooth", "sharp", "heavy", "empty", "full", "wet",
  "dry", "clean", "dirty", "field", "ground", "hill", "mountain",
  "river", "lake", "ocean", "beach", "island", "desert", "valley",
  "cave", "cliff", "forest", "meadow", "pond", "stream", "harbor",
  "coast", "dune", "oasis", "canyon", "summit", "shore", "jungle",
  "glacier", "volcano", "crystal", "diamond",
]);

function stemVariants(word: string): Set<string> {
  const out = new Set<string>([word]);
  if (word.endsWith("e") && word.length > 2) out.add(word.slice(0, -1));
  for (const suf of CLUE_SUFFIXES) {
    if (word.length > suf.length + 1 && word.endsWith(suf)) {
      const stem = word.slice(0, -suf.length);
      out.add(stem);
      out.add(`${stem}e`);
      if (suf === "ies" || suf === "ied" || suf === "ier" || suf === "iest" || suf === "ily") {
        out.add(`${stem}y`);
      }
      // Undouble a final consonant: hidden -> hidd -> hid, running -> run.
      if (stem.length > 2 && stem.at(-1) === stem.at(-2)) out.add(stem.slice(0, -1));
    }
  }
  return out;
}

/** True when `part` sits at either end of `whole` with a real word or a
    derivational suffix as the remainder: rain|bow, raw|hide, earth|quake.
    hide|ous and h|earth do not count, per the rulebook examples. */
function isCompoundPart(part: string, whole: string): boolean {
  if (part.length < 3 || part === whole) return false;
  if (whole.startsWith(part)) {
    const rest = whole.slice(part.length);
    if (COMPOUND_PARTS.has(rest) || CLUE_SUFFIXES.includes(rest)) return true;
  }
  if (whole.endsWith(part)) {
    const rest = whole.slice(0, -part.length);
    if (COMPOUND_PARTS.has(rest)) return true;
  }
  return false;
}

function clueClashes(clueNorm: string, wordNorm: string): boolean {
  if (clueNorm === wordNorm) return true;
  const clueStems = stemVariants(clueNorm);
  const wordStems = stemVariants(wordNorm);
  for (const stem of clueStems) if (wordStems.has(stem)) return true;
  for (const stem of clueStems) if (isCompoundPart(stem, wordNorm)) return true;
  for (const stem of wordStems) if (isCompoundPart(stem, clueNorm)) return true;
  return false;
}

export function validateClue(
  words: string[],
  cells: CellState[],
  clueRaw: string,
  number: number,
): { ok: true; clue: string } | { ok: false; error: string } {
  const clue = clueRaw.trim();
  if (!clue) return { ok: false, error: "Give a one-word clue first." };
  if (/\s/.test(clue)) return { ok: false, error: "The clue must be a single word." };
  if (!/^[A-Za-z0-9][A-Za-z0-9'-]*$/.test(clue)) {
    return { ok: false, error: "One word: letters, numbers, hyphens and apostrophes only." };
  }
  if (!Number.isInteger(number) || number < 0 || number > 9) {
    return { ok: false, error: "Pick a number from 0 to 9." };
  }
  const clueNorm = normalize(clue);
  if (!clueNorm) return { ok: true, clue };
  for (let i = 0; i < words.length; i++) {
    const cell = cells[i];
    const word = words[i];
    if (!cell || !word || cell.found || isDead(cell)) continue;
    if (clueClashes(clueNorm, normalize(word))) {
      return {
        ok: false,
        error: `"${clue}" is a form or part of the visible word ${word}. Pick another clue.`,
      };
    }
  }
  return { ok: true, clue };
}

export type MoveResult =
  | { ok: true; state: GameState; result?: GuessResult }
  | { ok: false; error: string };

function clone(state: GameState): GameState {
  return normalizeState(JSON.parse(JSON.stringify(state)) as GameState);
}

export function applyChooseFirst(state: GameState, side: Side): MoveResult {
  if (state.phase !== "chooseFirst") return { ok: false, error: "The first clue is already decided." };
  const next = clone(state);
  next.giver = side;
  next.phase = "clue";
  return { ok: true, state: next };
}

export function applyClue(
  state: GameState,
  side: Side,
  clueRaw: string,
  number: number,
): MoveResult {
  if (state.phase !== "clue") return { ok: false, error: "It is not clue time right now." };
  if (state.giver !== side) return { ok: false, error: "Your partner gives this clue." };
  const check = validateClue(state.words, state.cells, clueRaw, number);
  if (!check.ok) return { ok: false, error: check.error };
  const next = clone(state);
  next.clue = check.clue;
  next.clueNumber = number;
  next.guessesThisTurn = 0;
  next.correctThisTurn = 0;
  next.penaltyThisTurn = false;
  next.phase = "guess";
  next.history.push({
    giver: side,
    clue: check.clue,
    number,
    suddenDeath: false,
    guesses: [],
    endedBy: null,
  });
  return { ok: true, state: next };
}

function closeTurnRecord(state: GameState, endedBy: TurnRecord["endedBy"]): void {
  const last = state.history[state.history.length - 1];
  if (last && last.endedBy === null) last.endedBy = endedBy;
}

/**
 * Pay the turn's timer token and move on (rulebook p.5 and p.9).
 * Voluntary stop: the guesser takes a checkmark-side-up token, or a
 * bystander-side-up one flipped checkmark up if none are left.
 * Bystander: the clue giver marks it with a bystander-side-up token; once
 * those run out the mistake costs two checkmark-side-up tokens, and with
 * only one checkmark token left the team loses immediately, no sudden
 * death. Using the last token (or last two) otherwise means sudden death.
 * An empty bank here only happens after an invalid-clue penalty discarded
 * the last token; the turn then ends into sudden death (p.10: the turn
 * ends in the usual way, which in most cases uses another token).
 */
function endTurn(state: GameState, endedBy: "voluntary" | "bystander"): void {
  if (endedBy === "voluntary") {
    if (state.bankCheckmark > 0) state.bankCheckmark -= 1;
    else if (state.bankBystander > 0) state.bankBystander -= 1;
    else {
      // Penalty already took the last token; no token to take.
      finishTurn(state, endedBy);
      return;
    }
    state.checkmarkTaken += 1;
    state.voluntaryStops = state.checkmarkTaken;
  } else {
    if (state.bankBystander > 0) {
      state.bankBystander -= 1;
    } else if (state.bankCheckmark >= 2) {
      state.bankCheckmark -= 2;
    } else if (state.bankCheckmark === 1) {
      state.bankCheckmark = 0;
      state.tokensLeft = 0;
      state.phase = "lost";
      state.lossReason = "tokens";
      state.clue = null;
      state.clueNumber = null;
      closeTurnRecord(state, "tokens");
      return;
    }
    // Bank already empty after a penalty: marker stands, sudden death next.
  }
  finishTurn(state, endedBy);
}

function finishTurn(state: GameState, endedBy: "voluntary" | "bystander"): void {
  closeTurnRecord(state, endedBy);
  state.tokensLeft = state.bankBystander + state.bankCheckmark;
  state.clue = null;
  state.clueNumber = null;
  state.guessesThisTurn = 0;
  state.correctThisTurn = 0;
  state.penaltyThisTurn = false;
  if (state.tokensLeft <= 0) {
    state.phase = "suddenDeath";
    state.suddenDeathUsed = true;
    state.giver = null;
    state.history.push({
      giver: null,
      clue: null,
      number: null,
      suddenDeath: true,
      guesses: [],
      endedBy: null,
    });
    return;
  }
  const current = state.giver ?? "A";
  let nextGiver = other(current);
  // If the next player's key is fully covered they cannot give clues, so the
  // same clue giver repeats (official "guessing the last word" rule).
  if (sideComplete(state, nextGiver) && !sideComplete(state, current)) {
    nextGiver = current;
  }
  state.giver = nextGiver;
  state.phase = "clue";
}

export function applyEndTurn(state: GameState, side: Side): MoveResult {
  if (state.phase !== "guess" || !state.giver) {
    return { ok: false, error: "There is no guessing turn to end." };
  }
  if (side === state.giver) return { ok: false, error: "Only the guesser can stop guessing." };
  if (state.correctThisTurn < 1) {
    return { ok: false, error: "Guess at least one agent correctly before stopping." };
  }
  const next = clone(state);
  endTurn(next, "voluntary");
  return { ok: true, state: next };
}

/**
 * Rulebook p.10 penalty for an invalid clue: discard one timer token from
 * the time bank, then the guesser guesses as though the clue were valid
 * (the turn still ends in the usual way). Software cannot judge meaning,
 * letters or position, so either player applies this manually by agreement.
 * The discarded token is bystander-side-up if one is available, matching
 * the standard bank where every token starts that way.
 */
export function applyInvalidCluePenalty(state: GameState, side: Side): MoveResult {
  void side;
  if (state.phase !== "guess" || !state.giver) {
    return { ok: false, error: "The penalty applies after a clue, while guessing." };
  }
  const next = clone(state);
  if (next.penaltyThisTurn) return { ok: false, error: "The penalty was already applied this turn." };
  if (next.bankBystander + next.bankCheckmark <= 0) {
    return { ok: false, error: "No timer tokens left in the bank to discard." };
  }
  if (next.bankBystander > 0) next.bankBystander -= 1;
  else next.bankCheckmark -= 1;
  next.penaltyTokens += 1;
  next.penaltyThisTurn = true;
  next.tokensLeft = next.bankBystander + next.bankCheckmark;
  const record = next.history[next.history.length - 1];
  if (record) record.penalty = true;
  return { ok: true, state: next };
}

export function applyGuess(state: GameState, guesser: Side, index: number): MoveResult {
  if (index < 0 || index >= 25) return { ok: false, error: "That word is not on the board." };
  const cell = state.cells[index];
  const word = state.words[index];
  if (!cell || !word) return { ok: false, error: "That word is not on the board." };
  if (cell.found) return { ok: false, error: `${word} is already a found agent.` };
  if (isDead(cell)) return { ok: false, error: `${word} is a known bystander from both sides.` };

  let judgingSide: Side;
  if (state.phase === "guess") {
    if (!state.giver) return { ok: false, error: "No clue has been given yet." };
    if (guesser === state.giver) return { ok: false, error: "The clue giver does not guess." };
    judgingSide = state.giver;
  } else if (state.phase === "suddenDeath") {
    judgingSide = other(guesser);
    if (sideComplete(state, judgingSide)) {
      return {
        ok: false,
        error: "All agents on your partner's key are found. Your partner does the guessing now.",
      };
    }
  } else {
    return { ok: false, error: "Guessing is not open right now." };
  }

  const next = clone(state);
  const nextCell = next.cells[index];
  if (!nextCell) return { ok: false, error: "That word is not on the board." };
  const result = keyFor(next, judgingSide)[index] ?? "tan";
  const record = next.history[next.history.length - 1];
  if (record) record.guesses.push({ index, word, result, guesser });
  next.guessesThisTurn += 1;

  if (result === "green") {
    nextCell.found = true;
    next.correctThisTurn += 1;
    refreshCompleteSides(next);
    if (agentsFound(next) >= 15) {
      next.phase = "won";
      closeTurnRecord(next, "win");
    }
    return { ok: true, state: next, result };
  }

  if (result === "tan" && !nextCell.bystanderFrom.includes(judgingSide)) {
    nextCell.bystanderFrom.push(judgingSide);
  }

  if (result === "black") {
    next.phase = "lost";
    next.lossReason = "assassin";
    closeTurnRecord(next, "assassin");
    return { ok: true, state: next, result };
  }

  // Bystander.
  if (next.phase === "suddenDeath") {
    next.phase = "lost";
    next.lossReason = "suddenDeath";
    closeTurnRecord(next, "suddenDeath");
    return { ok: true, state: next, result };
  }
  endTurn(next, "bystander");
  return { ok: true, state: next, result };
}

/** Scoring is defined for a standard 9-token mission only (rulebook p.8):
    3 per token left in the bank (the winning turn's token counts as used),
    1 per token taken for stopping after a correct guess, minus 1 if
    sudden death was needed. */
export function isStandardGame(state: GameState): boolean {
  return state.tokensTotal === 9 && state.acceptableMistakes === 9;
}

export function scoreFor(state: GameState): ScoreBreakdown {
  const bank = state.bankBystander + state.bankCheckmark;
  const unusedTokens = state.suddenDeathUsed ? 0 : Math.max(0, bank - 1);
  const unusedPoints = unusedTokens * 3;
  const voluntaryPoints = state.checkmarkTaken;
  const suddenDeathPenalty = state.suddenDeathUsed ? 1 : 0;
  return {
    unusedTokens,
    unusedPoints,
    voluntaryPoints,
    suddenDeathPenalty,
    total: unusedPoints + voluntaryPoints - suddenDeathPenalty,
  };
}

export function publicView(rawState: GameState, side: Side): PublicView {
  const state = normalizeState(rawState);
  const ownKey = keyFor(state, side);
  const ownRemaining = ownKey.filter(
    (kind, i) => kind === "green" && !(state.cells[i]?.found ?? false),
  ).length;
  const over = state.phase === "won" || state.phase === "lost";
  return {
    gameId: state.id,
    words: state.words,
    cells: state.cells,
    ownKey,
    phase: state.phase,
    giver: state.giver,
    clue: state.clue,
    clueNumber: state.clueNumber,
    guessesThisTurn: state.guessesThisTurn,
    correctThisTurn: state.correctThisTurn,
    tokensTotal: state.tokensTotal,
    tokensLeft: state.tokensLeft,
    missionName: state.missionName,
    acceptableMistakes: state.acceptableMistakes,
    bankBystander: state.bankBystander,
    bankCheckmark: state.bankCheckmark,
    checkmarkTaken: state.checkmarkTaken,
    penaltyTokens: state.penaltyTokens,
    penaltyThisTurn: state.penaltyThisTurn,
    agentsFound: agentsFound(state),
    ownRemaining,
    completeSides: state.completeSides,
    history: state.history,
    voluntaryStops: state.voluntaryStops,
    suddenDeathUsed: state.suddenDeathUsed,
    lossReason: state.lossReason,
    score: state.phase === "won" && isStandardGame(state) ? scoreFor(state) : null,
    reveal: over ? { keyA: state.keyA, keyB: state.keyB } : null,
  };
}

// Built-in word pool: common, clue-friendly English words, mostly nouns with
// some verbs and adjectives. Original list written for this recreation.
export const WORD_POOL: string[] = [
  // Animals
  "DOG", "CAT", "HORSE", "ELEPHANT", "TIGER", "LION", "BEAR", "WOLF", "FOX", "DEER",
  "RABBIT", "MOUSE", "SNAKE", "FROG", "SHARK", "WHALE", "OCTOPUS", "PENGUIN", "OWL", "EAGLE",
  "DUCK", "CHICKEN", "PIG", "COW", "SHEEP", "GOAT", "MONKEY", "GIRAFFE", "ZEBRA", "KANGAROO",
  "PANDA", "TURTLE", "BUTTERFLY", "BEE", "ANT", "SPIDER", "CRAB", "LOBSTER", "SNAIL", "BAT",
  "CAMEL", "DONKEY", "SEAL", "WALRUS", "MOOSE", "BUFFALO", "CHEETAH", "LEOPARD", "HIPPO", "RHINO",
  // Food and drink
  "APPLE", "BANANA", "ORANGE", "LEMON", "GRAPE", "PEACH", "PEAR", "MELON", "BERRY", "CHERRY",
  "PIZZA", "PASTA", "BREAD", "CHEESE", "BUTTER", "EGG", "BACON", "SAUSAGE", "SOUP", "SALAD",
  "CAKE", "COOKIE", "CANDY", "CHOCOLATE", "COFFEE", "TEA", "MILK", "JUICE", "BEER", "WINE",
  "HONEY", "SUGAR", "SALT", "PEPPER", "ONION", "GARLIC", "POTATO", "TOMATO", "CARROT", "CORN",
  "RICE", "PANCAKE", "WAFFLE", "MUFFIN", "PRETZEL", "POPCORN", "PEANUT", "ALMOND", "WALNUT", "MUSHROOM",
  // Objects
  "TABLE", "CHAIR", "BED", "LAMP", "DOOR", "WINDOW", "KEY", "LOCK", "CLOCK", "WATCH",
  "PHONE", "CAMERA", "COMPUTER", "BOOK", "PEN", "PENCIL", "PAPER", "SCISSORS", "KNIFE", "FORK",
  "SPOON", "PLATE", "CUP", "BOTTLE", "BOX", "BAG", "HAT", "SHOE", "COAT", "DRESS",
  "RING", "CROWN", "SWORD", "SHIELD", "ARROW", "BOW", "ROPE", "CHAIN", "WHEEL", "ENGINE",
  "BOAT", "TRAIN", "PLANE", "CAR", "BICYCLE", "BRIDGE", "TOWER", "CASTLE", "HOUSE", "TENT",
  "UMBRELLA", "MIRROR", "CANDLE", "BALLOON", "KITE", "GUITAR", "PIANO", "DRUM", "TRUMPET", "VIOLIN",
  "HAMMER", "NAIL", "SCREW", "LADDER", "BUCKET", "BROOM", "TOWEL", "SOAP", "BRUSH", "COMB",
  "GLASSES", "WALLET", "PURSE", "SUITCASE", "BACKPACK", "HELMET", "GLOVE", "SCARF", "BUTTON", "ZIPPER",
  // Nature
  "TREE", "FLOWER", "GRASS", "LEAF", "FOREST", "MOUNTAIN", "RIVER", "LAKE", "OCEAN", "BEACH",
  "ISLAND", "DESERT", "VALLEY", "CAVE", "CLIFF", "WATERFALL", "RAIN", "SNOW", "STORM", "THUNDER",
  "LIGHTNING", "RAINBOW", "SUN", "MOON", "STAR", "CLOUD", "SKY", "WIND", "FIRE", "ICE",
  "EARTH", "ROCK", "SAND", "GOLD", "SILVER", "DIAMOND", "CRYSTAL", "VOLCANO", "GLACIER", "JUNGLE",
  "MEADOW", "POND", "STREAM", "HARBOR", "COAST", "DUNE", "OASIS", "CANYON", "SUMMIT", "SHORE",
  // People and roles
  "DOCTOR", "NURSE", "TEACHER", "CHEF", "FARMER", "SOLDIER", "PIRATE", "WIZARD", "WITCH", "KING",
  "QUEEN", "PRINCE", "PRINCESS", "KNIGHT", "ROBOT", "GHOST", "VAMPIRE", "ANGEL", "BABY", "MOTHER",
  "FATHER", "SISTER", "BROTHER", "FRIEND", "ARTIST", "SINGER", "ACTOR", "WRITER", "JUDGE", "CAPTAIN",
  "SAILOR", "HUNTER", "THIEF", "SPY", "AGENT", "GUARD", "CLOWN", "DANCER", "POET", "SAINT",
  // Places
  "CITY", "VILLAGE", "FARM", "SCHOOL", "HOSPITAL", "LIBRARY", "MUSEUM", "THEATER", "MARKET", "STORE",
  "BAKERY", "HOTEL", "PRISON", "CHURCH", "TEMPLE", "PALACE", "GARDEN", "PARK", "ZOO", "CIRCUS",
  "AIRPORT", "STATION", "LIGHTHOUSE", "FACTORY", "OFFICE", "KITCHEN", "BATHROOM", "BEDROOM", "BASEMENT", "ATTIC",
  "DESK", "CORNER", "STREET", "AVENUE", "SQUARE", "PLAZA", "DOCK", "PIER", "TUNNEL", "DAM",
  // Concepts
  "LOVE", "PEACE", "WAR", "DREAM", "NIGHTMARE", "SECRET", "MYSTERY", "MAGIC", "LUCK", "FATE",
  "TIME", "DEATH", "LIFE", "WEDDING", "PARTY", "GAME", "MUSIC", "DANCE", "SONG", "STORY",
  "POEM", "JOKE", "TRICK", "PUZZLE", "RIDDLE", "MAP", "TREASURE", "JOURNEY", "ADVENTURE", "DANGER",
  "POWER", "ENERGY", "LIGHT", "SHADOW", "SILENCE", "NOISE", "SPEED", "VICTORY", "DEFEAT", "HONOR",
  "GLORY", "FREEDOM", "JUSTICE", "TRUTH", "LIE", "PROMISE", "MEMORY", "FUTURE", "HISTORY", "LEGEND",
  // Body
  "HEAD", "EYE", "EAR", "NOSE", "MOUTH", "TOOTH", "TONGUE", "HAND", "FINGER", "ARM",
  "LEG", "FOOT", "HEART", "BRAIN", "BONE", "BLOOD", "HAIR", "SKIN", "NECK", "SHOULDER",
  // Verbs
  "RUN", "JUMP", "SWIM", "FLY", "SING", "LAUGH", "CRY", "SLEEP", "WAKE", "EAT",
  "DRINK", "READ", "WRITE", "DRAW", "PAINT", "BUILD", "BREAK", "CATCH", "THROW", "KICK",
  "PUSH", "PULL", "OPEN", "CLOSE", "HIDE", "SEEK", "CHASE", "ESCAPE", "FIGHT", "KISS",
  "HUG", "WAVE", "SMILE", "WHISPER", "SHOUT", "CLIMB", "DIG", "SAIL", "RIDE", "DRIVE",
  // Adjectives
  "HOT", "COLD", "WARM", "COOL", "BIG", "SMALL", "TALL", "SHORT", "LONG", "FAST",
  "SLOW", "HAPPY", "SAD", "ANGRY", "BRAVE", "STRONG", "WEAK", "RICH", "POOR", "YOUNG",
  "ANCIENT", "BRIGHT", "DARK", "LOUD", "QUIET", "SWEET", "SOUR", "BITTER", "SOFT", "HARD",
  "ROUGH", "SMOOTH", "SHARP", "HEAVY", "EMPTY", "FULL", "WET", "DRY", "CLEAN", "DIRTY",
  // Seasons, time, colour, shape, sport, miscellany
  "SPRING", "SUMMER", "AUTUMN", "WINTER", "MORNING", "EVENING", "MIDNIGHT", "SUNSET", "SUNRISE", "HOLIDAY",
  "RED", "BLUE", "GREEN", "YELLOW", "PURPLE", "PINK", "BROWN", "BLACK", "WHITE", "GRAY",
  "CIRCLE", "OVAL", "TRIANGLE", "FOOTBALL", "TENNIS", "GOLF", "BOXING", "RACING", "SKATING", "SKIING",
  "SURFING", "FISHING", "HUNTING", "CAMPING", "HIKING", "MONEY", "COIN", "TICKET", "LETTER", "PACKAGE",
  "GIFT", "PRIZE", "TROPHY", "MEDAL", "FLAG", "SIGN", "SIGNAL", "ALARM", "BELL", "WHISTLE",
  "ANCHOR", "COMPASS", "TELESCOPE", "MICROSCOPE", "BATTERY", "MAGNET", "PRISM", "LENS", "GEAR", "LEVER",
  "PULLEY", "COIL", "VALVE", "PISTON", "ROCKET", "SATELLITE", "ORBIT", "COMET", "METEOR", "ECLIPSE",
];
