import { Snd } from './sound';

export interface ClubProfile {
  xp: number;
  gamesPlayed: number;
  gamesWon: number;
  streak: number;
  bestStreak: number;
  chessWins: number;
  dartsCheckouts: number;
  dartsBestAvg: number;
  poolWins: number;
  golfRounds: number;
  golfBestRel: number | null;
  /** niz, ki ga je prekinil zadnji poraz (za nakup »Reši niz zmag«) */
  lostStreak?: number;
  /** premagani rivali: id -> število zmag */
  beaten?: Record<string, number>;
  /** trik udarci: oznaka -> zvezdice (1 do 3) */
  tricks?: Record<string, number>;
  /** šahovski rejting iz partij brez pomoči */
  chessRating?: number;
  /** dnevna uganka: zadnji rešeni dan in dni zapored */
  dailyDay?: string;
  dailyRow?: number;
  /** partije dveh igralcev na eni napravi danes (dan, število) */
  localDay?: string;
  localN?: number;
  /** ključi za čarovniški šah: dan, koliko dnevnih je porabljenih, koliko je kupljenih */
  keysDay?: string;
  keysUsed?: number;
  keysExtra?: number;
}

export type Outcome = 'win' | 'loss' | 'draw';
/** Kaj je igralec dobil za partijo; pokaže se na koncu igre. */
export interface MatchReward {
  xp: number;
  mrx: number;
  streak: number;
  levelUp: boolean;
  firstWin: boolean;
}

export interface RewardEvent {
  id: number;
  xp: number;
  labelSl: string;
  labelEn: string;
  levelUp?: boolean;
}

const KEY = 'rakagame-club-profile-v2';

const DEFAULT_PROFILE: ClubProfile = {
  xp: 0,
  gamesPlayed: 0,
  gamesWon: 0,
  streak: 0,
  bestStreak: 0,
  chessWins: 0,
  dartsCheckouts: 0,
  dartsBestAvg: 0,
  poolWins: 0,
  golfRounds: 0,
  golfBestRel: null,
};

type Listener = (profile: ClubProfile, reward?: RewardEvent) => void;

class ClubProgress {
  private profile: ClubProfile = { ...DEFAULT_PROFILE };
  private listeners = new Set<Listener>();
  private eventSeq = 1;

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.profile = { ...DEFAULT_PROFILE, ...parsed };
      } else {
        this.profile = { ...DEFAULT_PROFILE };
      }
    } catch {
      this.profile = { ...DEFAULT_PROFILE };
    }
  }

  public reloadFromStorage(): void {
    this.loadFromStorage();
    const snap = this.getProfile();
    this.listeners.forEach((fn) => fn(snap));
  }

  public getProfile(): ClubProfile {
    return { ...this.profile };
  }

  public getRankIndex(xp = this.profile.xp): number {
    const thresholds = [0, 200, 550, 1100, 2000, 3500];
    let idx = 0;
    for (let i = 0; i < thresholds.length; i++) {
      if (xp >= thresholds[i]) idx = i;
    }
    return idx;
  }

  public getRankProgress(xp = this.profile.xp): { current: number; next: number; pct: number } {
    const thresholds = [0, 200, 550, 1100, 2000, 3500, 6000];
    const idx = this.getRankIndex(xp);
    const lo = thresholds[idx];
    const hi = thresholds[Math.min(idx + 1, thresholds.length - 1)];
    return {
      current: xp - lo,
      next: Math.max(1, hi - lo),
      pct: Math.min(1, (xp - lo) / Math.max(1, hi - lo)),
    };
  }

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private save(reward?: RewardEvent): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.profile));
    } catch {
      // ignore
    }
    const snap = this.getProfile();
    this.listeners.forEach((fn) => fn(snap, reward));
  }

  public award(xp: number, labelSl: string, labelEn: string): void {
    const prevRank = this.getRankIndex();
    this.profile.xp += xp;
    const nextRank = this.getRankIndex();
    const reward: RewardEvent = {
      id: this.eventSeq++,
      xp,
      labelSl,
      labelEn,
      levelUp: nextRank > prevRank,
    };
    Snd.xpToast();
    this.save(reward);
  }

  public recordResult(
    game: 'chess' | 'darts' | 'pool' | 'golf',
    outcome: Outcome,
    extra?: { dartsAvg?: number; golfRel?: number; rival?: string }
  ): MatchReward {
    const won = outcome === 'win';
    this.profile.gamesPlayed++;
    let firstWin = false;
    if (won) {
      this.profile.gamesWon++;
      this.profile.streak++;
      if (this.profile.streak > this.profile.bestStreak) {
        this.profile.bestStreak = this.profile.streak;
      }
      this.profile.lostStreak = 0;
      if (extra?.rival) {
        const beaten = { ...(this.profile.beaten || {}) };
        firstWin = !beaten[extra.rival];
        beaten[extra.rival] = (beaten[extra.rival] || 0) + 1;
        this.profile.beaten = beaten;
      }
    } else if (outcome === 'loss') {
      this.profile.lostStreak = this.profile.streak >= 2 ? this.profile.streak : 0;
      this.profile.streak = 0;
    }
    // remi: niz zmag ostane, kot je

    if (game === 'chess' && won) this.profile.chessWins++;
    if (game === 'darts' && won) {
      this.profile.dartsCheckouts++;
      if (extra?.dartsAvg && extra.dartsAvg > this.profile.dartsBestAvg) {
        this.profile.dartsBestAvg = Math.round(extra.dartsAvg * 10) / 10;
      }
    }
    if (game === 'pool' && won) this.profile.poolWins++;
    if (game === 'golf') {
      this.profile.golfRounds++;
      if (extra?.golfRel != null && (this.profile.golfBestRel === null || extra.golfRel < this.profile.golfBestRel)) {
        this.profile.golfBestRel = extra.golfRel;
      }
    }

    const streakBonus = won && this.profile.streak >= 2 ? this.profile.streak * 20 : 0;
    const xp = (won ? 120 : outcome === 'draw' ? 70 : 40) + streakBonus;
    const before = this.getRankIndex();
    this.profile.xp += xp;
    this.save();
    const mrx = this.onResult?.(won ? 250 : outcome === 'draw' ? 180 : 120, this.getRankIndex() >= 5) ?? 0;
    return { xp, mrx, streak: this.profile.streak, levelUp: this.getRankIndex() > before, firstWin };
  }

  /** Igra na isti napravi nima pravega nasprotnika: malo mRX (največ 10-krat na dan), brez XP, zmag in niza. */
  public recordLocal(): MatchReward {
    this.onProgress?.();
    const d = new Date();
    const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    if (this.profile.localDay !== day) {
      this.profile.localDay = day;
      this.profile.localN = 0;
    }
    this.profile.gamesPlayed++;
    this.profile.localN = (this.profile.localN || 0) + 1;
    const mrx = this.profile.localN <= 10 ? this.onResult?.(60, false) ?? 0 : 0;
    this.save();
    return { xp: 0, mrx, streak: this.profile.streak, levelUp: false, firstWin: false };
  }

  /** Trik udarec: nagrada je samo za prvo rešitev, zvezdice lahko igralec še izboljša. */
  public recordTrick(id: string, stars: number): MatchReward {
    this.onProgress?.();
    const old = this.profile.tricks?.[id] || 0;
    const before = this.getRankIndex();
    const xp = old ? 0 : 30;
    if (stars > old) this.profile.tricks = { ...(this.profile.tricks || {}), [id]: stars };
    this.profile.xp += xp;
    this.save();
    const mrx = old ? 0 : this.onResult?.(60, this.getRankIndex() >= 5) ?? 0;
    return { xp, mrx, streak: this.profile.streak, levelUp: this.getRankIndex() > before, firstWin: !old };
  }

  /** Rejting po Elu; šteje samo partija brez namigov in vračanja potez. */
  public rateChess(opponent: number, score: 0 | 0.5 | 1): { now: number; diff: number } {
    const old = this.profile.chessRating ?? 600;
    const diff = Math.round(36 * (score - 1 / (1 + Math.pow(10, (opponent - old) / 400))));
    this.profile.chessRating = Math.max(100, old + diff);
    this.save();
    return { now: this.profile.chessRating, diff: this.profile.chessRating - old };
  }

  public dayKey(offset = 0): string {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  public dailyDone(): boolean {
    return this.profile.dailyDay === this.dayKey();
  }

  /** Dnevna uganka: ena nagrada na dan. */
  public recordDaily(): MatchReward {
    if (this.dailyDone()) return { xp: 0, mrx: 0, streak: this.profile.streak, levelUp: false, firstWin: false };
    this.profile.dailyRow = this.profile.dailyDay === this.dayKey(-1) ? (this.profile.dailyRow || 0) + 1 : 1;
    this.profile.dailyDay = this.dayKey();
    const before = this.getRankIndex();
    this.profile.xp += 50;
    this.save();
    const mrx = this.onResult?.(150, this.getRankIndex() >= 5) ?? 0;
    return { xp: 50, mrx, streak: this.profile.streak, levelUp: this.getRankIndex() > before, firstWin: true };
  }

  /** ob polnoči se dnevni ključi obnovijo */
  public keys(): { used: number; extra: number } {
    const p = this.profile;
    return { used: p.keysDay === this.dayKey() ? p.keysUsed || 0 : 0, extra: p.keysExtra || 0 };
  }
  public setKeys(used: number, extra: number): void {
    const k = this.keys();
    this.profile.keysDay = this.dayKey();
    this.profile.keysUsed = k.used + used;
    this.profile.keysExtra = Math.max(0, k.extra + extra);
    this.save();
  }

  public trickStars(id: string): number {
    return this.profile.tricks?.[id] || 0;
  }

  public hasBeaten(rival: string): boolean {
    return !!this.profile.beaten?.[rival];
  }

  /** Trgovina se priklopi od zunaj, da napredek ne pozna denarnice. */
  /** odigrano ali rešeno, tudi kadar nagrade ni več */
  public onProgress?: () => void;
  public onResult?: (mrx: number, topRank: boolean) => number;

  public lostStreak(): number {
    return this.profile.streak === 0 ? this.profile.lostStreak || 0 : 0;
  }

  public restoreStreak(): void {
    if (!this.lostStreak()) return;
    this.profile.streak = this.profile.lostStreak || 0;
    this.profile.lostStreak = 0;
    this.save();
  }
}

export const Progress = new ClubProgress();
