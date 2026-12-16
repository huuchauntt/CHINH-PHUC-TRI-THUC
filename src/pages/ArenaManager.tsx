import toast from 'react-hot-toast';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Webcam from 'react-webcam';
import aruco from 'js-aruco2';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Trophy,
  Users,
  Play,
  StopCircle,
  Shield,
  Star,
  Zap,
  Skull,
  HeartHandshake,
  Camera,
  CameraOff,
  CheckCircle2,
  XCircle,
  Award,
  Save,
  ChevronRight,
  Settings,
  EyeOff,
  Eye,
  Sparkles,
  Clock,
} from 'lucide-react';
import { api } from '../services/api';
import {
  Session,
  Quiz,
  Class,
  ArenaConfig,
  ArenaState,
  ArenaPlayer,
  ArenaModeType,
} from '../types';
import {
  DEFAULT_ARENA_CONFIG,
  createInitialArenaState,
  scoreQuestionRound,
  applyStageElimination,
  applyRescueByTeammates,
  applyRescueByQuestion,
  computeFinalWinners,
  sortActivePlayersBestFirst,
  isAnswerCorrect,
} from '../lib/arenaEngine';
import { getDirectMediaUrl, getYouTubeEmbedUrl } from '../lib/utils';
import { useAuth } from '../App';

export default function ArenaManager() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  const [session, setSession] = useState<Session | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [classes, setClasses] = useState<Class[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [timeLeft, setTimeLeft] = useState<number>(20);
  const [isSavingScores, setIsSavingScores] = useState(false);
  const [scoresSaved, setScoresSaved] = useState(false);

  // ArUco Scanner state
  const [scannerEnabled, setScannerEnabled] = useState(false);
  const [lastScanned, setLastScanned] = useState<{ name: string; answer: string } | null>(null);
  const webcamRef = useRef<Webcam>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const detector = useMemo(() => new aruco.AR.Detector({ dictionaryName: 'ARUCO' }), []);

  // Rescue Teammate Vote selection
  const [selectedRescueIds, setSelectedRescueIds] = useState<string[]>([]);

  useEffect(() => {
    if (!loading && !user) {
      toast.error('Vui lòng đăng nhập tài khoản giáo viên!');
      navigate('/');
    }
  }, [user, loading, navigate]);

  useEffect(() => {
    if (!sessionId) return;
    let unsub: (() => void) | undefined;

    const init = async () => {
      try {
        const s = await api.getSession(sessionId);
        if (!s) {
          toast.error('Không tìm thấy phiên Đấu Trường!');
          navigate('/admin');
          return;
        }
        setSession(s);
        const q = await api.getQuiz(s.quizId);
        setQuiz(q);

        // Initialize arenaConfig & arenaState if missing
        if (!s.arenaConfig || !s.arenaState) {
          const initConfig = s.arenaConfig || DEFAULT_ARENA_CONFIG;
          const initState = s.arenaState || createInitialArenaState();
          await api.updateArenaSession(sessionId, {
            arenaConfig: initConfig,
            arenaState: initState,
          });
        }

        const myClasses = await api.getMyClasses();
        setClasses(myClasses);
        if (s.classId) setSelectedClassId(s.classId);
      } catch (e: any) {
        console.error(e);
        toast.error('Lỗi tải dữ liệu Đấu Trường');
      }
    };

    init();
    unsub = api.subscribeToSession(sessionId, (s) => {
      if (s) setSession(s);
    });

    return () => {
      if (unsub) unsub();
    };
  }, [sessionId, navigate]);

  const config: ArenaConfig = session?.arenaConfig || DEFAULT_ARENA_CONFIG;
  const arena: ArenaState = session?.arenaState || createInitialArenaState();
  const questions = quiz?.questions || [];
  const currentQ = questions[arena.currentQuestionIdx];

  const allPlayers = Object.values(arena.players || {});
  const activePlayers = allPlayers.filter((p) => p.status === 'active');
  const spectatorPlayers = allPlayers.filter((p) => p.status === 'spectator');
  const sortedActive = sortActivePlayersBestFirst(activePlayers);

  const activeAnsweredCount = activePlayers.filter((p) => Boolean(arena.answers?.[p.id])).length;

  // Preload next question image
  useEffect(() => {
    const nextQ = questions[arena.currentQuestionIdx + 1];
    if (nextQ?.imageUrl) {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = getDirectMediaUrl(nextQ.imageUrl, 'image');
    }
  }, [arena.currentQuestionIdx, questions]);

  // Countdown timer synced to questionStartedAt
  useEffect(() => {
    if (arena.phase !== 'question' && arena.phase !== 'rescue_question') return;
    if (!arena.questionStartedAt) return;

    const limit = currentQ?.timeLimit || config.timeLimit || 20;
    const interval = setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - arena.questionStartedAt!) / 1000);
      const remaining = Math.max(0, limit - elapsedSec);
      setTimeLeft(remaining);
      if (remaining === 0) {
        clearInterval(interval);
        handleFinishQuestion();
      }
    }, 250);

    return () => clearInterval(interval);
  }, [arena.phase, arena.questionStartedAt, arena.currentQuestionIdx, config.timeLimit]);

  // ArUco webcam scanning loop during question / rescue_question
  useEffect(() => {
    if (
      !scannerEnabled ||
      (arena.phase !== 'question' && arena.phase !== 'rescue_question') ||
      !sessionId
    ) {
      return;
    }

    const scanInterval = setInterval(() => {
      const video = webcamRef.current?.video;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState !== 4) return;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      try {
        const markers = detector.detect(imageData);
        if (markers && markers.length > 0) {
          markers.forEach((marker) => {
            const studentId = `aruco_${marker.id}`;
            const player = arena.players?.[studentId];
            if (!player) return;

            const center = {
              x:
                (marker.corners[0].x +
                  marker.corners[1].x +
                  marker.corners[2].x +
                  marker.corners[3].x) /
                4,
              y:
                (marker.corners[0].y +
                  marker.corners[1].y +
                  marker.corners[2].y +
                  marker.corners[3].y) /
                4,
            };
            const topEdge = {
              x: (marker.corners[0].x + marker.corners[1].x) / 2,
              y: (marker.corners[0].y + marker.corners[1].y) / 2,
            };
            const angle =
              Math.atan2(topEdge.y - center.y, topEdge.x - center.x) * (180 / Math.PI);

            let answer = 'D';
            if (angle >= -135 && angle < -45) answer = 'A';
            else if (angle >= -45 && angle < 45) answer = 'B';
            else if (angle >= 45 && angle < 135) answer = 'C';

            const existing = arena.answers?.[studentId];
            if (!existing || existing.answer !== answer) {
              const elapsedMs = arena.questionStartedAt
                ? Date.now() - arena.questionStartedAt
                : 5000;
              api.submitArenaAnswer(sessionId, studentId, {
                answer,
                timeMs: elapsedMs,
                source: 'aruco',
              });
              setLastScanned({ name: player.name, answer });
            }
          });
        }
      } catch {
        // ignore frame error
      }
    }, 350);

    return () => clearInterval(scanInterval);
  }, [scannerEnabled, arena.phase, arena.players, arena.answers, arena.questionStartedAt, sessionId, detector]);

  const updateConfig = async (patch: Partial<ArenaConfig>) => {
    if (!sessionId) return;
    await api.updateArenaSession(sessionId, {
      arenaConfig: { ...config, ...patch },
    });
  };

  const handleLoadClassStudents = async (classId: string) => {
    setSelectedClassId(classId);
    const cls = classes.find((c) => c.id === classId);
    if (!cls || !sessionId) return;

    const updatedPlayers: Record<string, ArenaPlayer> = { ...(arena.players || {}) };
    cls.students.forEach((st) => {
      const pid = `aruco_${st.id}`;
      if (!updatedPlayers[pid]) {
        updatedPlayers[pid] = {
          id: pid,
          name: st.name,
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
      }
    });

    await api.updateArenaSession(sessionId, {
      arenaState: { ...arena, players: updatedPlayers },
    });
    toast.success(`Đã nạp ${cls.students.length} học sinh từ lớp ${cls.name}`);
  };

  const handleStartGame = async () => {
    if (!sessionId) return;
    if (allPlayers.length === 0) {
      toast.error('Chưa có học sinh nào tham gia sảnh chờ!');
      return;
    }
    if (questions.length === 0) {
      toast.error('Bộ câu hỏi đang trống!');
      return;
    }

    await api.updateArenaSession(sessionId, {
      status: 'active',
      arenaState: {
        ...arena,
        phase: 'question',
        currentQuestionIdx: 0,
        questionStartedAt: Date.now(),
        answers: {},
        stageNumber: 1,
        stageFilterCount: 0,
        winners: [],
        bestCorrectPlayers: [],
      },
    });
  };

  const handleFinishQuestion = async () => {
    if (!sessionId || !currentQ) return;

    if (arena.phase === 'rescue_question') {
      const { players: rescuedPlayers, revivedIds } = applyRescueByQuestion(
        arena.players,
        arena.answers || {},
        currentQ
      );
      await api.updateArenaSession(sessionId, {
        arenaState: {
          ...arena,
          phase: 'stage_summary',
          players: rescuedPlayers,
          questionStartedAt: null,
        },
      });
      toast.success(
        revivedIds.length > 0
          ? `Đã hồi sinh ${revivedIds.length} học sinh qua câu hỏi Phao cứu sinh!`
          : 'Không có học sinh nào trả lời đúng câu Phao cứu sinh.'
      );
      return;
    }

    if (arena.phase !== 'question') return;

    const scoredPlayers = scoreQuestionRound(
      arena.players,
      arena.answers || {},
      currentQ,
      config,
      arena.isDoublePoints,
      arena.isSuddenDeath
    );

    const remainingActive = Object.values(scoredPlayers).filter((p) => p.status === 'active');

    // Nếu đang bật Tử thần và chỉ còn đúng 1 người sống sót -> Chiến thắng tuyệt đối
    if (arena.isSuddenDeath && remainingActive.length === 1) {
      const { winners, bestCorrectPlayers } = computeFinalWinners(scoredPlayers);
      await api.updateArenaSession(sessionId, {
        status: 'finished',
        arenaState: {
          ...arena,
          phase: 'finished',
          players: scoredPlayers,
          questionStartedAt: null,
          winners,
          bestCorrectPlayers,
        },
      });
      return;
    }

    await api.updateArenaSession(sessionId, {
      arenaState: {
        ...arena,
        phase: 'answer_reveal',
        players: scoredPlayers,
        questionStartedAt: null,
      },
    });
  };

  const handleNextQuestion = async () => {
    if (!sessionId) return;
    const nextIdx = arena.currentQuestionIdx + 1;

    if (nextIdx >= questions.length) {
      await handleEndGame();
      return;
    }

    await api.updateArenaSession(sessionId, {
      arenaState: {
        ...arena,
        phase: 'question',
        currentQuestionIdx: nextIdx,
        questionStartedAt: Date.now(),
        answers: {},
        isDoublePoints: false,
      },
    });
  };

  const handleTriggerStageFilter = async () => {
    if (!sessionId) return;
    const { players: filteredPlayers, result } = applyStageElimination(
      arena.players,
      config.dropPercent,
      arena.stageNumber
    );

    const remainingActive = Object.values(filteredPlayers).filter((p) => p.status === 'active');

    // Chiến thắng tuyệt đối khi sau lượt Tạm dừng chỉ còn 1 người
    if (remainingActive.length === 1) {
      const { winners, bestCorrectPlayers } = computeFinalWinners(filteredPlayers);
      await api.updateArenaSession(sessionId, {
        status: 'finished',
        arenaState: {
          ...arena,
          phase: 'finished',
          players: filteredPlayers,
          lastStageResult: result,
          stageFilterCount: arena.stageFilterCount + 1,
          winners,
          bestCorrectPlayers,
        },
      });
      toast.success('Chỉ còn duy nhất 1 người chơi! Đã tìm ra Quán quân!');
      return;
    }

    await api.updateArenaSession(sessionId, {
      arenaState: {
        ...arena,
        phase: 'stage_summary',
        players: filteredPlayers,
        lastStageResult: result,
        stageNumber: arena.stageNumber + 1,
        stageFilterCount: arena.stageFilterCount + 1,
      },
    });
  };

  const canOpenRescue =
    spectatorPlayers.length > 0 &&
    (arena.stageFilterCount >= 2 ||
      (allPlayers.length > 0 && activePlayers.length / allPlayers.length < 0.2));

  const handleConfirmTeammateRescue = async () => {
    if (!sessionId) return;
    if (selectedRescueIds.length === 0) {
      toast.error('Chọn ít nhất 1 học sinh để hồi sinh!');
      return;
    }
    const rescued = applyRescueByTeammates(arena.players, selectedRescueIds);
    setSelectedRescueIds([]);
    await api.updateArenaSession(sessionId, {
      arenaState: {
        ...arena,
        phase: 'stage_summary',
        players: rescued,
      },
    });
    toast.success(`Đã hồi sinh ${selectedRescueIds.length} đồng đội trở lại sàn đấu!`);
  };

  const handleStartRescueQuestion = async () => {
    if (!sessionId) return;
    const nextIdx = arena.currentQuestionIdx + 1;
    if (nextIdx >= questions.length) {
      toast.error('Đã hết câu hỏi trong bộ đề để làm câu Phao cứu sinh!');
      return;
    }
    await api.updateArenaSession(sessionId, {
      arenaState: {
        ...arena,
        phase: 'rescue_question',
        currentQuestionIdx: nextIdx,
        questionStartedAt: Date.now(),
        answers: {},
      },
    });
  };

  const handleEndGame = async () => {
    if (!sessionId) return;
    const { winners, bestCorrectPlayers } = computeFinalWinners(arena.players);
    await api.updateArenaSession(sessionId, {
      status: 'finished',
      arenaState: {
        ...arena,
        phase: 'finished',
        questionStartedAt: null,
        winners,
        bestCorrectPlayers,
      },
    });
  };

  const handleSaveScoresToHistory = async () => {
    if (!sessionId || scoresSaved) return;
    setIsSavingScores(true);
    try {
      await api.saveArenaFinalScores(sessionId, arena.players);
      setScoresSaved(true);
      toast.success('Đã lưu bảng điểm Đấu Trường vào lịch sử!');
    } catch (e: any) {
      toast.error('Lỗi lưu điểm: ' + e.message);
    } finally {
      setIsSavingScores(false);
    }
  };

  if (!session || !quiz) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
        <div className="animate-pulse text-lg font-semibold">Đang tải Đấu Trường Tri Thức...</div>
      </div>
    );
  }

  const playerJoinUrl = `${window.location.origin}/arena-player?pin=${session.pin}`;

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">
      {/* Header */}
      <header className="bg-slate-900/90 border-b border-slate-800 px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/admin')}
            className="p-2 hover:bg-slate-800 rounded-xl transition-colors"
            title="Quay lại Quản trị"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <Trophy className="text-amber-400" size={20} />
              <h1 className="font-bold text-lg">Đấu Trường Tri Thức</h1>
              <span className="px-2.5 py-0.5 text-xs font-bold bg-amber-500/20 text-amber-300 rounded-full border border-amber-500/30">
                PIN: {session.pin}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {quiz.title} • Câu {Math.min(arena.currentQuestionIdx + 1, questions.length)}/{questions.length} • Chặng {arena.stageNumber}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 rounded-xl">
            <Users size={16} className="text-emerald-400" />
            <span className="text-sm font-bold text-emerald-300">
              Đang thi đấu: {activePlayers.length}
            </span>
          </div>
          <div className="flex items-center gap-2 bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-xl">
            <span className="text-sm font-medium text-slate-300">
              Khán giả tích cực: {spectatorPlayers.length}
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
        {/* PHASE: LOBBY */}
        {arena.phase === 'lobby' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Join QR + Config */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center">
                <p className="text-sm text-slate-400 mb-2">Quét mã QR hoặc nhập PIN trên điện thoại</p>
                <div className="text-5xl font-black tracking-widest text-amber-400 mb-4">
                  {session.pin}
                </div>
                <div className="bg-white p-4 rounded-2xl inline-block mb-4">
                  <QRCodeSVG value={playerJoinUrl} size={180} />
                </div>
                <p className="text-xs text-slate-400 break-all">{playerJoinUrl}</p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2 font-bold text-amber-400">
                  <Settings size={18} />
                  Cấu hình Đấu Trường
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Chế độ trả lời</label>
                  <select
                    value={config.mode}
                    onChange={(e) => updateConfig({ mode: e.target.value as ArenaModeType })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm"
                  >
                    <option value="phone">Điện thoại (Online / LAN)</option>
                    <option value="aruco">Thẻ mã ArUco (Offline)</option>
                    <option value="hybrid">Kết hợp (Điện thoại + Thẻ ArUco)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Thời gian / câu (giây)</label>
                    <input
                      type="number"
                      min={10}
                      max={120}
                      value={config.timeLimit}
                      onChange={(e) => updateConfig({ timeLimit: Number(e.target.value) || 20 })}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Chu kỳ lọc (số câu/chặng)</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={config.stageSize}
                      onChange={(e) => updateConfig({ stageSize: Number(e.target.value) || 5 })}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Tỉ lệ lọc Top cuối (%)</label>
                    <input
                      type="number"
                      min={5}
                      max={50}
                      value={config.dropPercent}
                      onChange={(e) => updateConfig({ dropPercent: Number(e.target.value) || 20 })}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Thưởng chuỗi đúng (≥3)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={config.streakBonus}
                      onChange={(e) => updateConfig({ streakBonus: Number(e.target.value) || 20 })}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.hideRankDuringStage}
                    onChange={(e) => updateConfig({ hideRankDuringStage: e.target.checked })}
                    className="rounded"
                  />
                  Ẩn BXH chi tiết trong suốt chặng (tăng hồi hộp)
                </label>

                {(config.mode === 'aruco' || config.mode === 'hybrid') && (
                  <div className="pt-2 border-t border-slate-800">
                    <label className="block text-xs text-slate-400 mb-1">
                      Nạp danh sách lớp (Thẻ ArUco)
                    </label>
                    <select
                      value={selectedClassId}
                      onChange={(e) => handleLoadClassStudents(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm"
                    >
                      <option value="">-- Chọn lớp học --</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.students.length} HS)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Waiting Players */}
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-bold text-lg flex items-center gap-2">
                  <Users className="text-amber-400" size={20} />
                  Thí sinh trong sảnh ({allPlayers.length})
                </h2>
                <button
                  onClick={handleStartGame}
                  className="px-6 py-3 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-bold rounded-xl flex items-center gap-2 shadow-lg shadow-amber-500/20"
                >
                  <Play size={18} />
                  Bắt đầu Đấu Trường
                </button>
              </div>

              {allPlayers.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-slate-500 py-16">
                  <Users size={48} className="mb-3 opacity-40" />
                  <p>Đang chờ học sinh nhập mã PIN hoặc nạp danh sách lớp...</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 overflow-y-auto max-h-[500px]">
                  {allPlayers.map((p) => (
                    <div
                      key={p.id}
                      className="bg-slate-800/80 border border-slate-700 rounded-xl px-3 py-2.5 flex items-center justify-between"
                    >
                      <span className="font-semibold text-sm truncate">{p.name}</span>
                      {p.id.startsWith('aruco_') && (
                        <span className="text-[10px] bg-indigo-500/20 text-indigo-300 px-1.5 py-0.5 rounded">
                          #{p.id.replace('aruco_', '')}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* PHASE: QUESTION / ANSWER REVEAL / RESCUE QUESTION */}
        {(arena.phase === 'question' ||
          arena.phase === 'answer_reveal' ||
          arena.phase === 'rescue_question') &&
          currentQ && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Main Question Area */}
              <div className="lg:col-span-8 space-y-5">
                {/* Control Bar */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl font-black text-xl ${
                        timeLeft <= 5 && arena.phase === 'question'
                          ? 'bg-red-500/20 text-red-400 animate-pulse'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      <Clock size={20} />
                      {arena.phase === 'answer_reveal' ? 'HẾT GIỜ' : `${timeLeft}s`}
                    </div>

                    {arena.phase === 'rescue_question' && (
                      <span className="px-3 py-1 bg-pink-500/20 text-pink-300 border border-pink-500/40 rounded-xl text-sm font-bold">
                        🛟 CÂU HỎI PHAO CỨU SINH (Dành cho Khán giả)
                      </span>
                    )}

                    <div className="text-sm text-slate-300">
                      Đã khóa đáp án:{' '}
                      <span className="font-bold text-white">
                        {activeAnsweredCount}/{activePlayers.length}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* x2 Points Toggle */}
                    {arena.phase === 'question' && (
                      <>
                        <button
                          onClick={() =>
                            api.updateArenaSession(sessionId!, {
                              arenaState: { ...arena, isDoublePoints: !arena.isDoublePoints },
                            })
                          }
                          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                            arena.isDoublePoints
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}
                        >
                          <Zap size={14} />
                          x2 Điểm
                        </button>

                        <button
                          onClick={() =>
                            api.updateArenaSession(sessionId!, {
                              arenaState: { ...arena, isSuddenDeath: !arena.isSuddenDeath },
                            })
                          }
                          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                            arena.isSuddenDeath
                              ? 'bg-red-600 text-white border-red-500'
                              : 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}
                          title="Sai = Tạm dừng ngay lập tức (Khuyên dùng khi còn ≤ 5 người)"
                        >
                          <Skull size={14} />
                          Tử thần {activePlayers.length <= config.suddenDeathThreshold ? '(Gợi ý)' : ''}
                        </button>
                      </>
                    )}

                    {(config.mode === 'aruco' || config.mode === 'hybrid') && (
                      <button
                        onClick={() => setScannerEnabled((v) => !v)}
                        className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                          scannerEnabled ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {scannerEnabled ? <CameraOff size={14} /> : <Camera size={14} />}
                        {scannerEnabled ? 'Tắt Camera' : 'Quét ArUco'}
                      </button>
                    )}

                    {(arena.phase === 'question' || arena.phase === 'rescue_question') && (
                      <button
                        onClick={handleFinishQuestion}
                        className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-xl text-sm font-bold flex items-center gap-1.5"
                      >
                        <StopCircle size={16} />
                        Kết thúc sớm
                      </button>
                    )}
                  </div>
                </div>

                {/* Question Card */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
                  <div className="flex items-start justify-between gap-4">
                    <h2 className="text-2xl font-bold leading-snug">{currentQ.question}</h2>
                    {arena.isDoublePoints && (
                      <span className="shrink-0 px-3 py-1 bg-amber-500 text-slate-950 font-black text-xs rounded-full">
                        NHÂN ĐÔI ĐIỂM
                      </span>
                    )}
                  </div>

                  {currentQ.imageUrl && (
                    <img
                      src={getDirectMediaUrl(currentQ.imageUrl, 'image')}
                      alt="Question media"
                      referrerPolicy="no-referrer"
                      className="max-h-64 rounded-xl object-contain mx-auto border border-slate-800"
                    />
                  )}

                  {currentQ.audioUrl && (
                    <div className="bg-slate-800/70 border border-slate-700 rounded-xl p-3">
                      <audio
                        controls
                        className="w-full"
                        src={getDirectMediaUrl(currentQ.audioUrl, 'audio')}
                      />
                    </div>
                  )}

                  {currentQ.videoUrl && (() => {
                    const ytEmbed = getYouTubeEmbedUrl(currentQ.videoUrl);
                    return ytEmbed ? (
                      <div className="aspect-video w-full max-w-xl mx-auto rounded-xl overflow-hidden border border-slate-800">
                        <iframe
                          src={ytEmbed}
                          title="Question video"
                          className="w-full h-full"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      </div>
                    ) : (
                      <video
                        controls
                        className="max-h-72 w-full rounded-xl bg-black border border-slate-800 mx-auto"
                        src={getDirectMediaUrl(currentQ.videoUrl, 'video')}
                      />
                    );
                  })()}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                      const val = currentQ[`option${opt}` as keyof typeof currentQ] as string | undefined;
                      if (!val) return null;
                      const isCorrect =
                        arena.phase === 'answer_reveal' && isAnswerCorrect(currentQ, opt);

                      return (
                        <div
                          key={opt}
                          className={`p-4 rounded-xl border-2 flex items-center gap-3 transition-all ${
                            isCorrect
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                              : 'bg-slate-800/70 border-slate-700 text-slate-100'
                          }`}
                        >
                          <span className="w-9 h-9 rounded-lg bg-slate-900 flex items-center justify-center font-black text-amber-400 shrink-0">
                            {opt}
                          </span>
                          <span className="font-medium">{val}</span>
                          {isCorrect && <CheckCircle2 className="ml-auto text-emerald-400" size={20} />}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Next Step Actions after Reveal */}
                {arena.phase === 'answer_reveal' && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm text-slate-300">
                      {(arena.currentQuestionIdx + 1) % config.stageSize === 0 ? (
                        <span className="text-amber-400 font-bold">
                          ⚡ Đã đến mốc cuối chặng ({config.stageSize} câu) — Nên lọc Top cuối!
                        </span>
                      ) : (
                        <span>Chọn hành động tiếp theo cho lớp học:</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={handleTriggerStageFilter}
                        className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-sm flex items-center gap-2"
                      >
                        Tổng kết chặng & Lọc Top cuối ({config.dropPercent}%)
                      </button>
                      {arena.currentQuestionIdx + 1 < questions.length ? (
                        <button
                          onClick={handleNextQuestion}
                          className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-sm flex items-center gap-1.5"
                        >
                          Câu tiếp theo
                          <ChevronRight size={16} />
                        </button>
                      ) : (
                        <button
                          onClick={handleEndGame}
                          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm flex items-center gap-1.5"
                        >
                          <Trophy size={16} />
                          Kết thúc & Vinh danh
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Sidebar: Scanner or Live Stage Status */}
              <div className="lg:col-span-4 space-y-4">
                {scannerEnabled && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                    <h3 className="font-bold text-sm mb-2 flex items-center gap-2">
                      <Camera size={16} className="text-indigo-400" />
                      Máy quét thẻ ArUco
                    </h3>
                    <div className="relative rounded-xl overflow-hidden bg-black aspect-video">
                      <Webcam
                        ref={webcamRef}
                        audio={false}
                        screenshotFormat="image/jpeg"
                        videoConstraints={{ facingMode: 'environment' }}
                        className="w-full h-full object-cover"
                      />
                      <canvas ref={canvasRef} className="hidden" />
                    </div>
                    {lastScanned && (
                      <div className="mt-2 text-xs bg-emerald-500/20 text-emerald-300 px-3 py-1.5 rounded-lg">
                        Vừa quét: <b>{lastScanned.name}</b> → <b>{lastScanned.answer}</b>
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-bold text-sm flex items-center gap-2">
                      {config.hideRankDuringStage ? (
                        <>
                          <EyeOff size={16} className="text-amber-400" />
                          Trạng thái sàn đấu (Ẩn BXH)
                        </>
                      ) : (
                        <>
                          <Eye size={16} className="text-emerald-400" />
                          Bảng xếp hạng tạm thời
                        </>
                      )}
                    </h3>
                  </div>

                  {config.hideRankDuringStage ? (
                    <div className="space-y-3 text-center py-6">
                      <div className="text-5xl font-black text-emerald-400">
                        {activePlayers.length}
                      </div>
                      <p className="text-sm text-slate-300">người chơi đang trụ lại trên sàn đấu</p>
                      <div className="text-xs text-slate-400 pt-2 border-t border-slate-800">
                        Thứ hạng chi tiết sẽ công bố khi bấm <b>Tổng kết chặng</b>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-96 overflow-y-auto">
                      {sortedActive.slice(0, 15).map((p, idx) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between bg-slate-800/70 px-3 py-2 rounded-xl text-sm"
                        >
                          <div className="flex items-center gap-2 truncate">
                            <span className="font-bold text-amber-400 w-5">{idx + 1}.</span>
                            <span className="truncate">{p.name}</span>
                            {p.activePowerUp === 'shield' && (
                              <Shield size={14} className="text-cyan-400 shrink-0" />
                            )}
                            {p.activePowerUp === 'star' && (
                              <Star size={14} className="text-amber-400 shrink-0" />
                            )}
                          </div>
                          <span className="font-bold text-emerald-300">{p.score}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

        {/* PHASE: STAGE SUMMARY */}
        {arena.phase === 'stage_summary' && (
          <div className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-2xl font-black text-amber-400">
                    Tổng kết Chặng {arena.lastStageResult?.stageNumber || arena.stageNumber - 1}
                  </h2>
                  <p className="text-sm text-slate-400">
                    Còn lại <b>{activePlayers.length}</b> thí sinh trên sàn đấu •{' '}
                    <b>{spectatorPlayers.length}</b> khán giả tích cực
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {canOpenRescue && (
                    <>
                      <button
                        onClick={() =>
                          api.updateArenaSession(sessionId!, {
                            arenaState: { ...arena, phase: 'rescue_vote' },
                          })
                        }
                        className="px-4 py-2.5 bg-pink-600 hover:bg-pink-700 text-white rounded-xl font-bold text-sm flex items-center gap-2"
                      >
                        <HeartHandshake size={16} />
                        Cứu trợ Cách 1 (Top 3 giải cứu)
                      </button>
                      <button
                        onClick={handleStartRescueQuestion}
                        className="px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold text-sm flex items-center gap-2"
                      >
                        <Sparkles size={16} />
                        Cứu trợ Cách 2 (Phao cứu sinh)
                      </button>
                    </>
                  )}

                  {arena.currentQuestionIdx + 1 < questions.length ? (
                    <button
                      onClick={handleNextQuestion}
                      className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold rounded-xl text-sm flex items-center gap-1.5"
                    >
                      Tiếp tục Chặng {arena.stageNumber}
                      <ChevronRight size={16} />
                    </button>
                  ) : (
                    <button
                      onClick={handleEndGame}
                      className="px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-sm flex items-center gap-1.5"
                    >
                      <Trophy size={16} />
                      Kết thúc & Vinh danh
                    </button>
                  )}
                </div>
              </div>

              {arena.lastStageResult && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                  <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4">
                    <div className="font-bold text-red-400 text-sm mb-2">
                      Tạm dừng lượt này ({arena.lastStageResult.eliminatedIds.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {arena.lastStageResult.eliminatedIds.map((id) => (
                        <span key={id} className="px-2 py-1 bg-red-500/20 rounded text-xs">
                          {arena.players[id]?.name}
                        </span>
                      ))}
                      {arena.lastStageResult.eliminatedIds.length === 0 && (
                        <span className="text-xs text-slate-400">Không có thí sinh nào bị tạm dừng</span>
                      )}
                    </div>
                  </div>

                  <div className="bg-cyan-500/10 border border-cyan-500/30 rounded-xl p-4">
                    <div className="font-bold text-cyan-400 text-sm mb-2">
                      Được Lá chắn bảo vệ ({arena.lastStageResult.shieldSavedIds.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {arena.lastStageResult.shieldSavedIds.map((id) => (
                        <span key={id} className="px-2 py-1 bg-cyan-500/20 rounded text-xs">
                          🛡️ {arena.players[id]?.name}
                        </span>
                      ))}
                      {arena.lastStageResult.shieldSavedIds.length === 0 && (
                        <span className="text-xs text-slate-400">Không có</span>
                      )}
                    </div>
                  </div>

                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4">
                    <div className="font-bold text-amber-400 text-sm mb-2">
                      Đồng hạng đi tiếp ({arena.lastStageResult.tieSavedIds.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {arena.lastStageResult.tieSavedIds.map((id) => (
                        <span key={id} className="px-2 py-1 bg-amber-500/20 rounded text-xs">
                          {arena.players[id]?.name}
                        </span>
                      ))}
                      {arena.lastStageResult.tieSavedIds.length === 0 && (
                        <span className="text-xs text-slate-400">Không có</span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <h3 className="font-bold text-sm text-slate-300 mb-3">
                Bảng xếp hạng đang thi đấu ({sortedActive.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto">
                {sortedActive.map((p, idx) => (
                  <div
                    key={p.id}
                    className="bg-slate-800/80 border border-slate-700 rounded-xl px-4 py-2.5 flex items-center justify-between"
                  >
                    <div className="truncate">
                      <span className="font-black text-amber-400 mr-2">#{idx + 1}</span>
                      <span className="font-semibold">{p.name}</span>
                      <div className="text-[11px] text-slate-400">
                        Đúng: {p.correctCount} • Chuỗi max: {p.maxStreak}
                      </div>
                    </div>
                    <span className="font-black text-lg text-emerald-400">{p.score}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* PHASE: RESCUE VOTE (CÁCH 1) */}
        {arena.phase === 'rescue_vote' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6">
            <div>
              <h2 className="text-2xl font-black text-pink-400 flex items-center gap-2">
                <HeartHandshake />
                Vòng Cứu Trợ: Đồng đội giải cứu
              </h2>
              <p className="text-sm text-slate-400 mt-1">
                Top 3 người chơi điểm cao nhất (
                {sortedActive
                  .slice(0, 3)
                  .map((p) => p.name)
                  .join(', ')}
                ) được chọn tối đa <b>3 đồng đội</b> đang là Khán giả tích cực để hồi sinh.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {spectatorPlayers.map((p) => {
                const isSelected = selectedRescueIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      if (isSelected) {
                        setSelectedRescueIds((prev) => prev.filter((id) => id !== p.id));
                      } else if (selectedRescueIds.length < 3) {
                        setSelectedRescueIds((prev) => [...prev, p.id]);
                      } else {
                        toast.error('Chỉ được chọn tối đa 3 đồng đội!');
                      }
                    }}
                    className={`p-3 rounded-xl border-2 text-left transition-all ${
                      isSelected
                        ? 'bg-pink-500/20 border-pink-400 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-300'
                    }`}
                  >
                    <div className="font-bold truncate">{p.name}</div>
                    <div className="text-xs text-slate-400">
                      Đúng: {p.correctCount} • Điểm phụ: {p.spectatorScore}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end gap-3">
              <button
                onClick={() =>
                  api.updateArenaSession(sessionId!, {
                    arenaState: { ...arena, phase: 'stage_summary' },
                  })
                }
                className="px-4 py-2.5 bg-slate-800 rounded-xl text-sm font-bold"
              >
                Hủy
              </button>
              <button
                onClick={handleConfirmTeammateRescue}
                className="px-6 py-2.5 bg-pink-500 hover:bg-pink-600 text-white rounded-xl text-sm font-bold"
              >
                Xác nhận hồi sinh ({selectedRescueIds.length}/3)
              </button>
            </div>
          </div>
        )}

        {/* PHASE: FINISHED */}
        {arena.phase === 'finished' && (
          <div className="space-y-6">
            <div className="bg-gradient-to-br from-amber-500/20 via-slate-900 to-orange-500/20 border border-amber-500/40 rounded-3xl p-8 text-center">
              <Trophy size={64} className="text-amber-400 mx-auto mb-4" />
              <h2 className="text-3xl font-black text-amber-300 mb-2">
                {arena.winners.length === 1
                  ? 'QUÁN QUÂN ĐẤU TRƯỜNG TRI THỨC'
                  : 'ĐỒNG CHIẾN THẮNG ĐẤU TRƯỜNG TRI THỨC'}
              </h2>
              <div className="flex flex-wrap justify-center gap-3 my-4">
                {arena.winners.map((id) => (
                  <div
                    key={id}
                    className="px-6 py-3 bg-amber-500 text-slate-950 rounded-2xl font-black text-xl shadow-lg"
                  >
                    👑 {arena.players[id]?.name} ({arena.players[id]?.score} điểm)
                  </div>
                ))}
              </div>

              {arena.bestCorrectPlayers.length > 0 && (
                <div className="mt-4 inline-flex items-center gap-2 bg-emerald-500/20 border border-emerald-500/40 px-4 py-2 rounded-xl text-emerald-300 text-sm font-bold">
                  <Award size={18} />
                  Giải phụ (Trả lời đúng nhiều nhất):{' '}
                  {arena.bestCorrectPlayers
                    .map(
                      (id) => `${arena.players[id]?.name} (${arena.players[id]?.correctCount} câu)`
                    )
                    .join(', ')}
                </div>
              )}

              <div className="mt-6 flex justify-center gap-3">
                <button
                  onClick={handleSaveScoresToHistory}
                  disabled={isSavingScores || scoresSaved}
                  className="px-6 py-3 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-slate-950 font-bold rounded-xl flex items-center gap-2"
                >
                  <Save size={18} />
                  {scoresSaved ? 'Đã lưu kết quả' : 'Lưu bảng điểm vào Lịch sử'}
                </button>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
              <h3 className="font-bold text-lg mb-4">Bảng tổng sắp toàn trận</h3>
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {sortActivePlayersBestFirst(allPlayers).map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between bg-slate-800/70 px-4 py-3 rounded-xl"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-black text-amber-400 w-6">#{idx + 1}</span>
                      <div>
                        <div className="font-bold flex items-center gap-2">
                          {p.name}
                          {p.status === 'spectator' && (
                            <span className="text-[10px] bg-slate-700 text-slate-300 px-2 py-0.5 rounded-full">
                              Khán giả tích cực
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400">
                          Đúng: {p.correctCount} câu • Chuỗi max: {p.maxStreak} • Điểm khán giả:{' '}
                          {p.spectatorScore}
                        </div>
                      </div>
                    </div>
                    <div className="font-black text-xl text-emerald-400">{p.score}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
