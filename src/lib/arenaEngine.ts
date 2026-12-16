import {
  ArenaConfig,
  ArenaPlayer,
  ArenaStageResult,
  ArenaState,
  ArenaAnswerSubmission,
  Question,
} from '../types';

export const DEFAULT_ARENA_CONFIG: ArenaConfig = {
  mode: 'phone',
  stageSize: 5,
  dropPercent: 20,
  timeLimit: 20,
  streakBonus: 20,
  streakThreshold: 3,
  hideRankDuringStage: true,
  suddenDeathThreshold: 5,
};

export function createInitialArenaState(): ArenaState {
  return {
    phase: 'lobby',
    currentQuestionIdx: 0,
    questionStartedAt: null,
    isDoublePoints: false,
    isSuddenDeath: false,
    stageNumber: 1,
    stageFilterCount: 0,
    players: {},
    answers: {},
    lastStageResult: null,
    rescueSelections: {},
    winners: [],
    bestCorrectPlayers: [],
  };
}

/**
 * Kiểm tra đáp án đúng cho câu hỏi trong Đấu Trường Tri Thức
 * (Hỗ trợ trắc nghiệm A/B/C/D và Đúng/Sai)
 */
export function isAnswerCorrect(question: Question, answer: string): boolean {
  if (!answer) return false;
  const normalized = answer.trim().toUpperCase();
  const expected = (question.correctAnswer || '').trim().toUpperCase();
  if (expected && normalized === expected) return true;
  if (question.type === 'true_false' && question.trueFalseItems?.length) {
    const first = question.trueFalseItems[0];
    const expectedTF = first.isTrue ? 'A' : 'B';
    return normalized === expectedTF;
  }
  return false;
}

/**
 * Tính điểm câu hỏi cho toàn bộ người chơi (bao gồm Khán giả tích cực, Tốc độ, Streak, x2, Ngôi sao hy vọng, Tử thần)
 */
export function scoreQuestionRound(
  players: Record<string, ArenaPlayer>,
  answers: Record<string, ArenaAnswerSubmission>,
  question: Question,
  config: ArenaConfig,
  isDoublePoints: boolean,
  isSuddenDeath: boolean
): Record<string, ArenaPlayer> {
  const timeLimitMs = (question.timeLimit || config.timeLimit || 20) * 1000;
  const updated: Record<string, ArenaPlayer> = {};

  for (const [id, player] of Object.entries(players)) {
    const sub = answers[id];
    const answered = Boolean(sub && sub.answer);
    const correct = answered ? isAnswerCorrect(question, sub.answer) : false;

    let newStreak = correct ? player.streak + 1 : 0;
    let newMaxStreak = Math.max(player.maxStreak, newStreak);
    let newCorrectCount = player.correctCount + (correct ? 1 : 0);
    let newTotalCorrectTimeMs = player.totalCorrectTimeMs;

    const usedStar =
      player.status === 'active' &&
      (sub?.powerUp === 'star' || player.activePowerUp === 'star');

    let roundPoints = 0;

    if (correct) {
      // Điểm cơ bản +100
      roundPoints += 100;

      // Điểm tốc độ (+1 đến +50) chỉ áp dụng cho chế độ Điện thoại
      const clampedTime = Math.min(Math.max(sub.timeMs, 0), timeLimitMs);
      if (sub.source === 'phone') {
        const speedBonus = Math.max(
          1,
          Math.round(50 * ((timeLimitMs - clampedTime) / timeLimitMs))
        );
        roundPoints += speedBonus;
        newTotalCorrectTimeMs += clampedTime;
      }

      // Chuỗi đúng liên tiếp (Streak >= 3)
      if (newStreak >= config.streakThreshold) {
        roundPoints += config.streakBonus;
      }

      // Câu hỏi Nhân đôi (x2 Điểm)
      if (isDoublePoints) {
        roundPoints *= 2;
      }

      // Thẻ quyền năng: Ngôi sao hy vọng (đúng x2 điểm câu đó)
      if (usedStar) {
        roundPoints *= 2;
      }
    } else if (usedStar) {
      // Sai khi dùng Ngôi sao hy vọng: trừ 50 điểm (50% điểm cơ bản)
      roundPoints = -50;
    }

    let nextStatus = player.status;
    let nextScore = player.score;
    let nextSpectatorScore = player.spectatorScore;

    if (player.status === 'active') {
      nextScore = Math.max(0, player.score + roundPoints);
      // Chế độ Tử thần: sai hoặc không trả lời -> tạm dừng ngay
      if (isSuddenDeath && !correct) {
        nextStatus = 'spectator';
      }
    } else {
      // Khán giả tích cực: điểm cộng vào bảng điểm phụ, vẫn lưu correctCount
      nextSpectatorScore = Math.max(0, player.spectatorScore + Math.max(0, roundPoints));
    }

    // Nếu dùng star trong câu này -> đánh dấu đã tiêu quyền năng
    const consumedStar = usedStar ? 'star' : player.powerUpUsed;
    const nextActivePowerUp =
      player.activePowerUp === 'star' ? null : player.activePowerUp;

    updated[id] = {
      ...player,
      status: nextStatus,
      score: nextScore,
      spectatorScore: nextSpectatorScore,
      correctCount: newCorrectCount,
      totalCorrectTimeMs: newTotalCorrectTimeMs,
      streak: newStreak,
      maxStreak: newMaxStreak,
      powerUpUsed: consumedStar,
      activePowerUp: nextActivePowerUp,
    };
  }

  return updated;
}

/**
 * Sắp xếp người chơi từ cao xuống thấp theo tiêu chí:
 * Điểm cao hơn -> Tổng thời gian trả lời đúng ít hơn -> Chuỗi đúng dài hơn
 */
export function sortActivePlayersBestFirst(players: ArenaPlayer[]): ArenaPlayer[] {
  return [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.totalCorrectTimeMs !== b.totalCorrectTimeMs) {
      return a.totalCorrectTimeMs - b.totalCorrectTimeMs;
    }
    if (b.maxStreak !== a.maxStreak) return b.maxStreak - a.maxStreak;
    return a.joinedAt - b.joinedAt;
  });
}

function isExactTie(a: ArenaPlayer, b: ArenaPlayer): boolean {
  return (
    a.score === b.score &&
    a.totalCorrectTimeMs === b.totalCorrectTimeMs &&
    a.maxStreak === b.maxStreak
  );
}

/**
 * Thực hiện lọc Top cuối theo chặng:
 * - Làm tròn xuống số lượng bị tạm dừng
 * - Miễn loại nếu dùng Lá chắn (chỉ áp dụng khi còn > 3 người)
 * - Đồng hạng hoàn toàn ở ranh giới -> tất cả đồng hạng được đi tiếp
 */
export function applyStageElimination(
  players: Record<string, ArenaPlayer>,
  dropPercent: number,
  stageNumber: number
): { players: Record<string, ArenaPlayer>; result: ArenaStageResult } {
  const activeList = Object.values(players).filter((p) => p.status === 'active');
  const activeCount = activeList.length;

  // Làm tròn xuống
  const targetDropCount = Math.floor(activeCount * (dropPercent / 100));

  if (activeCount <= 1 || targetDropCount <= 0) {
    // Tiêu thụ lá chắn nếu có người bật nhưng không loại ai
    const cleaned: Record<string, ArenaPlayer> = {};
    for (const [id, p] of Object.entries(players)) {
      if (p.activePowerUp === 'shield') {
        cleaned[id] = { ...p, activePowerUp: null, powerUpUsed: 'shield' };
      } else {
        cleaned[id] = p;
      }
    }
    return {
      players: cleaned,
      result: {
        stageNumber,
        eliminatedIds: [],
        shieldSavedIds: [],
        tieSavedIds: [],
      },
    };
  }

  // Sắp xếp từ TỐT -> XẤU
  const bestToWorst = sortActivePlayersBestFirst(activeList);
  // Ranh giới: những người nằm trong top (activeCount - targetDropCount) mặc định an toàn
  const safeBoundaryIdx = activeCount - targetDropCount - 1;
  const lastSafePlayer = bestToWorst[safeBoundaryIdx];

  const eliminatedIds: string[] = [];
  const shieldSavedIds: string[] = [];
  const tieSavedIds: string[] = [];

  // Duyệt từ cuối bảng (yếu nhất) lên
  for (let i = bestToWorst.length - 1; i > safeBoundaryIdx; i--) {
    const candidate = bestToWorst[i];

    // Kiểm tra đồng hạng hoàn toàn với người an toàn ở ranh giới
    if (lastSafePlayer && isExactTie(candidate, lastSafePlayer)) {
      tieSavedIds.push(candidate.id);
      continue;
    }

    // Kiểm tra Lá chắn (không áp dụng khi chỉ còn <= 3 người)
    if (activeCount > 3 && candidate.activePowerUp === 'shield') {
      shieldSavedIds.push(candidate.id);
      continue;
    }

    eliminatedIds.push(candidate.id);
  }

  const nextPlayers: Record<string, ArenaPlayer> = {};
  for (const [id, p] of Object.entries(players)) {
    let nextP = { ...p };
    if (eliminatedIds.includes(id)) {
      nextP.status = 'spectator';
    }
    if (p.activePowerUp === 'shield') {
      nextP.activePowerUp = null;
      nextP.powerUpUsed = 'shield';
    }
    nextPlayers[id] = nextP;
  }

  return {
    players: nextPlayers,
    result: {
      stageNumber,
      eliminatedIds,
      shieldSavedIds,
      tieSavedIds,
    },
  };
}

/**
 * Hồi sinh Cách 1: Đồng đội giải cứu (Top 3 người đang thi đấu chọn tối đa 3 khán giả)
 */
export function applyRescueByTeammates(
  players: Record<string, ArenaPlayer>,
  reviveIds: string[]
): Record<string, ArenaPlayer> {
  const uniqueIds = new Set(reviveIds.slice(0, 3));
  const nextPlayers: Record<string, ArenaPlayer> = {};
  for (const [id, p] of Object.entries(players)) {
    if (uniqueIds.has(id) && p.status === 'spectator') {
      nextPlayers[id] = { ...p, status: 'active' };
    } else {
      nextPlayers[id] = p;
    }
  }
  return nextPlayers;
}

/**
 * Hồi sinh Cách 2: Câu hỏi Phao cứu sinh (20% nhóm bị tạm dừng trả lời đúng & nhanh nhất)
 */
export function applyRescueByQuestion(
  players: Record<string, ArenaPlayer>,
  answers: Record<string, ArenaAnswerSubmission>,
  question: Question
): { players: Record<string, ArenaPlayer>; revivedIds: string[] } {
  const spectators = Object.values(players).filter((p) => p.status === 'spectator');
  const rescueQuota = Math.max(1, Math.floor(spectators.length * 0.2));

  const correctSpectators = spectators
    .filter((p) => {
      const sub = answers[p.id];
      return sub && isAnswerCorrect(question, sub.answer);
    })
    .sort((a, b) => {
      const timeA = answers[a.id]?.timeMs ?? Infinity;
      const timeB = answers[b.id]?.timeMs ?? Infinity;
      return timeA - timeB;
    });

  const revivedIds = correctSpectators.slice(0, rescueQuota).map((p) => p.id);
  const revivedSet = new Set(revivedIds);

  const nextPlayers: Record<string, ArenaPlayer> = {};
  for (const [id, p] of Object.entries(players)) {
    if (revivedSet.has(id)) {
      nextPlayers[id] = {
        ...p,
        status: 'active',
        correctCount: p.correctCount + 1,
      };
    } else {
      nextPlayers[id] = p;
    }
  }

  return { players: nextPlayers, revivedIds };
}

/**
 * Tính danh sách Quán quân / Đồng chiến thắng và Giải phụ (Trả lời đúng nhiều nhất)
 */
export function computeFinalWinners(players: Record<string, ArenaPlayer>): {
  winners: string[];
  bestCorrectPlayers: string[];
} {
  const all = Object.values(players);
  const active = sortActivePlayersBestFirst(all.filter((p) => p.status === 'active'));
  const winners = active.map((p) => p.id);

  let maxCorrect = 0;
  for (const p of all) {
    if (p.correctCount > maxCorrect) maxCorrect = p.correctCount;
  }

  const bestCorrectPlayers =
    maxCorrect > 0
      ? all.filter((p) => p.correctCount === maxCorrect).map((p) => p.id)
      : [];

  return { winners, bestCorrectPlayers };
}
