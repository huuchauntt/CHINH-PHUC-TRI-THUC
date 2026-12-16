import toast from 'react-hot-toast';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Trophy,
  Shield,
  Star,
  Lock,
  Flame,
  Clock,
  Users,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { api } from '../services/api';
import { Session, Quiz, ArenaPowerUp, ArenaPlayer as ArenaPlayerType } from '../types';
import { DEFAULT_ARENA_CONFIG, createInitialArenaState } from '../lib/arenaEngine';

export default function ArenaPlayer() {
  const navigate = useNavigate();
  const [pin, setPin] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [timeLeft, setTimeLeft] = useState(20);

  // Restore session from URL ?pin= or localStorage (chống rớt mạng)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlPin = params.get('pin');
    if (urlPin) setPin(urlPin);

    const saved = localStorage.getItem('arena_active_session');
    if (saved && !urlPin) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.sessionId && parsed.playerId) {
          setSessionId(parsed.sessionId);
          setPlayerId(parsed.playerId);
          setPlayerName(parsed.playerName || '');
        }
      } catch {
        localStorage.removeItem('arena_active_session');
      }
    }
  }, []);

  // Subscribe to session realtime
  useEffect(() => {
    if (!sessionId) return;
    let unsub: (() => void) | undefined;

    const loadQuiz = async (qId: string) => {
      try {
        const q = await api.getQuiz(qId);
        setQuiz(q);
      } catch (e) {
        console.error(e);
      }
    };

    unsub = api.subscribeToSession(sessionId, (s) => {
      if (!s) {
        toast.error('Phiên Đấu Trường đã bị đóng.');
        localStorage.removeItem('arena_active_session');
        setSessionId(null);
        return;
      }
      setSession(s);
      if (!quiz && s.quizId) {
        loadQuiz(s.quizId);
      }
    });

    return () => {
      if (unsub) unsub();
    };
  }, [sessionId]);

  const config = session?.arenaConfig || DEFAULT_ARENA_CONFIG;
  const arena = session?.arenaState || createInitialArenaState();
  const me: ArenaPlayerType | undefined = playerId ? arena.players?.[playerId] : undefined;
  const currentQ = quiz?.questions?.[arena.currentQuestionIdx];
  const mySubmission = playerId ? arena.answers?.[playerId] : undefined;
  const activeCount = Object.values(arena.players || {}).filter((p) => p.status === 'active').length;

  // Timer sync
  useEffect(() => {
    if (arena.phase !== 'question' && arena.phase !== 'rescue_question') return;
    if (!arena.questionStartedAt) return;

    const limit = currentQ?.timeLimit || config.timeLimit || 20;
    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - arena.questionStartedAt!) / 1000);
      setTimeLeft(Math.max(0, limit - elapsed));
    }, 250);

    return () => clearInterval(interval);
  }, [arena.phase, arena.questionStartedAt, arena.currentQuestionIdx, config.timeLimit]);

  const handleJoin = async () => {
    if (!pin.trim() || !playerName.trim()) {
      toast.error('Vui lòng nhập đầy đủ Mã PIN và Tên của bạn!');
      return;
    }

    setIsJoining(true);
    try {
      const found = await api.getSessionByPin(pin.trim());
      if (!found || !found.id) {
        toast.error('Không tìm thấy phòng thi với mã PIN này!');
        return;
      }
      if (found.mode !== 'arena') {
        toast.error('Mã PIN này thuộc chế độ thi thường. Đang chuyển hướng...');
        navigate(`/player?pin=${pin.trim()}`);
        return;
      }

      // Check if reconnecting with existing saved player for this session
      const saved = localStorage.getItem('arena_active_session');
      let pid = `p_${Math.random().toString(36).substring(2, 10)}`;
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed.sessionId === found.id && parsed.playerId && found.arenaState?.players?.[parsed.playerId]) {
            pid = parsed.playerId;
          }
        } catch {
          // ignore
        }
      }

      const existingPlayer = found.arenaState?.players?.[pid];
      if (!existingPlayer) {
        const newPlayer: ArenaPlayerType = {
          id: pid,
          name: playerName.trim(),
          status: 'active',
          score: 0,
          spectatorScore: 0,
          correctCount: 0,
          totalCorrectTimeMs: 0,
          streak: 0,
          maxStreak: 0,
          powerUpUsed: null,
          activePowerUp: null,
          joinedAt: Date.now(),
        };
        await api.joinArenaPlayer(found.id, newPlayer);
      }

      localStorage.setItem(
        'arena_active_session',
        JSON.stringify({ sessionId: found.id, playerId: pid, playerName: playerName.trim() })
      );
      setPlayerId(pid);
      setSessionId(found.id);
      toast.success('Đã vào Đấu Trường Tri Thức!');
    } catch (e: any) {
      console.error(e);
      toast.error('Lỗi tham gia phòng: ' + e.message);
    } finally {
      setIsJoining(false);
    }
  };

  const handleSelectAnswer = async (opt: string) => {
    if (!sessionId || !playerId || !me) return;
    if (arena.phase !== 'question' && arena.phase !== 'rescue_question') return;
    if (mySubmission) {
      toast.error('Đáp án đã được khóa, không thể thay đổi!');
      return;
    }
    if (timeLeft <= 0) {
      toast.error('Đã hết thời gian trả lời!');
      return;
    }

    const elapsedMs = arena.questionStartedAt ? Date.now() - arena.questionStartedAt : 5000;
    try {
      await api.submitArenaAnswer(sessionId, playerId, {
        answer: opt,
        timeMs: elapsedMs,
        powerUp: me.activePowerUp,
        source: 'phone',
      });
      toast.success(`Đã khóa đáp án ${opt}!`);
    } catch (e: any) {
      toast.error('Lỗi gửi đáp án: ' + e.message);
    }
  };

  const handleActivatePowerUp = async (power: ArenaPowerUp) => {
    if (!sessionId || !playerId || !me) return;
    if (me.status !== 'active') {
      toast.error('Chỉ thí sinh đang thi đấu mới dùng được quyền năng!');
      return;
    }
    if (me.powerUpUsed) {
      toast.error('Bạn đã sử dụng quyền năng duy nhất của trận này!');
      return;
    }
    if (power === 'shield' && activeCount <= 3) {
      toast.error('Lá chắn không áp dụng khi chỉ còn ≤ 3 người chơi!');
      return;
    }
    if (mySubmission) {
      toast.error('Vui lòng kích hoạt quyền năng trước khi khóa đáp án!');
      return;
    }

    await api.activateArenaPowerUp(sessionId, playerId, power);
    toast.success(
      power === 'shield'
        ? '🛡️ Đã kích hoạt Lá chắn cho chặng này!'
        : '⭐ Đã kích hoạt Ngôi sao hy vọng cho câu này!'
    );
  };

  const handleLeave = () => {
    localStorage.removeItem('arena_active_session');
    setSessionId(null);
    setPlayerId(null);
    setSession(null);
  };

  // Join Screen
  if (!sessionId || !session) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900/90 border border-slate-800 rounded-3xl p-8 shadow-2xl">
          <button
            onClick={() => navigate('/')}
            className="mb-4 text-slate-400 hover:text-white flex items-center gap-1.5 text-sm"
          >
            <ArrowLeft size={16} /> Trang chủ
          </button>

          <div className="text-center mb-6">
            <div className="w-16 h-16 bg-amber-500/20 border border-amber-500/40 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <Trophy size={32} className="text-amber-400" />
            </div>
            <h1 className="text-2xl font-black">Đấu Trường Tri Thức</h1>
            <p className="text-sm text-slate-400">Nhập mã PIN để vào sàn đấu</p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Mã PIN phòng</label>
              <input
                type="text"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="VD: 123456"
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-center text-2xl font-black tracking-widest focus:border-amber-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Họ và tên học sinh</label>
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Nhập tên của bạn..."
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 font-semibold focus:border-amber-500 outline-none"
              />
            </div>

            <button
              onClick={handleJoin}
              disabled={isJoining}
              className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-slate-950 font-black rounded-xl text-lg shadow-lg"
            >
              {isJoining ? 'Đang kết nối...' : 'Vào sàn đấu'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const options =
    currentQ?.type === 'true_false'
      ? [
          { key: 'A', label: 'ĐÚNG', color: 'from-emerald-500 to-green-600' },
          { key: 'B', label: 'SAI', color: 'from-rose-500 to-red-600' },
        ]
      : [
          { key: 'A', label: 'A', color: 'from-rose-500 to-red-600' },
          { key: 'B', label: 'B', color: 'from-blue-500 to-indigo-600' },
          { key: 'C', label: 'C', color: 'from-amber-500 to-orange-600' },
          { key: 'D', label: 'D', color: 'from-emerald-500 to-green-600' },
        ];

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">
      {/* Top Status Bar */}
      <header className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center justify-between">
        <div>
          <div className="font-bold text-sm flex items-center gap-2">
            {me?.name || playerName}
            {me?.status === 'spectator' ? (
              <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-700 text-slate-300 rounded-full">
                Khán giả tích cực
              </span>
            ) : (
              <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-500/20 text-emerald-300 rounded-full">
                Đang thi đấu
              </span>
            )}
          </div>
          <div className="text-xs text-slate-400 flex items-center gap-3 mt-0.5">
            <span>
              Điểm: <b className="text-amber-400">{me?.status === 'spectator' ? me.spectatorScore : me?.score || 0}</b>
            </span>
            <span className="flex items-center gap-1">
              <Flame size={12} className="text-orange-400" />
              Chuỗi: <b>{me?.streak || 0}</b>
            </span>
          </div>
        </div>

        <button
          onClick={handleLeave}
          className="text-xs text-slate-400 hover:text-white px-2.5 py-1 bg-slate-800 rounded-lg"
        >
          Thoát
        </button>
      </header>

      <main className="flex-1 p-4 max-w-md w-full mx-auto flex flex-col justify-center">
        {/* LOBBY */}
        {arena.phase === 'lobby' && (
          <div className="text-center space-y-4 bg-slate-900 border border-slate-800 rounded-3xl p-8">
            <Users size={48} className="text-amber-400 mx-auto animate-bounce" />
            <h2 className="text-xl font-black">Đã vào sảnh chờ!</h2>
            <p className="text-sm text-slate-400">
              Hãy nhìn lên màn hình chính của giáo viên. Trận đấu sẽ bắt đầu trong giây lát.
            </p>
          </div>
        )}

        {/* QUESTION / RESCUE QUESTION */}
        {(arena.phase === 'question' || arena.phase === 'rescue_question') && (
          <div className="space-y-4">
            <div className="flex items-center justify-between bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3">
              <span className="text-sm font-bold text-slate-300">
                Câu {arena.currentQuestionIdx + 1}
              </span>
              <span className="flex items-center gap-1.5 font-black text-xl text-amber-400">
                <Clock size={18} />
                {timeLeft}s
              </span>
            </div>

            {arena.phase === 'rescue_question' && me?.status === 'active' ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center text-slate-300">
                <Sparkles className="mx-auto text-pink-400 mb-2" size={32} />
                Đây là <b>Câu hỏi Phao cứu sinh</b> dành riêng cho nhóm Khán giả tích cực!
              </div>
            ) : (
              <>
                {/* Power-up Cards (only for active players during normal question) */}
                {arena.phase === 'question' && me?.status === 'active' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      onClick={() => handleActivatePowerUp('shield')}
                      disabled={Boolean(me.powerUpUsed) || Boolean(me.activePowerUp) || activeCount <= 3 || Boolean(mySubmission)}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                        me.activePowerUp === 'shield'
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-slate-900 border-slate-700 text-slate-300 disabled:opacity-40'
                      }`}
                    >
                      <Shield size={15} className="text-cyan-400" />
                      Lá chắn {activeCount <= 3 ? '(Khóa ≤3)' : ''}
                    </button>
                    <button
                      onClick={() => handleActivatePowerUp('star')}
                      disabled={Boolean(me.powerUpUsed) || Boolean(me.activePowerUp) || Boolean(mySubmission)}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                        me.activePowerUp === 'star'
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-slate-900 border-slate-700 text-slate-300 disabled:opacity-40'
                      }`}
                    >
                      <Star size={15} className="text-amber-400" />
                      Ngôi sao hy vọng
                    </button>
                  </div>
                )}

                {/* Answer Buttons (Locked after tap) */}
                <div className="grid grid-cols-2 gap-3">
                  {options.map((opt) => {
                    const isPicked = mySubmission?.answer === opt.key;
                    const isLocked = Boolean(mySubmission);
                    return (
                      <button
                        key={opt.key}
                        onClick={() => handleSelectAnswer(opt.key)}
                        disabled={isLocked || timeLeft <= 0}
                        className={`h-28 rounded-2xl bg-gradient-to-br ${opt.color} font-black text-3xl shadow-lg flex flex-col items-center justify-center gap-1 transition-all ${
                          isPicked
                            ? 'ring-4 ring-white scale-[1.02]'
                            : isLocked
                            ? 'opacity-35 grayscale'
                            : 'active:scale-95'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {isPicked && (
                          <span className="text-[11px] font-bold flex items-center gap-1 bg-black/30 px-2 py-0.5 rounded-full">
                            <Lock size={11} /> Đã khóa
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* ANSWER REVEAL / STAGE SUMMARY / RESCUE VOTE */}
        {(arena.phase === 'answer_reveal' ||
          arena.phase === 'stage_summary' ||
          arena.phase === 'rescue_vote') && (
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 text-center space-y-3">
            <CheckCircle2 size={42} className="text-amber-400 mx-auto" />
            <h2 className="text-xl font-black">
              {arena.phase === 'answer_reveal'
                ? 'Đã chốt đáp án câu hỏi'
                : arena.phase === 'stage_summary'
                ? 'Tổng kết chặng trên màn hình chính'
                : 'Đang thực hiện Vòng Cứu Trợ'}
            </h2>
            <p className="text-sm text-slate-400">
              Trạng thái của bạn:{' '}
              <b className={me?.status === 'active' ? 'text-emerald-400' : 'text-amber-300'}>
                {me?.status === 'active' ? 'Đang trụ lại trên sàn đấu' : 'Khán giả tích cực (vẫn được trả lời)'}
              </b>
            </p>
          </div>
        )}

        {/* FINISHED */}
        {arena.phase === 'finished' && (
          <div className="bg-gradient-to-br from-amber-500/20 to-slate-900 border border-amber-500/40 rounded-3xl p-8 text-center space-y-4">
            <Trophy size={56} className="text-amber-400 mx-auto" />
            <h2 className="text-2xl font-black text-amber-300">
              {playerId && arena.winners.includes(playerId)
                ? 'CHÚC MỪNG BẠN ĐÃ CHIẾN THẮNG!'
                : 'TRẬN ĐẤU ĐÃ KẾT THÚC!'}
            </h2>
            <div className="text-sm text-slate-300">
              Tổng điểm: <b className="text-amber-400 text-lg">{me?.score || 0}</b> • Số câu đúng:{' '}
              <b>{me?.correctCount || 0}</b>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
