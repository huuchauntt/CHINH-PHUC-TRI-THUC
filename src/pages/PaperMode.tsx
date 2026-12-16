import toast from 'react-hot-toast';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import Webcam from 'react-webcam';
import aruco from 'js-aruco2';
import { QRCodeSVG } from 'qrcode.react';
import { MathJax } from 'better-react-mathjax';
import { 
  ArrowLeft, Camera, CheckCircle2, XCircle, Users, ChevronRight, Save, 
  Smartphone, Monitor, Trophy, Medal, BarChart2, Play, StopCircle, 
  QrCode, Check, Award, RefreshCw, Eye, CameraOff, Plus, UserCheck, UserX, LogIn, RotateCcw,
  Zap, SwitchCamera, Wifi, Radio, Copy, Volume2, VolumeX
} from 'lucide-react';
import { api } from '../services/api';
import { signInWithGoogle, ensureAnonymousAuth } from '../services/firebase';
import { Session, Quiz, Question, Class } from '../types';
import { getDirectMediaUrl } from '../lib/utils';
import { useAuth } from '../App';

export default function PaperMode() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { search } = useLocation();
  const isScannerOnly = new URLSearchParams(search).get('scanner') === 'true';
  const { user, loading } = useAuth();
  
  const [session, setSession] = useState<Session | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);
  const [isScanning, setIsScanning] = useState<boolean>(true);
  const [showConnectPhone, setShowConnectPhone] = useState(false);
  const [activeTab, setActiveTab] = useState<'leaderboard' | 'summary'>('leaderboard');
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [torchOn, setTorchOn] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!loading && !user && !isScannerOnly) {
        toast.error('Vui lòng đăng nhập bằng tài khoản giáo viên để sử dụng tính năng này!');
        navigate('/');
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [user, loading, navigate, isScannerOnly]);
  
  // Map of studentId -> answer (A, B, C, D)
  const [scannedAnswers, setScannedAnswers] = useState<Record<string, string>>({});
  const [totalScores, setTotalScores] = useState<Record<string, number>>({});
  const [questionHistory, setQuestionHistory] = useState<Record<number, Record<string, string>>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Class management
  const [classes, setClasses] = useState<Class[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [showClassModal, setShowClassModal] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassStudents, setNewClassStudents] = useState('');

  const webcamRef = useRef<Webcam>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Background music "Bốc thăm trúng thưởng" for classroom projection
  const bgMusicRef = useRef<HTMLAudioElement | null>(null);
  const [isMusicMuted, setIsMusicMuted] = useState(false);

  useEffect(() => {
    // Only desktop view runs background music
    if (!isScannerOnly) {
      bgMusicRef.current = new Audio('/audio/boc-tham-trung-thuong.mp3');
      bgMusicRef.current.loop = true;
      bgMusicRef.current.volume = 0.25;
    }

    return () => {
      bgMusicRef.current?.pause();
    };
  }, [isScannerOnly]);

  useEffect(() => {
    if (bgMusicRef.current) {
      bgMusicRef.current.muted = isMusicMuted;
    }
  }, [isMusicMuted]);

  // Background music control ("Bốc thăm trúng thưởng" loop throughout quiz, paused if question has audio)
  useEffect(() => {
    if (isScannerOnly || !quiz) return;

    const isQuizActive = session?.status !== 'finished' && (!session?.paperModeState || session.paperModeState !== 'waiting_for_phone');
    const currentQ = quiz.questions[currentQuestionIdx];
    const hasMediaAudio = Boolean(currentQ?.audioUrl || currentQ?.videoUrl);

    if (isQuizActive && !hasMediaAudio && !isMusicMuted) {
      bgMusicRef.current?.play().catch(e => console.log("Autoplay blocked or waiting user interaction:", e));
    } else {
      bgMusicRef.current?.pause();
      if (session?.status === 'finished' && bgMusicRef.current) {
        bgMusicRef.current.currentTime = 0;
      }
    }
  }, [isScannerOnly, quiz, session?.status, session?.paperModeState, currentQuestionIdx, isMusicMuted]);

  // Handle first user interaction to resume/start background music
  useEffect(() => {
    if (isScannerOnly) return;
    const handleFirstInteraction = () => {
      if (bgMusicRef.current && bgMusicRef.current.paused && !isMusicMuted) {
        const isQuizActive = session?.status !== 'finished' && (!session?.paperModeState || session.paperModeState !== 'waiting_for_phone');
        const currentQ = quiz?.questions[currentQuestionIdx];
        if (isQuizActive && !currentQ?.audioUrl && !currentQ?.videoUrl) {
          bgMusicRef.current.play().catch(() => {});
        }
      }
    };
    window.addEventListener('click', handleFirstInteraction, { once: true });
    return () => window.removeEventListener('click', handleFirstInteraction);
  }, [isScannerOnly, session?.status, session?.paperModeState, quiz, currentQuestionIdx, isMusicMuted]);

  const [visualFeedback, setVisualFeedback] = useState<{ id: string, name: string, answer: string, timestamp: number } | null>(null);

  const sessionRef = useRef(session);
  const classesRef = useRef(classes);
  const selectedClassIdRef = useRef(selectedClassId);
  const pendingDetectionsRef = useRef<Record<string, { answer: string; count: number; lastSeen: number }>>({});

  const [phoneId] = useState(() => {
    let id = sessionStorage.getItem('paperModePhoneId');
    if (!id) {
      id = Math.random().toString(36).substring(7);
      sessionStorage.setItem('paperModePhoneId', id);
    }
    return id;
  });

  useEffect(() => {
    sessionRef.current = session;
    classesRef.current = classes;
    selectedClassIdRef.current = selectedClassId;
  }, [session, classes, selectedClassId]);

  useEffect(() => {
    if (isScannerOnly) {
      ensureAnonymousAuth().catch(err => {
        console.warn("Anonymous auth notice:", err);
      });
    }
  }, [isScannerOnly]);

  useEffect(() => {
    // If scanner phone joins and session exists, claim master phone & set waiting_for_phone state if not active
    if (isScannerOnly && session && sessionId) {
      if (session.masterPhoneId !== phoneId) {
        api.updatePaperModeControl(sessionId, { 
          masterPhoneId: phoneId, 
          paperModeState: session.paperModeState || 'waiting_for_phone' 
        }).catch(err => {
          console.warn("Failed to update scanner status:", err);
        });
      }
    }
  }, [isScannerOnly, session?.masterPhoneId, sessionId, phoneId, session?.paperModeState]);

  const isMasterPhone = isScannerOnly; // Any device connecting via the QR code has full scanner controls

  const toggleTorch = async () => {
    try {
      const stream = webcamRef.current?.video?.srcObject as MediaStream;
      if (stream) {
        const track = stream.getVideoTracks()[0];
        const capabilities: any = track.getCapabilities ? track.getCapabilities() : {};
        if (capabilities && capabilities.torch) {
          const nextState = !torchOn;
          await track.applyConstraints({
            advanced: [{ torch: nextState } as any]
          });
          setTorchOn(nextState);
          toast.success(nextState ? 'Đã bật đèn flash' : 'Đã tắt đèn flash');
        } else {
          toast('Camera này không hỗ trợ bật đèn flash từ trình duyệt');
        }
      }
    } catch (e: any) {
      console.warn("Torch toggle error", e);
      toast('Không thể bật đèn flash');
    }
  };

  const toggleCameraFacing = () => {
    setFacingMode(prev => prev === 'environment' ? 'user' : 'environment');
  };

  useEffect(() => {
    if (visualFeedback) {
      const timer = setTimeout(() => {
        setVisualFeedback(null);
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [visualFeedback]);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    if (sessionId) {
      loadData(sessionId);
      if (!isScannerOnly) {
        loadClasses();
      }
      unsubscribe = api.subscribeToSession(sessionId, (s) => {
        if (s) {
          setSession(s);
          if (s.currentQuestionIdx !== undefined) setCurrentQuestionIdx(s.currentQuestionIdx);
          if (s.scannedAnswers !== undefined) setScannedAnswers(s.scannedAnswers);
          if (s.totalScores !== undefined) setTotalScores(s.totalScores);
          if (s.questionHistory !== undefined) setQuestionHistory(s.questionHistory);
          if (s.classId) setSelectedClassId(s.classId);
        }
      });
    }
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [sessionId, isScannerOnly]);

  const loadData = async (id: string) => {
    try {
      const s = await api.getSession(id);
      if (s) {
        setSession(s);
        const q = await api.getQuiz(s.quizId);
        setQuiz(q);
        if (s.currentQuestionIdx !== undefined) setCurrentQuestionIdx(s.currentQuestionIdx);
        if (s.scannedAnswers !== undefined) setScannedAnswers(s.scannedAnswers);
        if (s.totalScores !== undefined) setTotalScores(s.totalScores);
        if (s.questionHistory !== undefined) setQuestionHistory(s.questionHistory);
        
        if (s.classId) {
          setSelectedClassId(s.classId);
          try {
            const cls = await api.getClass(s.classId);
            if (cls) {
              setClasses(prev => {
                if (prev.some(c => c.id === cls.id)) return prev;
                return [...prev, cls];
              });
            }
          } catch (e) {
            console.error("Failed to load class for session", e);
          }
        }
      }
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  const loadClasses = async () => {
    if (isScannerOnly) return;
    try {
      const data = await api.getMyClasses();
      setClasses(data);
    } catch (error) {
      console.error("Failed to load classes", error);
    }
  };

  const handleSelectClass = async (classId: string) => {
    setSelectedClassId(classId);
    if (sessionId) {
      try {
        await api.updatePaperModeControl(sessionId, { classId });
      } catch (e) {
        console.error("Failed to sync class", e);
      }
    }
  };

  const handleCreateClass = async () => {
    if (!newClassName.trim() || !newClassStudents.trim()) {
      toast.error('Vui lòng nhập tên lớp và danh sách học sinh!');
      return;
    }

    const lines = newClassStudents.split('\n');
    const students = lines.map(line => {
      const match = line.trim().match(/^(\d+)\s+(.+)$/);
      if (match) {
        return { id: match[1], name: match[2].trim() };
      }
      return null;
    }).filter(s => s !== null) as {id: string, name: string}[];

    if (students.length === 0) {
      toast.error('Danh sách học sinh không hợp lệ. Vui lòng nhập theo định dạng: "Số_thứ_tự Họ_và_tên" trên mỗi dòng.');
      return;
    }

    try {
      const classId = await api.saveClass(newClassName, students);
      await loadClasses();
      handleSelectClass(classId);
      setShowClassModal(false);
      setNewClassName('');
      setNewClassStudents('');
      toast.success('Đã tạo lớp thành công!');
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  const frameCountRef = useRef(0);

  const detector = useMemo(() => new aruco.AR.Detector({ dictionaryName: 'ARUCO' }), []);

  const processFrame = useCallback(() => {
    if (!isScanning) return;

    // Only process frames when session is active and question is accepting answers
    if (sessionRef.current?.status === 'finished') return;
    if (sessionRef.current?.paperModeState !== 'question_active') {
      requestAnimationFrame(processFrame);
      return;
    }

    frameCountRef.current++;
    // Process every 2nd frame for smooth detection without CPU stutter
    if (frameCountRef.current % 2 !== 0) {
      requestAnimationFrame(processFrame);
      return;
    }

    const video = webcamRef.current?.video;
    const canvas = canvasRef.current;

    if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
      const maxWidth = 1280;
      const scale = Math.min(1, maxWidth / video.videoWidth);
      canvas.width = video.videoWidth * scale;
      canvas.height = video.videoHeight * scale;
      
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        
        const markers = detector.detect(imageData);

        if (markers && markers.length > 0) {
          // Identify valid students in the active class
          const selectedClass = classesRef.current.find(c => c.id === selectedClassIdRef.current);
          const studentList = selectedClass?.students || Array.from({ length: 60 }, (_, i) => ({ id: String(i + 1), name: `Học sinh ${i + 1}` }));
          const validStudentMap = new Map<string, string>();
          studentList.forEach(s => validStudentMap.set(String(s.id), s.name));

          const now = performance.now();

          markers.forEach((marker: any) => {
            const studentId = String(marker.id);

            // 1. Strict Student ID whitelist check (must exist in current class / 1..60)
            if (!validStudentMap.has(studentId)) {
              return;
            }

            // 2. Strict Hamming distance check:
            // Genuine printed cards match the ArUco code exactly (distance === 0).
            // Ambient noise / random background textures almost always produce distance >= 1.
            if (typeof marker.hammingDistance === 'number' && marker.hammingDistance > 0) {
              return;
            }

            // 3. Geometric quality & dimensions check:
            const corners = marker.corners;
            if (!corners || corners.length !== 4) return;

            const d01 = Math.hypot(corners[0].x - corners[1].x, corners[0].y - corners[1].y);
            const d12 = Math.hypot(corners[1].x - corners[2].x, corners[1].y - corners[2].y);
            const d23 = Math.hypot(corners[2].x - corners[3].x, corners[2].y - corners[3].y);
            const d30 = Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y);

            const minSide = Math.min(d01, d12, d23, d30);
            const maxSide = Math.max(d01, d12, d23, d30);
            const perimeter = d01 + d12 + d23 + d30;

            // Reject tiny noise specs (< 22px side or < 90px perimeter)
            if (minSide < 22 || perimeter < 90) {
              return;
            }

            // Reject distorted non-square shapes (paper cards are square; aspect ratio should not exceed 2.2)
            if (maxSide / (minSide || 1) > 2.2) {
              return;
            }

            // Orientation calculation (A, B, C, D)
            // In js-aruco2, corners[0] is top-left, corners[1] is top-right.
            const center = {
              x: (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4,
              y: (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4
            };
            const topEdge = {
              x: (corners[0].x + corners[1].x) / 2,
              y: (corners[0].y + corners[1].y) / 2
            };
            
            const dx = topEdge.x - center.x;
            const dy = topEdge.y - center.y;
            const angle = Math.atan2(dy, dx) * (180 / Math.PI);
            
            let answer = '';
            if (angle >= -135 && angle < -45) answer = 'A'; // Top edge is pointing up (-Y)
            else if (angle >= -45 && angle < 45) answer = 'B'; // Top edge pointing right (+X)
            else if (angle >= 45 && angle < 135) answer = 'C'; // Top edge pointing down (+Y)
            else answer = 'D'; // Top edge pointing left (-X)

            // 4. Multi-frame temporal confirmation:
            // Require the card to be seen with the SAME answer across at least 2 consecutive processed frames within 600ms
            const pending = pendingDetectionsRef.current[studentId];
            if (!pending || pending.answer !== answer || (now - pending.lastSeen) > 600) {
              pendingDetectionsRef.current[studentId] = {
                answer,
                count: 1,
                lastSeen: now
              };
              return; // Wait for confirmation on subsequent frame
            } else {
              pending.count++;
              pending.lastSeen = now;
              if (pending.count < 2) {
                return;
              }
            }

            setScannedAnswers(prev => {
              if (prev[studentId] !== answer) {
                const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2019/2019-preview.mp3');
                audio.volume = 0.25;
                audio.play().catch(() => {});
                try {
                  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
                    navigator.vibrate(40);
                  }
                } catch (e) {}
                
                const newAnswers = { ...prev, [studentId]: answer };
                if (sessionId) {
                  api.updateSessionPaperModeState(sessionId, currentQuestionIdx, newAnswers).catch(console.error);
                }

                const studentName = validStudentMap.get(studentId) || `Học sinh ${studentId}`;

                setVisualFeedback({
                  id: studentId,
                  name: studentName,
                  answer: answer,
                  timestamp: Date.now()
                });

                return newAnswers;
              }
              return prev;
            });
          });
        }
      }
    }
    
    if (isScanning) {
      requestAnimationFrame(processFrame);
    }
  }, [isScanning, sessionId, currentQuestionIdx]);

  useEffect(() => {
    if (isScanning) {
      const animationId = requestAnimationFrame(processFrame);
      return () => cancelAnimationFrame(animationId);
    }
  }, [isScanning, processFrame]);

  const handleStartSession = async () => {
    if (!sessionId) return;
    try {
      pendingDetectionsRef.current = {};
      await api.updatePaperModeControl(sessionId, { 
        paperModeState: 'question_active',
        currentQuestionIdx: 0,
        scannedAnswers: {}
      });
    } catch (error: any) {
      console.error("Failed to start session", error);
      toast.error("Lỗi khi bắt đầu: " + (error?.message || 'Không thể bắt đầu trò chơi'));
    }
  };

  const handleFinishScanning = async () => {
    if (!sessionId) return;
    try {
      await api.updatePaperModeControl(sessionId, { paperModeState: 'showing_answer' });
    } catch (error) {
      console.error("Failed to finish scanning", error);
    }
  };

  const handleResetCurrentScans = async () => {
    if (!sessionId) return;
    try {
      setScannedAnswers({});
      pendingDetectionsRef.current = {};
      await api.updateSessionPaperModeState(sessionId, currentQuestionIdx, {});
      toast.success('Đã xoá kết quả quét câu này để quét lại');
    } catch (error: any) {
      toast.error('Lỗi: ' + error.message);
    }
  };

  const handleRestartSession = async () => {
    if (!sessionId) return;
    if (!window.confirm('Bạn có chắc chắn muốn làm lại bài thi từ đầu? Kết quả quét của phiên này sẽ được đặt lại.')) return;
    try {
      setQuestionHistory({});
      setTotalScores({});
      setScannedAnswers({});
      setCurrentQuestionIdx(0);
      pendingDetectionsRef.current = {};
      await api.updatePaperModeControl(sessionId, {
        status: 'waiting',
        paperModeState: 'waiting_for_phone',
        currentQuestionIdx: 0,
        scannedAnswers: {},
        totalScores: {},
        questionHistory: {}
      });
      toast.success('Đã đặt lại phiên thi');
    } catch (error: any) {
      toast.error('Lỗi: ' + error.message);
    }
  };

  const handleNextQuestion = async () => {
    if (!quiz || !sessionId) return;
    
    // Clear pending detections for the new question
    pendingDetectionsRef.current = {};

    // Get valid student IDs set
    const selectedClass = classes.find(c => c.id === selectedClassId);
    const validStudents = selectedClass?.students || Array.from({ length: 60 }, (_, i) => ({ id: String(i + 1), name: `Học sinh ${i + 1}` }));
    const validIdsSet = new Set(validStudents.map(s => s.id));

    // Save only valid student answers to history
    const validCurrentScans: Record<string, string> = {};
    Object.entries(scannedAnswers).forEach(([sId, ans]) => {
      if (validIdsSet.has(sId)) {
        validCurrentScans[sId] = ans;
      }
    });

    const newHistory = { ...questionHistory, [currentQuestionIdx]: validCurrentScans };
    setQuestionHistory(newHistory);
    
    // Calculate & accumulate scores for all questions up to now securely from history
    const newScores: Record<string, number> = {};
    Object.entries(newHistory).forEach(([qIdxStr, ansMap]) => {
      const qIdx = Number(qIdxStr);
      const q = quiz.questions[qIdx];
      if (!q) return;
      Object.entries(ansMap).forEach(([studentId, answer]) => {
        if (!validIdsSet.has(studentId)) return;
        if (newScores[studentId] === undefined) {
          newScores[studentId] = 0;
        }
        if (answer === q.correctAnswer) {
          newScores[studentId] += 10;
        }
      });
    });
    setTotalScores(newScores);

    // Reset for next question
    setScannedAnswers({});

    if (currentQuestionIdx < quiz.questions.length - 1) {
      const nextIdx = currentQuestionIdx + 1;
      setCurrentQuestionIdx(nextIdx);
      try {
        await api.updatePaperModeControl(sessionId, {
          currentQuestionIdx: nextIdx,
          scannedAnswers: {},
          totalScores: newScores,
          questionHistory: newHistory,
          paperModeState: 'question_active'
        });
      } catch (error) {
        console.error("Failed to sync next question state", error);
      }
    } else {
      finishSession(newScores, newHistory);
    }
  };

  const finishSession = async (finalScores: Record<string, number>, finalHistory: Record<number, Record<string, string>>) => {
    if (!sessionId) return;
    setIsSaving(true);
    try {
      const selectedClass = classes.find(c => c.id === selectedClassId);
      await api.savePaperModeScores(sessionId, finalScores, selectedClass);
      await api.updatePaperModeControl(sessionId, {
        status: 'finished',
        totalScores: finalScores,
        questionHistory: finalHistory
      });
      setIsSaving(false);
    } catch (error: any) {
      toast.error(error.message);
      setIsSaving(false);
    }
  };

  useEffect(() => {
    if (session?.status === 'finished') {
      setIsScanning(false);
    }
  }, [session?.status]);

  const selectedClass = classes.find(c => c.id === selectedClassId);
  const currentStudentsList = useMemo(() => {
    return selectedClass?.students || Array.from({ length: 60 }, (_, i) => ({ id: String(i + 1), name: `Học sinh ${i + 1}` }));
  }, [selectedClass]);
  const totalStudents = currentStudentsList.length;

  const validStudentIdsSet = useMemo(() => {
    return new Set(currentStudentsList.map(s => s.id));
  }, [currentStudentsList]);

  // Only count scanned answers from valid students in this class
  const validScannedEntries = useMemo(() => {
    return Object.entries(scannedAnswers).filter(([sId]) => validStudentIdsSet.has(sId));
  }, [scannedAnswers, validStudentIdsSet]);

  const scannedCount = validScannedEntries.length;

  // Answer stats for current question (only valid students)
  const answerCounts = useMemo(() => {
    const counts = { A: 0, B: 0, C: 0, D: 0 };
    validScannedEntries.forEach(([, ans]) => {
      if (ans in counts) {
        counts[ans as keyof typeof counts]++;
      }
    });
    return counts;
  }, [validScannedEntries]);

  // Calculate final ranking list when session finished
  const leaderboard = useMemo(() => {
    return currentStudentsList.map(st => {
      const score = totalScores[st.id] || 0;
      let correctCount = 0;
      Object.entries(questionHistory).forEach(([qIdx, ansMap]) => {
        const q = quiz?.questions?.[Number(qIdx)];
        if (q && ansMap[st.id] === q.correctAnswer) {
          correctCount++;
        }
      });
      return {
        ...st,
        score,
        correctCount
      };
    }).sort((a, b) => b.score - a.score || b.correctCount - a.correctCount || Number(a.id) - Number(b.id));
  }, [currentStudentsList, totalScores, questionHistory, quiz?.questions]);

  if (!session || !quiz) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-900 text-white gap-3">
        <RefreshCw size={32} className="animate-spin text-amber-500" />
        <p className="font-semibold text-lg">Đang tải dữ liệu phiên thi...</p>
      </div>
    );
  }

  const currentQ = quiz.questions[currentQuestionIdx];

  // =========================================
  // RENDER PHONE SCANNER VIEW (isScannerOnly)
  // =========================================
  if (isScannerOnly) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col justify-between select-none">
        {/* Phone Header */}
        <header className="bg-slate-900/95 px-4 py-3 border-b border-slate-800 flex justify-between items-center sticky top-0 z-20 backdrop-blur-md">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <span className="w-3 h-3 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
            <div className="truncate">
              <h1 className="font-bold text-sm text-slate-100 truncate">{quiz.title}</h1>
              <p className="text-[11px] text-emerald-400 font-semibold flex items-center gap-1.5 truncate">
                <Radio size={12} className="animate-pulse shrink-0" />
                <span>Trực tiếp • Không cần đăng nhập • {session.status === 'finished' ? 'Đã hoàn thành' : `Câu ${currentQuestionIdx + 1}/${quiz.questions.length}`}</span>
              </p>
            </div>
          </div>
          
          {/* Scanned Count Display */}
          <div className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-black px-3 py-1.5 rounded-full flex items-center gap-1.5 shrink-0">
            <Users size={14} />
            Đã quét: {scannedCount}/{totalStudents}
          </div>
        </header>

        {session.status === 'finished' ? (
          <div className="flex-1 p-6 flex flex-col items-center justify-center text-center">
            <Trophy size={64} className="text-amber-400 mb-3 animate-bounce" />
            <h2 className="text-2xl font-bold mb-2">Đã hoàn thành phiên thi!</h2>
            <p className="text-sm text-slate-300 mb-6">Tất cả điểm số đã được đồng bộ lên màn hình máy tính.</p>
            <div className="w-full max-w-xs bg-slate-900 p-4 rounded-2xl border border-slate-800 text-left space-y-2 text-xs">
              <div className="font-bold text-slate-200 text-sm mb-2 border-b border-slate-800 pb-1">Top 3 học sinh xuất sắc:</div>
              {leaderboard.slice(0, 3).map((st, idx) => (
                <div key={st.id} className="flex justify-between items-center text-slate-300 font-medium">
                  <span className="truncate">{idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'} #{st.id} {st.name}</span>
                  <span className="font-bold text-amber-400">{Number(Number(st.score).toFixed(2))} điểm</span>
                </div>
              ))}
            </div>
            <button
              onClick={handleRestartSession}
              className="mt-6 px-6 py-3 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs rounded-xl flex items-center justify-center gap-2 shadow-lg active:scale-95 transition-all"
            >
              <RotateCcw size={16} /> BẮT ĐẦU LẠI BÀI THI
            </button>
          </div>
        ) : (
          <main className="flex-1 p-3.5 flex flex-col gap-3.5 max-w-md mx-auto w-full justify-between">
            {/* Camera Frame Area */}
            <div className="bg-black rounded-2xl overflow-hidden relative aspect-[4/3] w-full border border-slate-800 shadow-xl shrink-0">
              {isScanning ? (
                <>
                  {/* @ts-ignore */}
                  <Webcam
                    ref={webcamRef}
                    audio={false}
                    videoConstraints={{ 
                      facingMode,
                      width: { ideal: 1920 },
                      height: { ideal: 1080 }
                    }}
                    className="w-full h-full object-cover"
                  />
                  <canvas ref={canvasRef} className="hidden" />
                  <div className={`absolute inset-0 border-2 m-3 rounded-xl pointer-events-none transition-colors duration-200 ${visualFeedback ? 'border-emerald-400 bg-emerald-500/10' : 'border-amber-400/40'}`}></div>
                  
                  {/* Scanned Visual Popup Toast */}
                  {visualFeedback && (
                    <div className="absolute inset-x-3 bottom-3 bg-slate-900/95 text-emerald-300 border border-emerald-500/50 px-3 py-2 rounded-xl backdrop-blur-md flex items-center justify-between text-xs font-bold animate-in fade-in slide-in-from-bottom-2 duration-150 shadow-lg">
                      <div className="flex items-center gap-1.5 truncate">
                        <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                        <span className="truncate">#{visualFeedback.id} - {visualFeedback.name}</span>
                      </div>
                      <span className="bg-emerald-500 text-slate-950 px-2 py-0.5 rounded-lg text-xs font-black shrink-0">
                        Đáp án {visualFeedback.answer}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500 gap-2 bg-slate-900">
                  <CameraOff size={42} className="opacity-40 text-slate-400" />
                  <p className="text-xs font-medium text-slate-400">Camera đang tạm dừng</p>
                </div>
              )}

              {/* Camera Overlays */}
              <div className="absolute top-2 left-2 flex items-center gap-1.5 z-10">
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`p-1.5 rounded-lg backdrop-blur-md border text-xs font-bold transition-colors ${
                    torchOn 
                      ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md' 
                      : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                  title="Bật/Tắt đèn pin (Flash)"
                >
                  <Zap size={14} className={torchOn ? 'fill-current' : ''} />
                </button>
                <button
                  type="button"
                  onClick={toggleCameraFacing}
                  className="p-1.5 rounded-lg backdrop-blur-md border bg-slate-900/80 text-slate-300 border-slate-700 hover:bg-slate-800 text-xs font-bold transition-colors"
                  title="Đổi camera trước/sau"
                >
                  <SwitchCamera size={14} />
                </button>
              </div>

              <div className="absolute top-2 right-2 bg-slate-950/80 text-[11px] text-slate-300 px-2.5 py-1 rounded-full border border-slate-700 backdrop-blur-sm font-semibold flex items-center gap-1.5 z-10">
                <span className={`w-2 h-2 rounded-full ${isScanning ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`}></span>
                {isScanning ? 'Đang quét' : 'Tạm dừng'}
              </div>
            </div>

            {/* Current Question Overview Bar on Phone */}
            <div className="bg-slate-900 p-3 rounded-2xl border border-slate-800 text-xs space-y-2">
              <div className="flex justify-between items-center font-bold text-slate-200">
                <span className="text-slate-300">Câu {currentQuestionIdx + 1}: {currentQ.question}</span>
              </div>
              
              {session.paperModeState === 'showing_answer' && (
                <div className="pt-2 border-t border-slate-800 space-y-1.5">
                  <div className="flex justify-between text-[11px] text-emerald-400 font-extrabold">
                    <span>Đáp án đúng: {currentQ.correctAnswer}</span>
                    <span>Đã chốt kết quả</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    {(['A', 'B', 'C', 'D'] as const).map(opt => {
                      const count = answerCounts[opt];
                      const isCorrect = currentQ.correctAnswer === opt;
                      return (
                        <div key={opt} className={`p-1.5 rounded-xl border ${isCorrect ? 'bg-emerald-950 border-emerald-500 text-emerald-300 font-bold' : 'bg-slate-950 border-slate-800 text-slate-400'}`}>
                          <div className="text-[10px] uppercase font-bold">{opt}</div>
                          <div className="text-sm font-black">{count}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Scanned Summary Box (No list display per user requirement 2) */}
            <div className="bg-slate-900/90 p-4 rounded-2xl border border-slate-800 text-center flex flex-col items-center justify-center gap-1 shadow-inner">
              <span className="text-xs text-slate-400 font-medium">Tiến độ quét câu hiện tại:</span>
              <div className="text-3xl font-black text-emerald-400 tracking-tight">
                {scannedCount} <span className="text-sm text-slate-500 font-bold">/ {totalStudents} học sinh</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {session.paperModeState === 'question_active' 
                  ? 'Đưa thẻ học sinh trước camera để quét' 
                  : session.paperModeState === 'showing_answer'
                    ? 'Đã dừng quét cho câu hỏi này'
                    : 'Nhấn BẮT ĐẦU để bắt đầu trò chơi'}
              </p>
            </div>
          </main>
        )}

        {/* Control Buttons Panel on Phone (Required Buttons: BẮT ĐẦU, MỞ CAMERA, TẮT CAMERA, KẾT THÚC QUÉT, CÂU TIẾP THEO) */}
        {isMasterPhone && session.status !== 'finished' && (
          <footer className="p-3.5 bg-slate-900/95 border-t border-slate-800 sticky bottom-0 z-20 backdrop-blur-md flex flex-col gap-2 max-w-md mx-auto w-full">
            {(!session.paperModeState || session.paperModeState === 'waiting_for_phone') ? (
              /* Nút BẮT ĐẦU */
              <button
                onClick={handleStartSession}
                className="w-full py-4 bg-emerald-500 hover:bg-emerald-600 text-slate-950 rounded-2xl font-black text-base flex items-center justify-center gap-2 shadow-lg active:scale-95 transition-transform"
              >
                <Play size={22} fill="currentColor" /> BẮT ĐẦU TRÒ CHƠI
              </button>
            ) : (
              <>
                {/* Row 1: MỞ CAMERA & TẮT CAMERA buttons */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setIsScanning(true)}
                    className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border ${
                      isScanning 
                        ? 'bg-emerald-600 text-white border-emerald-400 shadow-md ring-2 ring-emerald-500/30' 
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    <Camera size={16} /> MỞ CAMERA (QUÉT)
                  </button>

                  <button
                    onClick={() => setIsScanning(false)}
                    className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border ${
                      !isScanning 
                        ? 'bg-amber-600 text-white border-amber-400 shadow-md ring-2 ring-amber-500/30' 
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    <CameraOff size={16} /> TẮT CAMERA (DỪNG)
                  </button>
                </div>

                {/* Row 2: QUÉT LẠI, KẾT THÚC QUÉT, CÂU TIẾP THEO */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    onClick={handleResetCurrentScans}
                    className="py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition-all"
                    title="Xoá kết quả quét câu này để quét lại"
                  >
                    <RotateCcw size={13} /> QUÉT LẠI
                  </button>

                  <button
                    onClick={handleFinishScanning}
                    disabled={session.paperModeState === 'showing_answer'}
                    className="py-3 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 disabled:bg-slate-800 text-white rounded-xl font-black text-[11px] flex items-center justify-center gap-1 shadow-md active:scale-95 transition-all"
                  >
                    <StopCircle size={13} /> ĐÁP ÁN
                  </button>

                  <button
                    onClick={handleNextQuestion}
                    disabled={isSaving}
                    className="py-3 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-black text-[11px] flex items-center justify-center gap-1 shadow-md active:scale-95 transition-all disabled:opacity-50"
                  >
                    {currentQuestionIdx < quiz.questions.length - 1 ? (
                      <>TIẾP <ChevronRight size={14} /></>
                    ) : (
                      <>{isSaving ? '...' : 'XONG'} <Save size={13} /></>
                    )}
                  </button>
                </div>
              </>
            )}
          </footer>
        )}
      </div>
    );
  }

  // =========================================
  // RENDER DESKTOP DISPLAY VIEW (!isScannerOnly)
  // =========================================
  const isWaitingForPhone = (!session.paperModeState || session.paperModeState === 'waiting_for_phone');

  return (
    <div className="h-screen w-screen bg-slate-900 text-slate-100 flex flex-col font-sans select-none overflow-hidden">
      {/* Top Desktop Navigation Header */}
      <header className="bg-slate-800/90 px-6 py-2.5 border-b border-slate-700 flex justify-between items-center shrink-0">
        <div className="flex items-center gap-4">
          <button 
            onClick={() => navigate(user ? '/admin' : '/')} 
            className="p-2 hover:bg-slate-700 rounded-full text-slate-300 transition-colors"
            title="Quay lại"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="text-lg font-bold text-slate-100 flex items-center gap-2">
              Chế độ giấy (Paper Mode): {quiz.title}
              {session.masterPhoneId ? (
                <span className="text-xs bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                  <Smartphone size={12} /> Điện thoại đã kết nối
                </span>
              ) : (
                <span className="text-xs bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1 animate-pulse">
                  <QrCode size={12} /> Chờ quét mã QR kết nối
                </span>
              )}
            </h1>
          </div>
        </div>

        {/* Right Header Status Actions */}
        <div className="flex items-center gap-3">
          {/* Class selector */}
          <div className="flex items-center gap-2">
            <select
              value={selectedClassId}
              onChange={(e) => handleSelectClass(e.target.value)}
              className="bg-slate-700 border border-slate-600 text-slate-200 text-xs rounded-xl px-3 py-1.5 outline-none font-semibold"
            >
              <option value="">Lớp học: Mặc định (60 HS)</option>
              {classes.map(c => (
                <option key={c.id} value={c.id}>{c.name} ({c.students.length} HS)</option>
              ))}
            </select>
            <button
              onClick={() => setShowClassModal(true)}
              className="p-1.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-slate-200 transition-colors"
              title="Tạo lớp mới"
            >
              <Plus size={16} />
            </button>
          </div>

          {/* Music Toggle */}
          <button
            onClick={() => setIsMusicMuted(prev => !prev)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all border shadow-sm active:scale-95 ${
              isMusicMuted
                ? 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
                : 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30'
            }`}
            title={isMusicMuted ? "Bật nhạc nền Bốc thăm trúng thưởng" : "Tắt nhạc nền"}
          >
            {isMusicMuted ? (
              <>
                <VolumeX size={14} className="text-slate-400" />
                <span>Tắt nhạc</span>
              </>
            ) : (
              <>
                <Volume2 size={14} className="animate-pulse text-amber-400" />
                <span>Nhạc nền</span>
              </>
            )}
          </button>

          <button
            onClick={() => setShowConnectPhone(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-xl text-xs font-bold transition-colors"
          >
            <QrCode size={14} /> Mã QR
          </button>

          <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1.5 rounded-full text-emerald-300 font-bold text-xs">
            <Users size={14} />
            Đã quét: {scannedCount} / {totalStudents}
          </div>

          {!isWaitingForPhone && session.status !== 'finished' && (
            <div className="flex items-center gap-2">
              <button
                onClick={handleResetCurrentScans}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-300 hover:text-white rounded-xl font-bold text-xs transition-colors"
                title="Xoá lượt quét câu này để quét lại"
              >
                <RotateCcw size={13} /> Quét lại
              </button>

              <button
                onClick={handleNextQuestion}
                disabled={isSaving}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-bold text-xs transition-colors shadow-sm disabled:opacity-50"
              >
                {currentQuestionIdx < quiz.questions.length - 1 ? (
                  <>Câu tiếp <ChevronRight size={14} /></>
                ) : (
                  <>{isSaving ? 'Đang lưu...' : 'Kết thúc'} <Save size={14} /></>
                )}
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 p-4 flex gap-4 overflow-hidden h-[calc(100vh-3.5rem)]">
        {session.status === 'finished' ? (
          /* Finished Leaderboard & Stats View */
          <div className="flex-1 bg-slate-800 rounded-3xl border border-slate-700 p-6 flex flex-col overflow-y-auto">
            <div className="flex flex-col md:flex-row justify-between items-center pb-6 border-b border-slate-700 gap-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-2xl flex items-center justify-center shadow-inner">
                  <Trophy size={36} />
                </div>
                <div>
                  <h2 className="text-2xl font-extrabold text-slate-100">Kết quả phiên thi Paper Mode</h2>
                  <p className="text-sm text-slate-400">Bài thi: {quiz.title} • Lớp: {selectedClass?.name || 'Mặc định'}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={handleRestartSession}
                  className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border border-slate-600 shadow-sm"
                  title="Đặt lại bài thi để học sinh làm lại"
                >
                  <RotateCcw size={14} /> Làm lại bài thi
                </button>

                {/* Navigation Tabs */}
                <div className="flex bg-slate-900 p-1 rounded-2xl border border-slate-700">
                  <button
                    onClick={() => setActiveTab('leaderboard')}
                    className={`px-5 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 ${
                      activeTab === 'leaderboard' ? 'bg-amber-500 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Trophy size={16} /> Bảng xếp hạng
                  </button>
                  <button
                    onClick={() => setActiveTab('summary')}
                    className={`px-5 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 ${
                      activeTab === 'summary' ? 'bg-amber-500 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <BarChart2 size={16} /> Thống kê từng câu
                  </button>
                </div>
              </div>
            </div>

            {/* TAB 1: RANKED LEADERBOARD */}
            {activeTab === 'leaderboard' && (
              <div className="flex-1 overflow-y-auto mt-6 pr-2 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                  {leaderboard.slice(0, 3).map((st, idx) => {
                    const medals = [
                      { bg: 'bg-amber-500/10 border-amber-500/40 text-amber-300', badge: '🥇 HẠNG 1' },
                      { bg: 'bg-slate-700/50 border-slate-600 text-slate-300', badge: '🥈 HẠNG 2' },
                      { bg: 'bg-orange-500/10 border-orange-500/40 text-orange-300', badge: '🥉 HẠNG 3' },
                    ];
                    const style = medals[idx];
                    return (
                      <div key={st.id} className={`p-5 rounded-2xl border-2 ${style.bg} flex flex-col items-center text-center shadow-sm relative overflow-hidden`}>
                        <span className="text-xs font-black px-3 py-1 bg-slate-900 rounded-full border border-slate-700 mb-2">{style.badge}</span>
                        <h3 className="text-xl font-black mb-1">#{st.id} {st.name}</h3>
                        <div className="text-2xl font-black text-amber-400 mb-1">{Number(Number(st.score).toFixed(2))} điểm</div>
                        <p className="text-xs opacity-75">Đúng {st.correctCount} / {quiz.questions.length} câu</p>
                      </div>
                    );
                  })}
                </div>

                <div className="border border-slate-700 rounded-2xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900/80 border-b border-slate-700 text-xs font-bold text-slate-400 uppercase">
                        <th className="p-3.5">Thứ hạng</th>
                        <th className="p-3.5">Số TT</th>
                        <th className="p-3.5">Họ và Tên học sinh</th>
                        <th className="p-3.5 text-center">Số câu đúng</th>
                        <th className="p-3.5">Chi tiết đáp án</th>
                        <th className="p-3.5 text-right">Tổng điểm</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-700/50 text-sm font-medium text-slate-200">
                      {leaderboard.map((st, idx) => (
                        <tr key={st.id} className="hover:bg-slate-700/30 transition-colors">
                          <td className="p-3.5 font-black text-slate-400">#{idx + 1}</td>
                          <td className="p-3.5 font-bold text-slate-400">#{st.id}</td>
                          <td className="p-3.5 font-bold text-slate-100">{st.name}</td>
                          <td className="p-3.5 text-center">
                            <span className="bg-emerald-500/20 text-emerald-300 px-2.5 py-1 rounded-full text-xs font-extrabold border border-emerald-500/30">
                              {st.correctCount}/{quiz.questions.length}
                            </span>
                          </td>
                          <td className="p-3.5">
                            <div className="inline-block border border-slate-700 rounded overflow-x-auto max-w-[300px] md:max-w-[450px]">
                              <table className="border-collapse text-center whitespace-nowrap">
                                <thead>
                                  <tr className="bg-slate-800 text-[10px] font-bold text-slate-400 border-b border-slate-700">
                                    {quiz.questions.map((_, qIdx) => (
                                      <th key={qIdx} className={`px-2 py-0.5 font-bold min-w-[28px] ${qIdx < quiz.questions.length - 1 ? 'border-r border-slate-700' : ''}`}>
                                        {qIdx + 1}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr className="text-[11px] font-black uppercase">
                                    {quiz.questions.map((q, qIdx) => {
                                      const studentAns = questionHistory[qIdx]?.[st.id] || '-';
                                      const isCorrect = studentAns === q.correctAnswer;
                                      const isSkipped = studentAns === '-';
                                      return (
                                        <td key={qIdx} title={`Câu ${qIdx + 1}. Chọn: ${studentAns} / Đúng: ${q.correctAnswer}`} className={`px-2 py-0.5 ${qIdx < quiz.questions.length - 1 ? 'border-r border-slate-700/50' : ''} ${
                                          isCorrect ? 'text-blue-400 bg-blue-500/10' : 
                                          isSkipped ? 'text-slate-500 bg-slate-800/50' : 
                                          'text-red-500 bg-red-500/10'
                                        }`}>
                                          {studentAns}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </td>
                          <td className="p-3.5 text-right font-black text-amber-400 text-base">{Number(Number(st.score).toFixed(2))} đ</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 2: DETAILED QUESTION BREAKDOWN */}
            {activeTab === 'summary' && (
              <div className="flex-1 overflow-y-auto mt-6 pr-2 space-y-4">
                {quiz.questions.map((q, idx) => {
                  const qAns = questionHistory[idx] || {};
                  const counts = { A: 0, B: 0, C: 0, D: 0 };
                  let correctCount = 0;
                  let totalAns = 0;
                  Object.entries(qAns).forEach(([sId, ans]) => {
                    if (validStudentIdsSet.has(sId)) {
                      if (ans in counts) counts[ans as keyof typeof counts]++;
                      if (ans === q.correctAnswer) correctCount++;
                      totalAns++;
                    }
                  });
                  const correctPct = totalAns > 0 ? Math.round((correctCount / totalAns) * 100) : 0;

                  return (
                    <div key={idx} className="p-5 rounded-2xl border border-slate-700 bg-slate-900/60 space-y-3">
                      <div className="flex justify-between items-start gap-4">
                        <div>
                          <span className="text-xs font-bold text-amber-400 bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-500/20">Câu {idx + 1}</span>
                          <h4 className="text-base font-bold text-slate-100 mt-1">{q.question}</h4>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-sm font-extrabold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 rounded-full">
                            Đúng: {q.correctAnswer} ({correctPct}%)
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                        {(['A', 'B', 'C', 'D'] as const).map(opt => {
                          const isCorrect = q.correctAnswer === opt;
                          const count = counts[opt];
                          const pct = totalAns > 0 ? Math.round((count / totalAns) * 100) : 0;
                          return (
                            <div key={opt} className={`p-3 rounded-xl border text-xs ${isCorrect ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300 font-bold' : 'bg-slate-900 border-slate-800 text-slate-400'}`}>
                              <div className="flex justify-between font-extrabold mb-1">
                                <span>Lựa chọn {opt}:</span>
                                <span>{count} hs ({pct}%)</span>
                              </div>
                              <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                                <div className={`h-full ${isCorrect ? 'bg-emerald-500' : 'bg-slate-600'}`} style={{ width: `${pct}%` }}></div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : isWaitingForPhone ? (
          /* INITIAL WAITING SCREEN WITH PROMINENT QR CODE (Requirement 1) */
          <div className="flex-1 bg-slate-800 rounded-3xl border border-slate-700 p-8 flex flex-col items-center justify-center text-center shadow-xl">
            <div className="max-w-xl w-full flex flex-col items-center">
              <div className="w-16 h-16 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-2xl flex items-center justify-center mb-4 shadow-inner">
                <Smartphone size={36} />
              </div>
              
              <h2 className="text-3xl font-black text-slate-100 mb-2">QUÉT MÃ QR ĐỂ KẾT NỐI ĐIỆN THOẠI</h2>
              <p className="text-sm text-slate-300 mb-6 max-w-md leading-relaxed">
                Mở camera điện thoại hoặc ứng dụng quét QR để kết nối làm camera quét thẻ học sinh và điều khiển câu hỏi từ xa.
              </p>

              {/* Prominent QR Code Display */}
              <div className="bg-white p-6 rounded-3xl shadow-2xl border-4 border-amber-400/40 mb-6 transition-all transform hover:scale-105">
                <QRCodeSVG 
                  value={`${window.location.origin}${window.location.pathname}?scanner=true`}
                  size={240}
                  level="M"
                />
              </div>

              {/* Connection Status Indicator */}
              <div className="flex items-center gap-2 mb-6">
                {session.masterPhoneId ? (
                  <div className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-4 py-2 rounded-full font-bold text-sm flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-emerald-400 animate-pulse"></span>
                    Điện thoại đã kết nối thành công! Nhấn BẮT ĐẦU trên điện thoại.
                  </div>
                ) : (
                  <div className="bg-amber-500/20 text-amber-300 border border-amber-500/40 px-4 py-2 rounded-full font-bold text-sm flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-amber-400 animate-ping"></span>
                    Đang chờ điện thoại quét mã kết nối...
                  </div>
                )}
              </div>

              {/* Fallback Manual Start Button */}
              <button
                onClick={handleStartSession}
                className="px-6 py-3 bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold text-xs rounded-xl border border-slate-600 transition-all flex items-center gap-2"
              >
                <Play size={16} fill="currentColor" /> Bắt đầu trực tiếp trên máy tính mà không dùng điện thoại
              </button>
            </div>
          </div>
        ) : (
          /* ACTIVE QUESTION DUAL VIEW (Requirement 3: 4/5 Left Panel for Question + 1/5 Right Panel for Player Status) */
          <>
            {/* LEFT PANEL: QUESTION CONTENT (Chiếm 4/5 màn hình - 80%) */}
            <div className="w-[80%] flex-1 bg-slate-800 rounded-3xl border border-slate-700 p-6 lg:p-8 flex flex-col justify-between overflow-hidden shadow-lg">
              {/* Question Header */}
              <div className="shrink-0 mb-3">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-xs font-black tracking-wider uppercase text-amber-400 bg-amber-500/10 px-3.5 py-1 rounded-full border border-amber-500/20">
                    CÂU HỎI {currentQuestionIdx + 1} / {quiz.questions.length}
                  </span>

                  {session.paperModeState === 'showing_answer' ? (
                    <span className="text-xs font-bold text-purple-300 bg-purple-500/20 border border-purple-500/40 px-3.5 py-1 rounded-full animate-pulse">
                      ✓ Đã chốt đáp án & hiển thị kết quả
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-emerald-300 bg-emerald-500/20 border border-emerald-500/40 px-3.5 py-1 rounded-full flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping"></span>
                      Đang nhận đáp án từ điện thoại...
                    </span>
                  )}
                </div>

                {/* Question Text (Fits nicely without scrolling) */}
                <h2 className="text-2xl lg:text-3xl font-extrabold text-slate-100 leading-snug line-clamp-3">
                  <MathJax>{currentQ.question}</MathJax>
                </h2>
              </div>

              {/* Related Media (Image / Video / Audio) - Constrained height to prevent viewport scrollbars */}
              {(currentQ.imageUrl || currentQ.audioUrl || currentQ.videoUrl) && (
                <div className="flex-1 min-h-0 flex items-center justify-center py-2 max-h-[28vh] my-auto">
                  {currentQ.imageUrl && (
                    <img 
                      src={getDirectMediaUrl(currentQ.imageUrl, 'image')} 
                      alt="Question visual" 
                      className="max-h-full max-w-full object-contain rounded-2xl shadow-md border border-slate-700" 
                      referrerPolicy="no-referrer" 
                    />
                  )}
                  {currentQ.audioUrl && (
                    <audio 
                      controls 
                      className="w-full max-w-md"
                      onPlay={() => {
                        bgMusicRef.current?.pause();
                      }}
                    >
                      <source src={getDirectMediaUrl(currentQ.audioUrl, 'audio')} />
                    </audio>
                  )}
                  {currentQ.videoUrl && (
                    <video 
                      controls 
                      className="max-h-full max-w-full object-contain rounded-2xl shadow-md"
                      onPlay={() => {
                        bgMusicRef.current?.pause();
                      }}
                    >
                      <source src={getDirectMediaUrl(currentQ.videoUrl, 'video')} />
                    </video>
                  )}
                </div>
              )}

              {/* Answer Choices Grid (2x2) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 lg:gap-5 mt-auto shrink-0 pt-2">
                {(!currentQ.type || currentQ.type === 'multiple_choice') && (['A', 'B', 'C', 'D'] as const).map((opt) => {
                  const isCorrect = currentQ.correctAnswer === opt;
                  const showHighlight = session.paperModeState === 'showing_answer' && isCorrect;
                  const optText = String(currentQ[`option${opt}` as keyof Question] || '');
                  const count = answerCounts[opt];
                  const pct = scannedCount > 0 ? Math.round((count / scannedCount) * 100) : 0;

                  const OPT_STYLES: Record<string, { badge: string; border: string; glow: string; bar: string }> = {
                    A: {
                      badge: 'bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-md shadow-rose-500/30',
                      border: 'border-rose-500/40 hover:border-rose-400 bg-slate-900/95',
                      glow: 'ring-rose-500/20',
                      bar: 'bg-rose-500',
                    },
                    B: {
                      badge: 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-md shadow-blue-500/30',
                      border: 'border-blue-500/40 hover:border-blue-400 bg-slate-900/95',
                      glow: 'ring-blue-500/20',
                      bar: 'bg-blue-500',
                    },
                    C: {
                      badge: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/30',
                      border: 'border-amber-500/40 hover:border-amber-400 bg-slate-900/95',
                      glow: 'ring-amber-500/20',
                      bar: 'bg-amber-500',
                    },
                    D: {
                      badge: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/30',
                      border: 'border-emerald-500/40 hover:border-emerald-400 bg-slate-900/95',
                      glow: 'ring-emerald-500/20',
                      bar: 'bg-emerald-500',
                    },
                  };

                  const optStyle = OPT_STYLES[opt] || OPT_STYLES.A;

                  return (
                    <div 
                      key={opt} 
                      className={`p-4 lg:p-5 xl:p-6 rounded-2xl md:rounded-3xl border-2 transition-all flex flex-col justify-between shadow-md ${
                        showHighlight 
                          ? 'border-emerald-400 bg-emerald-950/90 ring-4 ring-emerald-500/40 scale-[1.01]' 
                          : session.paperModeState === 'showing_answer' 
                            ? 'border-slate-800 bg-slate-900/50 opacity-50' 
                            : optStyle.border
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3.5 w-full">
                          <span className={`w-11 h-11 lg:w-13 lg:h-13 rounded-xl lg:rounded-2xl font-black text-xl lg:text-2xl flex items-center justify-center shrink-0 border border-white/20 shadow-md ${
                            showHighlight ? 'bg-emerald-400 text-slate-950 ring-2 ring-emerald-300' : optStyle.badge
                          }`}>
                            {opt}
                          </span>
                          <div className="flex flex-col items-start min-w-0 flex-1">
                            <span className={`text-base lg:text-xl xl:text-2xl font-bold leading-snug line-clamp-2 ${showHighlight ? 'text-emerald-200' : 'text-slate-100'}`}>
                              <MathJax>{optText}</MathJax>
                            </span>
                            {currentQ[`option${opt}ImageUrl` as keyof Question] && (
                              <div className="mt-2 w-full max-h-28 rounded-xl overflow-hidden flex items-center justify-start bg-slate-950/60 p-1.5 border border-slate-700/60">
                                <img 
                                  src={getDirectMediaUrl(String(currentQ[`option${opt}ImageUrl` as keyof Question]), 'image')} 
                                  alt={`Option ${opt}`} 
                                  className="max-w-full max-h-24 object-contain rounded-lg"
                                  referrerPolicy="no-referrer"
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        {showHighlight && (
                          <span className="text-xs lg:text-sm font-black bg-emerald-400 text-slate-950 px-3.5 py-1.5 rounded-full flex items-center gap-1.5 shrink-0 shadow-md animate-pulse">
                            <CheckCircle2 size={16} /> ĐÁP ÁN ĐÚNG
                          </span>
                        )}
                      </div>

                      {/* Choice statistics bar when showing answer */}
                      {session.paperModeState === 'showing_answer' && (
                        <div className="mt-4 pt-3 border-t border-slate-700/60">
                          <div className="flex justify-between items-end mb-2">
                            <span className="text-sm lg:text-base font-bold text-slate-300">
                              <strong className={`text-lg lg:text-xl font-black ${count > 0 ? 'text-white' : 'text-slate-500'}`}>{count}</strong> học sinh chọn
                            </span>
                            <span className={`text-sm lg:text-base font-black ${count > 0 ? (isCorrect ? 'text-emerald-400' : 'text-slate-300') : 'text-slate-500'}`}>
                              {pct}%
                            </span>
                          </div>
                          <div className="w-full bg-slate-950 rounded-full h-3.5 overflow-hidden shadow-inner border border-slate-800">
                            <div 
                              className={`h-full transition-all duration-1000 ${isCorrect ? 'bg-gradient-to-r from-emerald-500 to-green-400 shadow-[0_0_12px_rgba(16,185,129,0.7)]' : optStyle.bar}`} 
                              style={{ width: `${pct}%` }}
                            ></div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {currentQ.type === 'true_false' && (['A', 'B'] as const).map((opt) => {
                  const isCorrect = currentQ.correctAnswer === opt;
                  const showHighlight = session.paperModeState === 'showing_answer' && isCorrect;
                  const count = answerCounts[opt];
                  const pct = scannedCount > 0 ? Math.round((count / scannedCount) * 100) : 0;

                  return (
                    <div 
                      key={opt} 
                      className={`p-5 rounded-2xl border-2 transition-all flex flex-col justify-between shadow-xs ${
                        showHighlight 
                          ? 'border-emerald-500 bg-emerald-950/80 ring-4 ring-emerald-500/30' 
                          : 'border-slate-700 bg-slate-900/90'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <span className={`w-11 h-11 rounded-xl font-black text-xl flex items-center justify-center shrink-0 border ${
                            showHighlight ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-sm' : 'bg-slate-800 border-slate-700 text-slate-200'
                          }`}>
                            {opt}
                          </span>
                          <span className={`text-xl font-bold ${showHighlight ? 'text-emerald-200' : 'text-slate-100'}`}>
                            {opt === 'A' ? 'Đúng' : 'Sai'}
                          </span>
                        </div>

                        {showHighlight && (
                          <span className="text-xs font-black bg-emerald-500 text-slate-950 px-3 py-1 rounded-full flex items-center gap-1">
                            <CheckCircle2 size={14} /> ĐÁP ÁN ĐÚNG
                          </span>
                        )}
                      </div>

                      {session.paperModeState === 'showing_answer' && (
                        <div className="mt-4 pt-3 border-t border-slate-700/50">
                          <div className="flex justify-between items-end mb-2">
                            <span className="text-sm font-bold text-slate-300">
                              <strong className={`text-lg ${count > 0 ? 'text-white' : 'text-slate-500'}`}>{count}</strong> học sinh chọn
                            </span>
                            <span className={`text-sm font-black ${count > 0 ? (isCorrect ? 'text-emerald-400' : 'text-slate-300') : 'text-slate-500'}`}>
                              {pct}%
                            </span>
                          </div>
                          <div className="w-full bg-slate-900 rounded-full h-3 overflow-hidden shadow-inner">
                            <div 
                              className={`h-full transition-all duration-1000 ${isCorrect ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]' : 'bg-slate-500'}`} 
                              style={{ width: `${pct}%` }}
                            ></div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RIGHT PANEL: PLAYER LIST STATUS (Chiếm 1/5 màn hình - 20%) */}
            {/* Scanned = GREEN (Màu xanh lá), Unscanned = GRAY (Màu xám) (Requirement 3 & 5) */}
            <div className="w-[20%] w-64 lg:w-72 bg-slate-800 rounded-3xl border border-slate-700 p-4 flex flex-col overflow-hidden shadow-lg shrink-0">
              <div className="pb-3 border-b border-slate-700 flex flex-col gap-1 shrink-0">
                <div className="flex justify-between items-center">
                  <h3 className="font-extrabold text-sm text-slate-100 flex items-center gap-1.5">
                    <Users size={16} className="text-amber-400" /> DANH SÁCH NGƯỜI CHƠI
                  </h3>
                </div>
                <div className="flex justify-between items-center text-xs text-slate-400 font-medium">
                  <span>Lớp: {selectedClass?.name || 'Mặc định'}</span>
                  <span className="text-emerald-400 font-bold">{scannedCount}/{totalStudents} đã quét</span>
                </div>
              </div>

              {/* Student Status Items List */}
              <div className="flex-1 overflow-y-auto mt-3 pr-1 space-y-2 min-h-0">
                {currentStudentsList.map(student => {
                  const isScanned = Boolean(scannedAnswers[student.id]);
                  const scannedChoice = scannedAnswers[student.id];
                  const isCorrect = scannedChoice === currentQ.correctAnswer;
                  const showResult = session.paperModeState === 'showing_answer' && isScanned;

                  return (
                    <div
                      key={student.id}
                      className={`p-2.5 rounded-xl border transition-all flex items-center justify-between text-xs font-bold ${
                        showResult 
                          ? (isCorrect ? 'bg-blue-600 border-blue-400 text-white shadow-sm ring-1 ring-blue-400/40' : 'bg-red-600 border-red-400 text-white shadow-sm ring-1 ring-red-400/40')
                          : isScanned 
                            ? 'bg-emerald-600 border-emerald-400 text-white shadow-sm ring-1 ring-emerald-400/40' 
                            : 'bg-slate-900/80 border-slate-700/80 text-slate-400 font-medium'
                      }`}
                    >
                      <div className="flex items-center gap-2 overflow-hidden">
                        <span className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 ${
                          showResult ? (isCorrect ? 'bg-white text-blue-800' : 'bg-white text-red-800') :
                          isScanned ? 'bg-white text-emerald-800' : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}>
                          #{student.id}
                        </span>
                        <span className="truncate">{student.name}</span>
                      </div>

                      {isScanned ? (
                        <div className={`flex items-center gap-1 shrink-0 ${showResult ? (isCorrect ? 'text-blue-100' : 'text-red-100') : 'text-emerald-100'}`}>
                          {showResult && scannedChoice && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${isCorrect ? 'bg-white text-blue-800' : 'bg-white text-red-800'}`}>
                              {scannedChoice}
                            </span>
                          )}
                          <UserCheck size={16} className="text-emerald-200" />
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-500 font-normal shrink-0 flex items-center gap-1">
                          <UserX size={14} className="opacity-60" /> Chưa quét
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </main>

      {/* Connect Phone QR Modal */}
      {showConnectPhone && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-slate-800 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl p-6 sm:p-7 flex flex-col items-center text-center border border-slate-700 max-h-[95vh] overflow-y-auto">
            <div className="w-14 h-14 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-2xl flex items-center justify-center mb-3 shadow-inner">
              <Smartphone size={32} />
            </div>

            <h3 className="text-xl sm:text-2xl font-black text-slate-100 mb-1 flex items-center gap-2">
              Kết nối Điện thoại làm Máy quét
            </h3>
            
            <p className="text-xs text-emerald-400 font-semibold mb-4 flex items-center gap-1.5">
              <Radio size={14} className="animate-pulse" />
              Không cần đăng nhập Google • Tự động nhận diện qua mạng
            </p>

            {/* Connection Status Banner */}
            <div className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold mb-4 flex items-center justify-center gap-2 border transition-all ${
              session.masterPhoneId 
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' 
                : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
            }`}>
              {session.masterPhoneId ? (
                <>
                  <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                  <span>Điện thoại đã kết nối thành công! Sẵn sàng quét thẻ.</span>
                </>
              ) : (
                <>
                  <Wifi size={16} className="text-amber-400 animate-pulse shrink-0" />
                  <span>Đang chờ điện thoại quét mã QR và kết nối...</span>
                </>
              )}
            </div>

            {/* QR Code Container */}
            <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-lg border-4 border-emerald-500/30 mb-4 inline-block">
              <QRCodeSVG 
                value={`${window.location.origin}${window.location.pathname}?scanner=true&pin=${session.pin}`}
                size={210}
                level="M"
              />
            </div>

            {/* Session PIN & Copy Link Row */}
            <div className="w-full bg-slate-900/90 rounded-2xl border border-slate-700/80 p-3.5 mb-5 space-y-2.5 text-left">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400 font-medium">Mã PIN phiên thi:</span>
                <span className="text-base font-black text-amber-400 tracking-wider font-mono bg-slate-800 px-2.5 py-0.5 rounded-lg border border-slate-700">
                  {session.pin}
                </span>
              </div>
              <div className="flex items-center gap-2 pt-1 border-t border-slate-800">
                <input
                  type="text"
                  readOnly
                  value={`${window.location.origin}${window.location.pathname}?scanner=true`}
                  className="bg-slate-950 border border-slate-700 text-slate-300 text-xs px-3 py-2 rounded-xl flex-1 font-mono truncate select-all outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}${window.location.pathname}?scanner=true`;
                    navigator.clipboard.writeText(url);
                    setCopiedLink(true);
                    toast.success('Đã sao chép liên kết máy quét!');
                    setTimeout(() => setCopiedLink(false), 2000);
                  }}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shrink-0"
                >
                  {copiedLink ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  <span>{copiedLink ? 'Đã chép' : 'Sao chép'}</span>
                </button>
              </div>
            </div>

            {/* How it works info */}
            <div className="text-[11px] text-slate-400 text-left bg-slate-900/50 p-3 rounded-xl border border-slate-800/80 mb-5 space-y-1 w-full">
              <p className="font-semibold text-slate-300 mb-1">💡 Hướng dẫn nhanh:</p>
              <p>• Mở Camera hoặc ứng dụng quét mã (Zalo, v.v.) trên điện thoại và quét mã QR ở trên.</p>
              <p>• Điện thoại sẽ mở ngay giao diện quét thẻ bài tập và truyền kết quả trực tiếp về máy tính.</p>
              <p>• Cả 2 thiết bị tự động kết nối qua mạng (Wi-Fi, 4G/5G, router) mà <strong className="text-emerald-400">hoàn toàn không cần đăng nhập Google</strong>.</p>
            </div>

            <button 
              onClick={() => setShowConnectPhone(false)}
              className="w-full py-3 bg-slate-700 hover:bg-slate-600 text-slate-100 font-bold rounded-xl transition-colors shadow-sm text-xs"
            >
              Đóng cửa sổ
            </button>
          </div>
        </div>
      )}

      {/* Create Class Modal */}
      {showClassModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
          <div className="bg-slate-800 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-700">
            <div className="p-5 border-b border-slate-700 flex justify-between items-center bg-slate-900/80">
              <h3 className="font-bold text-slate-100 flex items-center gap-2">
                <Users size={20} className="text-amber-400" />
                Tạo danh sách lớp học mới
              </h3>
              <button onClick={() => setShowClassModal(false)} className="text-slate-400 hover:text-slate-200">
                <XCircle size={24} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Tên lớp học</label>
                <input 
                  type="text" 
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="VD: Lớp 10A1"
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none font-medium text-slate-100 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Danh sách học sinh</label>
                <p className="text-[11px] text-slate-400 mb-2">Nhập mỗi dòng 1 học sinh theo cú pháp: "Số_thứ_tự Họ_và_tên"<br/>VD:<br/>1 Nguyễn Văn A<br/>2 Trần Thị B</p>
                <textarea 
                  value={newClassStudents}
                  onChange={(e) => setNewClassStudents(e.target.value)}
                  placeholder="1 Nguyễn Văn A&#10;2 Trần Thị B"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none h-40 resize-none font-mono text-xs text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowClassModal(false)}
                  className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-xl font-bold text-xs"
                >
                  Hủy
                </button>
                <button
                  onClick={handleCreateClass}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-black text-xs"
                >
                  Tạo danh sách lớp
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
