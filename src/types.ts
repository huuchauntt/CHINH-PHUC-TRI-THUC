export interface Student {
  id: string;
  name: string;
}

export interface Class {
  id?: string;
  name: string;
  students: Student[];
  teacherId: string;
  createdAt: any;
}

export type QuestionType = 'multiple_choice' | 'true_false' | 'short_answer' | 'fill_blank' | 'matching';

export interface MatchingPair {
  id: string;
  left: string;
  right: string;
}

export interface TrueFalseItem {
  id: string;
  text: string;
  isTrue: boolean;
}

export interface FillBlankItem {
  id: string;
  blankId: string; // e.g., "Chỗ trống 1"
  acceptedAnswers: string[];
}

export interface Question {
  id?: number | string;
  type?: QuestionType;
  timeLimit?: number;
  question: string;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  optionD?: string;
  correctAnswer?: string;
  matchingPairs?: MatchingPair[];
  trueFalseItems?: TrueFalseItem[];
  fillBlankItems?: FillBlankItem[];
  topic?: string;
  imageUrl?: string;
  audioUrl?: string;
  videoUrl?: string;
}

export interface PlayerScore {
  id?: string;
  sessionId: string;
  timestamp?: string | any;
  playerName: string;
  deviceId: string;
  score: number;
  topic?: string;
}

export interface Quiz {
  id?: string;
  title: string;
  topic?: string;
  questions: Question[];
  teacherId: string;
  createdAt: any;
  timeLimit?: number;
}

// --- Arena Mode ("Đấu Trường Tri Thức") ---
export type ArenaModeType = 'phone' | 'aruco' | 'hybrid';
export type ArenaPowerUp = 'shield' | 'star' | null;
export type ArenaPlayerStatus = 'active' | 'spectator';

export interface ArenaPlayer {
  id: string;
  name: string;
  status: ArenaPlayerStatus;
  score: number;
  spectatorScore: number;
  correctCount: number;
  totalCorrectTimeMs: number;
  streak: number;
  maxStreak: number;
  powerUpUsed: ArenaPowerUp;
  activePowerUp: ArenaPowerUp;
  joinedAt: number;
}

export interface ArenaAnswerSubmission {
  answer: string;
  timeMs: number;
  powerUp?: ArenaPowerUp;
  source: 'phone' | 'aruco';
}

export interface ArenaConfig {
  mode: ArenaModeType;
  stageSize: number; // default 5
  dropPercent: number; // default 20
  timeLimit: number; // default 20 (15-30s)
  streakBonus: number; // default 20
  streakThreshold: number; // default 3
  hideRankDuringStage: boolean; // default true
  suddenDeathThreshold: number; // default 5
}

export type ArenaPhase =
  | 'lobby'
  | 'question'
  | 'answer_reveal'
  | 'stage_summary'
  | 'rescue_vote'
  | 'rescue_question'
  | 'finished';

export interface ArenaStageResult {
  stageNumber: number;
  eliminatedIds: string[];
  shieldSavedIds: string[];
  tieSavedIds: string[];
}

export interface ArenaState {
  phase: ArenaPhase;
  currentQuestionIdx: number;
  questionStartedAt: number | null;
  isDoublePoints: boolean;
  isSuddenDeath: boolean;
  stageNumber: number;
  stageFilterCount: number;
  players: Record<string, ArenaPlayer>;
  answers: Record<string, ArenaAnswerSubmission>;
  lastStageResult?: ArenaStageResult | null;
  rescueSelections?: Record<string, string[]>;
  winners: string[];
  bestCorrectPlayers: string[];
}

export interface Session {
  id?: string;
  name?: string;
  pin: string;
  quizId: string;
  quizTitle: string;
  teacherId: string;
  status: 'waiting' | 'active' | 'finished';
  createdAt: any;
  startTime?: any;
  endTime?: any;
  timeLimit?: number;
  currentQuestionIdx?: number;
  scannedAnswers?: Record<string, string>;
  classId?: string;
  paperModeState?: 'waiting_for_phone' | 'question_active' | 'showing_answer';
  isScanning?: boolean;
  masterPhoneId?: string;
  questionHistory?: Record<number, Record<string, string>>;
  totalScores?: Record<string, number>;
  hideAnswersUntilEnd?: boolean;
  mode?: 'standard' | 'paper' | 'arena';
  arenaConfig?: ArenaConfig;
  arenaState?: ArenaState;
}
